import * as React from 'react';
import { boot, currentLocation, hasRole, host, inAudience, matchRoute, panelsFor } from './host.ts';
import { buildSiteUrl, rawStore, type PortalLocation } from './location.ts';
import { backIndex, goBack, historyStore, navigate, passGuards, syncEntry, type NavigateOptions } from './navigate.tsx';
import { pageStore } from './render.tsx';
import { hostInfo } from './in-shell.ts';
import { createStore, useStore } from './store.ts';
import type { DevMenuItem } from '@quixomatic/rpf-core/dev/protocol.ts';

/**
 * usePortal, usePortalLocation, useUser, useNavigation, the browser-tab title, entry titles and side panel state,
 * from runtime-api/portal-and-location.md, layout-and-navigation.md, utilities.md, document-title.md,
 * history-and-back.md and side-panels.md.
 */

/* ---------------- Location ---------------- */

/** The normalized location; re-renders on every change except panel-only changes. */
export function usePortalLocation(): PortalLocation {
    // Panel-only changes keep the previous object (docs: opening a panel doesn't re-render the page's widgets).
    const sig = useStore(rawStore, (r) => JSON.stringify({ ...r, panel: '', panelArgs: '' }));
    const ref = React.useRef<{ sig: string; loc: PortalLocation } | null>(null);
    if (!ref.current || ref.current.sig !== sig) ref.current = { sig, loc: currentLocation() };
    return ref.current.loc;
}

/* ---------------- Portal ---------------- */

/** The portal, pages, theme, release and the page on screen (page / path / location are tracked getters). */
export function usePortal() {
    const [, force] = React.useReducer((x: number) => x + 1, 0);
    const tracked = React.useRef(false);
    React.useEffect(() => {
        const un1 = pageStore.subscribe(() => tracked.current && force());
        const un2 = rawStore.subscribe(() => tracked.current && force());
        return () => {
            un1();
            un2();
        };
    }, []);
    const b = boot();
    return React.useMemo(() => {
        const ctx = {
            portal: {
                id: b.portal.id,
                slug: b.portal.slug,
                name: b.portal.name,
                homeRoute: b.portal.homeRoute,
                settings: b.portal.settings,
                navigation: null,
            },
            pages: b.pages
                .filter((p) => inAudience(p.roles))
                .map((p) => ({ id: p.id, route: p.route, title: p.title })),
            theme: b.theme
                ? {
                      id: '',
                      key: b.theme.key,
                      name: b.theme.name,
                      tokens: b.theme.tokens,
                      tokensDark: b.theme.tokensDark,
                      css: [],
                      cssText: b.theme.css,
                  }
                : null,
            release: null,
            navigate,
            runtime: { onloadV2: b.runtime.onloadV2 },
            // Where the host renders (runtime API 0.4.0): rpf dev is always full screen, nothing hidden.
            host: hostInfo(),
        } as any;
        Object.defineProperty(ctx, 'page', {
            enumerable: true,
            get() {
                tracked.current = true;
                const s = pageStore.get();
                if (!s.resolved) return null;
                const { page, variant, params } = s.resolved;
                return {
                    id: page.id,
                    route: page.route,
                    title: variant ? variant.title : page.title,
                    params,
                    // The effective width (content-width.md): the page's / variant's own, else the portal default, else 7xl.
                    contentWidth: effectiveWidth(variant ? variant.contentWidth : page.contentWidth),
                    variant: variant ? { id: variant.id, key: variant.key, name: variant.name } : null,
                };
            },
        });
        Object.defineProperty(ctx, 'path', {
            enumerable: true,
            get() {
                tracked.current = true;
                return currentLocation().page;
            },
        });
        Object.defineProperty(ctx, 'location', {
            enumerable: true,
            get() {
                tracked.current = true;
                return currentLocation();
            },
        });
        return ctx;
    }, [b]);
}

/* ---------------- User ---------------- */

/** The signed-in user, with hasRole / hasAnyRole (admin passes, like gs.hasRole). */
export function useUser() {
    const u = boot().user;
    return React.useMemo(
        () => ({
            ...u,
            signedIn: !!u.sysId,
            hasRole: (name: string) => hasRole(name),
            hasAnyRole: (names: string[]) => (names || []).some((n) => hasRole(n)),
        }),
        [u]
    );
}

