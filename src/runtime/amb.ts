import * as React from 'react';
import { host } from './host.ts';
import { createStore, useStore } from './store.ts';

/**
 * The dev host's AMB client (runtime-api/live-updates.md). The real host reuses the Next Experience shell's AMB
 * client; the dev host has no shell, so it speaks the same Bayeux dialect itself, over HTTP long-polling to the
 * instance's `/amb` endpoint through rpf's proxy (which adds the session and X-UserToken). Observed on the instance
 * (2026-11-27): handshake → clientId; a `/sn/meta/channel_redirect/<clientId>` subscription, on which the server
 * moves a watch to a user-scoped channel (dynamic queries such as `ownerDYNAMIC…`); record-watch channels are
 * `/rw/default/<table>/<base64 of the encoded query, '=' padding written as '-'>`.
 *
 * One connection per page; identical subscriptions are shared and released ~1 s after their last listener.
 */

export type AmbConnection = 'connecting' | 'open' | 'broken' | 'closed' | 'unavailable';
export const ambStore = createStore<{ connection: AmbConnection; resumedAt: number | null }>({
    connection: 'unavailable',
    resumedAt: null,
});

type Listener = (message: any) => void;
interface Sub {
    channel: string;
    /** The channel the server moved this watch to (channel_redirect), if any. */
    actual: string;
    listeners: Set<Listener>;
    status: 'idle' | 'subscribing' | 'subscribed' | 'denied' | 'error';
    error?: unknown;
    releaseTimer?: ReturnType<typeof setTimeout>;
    retries: number;
    statusListeners: Set<() => void>;
}

const subs = new Map<string, Sub>();
let clientId = '';
let seq = 0;
let running = false;
let started = false;

/** One Bayeux request (an array of messages) to /amb; resolves with the reply array. */
async function bayeux(messages: Record<string, unknown>[], signal?: AbortSignal): Promise<any[]> {
    const res = await fetch('/amb', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json;charset=UTF-8', Accept: 'application/json' },
        body: JSON.stringify(messages.map((m) => ({ id: String(++seq), ...m }))),
        signal,
    });
    if (!res.ok) throw new Error(`AMB HTTP ${res.status}`);
    const j = await res.json();
    return Array.isArray(j) ? j : [];
}

/** Delivers data messages to the listeners of their (original) channel; follows channel redirects. */
function dispatch(messages: any[]): void {
    for (const m of messages) {
        if (!m || typeof m.channel !== 'string') continue;
        if (m.channel.startsWith('/meta/')) {
            if (m.channel === '/meta/subscribe' && m.subscription) settle(m);
            continue;
        }
        if (m.channel.startsWith('/sn/meta/channel_redirect/')) {
            const d = m.data || {};
            const sub = Array.from(subs.values()).find(
                (s) => s.channel === d.fromChannel || s.actual === d.fromChannel
            );
            if (sub && d.toChannel) {
                sub.actual = d.toChannel;
                void bayeux([
                    { channel: '/meta/unsubscribe', subscription: d.fromChannel, clientId },
                    { channel: '/meta/subscribe', subscription: d.toChannel, clientId },
                ]).then(dispatch, () => {});
            }
            continue;
        }
        for (const s of subs.values())
            if (s.actual === m.channel || s.channel === m.channel) for (const l of s.listeners) l(m);
    }
}

/** Applies a subscribe reply to its subscription's status (403 = denied, until a redirect moves it). */
function settle(reply: any): void {
    const s = Array.from(subs.values()).find(
        (x) => x.actual === reply.subscription || x.channel === reply.subscription
    );
    if (!s) return;
    // A late reply for the channel a redirect moved away from doesn't change the new subscription's state.
    if (s.actual !== reply.subscription) return;
    if (reply.successful) s.status = 'subscribed';
    else if (/^403/.test(String(reply.error || ''))) s.status = 'denied';
    else {
        s.status = 'error';
        s.error = reply.error;
        // Non-403 failures retry at 2, 8 and 32 s (docs).
        if (s.retries < 3) {
            const wait = [2000, 8000, 32000][s.retries++];
            setTimeout(() => s.listeners.size && subscribe(s), wait);
        }
    }
    for (const fn of s.statusListeners) fn();
}

