import * as React from 'react';
import { boot, currentLocation, matchRoute, panelsFor, resolvePage } from './host.ts';
import { buildSiteUrl, packQ, rawStore, syncFromWindow, type RawParams } from './location.ts';
import { createStore, useStore } from './store.ts';

/**
 * navigate(), <Link> and Back for the dev host, from the public docs (portal-and-location.md "Navigation",
 * history-and-back.md). The real host dispatches PORTAL_NAVIGATE and UI Builder writes the URL; here the dev host
 * plays UI Builder too, so it pushes / replaces history itself. Each entry carries `position` in history.state so
 * Back can go(-n) to a target entry.
 */

export interface NavigateOptions {
    portalSlug?: string;
    recordId?: string;
    q?: Record<string, string> | string | URLSearchParams;
    table?: string;
    sysId?: string;
    view?: string;
    query?: string;
    replace?: boolean;
    title?: string;
    skipGuard?: boolean;
    panel?: string | null | false;
    panelArgs?: Record<string, string> | string | URLSearchParams;
    tab?: string | null;
    tabs?: string | string[] | null;
    tabArgs?: Record<string, string> | string | null;
    to?: string;
    page?: string;
}

/* ---------------- History entries ---------------- */

export interface NavEntry {
    pos: number;
    key: string;
    url: string;
    page: string;
    title: string;
    at: number;
    state: Record<string, unknown>;
    scroll: Record<string, number>;
    flags: { gone?: boolean };
    table: string;
    sysId: string;
}

const STORAGE_KEY = 'rpf-dev-history';
/** The tab's entries (oldest first) and the cursor. Survives reloads through sessionStorage. */
export const historyStore = createStore<{ entries: NavEntry[]; cursor: number; epoch: string }>(loadHistory());

function loadHistory() {
    try {
        const v = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null');
        if (v && Array.isArray(v.entries)) return v;
    } catch {
        // A broken entry list just starts a new history.
    }
    return { entries: [] as NavEntry[], cursor: -1, epoch: Math.random().toString(36).slice(2) };
}

historyStore.subscribe(() => {
    try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(historyStore.get()));
    } catch {
        // Quota: the history is a convenience.
    }
});

/**
 * The entry for the current position (creates one on first load).
 * @param kind how the URL changed
 * @param title the entry's title, when known
 */
export function syncEntry(kind: 'push' | 'replace' | 'pop', title = ''): void {
    const pos = typeof history.state?.position === 'number' ? history.state.position : 0;
    if (history.state?.position === undefined) history.replaceState({ ...(history.state || {}), position: 0 }, '');
    const loc = currentLocation();
    historyStore.set((h) => {
        const entries = h.entries.slice(0, kind === 'push' ? pos : Math.max(h.entries.length, pos + 1));
        const prev = entries[pos];
        // A replace keeps the entry's title, state and scroll only for the same page and record (a panel or tab
        // change). A full load lands on position 0 with sessionStorage's entry 0 of another page: carrying its
        // title made the tab show a stale title ("HRC0000185" on services).
        const keep =
            !!prev &&
            (kind === 'pop' ||
                (kind === 'replace' && prev.page === loc.page && prev.table === loc.table && prev.sysId === loc.sysId));
        const entry: NavEntry = {
            pos,
            key: prev && kind === 'pop' ? prev.key : Math.random().toString(36).slice(2),
            url: location.pathname + location.search,
            page: loc.page,
            title: title || (keep ? prev.title : ''),
            at: Date.now(),
            state: keep ? prev.state : {},
            scroll: keep ? prev.scroll : {},
            flags: keep ? prev.flags : {},
            table: loc.table,
            sysId: loc.sysId,
        };
        entries[pos] = entry;
        return { entries, cursor: pos, epoch: h.epoch };
    });
}

/* ---------------- Guards ---------------- */

const guards = new Set<{ when: boolean; confirm: () => boolean | Promise<boolean> }>();

/** Asks every active guard; false when one refuses. */
export async function passGuards(): Promise<boolean> {
    for (const g of Array.from(guards)) {
        if (!g.when) continue;
        if (!(await g.confirm())) return false;
    }
    return true;
}

/**
 * While `when` is true, navigate(), <Link> and Back await `confirm()`. Like the portal host's guard
 * (portal-host nav-history.js), it adds no beforeunload listener: `when` says the guard is armed, not that the form
 * is dirty (record-form passes `guard !== false` and checks dirtiness inside `confirm`), so a listener here made the
 * browser ask "Leave site?" on every clean form, and held rpf's agent browser on that dialog.
 * @param when whether the guard is armed
 * @param confirm resolves true to leave
 */