/* ---------------- Navigation menus ---------------- */

export interface NavItem {
    id: string;
    type: DevMenuItem['type'];
    label: string;
    icon?: string;
    badge?: string;
    tooltip?: string;
    tint?: string;
    to?: string;
    href?: string;
    target?: '_self' | '_blank';
    match?: 'exact' | 'prefix';
    portalSlug?: string;
    recordId?: string;
    q?: Record<string, string>;
    table?: string;
    sysId?: string;
    view?: string;
    query?: string;
    panel?: string;
    panelArgs?: Record<string, string>;
    active: boolean;
    open?: boolean;
    children: NavItem[];
    link?: Record<string, unknown>;
    attrs: { 'data-rp-nav-item': string };
}

/** Resolves one menu item for this user (roles, page access, panel scope), or null. */
function resolveItem(it: DevMenuItem, route: string): NavItem | null {
    if (!inAudience(it.roles)) return null;
    const b = boot();
    const base: NavItem = {
        id: it.id,
        type: it.type,
        label: it.label,
        icon: it.icon,
        badge: it.badge,
        tooltip: it.tooltip,
        active: false,
        children: [],
        attrs: { 'data-rp-nav-item': it.id },
    };
    if (it.type === 'page' || it.type === 'route') {
        const to = it.type === 'page' ? String(it.page || '') : String(it.route || '');
        if (it.type === 'page') {
            const page = b.pages.find((p) => p.route === to);
            if (!page || !inAudience(page.roles)) return null;
        }
        base.to = to === b.portal.homeRoute ? '' : to;
        base.q = it.query;
        base.portalSlug = it.portal;
        if (it.record) {
            base.table = it.record.table;
            base.sysId = it.record.sys_id;
            base.view = it.record.view;
            base.query = it.record.query;
        }
        base.match = it.match;
        base.target = it.target;
        base.link = {
            to: base.to,
            q: base.q,
            portalSlug: base.portalSlug,
            table: base.table,
            sysId: base.sysId,
            view: base.view,
            query: base.query,
            ...base.attrs,
        };
        return base;
    }
    if (it.type === 'url') {
        base.href = it.url;
        base.target = it.target || '_blank';
        return base;
    }
    if (it.type === 'panel') {
        if (!panelsFor(route).some((p) => p.key === it.panel)) return null;
        base.panel = it.panel;
        base.link = { panel: it.panel, ...base.attrs };
        return base;
    }
    if (it.type === 'separator') return base;
    base.open = !it.collapsed;
    base.children = it.children.map((c) => resolveItem(c, route)).filter(Boolean) as NavItem[];
    if (!base.children.some((c) => c.type !== 'separator')) return null;
    return base;
}

/** Marks the active leaf (longest matching path, record params must match) and its ancestors. */
function markActive(items: NavItem[], loc: PortalLocation): NavItem[] {
    const path = loc.page;
    let best: { item: NavItem; score: number; chain: NavItem[] } | null = null;
    const walk = (list: NavItem[], chain: NavItem[]) => {
        for (const it of list) {
            if (it.type === 'group') walk(it.children, chain.concat([it]));
            if (it.type === 'panel') {
                if (loc.panel === it.panel) best = { item: it, score: 1e6, chain };
                continue;
            }
            if (it.type !== 'page' && it.type !== 'route') continue;
            if (it.portalSlug && it.portalSlug !== loc.portalSlug) continue;
            const to = it.to || '';
            const exact = path === to;
            const prefix = to !== '' && path.startsWith(to + '/');
            if (!exact && !(prefix && it.match !== 'exact')) continue;
            const rec = [
                it.table && it.table !== loc.table,
                it.sysId && it.sysId !== loc.sysId,
                it.view && it.view !== loc.view,
                it.query && it.query !== loc.query,
            ];
            if (rec.some(Boolean)) continue;
            const recScore = [it.table, it.sysId, it.view, it.query].filter(Boolean).length;
            const qScore = Object.entries(it.q || {}).filter(([k, v]) => loc.qParams[k] === v).length;
            const score = (exact ? 1000 : to.length) * 100 + recScore * 10 + qScore;
            if (!best || score > best.score) best = { item: it, score, chain };
        }
    };
    walk(items, []);
    const b = best as { item: NavItem; chain: NavItem[] } | null;
    if (b) {
        b.item.active = true;
        if (b.item.type === 'panel') b.item.link = { panel: null, ...b.item.attrs };
        for (const g of b.chain) {
            g.active = true;
            g.open = true;
        }
    }
    return items;
}