/** Sends a subscribe for one subscription. */
function subscribe(s: Sub): void {
    if (!clientId) return;
    s.status = 'subscribing';
    void bayeux([{ channel: '/meta/subscribe', subscription: s.actual, clientId }]).then(dispatch, (e) => {
        s.status = 'error';
        s.error = e;
    });
}

/** Handshake, the redirect channel, then the long-poll connect loop; reconnects with back-off. */
async function run(): Promise<void> {
    if (running) return;
    running = true;
    let delay = 1000;
    while (running) {
        try {
            ambStore.set((x) => ({ ...x, connection: 'connecting' }));
            const hs = await bayeux([
                {
                    channel: '/meta/handshake',
                    version: '1.0',
                    minimumVersion: '1.0',
                    supportedConnectionTypes: ['long-polling'],
                    advice: { timeout: 60000, interval: 0 },
                    // As the shell's client does: without it the instance acks every subscribe at once and never
                    // runs its record-watch processor, so ACL denials ("403 … create_denied") never arrive and
                    // denied channels look subscribed. With it the verdict comes as a second /meta/subscribe
                    // reply (after a provisional one on /glide_amb_sub_command_flow_dummy_channel).
                    ext: { supportsSubscribeCommandFlow: true },
                },
            ]);
            const h = hs.find((m) => m.channel === '/meta/handshake');
            if (!h || !h.successful || !h.clientId) throw new Error('AMB handshake refused');
            const resumed = !!clientId;
            clientId = h.clientId;
            await bayeux([
                { channel: '/meta/subscribe', subscription: `/sn/meta/channel_redirect/${clientId}`, clientId },
            ]);
            for (const s of subs.values()) {
                s.actual = s.channel;
                subscribe(s);
            }
            ambStore.set({ connection: 'open', resumedAt: resumed ? Date.now() : null });
            // After a reconnect every watched table is refreshed once (docs).
            if (resumed) void host.queryClient.invalidateQueries();
            delay = 1000;
            while (running) {
                const replies = await bayeux([{ channel: '/meta/connect', connectionType: 'long-polling', clientId }]);
                const c = replies.find((m) => m.channel === '/meta/connect');
                dispatch(replies);
                if (c && !c.successful) throw new Error('AMB connect refused');
            }
        } catch {
            ambStore.set((x) => ({ ...x, connection: 'broken' }));
            await new Promise((r) => setTimeout(r, delay));
            delay = Math.min(delay * 2, 30000);
        }
    }
}

/** Starts the client (once per page). */
export function startAmb(): void {
    if (started) return;
    started = true;
    // Without a UI session (OAuth / API key sign-ins that couldn't mint one) AMB can't connect: 'unavailable'.
    if (host.boot && host.boot.session === 'header') {
        ambStore.set({ connection: 'unavailable', resumedAt: null });
        return;
    }
    // Diagnostics for agents and the parity harness (channels, their state, the connection).
    (window as any).__RPF_AMB__ = {
        channels: () =>
            Array.from(subs.values()).map((s) => ({
                channel: s.channel,
                actual: s.actual,
                status: s.status,
                listeners: s.listeners.size,
            })),
        state: () => ambStore.get(),
    };
    void run();
}

/** Adds a listener to a channel; returns its release (the subscription goes ~1 s after its last listener). */
function listen(channel: string, l: Listener, onStatus: () => void): () => void {
    startAmb();
    let s = subs.get(channel);
    if (!s) {
        s = { channel, actual: channel, listeners: new Set(), status: 'idle', retries: 0, statusListeners: new Set() };
        subs.set(channel, s);
        subscribe(s);
    }
    if (s.releaseTimer) {
        clearTimeout(s.releaseTimer);
        s.releaseTimer = undefined;
    }
    s.listeners.add(l);
    s.statusListeners.add(onStatus);
    const sub = s;
    return () => {
        sub.listeners.delete(l);
        sub.statusListeners.delete(onStatus);
        if (sub.listeners.size) return;
        sub.releaseTimer = setTimeout(() => {
            if (sub.listeners.size) return;
            subs.delete(sub.channel);
            if (clientId)
                void bayeux([{ channel: '/meta/unsubscribe', subscription: sub.actual, clientId }]).catch(() => {});
        }, 1000);
    };
}

