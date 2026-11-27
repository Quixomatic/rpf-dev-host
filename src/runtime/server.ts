import * as React from 'react';
import { toast } from 'sonner';
import { createStore, useStore } from './store.ts';
import { currentLocation, hasRole } from './host.ts';
import { rawStore } from './location.ts';

/**
 * useServer() for the dev host, from runtime-api/server-calls.md. Calls go to rpf's /__rpf/server/* routes, which
 * forward to the instance's real rp/instances/* routes for placements that exist there (and refuse the rest until
 * staging lands, D5).
 *
 * On-load data: every on-load placement asks in the same tick; the asks go out as ONE initialize batch. A result is
 * keyed by the params it was loaded for (the params its script read, `deps`, when the server reports them; all
 * params until then), so `data` is never another record's.
 */

/** What the instance context gives useServer (set by the placement renderer). */
export interface InstanceInfo {
    instanceId: string;
    uniqueId: string;
    name: string;
    serverMode: 'none' | 'on-load' | 'on-demand';
    options: Record<string, unknown>;
    /** The page path the instance lives on (server calls send it). */
    page: string;
    /** Side panel instances: the open panel's key and args. */
    panel?: { key: string; args: Record<string, string | string[]> };
    /** The page is leaving (off_page). */
    offPage?: () => boolean;
    /** Embedded instances: the root (placement / layout: / formatter:), the embed path and keys, options, token. */
    embed?: { root: string; path: string[]; keys: string[]; options: Record<string, unknown>; token: string | null };
}

export const InstanceContext = React.createContext<InstanceInfo | null>(null);

interface InitEntry {
    status: 'pending' | 'ready' | 'error';
    data?: Record<string, unknown>;
    options?: Record<string, unknown>;
    error?: Error | null;
    deps?: string[] | '*';
    /** The params key it belongs to. */
    key: string;
    at: number;
    /** How long it may be reused before revalidating (the script's $sp.cacheFor, default 30 s). */
    staleTime?: number;
}

/** instanceId → the params its script read last time (the server's `deps`); unknown = every param. */
const depsOf = new Map<string, string[] | '*'>();
/** Revalidation default when the server sends no cache.staleTime (docs: 30 s). */
const DEFAULT_STALE = 30_000;

/** The key of an instance's result for the current URL, by what its script read. */
function keyFor(info: InstanceInfo): string {
    return paramsKey(depsOf.get(info.instanceId), currentLocation().params, info.page) + '|' + info.instanceId;
}

/** instanceId → the last results by params key. */
const initStore = createStore<Record<string, Record<string, InitEntry>>>({});
/** instanceId → the params key last shown (for previousData). */
const shown = new Map<string, { key: string; data: Record<string, unknown> | undefined }>();

/** The server-call context: URL params and the record id (read at call time, never subscribing). */
export function callContext(info: InstanceInfo) {
    const loc = currentLocation();
    const params: Record<string, string | string[]> = { ...loc.params };
    const ctx: Record<string, unknown> = { params, recordId: loc.recordId };
    if (info.panel) ctx.panel = info.panel;
    return ctx;
}

/** The key of the params a result depends on. */
function paramsKey(deps: string[] | '*' | undefined, params: Record<string, unknown>, page: string): string {
    if (!deps || deps === '*') return page + '|' + JSON.stringify(params);
    const pick: Record<string, unknown> = {};
    for (const d of deps) pick[d] = d === '#page' ? page : params[d];
    return JSON.stringify(pick);
}

/** An Error with the server's status / code / details / correlationId. */
export class ServerError extends Error {
    status: number;
    code: string;
    details: unknown;
    correlationId: string;
    constructor(e: { status?: number; code?: string; message?: string; details?: unknown }, correlationId = '') {
        super(e.message || 'Server call failed');
        this.status = e.status || 500;
        this.code = e.code || 'error';
        this.details = e.details;
        this.correlationId = correlationId;
    }
}

/** Authors see the message; everyone else a generic one (as the docs describe). */
function toastError(name: string, e: ServerError): void {
    const author = ['admin', 'x_312987_portal.admin', 'x_312987_portal.developer', 'x_312987_portal.designer'].some(
        hasRole
    );
    if (author)
        toast.error(`${name}: ${e.message}`, {
            description: `${e.code}${e.correlationId ? ' · Reference ' + e.correlationId : ''}`,
        });
    else
        toast.error('Something went wrong', {
            description: e.correlationId ? 'Reference ' + e.correlationId : undefined,
        });
}