/** A portal menu (default 'primary'), resolved for this user, with the active item. */
export function useNavigation(key = 'primary') {
    const loc = usePortalLocation();
    const panel = useStore(rawStore, (r) => r.panel);
    const page = useStore(pageStore, (s) => (s.resolved ? s.resolved.page.route : ''));
    return React.useMemo(() => {
        const b = boot();
        const menu = b.menus[key];
        let items: NavItem[] = [];
        let source: 'menu' | 'pages' | 'none' = 'none';
        if (menu) {
            items = menu.items.map((i) => resolveItem(i, page)).filter(Boolean) as NavItem[];
            source = 'menu';
        } else if (key === 'primary') {
            items = b.pages
                .filter((p) => inAudience(p.roles) && !p.route.includes(':') && !p.route.includes('*'))
                .map((p) => ({
                    id: 'page:' + p.route,
                    type: 'page' as const,
                    label: p.title,
                    to: p.route === b.portal.homeRoute ? '' : p.route,
                    active: false,
                    children: [],
                    attrs: { 'data-rp-nav-item': 'page:' + p.route },
                    link: { to: p.route === b.portal.homeRoute ? '' : p.route },
                }));
            source = 'pages';
        }
        // Tints chart-1…5 when not set: by position among the menu's entries in reading order (groups and
        // separators don't count), so neighbors differ across group boundaries too.
        let n = 0;
        const tint = (list: NavItem[]) =>
            list.forEach((it) => {
                if (it.type !== 'group' && it.type !== 'separator') {
                    if (!it.tint) it.tint = `chart-${(n % 5) + 1}`;
                    n++;
                }
                tint(it.children);
            });
        tint(items);
        markActive(items, { ...loc, panel });
        const activePath: NavItem[] = [];
        const find = (list: NavItem[], chain: NavItem[]): boolean => {
            for (const it of list) {
                if (it.active && it.type !== 'group') {
                    activePath.push(...chain, it);
                    return true;
                }
                if (it.children.length && find(it.children, chain.concat([it]))) return true;
            }
            return false;
        };
        find(items, []);
        return {
            items,
            activePath,
            active: activePath.length ? activePath[activePath.length - 1] : null,
            menu: menu ? { key: menu.key, name: menu.name } : null,
            path: loc.page,
            source,
        };
    }, [key, loc, panel, page]);
}

/* ---------------- Titles ---------------- */

interface TitleClaim {
    id: number;
    title?: string | null;
    detail?: string | null;
    prefix?: string | null;
}
const claimsStore = createStore<TitleClaim[]>([]);
let claimSeq = 0;

/** The title parts for the page on screen. */
function computeTitle() {
    const b = boot();
    const settings = (b.portal.settings || {}) as any;
    const tset = settings.title || {};
    const portalName = String(tset.name || b.portal.name);
    const suffix = tset.suffix === false ? '' : 'ServiceNow';
    const s = pageStore.get();
    const loc = currentLocation();
    const h = historyStore.get();
    const entry = h.entries[h.cursor];
    let title = '';
    let source: string = 'none';
    if (!s.resolved && s.path !== '' && b.pages.length) {
        title = 'Page not found';
        source = 'page';
    } else if (loc.isHome) source = 'home';
    else if (entry && entry.title) {
        title = entry.title;
        source = 'entry';
    } else if (typeof loc.qParams.title === 'string' && loc.qParams.title) {
        title = loc.qParams.title;
        source = 'q';
    } else if (s.resolved) {
        title = s.resolved.variant ? s.resolved.variant.title : s.resolved.page.title;
        source = 'page';
    }
    let detail = '';
    let prefix = '';
    for (const c of claimsStore.get()) {
        if (c.title !== undefined && c.title !== null) {
            title = c.title;
            detail = '';
            source = 'widget';
        }
        if (c.detail !== undefined && c.detail !== null) detail = c.detail;
        if (c.prefix !== undefined && c.prefix !== null) prefix = c.prefix;
    }
    const head = title && detail ? `${title} · ${detail}` : title || detail;
    const text = prefix + [head, portalName, suffix].filter(Boolean).join(' | ');
    return { title, detail, prefix, portal: portalName, suffix, source, text, writing: b.runtime.documentTitle };
}

