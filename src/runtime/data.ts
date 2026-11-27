import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { boot, host } from './host.ts';
import { clearInitCache } from './server.ts';
import { goBack } from './navigate.tsx';
import { useRecordWatch } from './amb.ts';

/**
 * Data helpers from runtime-api/table-data.md and utilities.md: Table API reads, exposed properties, translated
 * messages, format, and usePortalUtils (spUtils). Requests are same-origin; rpf's proxy adds the session and
 * X-UserToken, so no token ever lives in the page.
 */

/** An error carrying ServiceNow's message. */
export class ApiError extends Error {
    status: number;
    detail: unknown;
    constructor(status: number, message: string, detail?: unknown) {
        super(message);
        this.status = status;
        this.detail = detail;
    }
}

/** { Accept, 'X-UserToken', 'Content-Type' } for your own fetch (the token is added by rpf's proxy). */
export function getHeaders(): Record<string, string> {
    return { Accept: 'application/json', 'Content-Type': 'application/json', 'X-UserToken': '' };
}

/**
 * Same-origin JSON fetch; throws an ApiError with the ServiceNow message on non-2xx. A non-string body (other than
 * FormData) is JSON-encoded. Cross-origin URLs are refused.
 */
export async function fetchJson<T = unknown>(url: string, init: RequestInit = {}): Promise<T> {
    const u = new URL(url, location.origin);
    if (u.origin !== location.origin) throw new ApiError(0, `fetchJson refuses cross-origin URLs: ${u.origin}`);
    const body = init.body;
    const encoded =
        body !== undefined && typeof body !== 'string' && !(body instanceof FormData) ? JSON.stringify(body) : body;
    const headers: Record<string, string> = {
        Accept: 'application/json',
        ...((init.headers as Record<string, string>) || {}),
    };
    if (encoded !== undefined && !(body instanceof FormData) && !headers['Content-Type'])
        headers['Content-Type'] = 'application/json';
    const res = await fetch(u.pathname + u.search, {
        ...init,
        headers,
        body: encoded as BodyInit | undefined,
        credentials: 'same-origin',
    });
    const text = await res.text();
    let parsed: any = null;
    try {
        parsed = text ? JSON.parse(text) : null;
    } catch {
        parsed = text;
    }
    if (!res.ok) {
        const e = parsed && (parsed.error || (parsed.result && parsed.result.error));
        throw new ApiError(res.status, (e && (e.message || e.detail)) || `HTTP ${res.status}`, e);
    }
    return parsed as T;
}

/* ---------------- Table API ---------------- */

const list = (v: string | string[] | undefined) => (Array.isArray(v) ? v.join(',') : v || '');

/** One record through the Table API, cached with TanStack Query. */
export function useRecord(
    table: string,
    sysId: string,
    options: {
        fields?: string | string[];
        displayValue?: boolean | 'all';
        live?: boolean;
        liveThrottleMs?: number;
    } = {}
) {
    // live: refetch when the record changes (AMB); a delete marks it deleted.
    const [deleted, setDeleted] = React.useState(false);
    useRecordWatch(table, sysId ? `sys_id=${sysId}` : null, (e) => setDeleted(e.operation === 'delete'), {
        enabled: !!options.live && !!table && !!sysId,
        debounceMs: options.liveThrottleMs ?? 250,
    });
    const q = useQuery({
        queryKey: ['rp-record', table, sysId, list(options.fields), String(options.displayValue ?? '')],
        enabled: !!table && !!sysId,
        queryFn: async () => {
            const sp = new URLSearchParams();
            if (options.fields) sp.set('sysparm_fields', list(options.fields));
            if (options.displayValue !== undefined) sp.set('sysparm_display_value', String(options.displayValue));
            sp.set('sysparm_exclude_reference_link', 'true');
            const r: any = await fetchJson(
                `/api/now/table/${encodeURIComponent(table)}/${encodeURIComponent(sysId)}?${sp}`
            );
            return r && r.result;
        },
    });
    return { data: q.data, isLoading: q.isLoading, error: q.error, refetch: q.refetch, deleted };
}

/** Rows of a table query through the Table API. */
export function useTableQuery(
    table: string,
    options: {
        query?: string;
        fields?: string | string[];
        limit?: number;
        orderBy?: string | string[];
        displayValue?: boolean | 'all';
        live?: boolean;
    } = {}
) {
    const order = (Array.isArray(options.orderBy) ? options.orderBy : options.orderBy ? [options.orderBy] : [])
        .map((o) => (o.startsWith('-') ? `ORDERBYDESC${o.slice(1)}` : `ORDERBY${o}`))
        .join('^');
    const query = [options.query || '', order].filter(Boolean).join('^');
    useRecordWatch(table, options.query || '', undefined, {
        enabled: !!options.live && !!table,
        debounceMs: (options as any).liveThrottleMs ?? 1000,
    });
    const q = useQuery({
        queryKey: ['rp-table', table, query, list(options.fields), options.limit, String(options.displayValue ?? '')],
        enabled: !!table,
        queryFn: async () => {
            const sp = new URLSearchParams();
            if (query) sp.set('sysparm_query', query);
            if (options.fields) sp.set('sysparm_fields', list(options.fields));
            sp.set('sysparm_limit', String(options.limit || 100));
            if (options.displayValue !== undefined) sp.set('sysparm_display_value', String(options.displayValue));
            sp.set('sysparm_exclude_reference_link', 'true');
            const r: any = await fetchJson(`/api/now/table/${encodeURIComponent(table)}?${sp}`);
            return (r && r.result) || [];
        },
    });
    return {
        data: (q.data as Record<string, unknown>[]) || [],
        isLoading: q.isLoading,
        error: q.error,
        refetch: q.refetch,
    };
}