/** The record-watch channel of a table and encoded query (ORDERBY / GROUPBY dropped; empty = sys_idISNOTEMPTY). */
export function recordWatchChannel(table: string, query: string | null): string {
    const q =
        String(query || '')
            .split('^')
            .filter((t) => t && !/^(ORDERBY|ORDERBYDESC|GROUPBY)/.test(t))
            .join('^') || 'sys_idISNOTEMPTY';
    const b64 = btoa(unescape(encodeURIComponent(q))).replace(/=/g, '-');
    return `/rw/default/${table}/${b64}`;
}

/** Any AMB channel; one subscription per channel is shared. */
export function useAmbChannel(
    channel: string,
    onMessage: (message: unknown) => void,
    options: { enabled?: boolean } = {}
) {
    const cb = React.useRef(onMessage);
    cb.current = onMessage;
    const [, bump] = React.useReducer((x: number) => x + 1, 0);
    const conn = useStore(ambStore, (s) => s.connection);
    React.useEffect(() => {
        if (options.enabled === false || !channel) return;
        return listen(channel, (m) => cb.current(m), bump);
    }, [channel, options.enabled]);
    const s = subs.get(channel);
    return { status: s ? s.status : 'idle', error: s ? s.error : undefined, connection: conn };
}

/** Maps a record-watch message to the documented RecordWatchEvent. */
function toEvent(table: string, m: any) {
    const d = (m && m.data) || {};
    const rec = d.record || {};
    const mod = rec.sys_mod_count ? Number(rec.sys_mod_count.value ?? rec.sys_mod_count) : d.sys_mod_count;
    return {
        table: d.table_name || table,
        sysId: d.sys_id || (m.ext && m.ext.sys_id) || '',
        action: d.action || 'change',
        operation: d.operation || 'update',
        changes: Array.isArray(d.changes) ? d.changes : [],
        modCount: typeof mod === 'number' && !isNaN(mod) ? mod : null,
        updatedOn: rec.sys_updated_on ? String(rec.sys_updated_on.value ?? rec.sys_updated_on) : null,
        fromUser: (m.ext && m.ext.from_user) || null,
        displayValue: d.display_value || '',
        record: rec,
        raw: m,
    };
}

/**
 * Live record changes for a table and encoded query. With `invalidate` (default) the page cache's reads of that
 * table refetch, debounced.
 */
export function useRecordWatch(
    table: string,
    query: string | null,
    onChange?: (event: ReturnType<typeof toEvent>) => void,
    options: { enabled?: boolean; invalidate?: boolean; debounceMs?: number } = {}
) {
    const channel = table ? recordWatchChannel(table, query) : '';
    const [last, setLast] = React.useState<ReturnType<typeof toEvent> | null>(null);
    const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const onChangeRef = React.useRef(onChange);
    onChangeRef.current = onChange;
    const r = useAmbChannel(
        channel,
        (m) => {
            const e = toEvent(table, m);
            setLast(e);
            if (onChangeRef.current) onChangeRef.current(e);
            if (options.invalidate === false) return;
            if (timer.current) clearTimeout(timer.current);
            // The table's cached reads refresh, throttled (Table API hooks, list-data lists, graphql reads all
            // key their queries with the table name).
            timer.current = setTimeout(
                () =>
                    void host.queryClient.invalidateQueries({
                        predicate: (q) => JSON.stringify(q.queryKey).includes(JSON.stringify(table)),
                    }),
                options.debounceMs ?? 250
            );
        },
        { enabled: options.enabled !== false && !!table }
    );
    return { ...r, channel, lastEvent: last };
}

/** The AMB connection state, and when it last resumed. */
export function useAmbStatus() {
    return useStore(ambStore, (s) => s);
}