/** Recomputes and writes document.title when it changed. */
export function writeTitle(): void {
    if (!boot().runtime.documentTitle) return;
    const t = computeTitle().text;
    if (document.title !== t) document.title = t;
}
claimsStore.subscribe(writeTitle);
historyStore.subscribe(writeTitle);
pageStore.subscribe(writeTitle);

/** Sets this component's part of the browser-tab title while mounted. */
export function useDocumentTitle(
    opts: { title?: string | null; detail?: string | null; prefix?: string | null } = {}
): void {
    const id = React.useRef(0);
    if (!id.current) id.current = ++claimSeq;
    React.useEffect(() => {
        const me: TitleClaim = { id: id.current, title: opts.title, detail: opts.detail, prefix: opts.prefix };
        const prev = claimsStore.get().find((c) => c.id === me.id);
        if (prev && prev.title === me.title && prev.detail === me.detail && prev.prefix === me.prefix) return;
        claimsStore.set((list) => list.filter((c) => c.id !== me.id).concat([me]));
    }, [opts.title, opts.detail, opts.prefix]);
    React.useEffect(() => () => claimsStore.set((list) => list.filter((c) => c.id !== id.current)), []);
}

/** The current title parts (re-renders when they change). */
export function useTitleParts() {
    const sig = useStore(claimsStore, (c) => c);
    useStore(pageStore, (s) => s);
    useStore(historyStore, (h) => h);
    return React.useMemo(() => computeTitle(), [sig, pageStore.get(), historyStore.get()]);
}

/** Labels the current history entry (Back labels and the default tab title). '' / null clears it. */
export function useEntryTitle(title: string | null | undefined): void {
    React.useEffect(() => {
        historyStore.set((h) => {
            const e = h.entries[h.cursor];
            if (!e || e.title === (title || '')) return h;
            const entries = h.entries.slice();
            entries[h.cursor] = { ...e, title: title || '' };
            return { ...h, entries };
        });
    }, [title]);
}

/** Like useState, but the value belongs to the current history entry (Back / Forward restores it). */
export function useHistoryState<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
    const value = useStore(historyStore, (h) => {
        const e = h.entries[h.cursor];
        return e && key in e.state ? (e.state[key] as T) : initial;
    });
    const set = React.useCallback(
        (v: T | ((p: T) => T)) =>
            historyStore.set((h) => {
                const e = h.entries[h.cursor];
                if (!e) return h;
                const prev = key in e.state ? (e.state[key] as T) : initial;
                const next = typeof v === 'function' ? (v as (p: T) => T)(prev) : v;
                const entries = h.entries.slice();
                entries[h.cursor] = { ...e, state: { ...e.state, [key]: next } };
                return { ...h, entries };
            }),
        [key]
    );
    return [value, set];
}

/** A content width setting resolved: own value unless inherit / empty, else the portal default, else 7xl. */
function effectiveWidth(own: string | null | undefined): string {
    const w = String(own || 'inherit');
    if (w !== 'inherit') return w;
    const portal = String(((boot().portal.settings || {}) as any).contentWidth || '');
    return portal && portal !== 'inherit' ? portal : '7xl';
}

/** An entry's label: its own title, else the title of the page it shows (as useNavHistory labels it). */
function entryLabel(e: { title: string; page: string }): string {
    if (e.title) return e.title;
    const b = boot();
    const path = e.page === '' ? b.portal.homeRoute : e.page;
    let best: { title: string; score: number } | null = null;
    for (const p of b.pages) {
        const m = matchRoute(p.route, path);
        if (m && (!best || m.score > best.score)) best = { title: p.title, score: m.score };
    }
    return best ? best.title : '';
}

