import { createStore } from './store.ts';

/**
 * The dev host's URL model, written from the public docs (runtime-api/portal-and-location.md and the UI Builder URL
 * format): `/x/312987/portal/site/<slug>/params/<name>/<value>/…` with ONE `params` segment followed by dash-cased
 * name/value pairs. The dev host is its own "UI Builder": it owns the URL, so parsing and building live here.
 */

export const SITE_PREFIX = '/x/312987/portal/site/';

/** Raw URL params (camelCase names, decoded values). */
export interface RawParams {
    portalSlug: string;
    pageId: string;
    recordId: string;
    table: string;
    sysId: string;
    view: string;
    query: string;
    q: string;
    panel: string;
    panelArgs: string;
    tab: string;
    tabs: string;
    tabArgs: string;
}

/** URL pair names (dash-cased, as UI Builder writes them) → raw param keys. */
const PAIRS: [string, keyof RawParams][] = [
    ['page-id', 'pageId'],
    ['id', 'recordId'],
    ['table', 'table'],
    ['sys-id', 'sysId'],
    ['view', 'view'],
    ['query', 'query'],
    ['q', 'q'],
    ['panel', 'panel'],
    ['panel-args', 'panelArgs'],
    ['tab', 'tab'],
    ['tabs', 'tabs'],
    ['tab-args', 'tabArgs'],
];
const BY_NAME = new Map(PAIRS);

/** An empty raw param set. */
export function emptyRaw(slug = ''): RawParams {
    return {
        portalSlug: slug,
        pageId: '',
        recordId: '',
        table: '',
        sysId: '',
        view: '',
        query: '',
        q: '',
        panel: '',
        panelArgs: '',
        tab: '',
        tabs: '',
        tabArgs: '',
    };
}

/**
 * Parses a site path. A direct link's `?query` joins `q` (the docs: "the `q` param plus a direct link's ?query").
 * @param pathname location.pathname
 * @param search location.search
 */
export function parseSiteUrl(pathname: string, search = ''): RawParams {
    const raw = emptyRaw();
    if (!pathname.startsWith(SITE_PREFIX)) return raw;
    const parts = pathname.slice(SITE_PREFIX.length).split('/');
    raw.portalSlug = decodeURIComponent(parts[0] || '');
    const at = parts.indexOf('params');
    if (at > 0) {
        for (let i = at + 1; i + 1 < parts.length; i += 2) {
            const key = BY_NAME.get(parts[i]);
            if (key) raw[key] = safeDecode(parts[i + 1]);
        }
    }
    const extra = search.replace(/^\?/, '');
    if (extra) raw.q = raw.q ? `${raw.q}&${extra}` : extra;
    return raw;
}

/** decodeURIComponent that keeps malformed input as it is. */
function safeDecode(s: string): string {
    try {
        return decodeURIComponent(s);
    } catch {
        return s;
    }
}

/** Builds the site URL for raw params (empty params are left out). */
export function buildSiteUrl(raw: RawParams): string {
    let path = SITE_PREFIX + encodeURIComponent(raw.portalSlug);
    const pairs: string[] = [];
    for (const [name, key] of PAIRS) {
        const v = raw[key];
        if (v) pairs.push(name, encodeURIComponent(v));
    }
    if (pairs.length) path += '/params/' + pairs.join('/');
    return path;
}

/** A query string (or object / URLSearchParams) → an object; repeated keys become arrays. */
export function qToObject(q: unknown): Record<string, string | string[]> {
    const out: Record<string, string | string[]> = {};
    if (!q) return out;
    if (typeof q === 'object' && !(q instanceof URLSearchParams)) {
        for (const [k, v] of Object.entries(q as Record<string, unknown>))
            if (v !== undefined && v !== null) out[k] = Array.isArray(v) ? v.map(String) : String(v);
        return out;
    }
    const sp = q instanceof URLSearchParams ? q : new URLSearchParams(String(q));
    sp.forEach((v, k) => {
        const cur = out[k];
        if (cur === undefined) out[k] = v;
        else out[k] = Array.isArray(cur) ? cur.concat(v) : [cur, v];
    });
    return out;
}

/** An object / string / URLSearchParams → a packed query string ('' for none). */
export function packQ(q: unknown): string {
    if (!q) return '';
    if (typeof q === 'string') return q.replace(/^\?/, '');
    const sp = new URLSearchParams();
    const obj = q instanceof URLSearchParams ? qToObject(q) : (q as Record<string, unknown>);
    for (const [k, v] of Object.entries(obj)) {
        if (v === undefined || v === null) continue;
        if (Array.isArray(v)) for (const x of v) sp.append(k, String(x));
        else sp.append(k, String(v));
    }
    return sp.toString();
}

/** The normalized location (usePortalLocation()), as the docs describe it. */
export interface PortalLocation {
    portalSlug: string;
    page: string;
    isHome: boolean;
    recordId: string;
    table: string;
    sysId: string;
    view: string;
    query: string;
    q: string;
    qParams: Record<string, string | string[]>;
    params: Record<string, string | string[]>;
    panel: string;
    panelArgs: Record<string, string | string[]>;
    panelQ: string;
    tab: string;
    tabs: string;
    tabArgsQ: string;
    mode: 'portal' | 'studio';
    raw: Record<string, unknown>;
}

/**
 * Normalizes raw params. Record params may also be packed inside `q`; an explicit param wins over the same key
 * inside `q` (docs: "An explicit param wins over the same key inside q").
 * @param raw the raw URL params
 * @param homeRoute the portal's home route (a page equal to it is home)
 */
export function normalize(raw: RawParams, homeRoute: string): PortalLocation {
    const qParams = qToObject(raw.q);
    const pick = (explicit: string, key: string): string => {
        if (explicit) return explicit;
        const v = qParams[key];
        return Array.isArray(v) ? v[0] || '' : v || '';
    };
    const table = pick(raw.table, 'table');
    const sysId = pick(raw.sysId, 'sys_id') || raw.recordId;
    const view = pick(raw.view, 'view');
    const query = pick(raw.query, 'query');
    const params: Record<string, string | string[]> = { ...qParams };
    if (table) params.table = table;
    if (sysId) params.sys_id = sysId;
    if (view) params.view = view;
    if (query) params.query = query;
    const page = raw.pageId === homeRoute ? '' : raw.pageId;
    return {
        portalSlug: raw.portalSlug,
        page,
        isHome: page === '',
        recordId: raw.recordId,
        table,
        sysId,
        view,
        query,
        q: raw.q,
        qParams,
        params,
        panel: raw.panel,
        panelArgs: qToObject(raw.panelArgs),
        panelQ: raw.panelArgs,
        tab: raw.tab,
        tabs: raw.tabs,
        tabArgsQ: raw.tabArgs,
        mode: 'portal',
        raw: { ...raw },
    };
}

/** The live raw params (the URL), updated by navigate() and popstate. */
export const rawStore = createStore<RawParams>(emptyRaw());

/** Reads the current window URL into the raw store. */
export function syncFromWindow(): void {
    const next = parseSiteUrl(window.location.pathname, window.location.search);
    const cur = rawStore.get();
    if (JSON.stringify(cur) !== JSON.stringify(next)) rawStore.set(next);
}