export function useNavigationGuard(when: boolean, confirm: () => boolean | Promise<boolean>): void {
    const ref = React.useRef({ when, confirm });
    ref.current.when = when;
    ref.current.confirm = confirm;
    React.useEffect(() => {
        const g = {
            get when() {
                return ref.current.when;
            },
            confirm: () => ref.current.confirm(),
        };
        guards.add(g as any);
        return () => {
            guards.delete(g as any);
        };
    }, []);
}

/* ---------------- Building targets ---------------- */

/** Normalizes the two call shapes: navigate('x', opts) and navigate({ to: 'x', …opts }). */
function args(to: unknown, opts?: NavigateOptions): NavigateOptions & { to?: string } {
    if (to && typeof to === 'object') {
        const o = to as NavigateOptions;
        return { ...o, ...(opts || {}), to: o.to !== undefined ? o.to : o.page };
    }
    return { ...(opts || {}), to: to === undefined || to === null ? undefined : String(to) };
}

/** Panel args → packed. */
const packArgs = (a: unknown) => packQ(a);

/**
 * The raw URL params a navigation leads to. Without `to` only the panel / tab fields change (same page).
 * An open panel is carried when it applies to the target page (a global panel always, a scoped one when the page
 * is in its scope); another portal drops it. Tabs are carried to the same page and record, else dropped.
 */
export function targetOf(a: NavigateOptions & { to?: string }): RawParams {
    const cur = rawStore.get();
    const b = boot();
    if (a.to === undefined && !a.portalSlug) {
        const next: RawParams = { ...cur };
        if (a.panel !== undefined) {
            next.panel = a.panel === null ? '' : a.panel === false ? 'none' : a.panel;
            next.panelArgs = a.panel ? packArgs(a.panelArgs) : '';
        }
        if (a.tab !== undefined) next.tab = a.tab || '';
        if (a.tabs !== undefined) next.tabs = Array.isArray(a.tabs) ? a.tabs.join(',') : a.tabs || '';
        if (a.tabArgs !== undefined) next.tabArgs = packQ(a.tabArgs);
        return next;
    }
    const slug = a.portalSlug || cur.portalSlug || b.portal.slug;
    const page = String(a.to || '').replace(/^\/+|\/+$/g, '');
    const next: RawParams = {
        portalSlug: slug,
        pageId: page,
        recordId: a.recordId || '',
        table: a.table || '',
        sysId: a.sysId || '',
        view: a.view || '',
        query: a.query || '',
        q: packQ(a.q),
        panel: '',
        panelArgs: '',
        tab: '',
        tabs: '',
        tabArgs: '',
    };
    if (a.panel !== undefined) {
        next.panel = a.panel === null ? '' : a.panel === false ? 'none' : a.panel;
        next.panelArgs = a.panel ? packArgs(a.panelArgs) : '';
    } else if (cur.panel && cur.panel !== 'none' && slug === cur.portalSlug) {
        const resolved = resolvePage(page, currentLocation());
        const route = resolved ? resolved.page.route : '';
        if (panelsFor(route).some((p) => p.key === cur.panel)) {
            next.panel = cur.panel;
            next.panelArgs = cur.panelArgs;
        }
    }
    const samePlace = page === cur.pageId && next.table === cur.table && next.sysId === cur.sysId;
    next.tab = a.tab !== undefined ? a.tab || '' : samePlace ? cur.tab : '';
    next.tabs =
        a.tabs !== undefined ? (Array.isArray(a.tabs) ? a.tabs.join(',') : a.tabs || '') : samePlace ? cur.tabs : '';
    next.tabArgs = a.tabArgs !== undefined ? packQ(a.tabArgs) : samePlace ? cur.tabArgs : '';
    return next;
}

/** The href of a navigation (for <Link>). */
export function hrefOf(to: unknown, opts?: NavigateOptions): string {
    return buildSiteUrl(targetOf(args(to, opts)));
}

/**
 * navigate(to, opts?) / navigate({ to, …opts }). Resolves true once dispatched, false when a guard cancelled.
 */
export async function navigate(to: unknown, opts?: NavigateOptions): Promise<boolean> {
    const a = args(to, opts);
    if (!a.skipGuard && !(await passGuards())) return false;
    const next = targetOf(a);
    const url = buildSiteUrl(next);
    const pos = typeof history.state?.position === 'number' ? history.state.position : 0;
    if (a.replace) history.replaceState({ position: pos }, '', url);
    else history.pushState({ position: pos + 1 }, '', url);
    syncFromWindow();
    syncEntry(a.replace ? 'replace' : 'push', a.title || '');
    return true;
}

/** Back for the active portal: the previous entry, else home. Guards run first. */
/**
 * The history index Back goes to, or -1: the nearest earlier entry that isn't the same page and record as the
 * current one (so entries that only opened a side panel or a tab are skipped, docs: concepts/side-panels.md) and
 * isn't marked gone (markEntries after a delete).
 */