/** Server messages ($sp.addInfoMessage…) become toasts. */
function showMessages(msgs: unknown): void {
    if (!Array.isArray(msgs)) return;
    for (const m of msgs) {
        const text = m && (m.message || m.text);
        if (!text) continue;
        if (m.type === 'error') toast.error(text);
        else if (m.type === 'warning') toast.warning(text);
        else toast.info(text);
    }
}

/**
 * What rpf needs to route an instance's server call (real route or staged run): its instance id → the component it
 * runs and the options it renders with. rpf strips it before anything reaches the instance's real routes.
 * @param infos the instances of one request
 * @returns instanceId → { id, uid, options }
 */
export function instanceMeta(
    infos: InstanceInfo[]
): Record<string, { id: string; uid: string; options: Record<string, unknown> }> {
    const out: Record<string, { id: string; uid: string; options: Record<string, unknown> }> = {};
    for (const i of infos) out[i.instanceId] = { id: i.instanceId, uid: i.uniqueId, options: i.options || {} };
    return out;
}

/* ---------------- On-load batch ---------------- */

let queue: { info: InstanceInfo; resolve: () => void }[] = [];
let scheduled = false;

/** Asks for an instance's on-load data; batched with every other ask in the same tick. */
/** `${instanceId}|${params key}` of every request queued or in flight: an instance is asked once per params. */
const inflight = new Set<string>();

function requestInit(info: InstanceInfo): void {
    const k = keyFor(info);
    if (inflight.has(k)) return;
    inflight.add(k);
    queue.push({ info, resolve: () => {} });
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => setTimeout(flush, 0));
}

/** Sends the batch. */
async function flush(): Promise<void> {
    scheduled = false;
    const batch = queue;
    queue = [];
    if (!batch.length) return;
    const byPage = new Map<string, InstanceInfo[]>();
    // One batch for the page's placements and one per open side panel (the real host's split): a slow page script
    // never holds up the panel, and the other way round.
    for (const b of batch) {
        const group = b.info.page + (b.info.panel ? '|panel:' + b.info.panel.key : '');
        byPage.set(group, (byPage.get(group) || []).concat([b.info]));
    }
    for (const [group, infos] of byPage) {
        const page = infos[0].page;
        void group;
        const pendingKeys = new Map(infos.map((i) => [i.instanceId, keyFor(i)]));
        // A revalidation keeps the shown result (no pending state over ready data).
        initStore.set((s) => {
            const next = { ...s };
            for (const i of infos) {
                const k = pendingKeys.get(i.instanceId) as string;
                const cur = next[i.instanceId] && next[i.instanceId][k];
                if (cur && cur.status === 'ready') continue;
                next[i.instanceId] = {
                    ...(next[i.instanceId] || {}),
                    [k]: { status: 'pending', key: k, at: Date.now() },
                };
            }
            return next;
        });
        let result: any = null;
        try {
            const res = await fetch('/__rpf/server/initialize', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({
                    page,
                    // Placements go by id; embeds as descriptors under their root.
                    instances: infos.map((i) =>
                        i.embed
                            ? {
                                  id: i.instanceId,
                                  placement: i.embed.root,
                                  path: i.embed.path,
                                  keys: i.embed.keys,
                                  options: i.embed.options,
                                  token: i.embed.token,
                              }
                            : i.instanceId
                    ),
                    context: callContext(infos[0]),
                    // For rpf only (stripped before the instance): which component each instance runs and with which
                    // options, so a changed or new server.js can run staged (D5).
                    meta: instanceMeta(infos),
                }),
            });
            result = await res.json();
        } catch (e) {
            result = null;
        }
        initStore.set((s) => {
            const next = { ...s };
            for (const i of infos) {
                const k = pendingKeys.get(i.instanceId) as string;
                const r = result && result.instances ? result.instances[i.instanceId] : null;
                // File the result under the params its script actually read (deps), so a later change of an
                // unread param reuses it.
                if (r && r.ok && r.deps) depsOf.set(i.instanceId, r.deps);
                const finalKey = r && r.ok && r.deps ? keyFor(i) : k;
                const entry: InitEntry =
                    r && r.ok
                        ? {
                              status: 'ready',
                              data: r.data || {},
                              options: r.options,
                              error: null,
                              deps: r.deps,
                              key: finalKey,
                              at: Date.now(),
                              staleTime:
                                  r.cache && typeof r.cache.staleTime === 'number' ? r.cache.staleTime : DEFAULT_STALE,
                          }
                        : {
                              status: 'error',
                              error: new ServerError(
                                  (r && r.error) || { status: 502, code: 'rpf_dev', message: 'initialize failed' }
                              ),
                              key: k,
                              at: Date.now(),
                          };
                if (r) showMessages(r.messages);
                inflight.delete(k);
                const mine = { ...(next[i.instanceId] || {}) };
                if (finalKey !== k && mine[k] && mine[k].status === 'pending') delete mine[k];
                mine[finalKey] = entry;
                next[i.instanceId] = mine;
            }
            return next;
        });
    }
}