/** The Back target for this tab: the previous entry, else home (none on the home page itself). */
export function useBackTarget(opts: { parent?: unknown; fallbackHome?: boolean } = {}) {
    const h = useStore(historyStore, (x) => x);
    const i = backIndex();
    const prev = i >= 0 ? h.entries[i] : null;
    if (prev) {
        const label = entryLabel(prev);
        return {
            available: true,
            label: label ? `Back to ${label}` : 'Back',
            title: label,
            source: 'history',
            go: () => goBack(opts),
        };
    }
    // On the home page there's nowhere to go back to (the real host reports source 'none').
    if (opts.fallbackHome === false || currentLocation().isHome)
        return { available: false, label: '', title: '', source: 'none', go: async () => false };
    return { available: true, label: 'Back to Home', title: 'Home', source: 'home', go: () => navigate('') };
}

/** After a delete: flag every entry of the record so Back skips it (flag kept; skipping is later). */
export function markEntries(match: { table: string; sysId: string }, flags: { gone?: boolean }): void {
    historyStore.set((h) => ({
        ...h,
        entries: h.entries.map((e) =>
            e.table === match.table && e.sysId === match.sysId ? { ...e, flags: { ...e.flags, ...flags } } : e
        ),
    }));
}

/** Scroll restoration per entry: later phase (no-op). */
export function useScrollRestoration(target: React.RefObject<Element | null> | 'main', key = 'main'): void {
    const cursor = useStore(historyStore, (h) => h.cursor);
    React.useEffect(() => {
        const el = scrollerOf(target);
        if (!el) return;
        const entryKey = historyStore.get().entries[cursor]?.key;
        const saved = (historyStore.get().entries[cursor]?.scroll || {})[key];
        // Restore, retrying for up to 1.5 s while content loads; stop as soon as the user scrolls.
        let userScrolled = false;
        const onUser = () => {
            userScrolled = true;
        };
        el.addEventListener('wheel', onUser, { passive: true });
        el.addEventListener('touchstart', onUser, { passive: true });
        el.addEventListener('keydown', onUser);
        const t0 = Date.now();
        let timer = 0 as any;
        const tryRestore = () => {
            if (userScrolled || typeof saved !== 'number') return;
            el.scrollTop = saved;
            if (Math.abs(el.scrollTop - saved) > 1 && Date.now() - t0 < 1500) timer = setTimeout(tryRestore, 100);
        };
        tryRestore();
        // Remember the position for this entry as the user scrolls.
        let raf = 0;
        const onScroll = () => {
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(() =>
                historyStore.set((h) => {
                    const i = h.entries.findIndex((e) => e.key === entryKey);
                    if (i < 0) return h;
                    const e = h.entries[i];
                    if ((e.scroll || {})[key] === el.scrollTop) return h;
                    const entries = h.entries.slice();
                    entries[i] = { ...e, scroll: { ...(e.scroll || {}), [key]: el.scrollTop } };
                    return { ...h, entries };
                })
            );
        };
        el.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            clearTimeout(timer);
            cancelAnimationFrame(raf);
            el.removeEventListener('scroll', onScroll);
            el.removeEventListener('wheel', onUser);
            el.removeEventListener('touchstart', onUser);
            el.removeEventListener('keydown', onUser);
        };
    }, [cursor, target, key]);
}

/** The element to remember: a ref's element, or for 'main' the nearest scrolling ancestor of the main region. */
function scrollerOf(target: React.RefObject<Element | null> | 'main'): Element | null {
    if (target !== 'main') return target && target.current;
    const root = host.shadow;
    let el: Element | null = root ? root.querySelector('[data-rp-region="main"]') : null;
    while (el) {
        const cs = getComputedStyle(el);
        if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight) return el;
        el = el.parentElement;
    }
    return root ? root.querySelector('[data-rp-region="main"]')?.parentElement || null : null;
}

/* ---------------- Side panels ---------------- */

export interface PanelInfo {
    key: string;
    title: string;
    icon: string;
    body?: 'default' | 'full';
}

const panelTitleStore = createStore<Record<string, string>>({});