export function backIndex(): number {
    const h = historyStore.get();
    const cur = h.entries[h.cursor];
    for (let i = h.cursor - 1; i >= 0; i--) {
        const e = h.entries[i];
        if (!e || (e.flags && e.flags.gone)) continue;
        if (cur && e.page === cur.page && e.table === cur.table && e.sysId === cur.sysId) continue;
        return i;
    }
    return -1;
}

/** Back for the active portal: the Back target's entry (history.go), else home. Guards run first. */
export async function goBack(_opts?: { parent?: unknown; fallbackHome?: boolean }): Promise<boolean> {
    if (!(await passGuards())) return false;
    const i = backIndex();
    const cursor = historyStore.get().cursor;
    if (i >= 0 && cursor > i) {
        history.go(i - cursor);
        return true;
    }
    return navigate('', { skipGuard: true });
}

/** The imperative navigate function. */
export function useNavigate() {
    return navigate;
}

/**
 * The tab's navigation history in the public NavEntry shape (history-and-back.md): every entry oldest first with
 * its `label` (the entry's own title, else the title of the page it shows), the cursor and the epoch.
 */
export function useNavHistory() {
    const h = useStore(historyStore, (x) => x);
    return React.useMemo(() => {
        const b = boot();
        const entries = h.entries.map((e) => {
            const path = e.page === '' ? b.portal.homeRoute : e.page;
            let best: { title: string; score: number } | null = null;
            for (const p of b.pages) {
                const m = matchRoute(p.route, path);
                if (m && (!best || m.score > best.score)) best = { title: p.title, score: m.score };
            }
            return {
                pos: e.pos,
                key: e.key,
                identity: e.url,
                portalSlug: b.portal.slug,
                page: e.page,
                params: { table: e.table, sysId: e.sysId, recordId: '', view: '', query: '', q: '' },
                title: e.title,
                hintTitle: '',
                kind: (e.sysId ? 'record' : 'page') as 'page' | 'record',
                flags: e.flags,
                scroll: e.scroll,
                state: e.state,
                at: e.at,
                epoch: h.epoch,
                label: e.title || (best ? best.title : ''),
            };
        });
        return { entries, cursor: h.cursor, epoch: h.epoch };
    }, [h]);
}

/* ---------------- <Link> ---------------- */

export interface LinkProps extends NavigateOptions {
    render?: React.ReactElement;
    children?: React.ReactNode;
    className?: string;
    onClick?: (event: React.MouseEvent) => void;
    [attr: string]: unknown;
}

const NAV_KEYS = [
    'to',
    'page',
    'recordId',
    'q',
    'table',
    'sysId',
    'view',
    'query',
    'portalSlug',
    'replace',
    'title',
    'panel',
    'panelArgs',
    'tab',
    'tabs',
    'tabArgs',
    'skipGuard',
];

/**
 * An in-portal link: a real `href` in the site URL format and `data-portal-page`; a plain click navigates without a
 * reload; modifier / middle clicks and target=_blank are left to the browser.
 */
export const Link = React.forwardRef<HTMLAnchorElement, LinkProps>(function Link(props, ref) {
    const nav: Record<string, unknown> = {};
    const rest: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(props)) (NAV_KEYS.includes(k) ? nav : rest)[k] = v;
    const { render, children, onClick, ...attrs } = rest as any;
    // Re-render when the location changes so carried panel / tab params stay current in href.
    useStore(rawStore, (r) => r);
    const target = (nav.to !== undefined ? nav.to : nav.page) as string | undefined;
    const href = hrefOf(target === undefined ? { ...nav, to: undefined } : target, nav as NavigateOptions);
    const handle = (e: React.MouseEvent<HTMLAnchorElement>) => {
        if (onClick) onClick(e);
        if (e.defaultPrevented) return;
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if ((attrs as any).target === '_blank') return;
        e.preventDefault();
        void navigate(target === undefined ? { ...nav, to: undefined } : target, nav as NavigateOptions);
    };
    const own = { ...attrs, ref, href, onClick: handle, 'data-portal-page': target || '' };
    if (render && React.isValidElement(render)) {
        const rp: any = render.props || {};
        return React.cloneElement(render as React.ReactElement<any>, {
            ...own,
            className: [rp.className, (attrs as any).className].filter(Boolean).join(' ') || undefined,
            // A Base UI button rendered as the link keeps its look; nativeButton=false makes it an <a>-compatible root.
            nativeButton: false,
            render: <a />,
            children: children !== undefined ? children : rp.children,
        });
    }
    return <a {...(own as any)}>{children}</a>;
});