/* ---------------- Properties ---------------- */

/** Several exposed properties in one request (cached per portal for 5 minutes). */
export function useProperties(names: string[]) {
    const key = (names || []).slice().sort().join(',');
    const q = useQuery({
        queryKey: ['rp-properties', boot().portal.slug, key],
        enabled: !!key,
        staleTime: 5 * 60_000,
        queryFn: async () => {
            const r: any = await fetchJson(
                `/api/x_312987_portal/rp/properties?portal=${encodeURIComponent(boot().portal.slug)}&names=${encodeURIComponent(key)}`
            );
            const v = (r && (r.result ? r.result.data || r.result : r)) || {};
            return (v.values || {}) as Record<string, string | null>;
        },
    });
    const values: Record<string, string | null> = {};
    for (const n of names || []) values[n] = q.data && n in q.data ? q.data[n] : null;
    return { values, isLoading: q.isLoading, error: q.error };
}

/** One exposed property. */
export function useProperty(name: string) {
    const r = useProperties(name ? [name] : []);
    return { value: name ? r.values[name] : null, isLoading: r.isLoading, error: r.error };
}

/* ---------------- Messages ---------------- */

const messageCache = new Map<string, string>();
let pendingKeys = new Set<string>();
let pendingPromise: Promise<void> | null = null;
const messageListeners = new Set<() => void>();

/** Batches message keys asked in the same tick into one POST /messages. */
function requestMessages(keys: string[]): Promise<void> {
    for (const k of keys) if (!messageCache.has(k)) pendingKeys.add(k);
    if (!pendingKeys.size) return Promise.resolve();
    if (!pendingPromise)
        pendingPromise = new Promise<void>((resolve) => {
            setTimeout(async () => {
                const ask = Array.from(pendingKeys);
                pendingKeys = new Set();
                pendingPromise = null;
                try {
                    const r: any = await fetchJson('/api/x_312987_portal/rp/messages', {
                        method: 'POST',
                        body: { keys: ask } as any,
                    });
                    const v = (r && (r.result ? r.result.data || r.result : r)) || {};
                    for (const k of ask) messageCache.set(k, (v.messages && v.messages[k]) || k);
                } catch {
                    for (const k of ask) messageCache.set(k, k);
                }
                for (const fn of messageListeners) fn();
                resolve();
            }, 0);
        });
    return pendingPromise;
}

/** Several translated messages. */
export function useMessages(keys: string[]) {
    const [, force] = React.useReducer((x: number) => x + 1, 0);
    const sig = (keys || []).join('\u0000');
    React.useEffect(() => {
        messageListeners.add(force);
        void requestMessages(keys || []);
        return () => {
            messageListeners.delete(force);
        };
    }, [sig]);
    const messages: Record<string, string> = {};
    let loading = false;
    for (const k of keys || []) {
        if (messageCache.has(k)) messages[k] = messageCache.get(k) as string;
        else {
            loading = true;
            messages[k] = k;
        }
    }
    return { messages, isLoading: loading, error: null };
}

/** One translated message (fallback, then the key, while loading). */
export function useMessage(key: string, fallback?: string): string {
    const r = useMessages([key]);
    return messageCache.has(key) ? r.messages[key] : fallback !== undefined ? fallback : key;
}

/* ---------------- format / utils ---------------- */

/** Fills `{0}` / `{name}` placeholders; placeholders without a value are left as they are. */
export function format(template: string, ...values: unknown[]): string {
    const bag: any = values.length === 1 && values[0] && typeof values[0] === 'object' ? values[0] : values;
    return String(template).replace(/\{([A-Za-z0-9_]+)\}/g, (m, k) =>
        bag && bag[k] !== undefined && bag[k] !== null ? String(bag[k]) : m
    );
}

/** The spUtils equivalent. */
export function usePortalUtils() {
    return React.useMemo(
        () => ({
            addInfoMessage: (m: React.ReactNode, o?: any) => void toast.info(m, o),
            addErrorMessage: (m: React.ReactNode, o?: any) => void toast.error(m, o),
            addTrivialMessage: (m: React.ReactNode, o?: any) => void toast(m, { duration: 2500, ...(o || {}) }),
            toast,
            format,
            getMessage: async (key: string) => {
                await requestMessages([key]);
                return messageCache.get(key) || key;
            },
            scrollTo(target: string | Element, options?: ScrollIntoViewOptions) {
                const el = typeof target === 'string' ? host.shadow && host.shadow.querySelector(target) : target;
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start', ...(options || {}) });
            },
            fetchJson,
            async refresh() {
                clearInitCache();
                await host.queryClient.invalidateQueries();
            },
            getHeaders,
            getWidget: async () => {
                throw new ApiError(400, 'Embedded widgets come later in rpf dev');
            },
            goBack,
        }),
        []
    );
}