/* ---------------- The hook ---------------- */

export interface UseServerOptions {
    pinned?: Record<string, unknown>;
    toastErrors?: boolean;
}

/** Resolves function values (pinned getters are read at call time). */
function resolveInputs(o: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o || {})) out[k] = typeof v === 'function' ? (v as () => unknown)() : v;
    return out;
}

/**
 * The widget's handle on its own instance: options, data and server actions. See runtime-api/server-calls.md.
 */
export function useServer(options: UseServerOptions = {}) {
    const info = React.useContext(InstanceContext);
    const id = info ? info.instanceId : '';
    // On-load data follows the URL, so on-load widgets re-render on location changes; others don't subscribe.
    useStore(rawStore, (r) => (info && info.serverMode === 'on-load' ? r : null));
    const loc = currentLocation();
    const key = info ? keyFor(info) : '';
    void loc;
    const entries = useStore(initStore, (s) => (id ? s[id] : undefined));
    const [local, setLocal] = React.useState<{ key: string; data?: Record<string, unknown>; error?: Error | null }>({
        key: '',
    });
    const pinnedHook = React.useRef(options.pinned || {});
    pinnedHook.current = options.pinned || {};
    const pins = React.useRef<Record<string, unknown>>({});
    const staged = React.useRef<Record<string, unknown>>({});
    const toastOn = options.toastErrors !== false;
    const infoRef = React.useRef(info);
    infoRef.current = info;

    const onLoad = !!info && info.serverMode === 'on-load';
    const entry = entries ? entries[key] : undefined;
    React.useEffect(() => {
        if (!onLoad || !info) return;
        // First visit for these params, or a revisit older than the script's staleTime (revalidated in place).
        if (!entry) requestInit(info);
        else if (entry.status === 'ready' && Date.now() - entry.at > (entry.staleTime ?? DEFAULT_STALE))
            requestInit(info);
    }, [onLoad, key, !!entry]);

    const call = React.useCallback(
        async (
            action: 'get' | 'update' | 'initialize',
            input?: Record<string, unknown>,
            opts?: { toast?: boolean }
        ) => {
            const i = infoRef.current;
            if (!i) throw new ServerError({ status: 400, code: 'no_server', message: 'No server outside a placement' });
            if (i.offPage && i.offPage())
                throw new ServerError({ status: 409, code: 'off_page', message: 'The widget left the page' });
            const merged = {
                ...resolveInputs(pinnedHook.current),
                ...resolveInputs(pins.current),
                ...staged.current,
                ...(input || {}),
            };
            staged.current = {};
            const callKey = keyFor(i);
            // An embed's calls go to its root with an embed body.
            const target = i.embed ? i.embed.root : i.instanceId;
            const res = await fetch(`/__rpf/server/execute/${encodeURIComponent(target)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({
                    page: i.page,
                    action,
                    input: merged,
                    context: callContext(i),
                    embed: i.embed
                        ? { path: i.embed.path, keys: i.embed.keys, options: i.embed.options, token: i.embed.token }
                        : undefined,
                    // For rpf only (stripped before the instance), see instanceMeta.
                    meta: instanceMeta([i])[i.instanceId],
                }),
            });
            const j: any = await res.json().catch(() => null);
            const body = j && j.result !== undefined ? j.result : j;
            if (!res.ok || !body || body.error) {
                const err = new ServerError(
                    (body && body.error) || {
                        status: res.status,
                        code: 'http_' + res.status,
                        message: 'Server call failed',
                    },
                    (body && body.meta && body.meta.correlationId) || ''
                );
                if (body && body.meta) showMessages(body.meta.messages);
                if (action !== 'get') setLocal({ key: callKey, error: err, data: undefined });
                if (opts && opts.toast !== undefined ? opts.toast : toastOn) toastError(i.name, err);
                throw err;
            }
            if (body.meta) showMessages(body.meta.messages);
            const data = (body.data || {}) as Record<string, unknown>;
            if (action !== 'get') setLocal({ key: callKey, data, error: null });
            return data;
        },
        [toastOn]
    );

    const server = React.useMemo(
        () => ({
            get: (input?: Record<string, unknown>, o?: { toast?: boolean }) => call('get', input, o),
            update: (input?: Record<string, unknown>, o?: { toast?: boolean }) => call('update', input, o),
            refresh: (o?: { toast?: boolean }) => call('initialize', undefined, o),
            setInputs(v: Record<string, unknown> | ((p: Record<string, unknown>) => Record<string, unknown>)) {
                staged.current = typeof v === 'function' ? v(staged.current) : { ...staged.current, ...v };
            },
            setInput(k: string, v: unknown) {
                staged.current = { ...staged.current, [k]: v };
            },
            pinInputs(v: Record<string, unknown>) {
                pins.current = { ...pins.current, ...v };
            },
            unpinInputs(keys?: string | string[]) {
                if (keys === undefined) pins.current = {};
                else for (const k of Array.isArray(keys) ? keys : [keys]) delete pins.current[k];
            },
            get inputs() {
                return {
                    pinned: { ...resolveInputs(pinnedHook.current), ...resolveInputs(pins.current) },
                    staged: { ...staged.current },
                };
            },
        }),
        [call]
    );

    // update / refresh results for the current params win over the on-load result.
    const own = local.key === key ? local : null;
    const data = own && own.data !== undefined ? own.data : entry && entry.status === 'ready' ? entry.data : undefined;
    const pending = onLoad && (!entry || entry.status === 'pending') && !(own && own.data);
    const error = (own && own.error) || (entry && entry.status === 'error' ? entry.error || null : null);
    let previousData: Record<string, unknown> | undefined;
    const last = shown.get(id);
    if (data !== undefined) shown.set(id, { key, data });
    else if (pending && last && last.key !== key) previousData = last.data;
    const effOptions = (entry && entry.options) || (info ? info.options : {});
    return {
        instanceId: id,
        options: effOptions,
        data,
        pending,
        previousData,
        isPreviousData: previousData !== undefined,
        error,
        server,
    };
}

/** The same hook under its original name. */
export const useComponent = useServer;

/** Drops every cached on-load result (usePortalUtils().refresh, remounts). */
/** Seeds an instance's on-load result from a server-built embed model (no request). */
export function seedInit(info: InstanceInfo, data: Record<string, unknown>, options?: Record<string, unknown>): void {
    const k = keyFor(info);
    const cur = initStore.get()[info.instanceId];
    if (cur && cur[k] && cur[k].status === 'ready' && cur[k].data === data) return;
    initStore.set((s) => ({
        ...s,
        [info.instanceId]: {
            ...(s[info.instanceId] || {}),
            [k]: { status: 'ready', data, options, error: null, key: k, at: Date.now(), staleTime: Infinity },
        },
    }));
}

export function clearInitCache(): void {
    inflight.clear();
    initStore.set({});
    shown.clear();
}

/**
 * The on-load cache for diagnostics: per instance, how many param sets it holds and their states.
 * @returns [{ id, entries, ready, pending, error }]
 */
export function initCacheSummary(): { id: string; entries: number; ready: number; pending: number; error: number }[] {
    return Object.entries(initStore.get()).map(([id, byKey]) => {
        const list = Object.values(byKey);
        return {
            id,
            entries: list.length,
            ready: list.filter((e) => e.status === 'ready').length,
            pending: list.filter((e) => e.status === 'pending').length,
            error: list.filter((e) => e.status === 'error').length,
        };
    });
}