/** Panel title overrides from content (setTitle / PanelHeaderTitle). */
export function setPanelTitle(key: string, title: string | null): void {
    const cur = panelTitleStore.get();
    // No-op on an unchanged title, so content that sets it on every render can't loop.
    if (title === null ? !(key in cur) : cur[key] === title) return;
    panelTitleStore.set((m) => {
        const next = { ...m };
        if (title === null) delete next[key];
        else next[key] = title;
        return next;
    });
}
export { panelTitleStore };

/** Opens a panel on the current page (push when none is open, replace when one is). */
function openPanel(key: string, args?: Record<string, string> | string, opts?: { replace?: boolean }) {
    const cur = rawStore.get();
    const replace = opts && opts.replace !== undefined ? opts.replace : !!(cur.panel && cur.panel !== 'none');
    return navigate({ panel: key, panelArgs: args } as NavigateOptions, { replace });
}

/** Closes the open panel (Back when the entry below is the same page without it, else replace). */
/**
 * Closes the open panel (side-panels.md): goes back when the entry below is the same page without the panel (the
 * panel was opened by a push), else replaces (a default-opened or carried panel). False when nothing is open.
 */
async function closePanel(): Promise<boolean> {
    const cur = rawStore.get();
    if (!cur.panel || cur.panel === 'none') return false;
    const h = historyStore.get();
    const below = h.cursor > 0 ? h.entries[h.cursor - 1] : null;
    const without = buildSiteUrl({ ...cur, panel: '', panelArgs: '' });
    if (below && below.url.split('?')[0] === without && (await passGuards())) {
        history.back();
        return true;
    }
    return navigate({ panel: null } as NavigateOptions, { replace: true });
}

/** The portal shell's side panel. */
export function useSidePanel() {
    const raw = useStore(rawStore, (r) => r);
    const route = useStore(pageStore, (s) => (s.resolved ? s.resolved.page.route : ''));
    const titles = useStore(panelTitleStore, (m) => m);
    const isMobile = false;
    return React.useMemo(() => {
        const list = panelsFor(route);
        const open = list.find((p) => p.key === raw.panel) || null;
        const loc = currentLocation();
        const s = pageStore.get();
        const dp = s.resolved
            ? s.resolved.variant
                ? s.resolved.variant.defaultPanel
                : s.resolved.page.defaultPanel
            : null;
        return {
            open: !!open,
            key: open ? open.key : '',
            args: open ? loc.panelArgs : {},
            panel: open ? { key: open.key, title: open.title, icon: open.icon, body: open.body } : null,
            title: open ? titles[open.key] || open.title : '',
            record: loc.table && loc.sysId ? { table: loc.table, sysId: loc.sysId } : null,
            panels: list.map((p) => ({ key: p.key, title: p.title, icon: p.icon, body: p.body })),
            isMobile,
            available: true,
            savedWidth: null,
            defaultKey: dp && list.some((p) => p.key === dp.key) ? dp.key : '',
            isDefault: !!(open && dp && dp.key === open.key),
            openPanel,
            close: closePanel,
            toggle: (key: string, args?: Record<string, string> | string) =>
                raw.panel === key ? closePanel() : openPanel(key, args),
            setArgs: (args: Record<string, string> | string) =>
                navigate({ panel: raw.panel, panelArgs: args } as NavigateOptions, { replace: true }),
        };
    }, [raw, route, titles]);
}

/** The panel content context (set by SidePanelRegion around a panel's widgets). */
export const PanelContentContext = React.createContext<{ key: string; panel: PanelInfo } | null>(null);

/** Inside a side panel's widgets: the panel's key, args and controls. */
export function useSidePanelContent() {
    const ctx = React.useContext(PanelContentContext);
    const raw = useStore(rawStore, (r) => (ctx ? r.panelArgs : ''));
    if (!ctx) return { inPanel: false as const };
    return {
        inPanel: true as const,
        key: ctx.key,
        args: currentLocation().panelArgs,
        panel: ctx.panel,
        close: closePanel,
        setArgs: (args: Record<string, string> | string) =>
            navigate({ panel: ctx.key, panelArgs: args } as NavigateOptions, { replace: true }),
        setTitle: (title: string) => setPanelTitle(ctx.key, title),
        _raw: raw,
    };
}

/** Exposed for the shell: the history entry for the initial URL. */
export function initHistory(): void {
    syncEntry('replace');
}

export { hasRole };
