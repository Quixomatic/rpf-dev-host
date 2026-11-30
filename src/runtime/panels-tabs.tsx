import * as React from 'react';
import { createPortal } from 'react-dom';
import { boot, genStore, inAudience, panelsFor } from './host.ts';
import { rawStore } from './location.ts';
import { navigate, type NavigateOptions } from './navigate.tsx';
import { PanelContentContext, setPanelTitle, useSidePanel, useSidePanelContent } from './portal.tsx';
import { ComponentBoundary, PlacementList, pageStore, useComponentModule } from './render.tsx';
import { InstanceContext } from './server.ts';
import { loadComponent } from '#src/registry.ts';
import { createStore, useStore } from './store.ts';

/**
 * Side panel region, page tabs, formatters, cell renderers, component namespaces, embeds, in-view and live-update
 * hooks, from runtime-api/side-panels.md, page-tabs.md, utilities.md, live-updates.md and the embedded-widgets
 * guide. Pieces marked "later" in the plan (§3.2) are inert here with the documented shapes.
 */

/* Side panels live in side-panel-region.tsx. */
export { SidePanelRegion, PanelHeaderTitle, PanelHeaderMeta, PanelFooter } from './side-panel-region.tsx';

/* ---------------- Page tabs ---------------- */

export interface TabDescriptor {
    key: string;
    kind?: string;
    title?: string;
    icon?: string;
    params?: Record<string, string>;
    closable?: boolean;
    parent?: string;
    keepAlive?: boolean;
    badge?: number;
    dirty?: boolean;
    opened?: boolean;
    render?: (params: Record<string, string>, tab: any) => React.ReactNode;
    onClose?: () => unknown;
}

const globalKinds = new Map<string, any>();
/** Register a kind of opened tab for every page; returns an unregister function. */
export function registerTabKind(kind: string, def: any): () => void {
    globalKinds.set(kind, def);
    return () => {
        if (globalKinds.get(kind) === def) globalKinds.delete(kind);
    };
}

/** `<kind>:<id>`, or '' when malformed. */
export function makeTabKey(kind: string, id: string): string {
    return /^[A-Za-z0-9_.-]+$/.test(kind) && /^[A-Za-z0-9_.:-]+$/.test(id) ? `${kind}:${id}` : '';
}

/** DOM id of a tab or its panel. */
export function tabDomId(key: string, part: 'tab' | 'panel' = 'tab'): string {
    return `rp-${part}-${key.replace(/[^A-Za-z0-9_-]/g, '_')}`;
}

import { metaStore, setTabMeta } from './tabs-meta.ts';
const TabsContext = React.createContext<any>(null);
const TabContent = React.createContext<any>(null);
/**
 * Whether the site route carries the tab params, as the real host learns it (concepts/page-tabs.md "Before the site
 * route has the params"): known once a URL has held tab state, remembered per browser under the same key.
 */
const SUPPORT_KEY = 'x_312987_portal.tabs.params';
let tabsSupported: boolean | null = (() => {
    try {
        return localStorage.getItem(SUPPORT_KEY) === '1' ? true : null;
    } catch {
        return null;
    }
})();
/** Records that the URL held tab params (the dev host's route always can once written). */
function markTabsSupported(): void {
    if (tabsSupported) return;
    tabsSupported = true;
    try {
        localStorage.setItem(SUPPORT_KEY, '1');
    } catch {
        // Private mode: known for this page load only.
    }
}

/**
 * The page's tab set: static tabs + opened tabs from the URL params `tab` / `tabs` / `tabArgs`. Deeper opens push
 * history, sideways moves replace, closing the active tab pops (here: replace).
 */
export function useTabs(
    options: {
        static?: TabDescriptor[];
        kinds?: Record<string, any>;
        max?: number;
        overflow?: 'replace-oldest' | 'refuse';
        defaultKey?: string;
    } = {}
) {
    const raw = useStore(rawStore, (r) => r);
    const meta = useStore(metaStore, (m) => m);
    const kinds = options.kinds || {};
    const kindOf = (k: string) => kinds[k] || globalKinds.get(k) || null;
    const statics = (options.static || []).map((t) => ({ ...t, ...(meta[t.key] || {}) }));
    const opened: TabDescriptor[] = [];
    const invalid: string[] = [];
    for (const part of raw.tabs ? raw.tabs.split(',') : []) {
        const [key, parent] = part.split('~');
        const i = key.indexOf(':');
        const kind = i > 0 ? kindOf(key.slice(0, i)) : null;
        const params = kind && kind.paramsOf ? kind.paramsOf(key.slice(i + 1)) : kind ? { id: key.slice(i + 1) } : null;
        if (!kind || !params) {
            invalid.push(key);
            continue;
        }
        opened.push({
            key,
            kind: key.slice(0, i),
            params,
            parent,
            opened: true,
            closable: kind.closable !== false,
            keepAlive: !!kind.keepAlive,
            icon: kind.icon,
            title: (kind.title && kind.title(params)) || key,
            ...(meta[key] || {}),
            render: (p: Record<string, string>, tab: any) => kind.render(p, tab),
        });
    }
    const list = statics.concat(opened);
    const defaultKey = options.defaultKey || (statics[0] && statics[0].key) || '';
    const active = list.some((t) => t.key === raw.tab) ? raw.tab : defaultKey;
    // The default tab is never written: an absent tab param means the page's default (concepts/page-tabs.md).
    if (raw.tab || raw.tabs) markTabsSupported();
    // Until support is known, a write that only changes the tabs replaces (no dead Back step on a route without the
    // params), as the real host does; afterwards the history rules apply.
    const write = async (tab: string, tabs: string[], replace: boolean, args?: Record<string, string> | string) => {
        const unknown = tabsSupported !== true;
        const ok = await navigate(
            { tab: tab && tab !== defaultKey ? tab : null, tabs, tabArgs: args ?? null } as NavigateOptions,
            { replace: replace || unknown }
        );
        if (ok && (tabs.length || (tab && tab !== defaultKey))) markTabsSupported();
        return ok;
    };
    const openedKeys = () => (raw.tabs ? raw.tabs.split(',').filter(Boolean) : []);
    const api: any = {
        list,
        active,
        activeTab: list.find((t) => t.key === active) || null,
        defaultKey,
        args: Object.fromEntries(new URLSearchParams(raw.tabArgs)),
        // Known once the URL has held tab state (here it always can, after the first write), as on the real host.
        supported: raw.tab || raw.tabs || tabsSupported ? true : null,
        invalid,
        async open(desc: any, o: any = {}) {
            const key =
                typeof desc === 'string'
                    ? desc
                    : desc.key ||
                      (desc.kind && kindOf(desc.kind)
                          ? makeTabKey(desc.kind, kindOf(desc.kind).keyOf(desc.params || {}))
                          : '');
            if (!key) return false;
            const open = openedKeys();
            // Already open: activate it.
            if (open.some((k) => k.split('~')[0] === key)) return api.activate(key, o);
            const parent = o.parent !== undefined ? o.parent : active;
            const keys = open.slice();
            const max = options.max || 8;
            if (keys.length >= max) {
                if (options.overflow === 'refuse') return false;
                // replace-oldest: the oldest opened tab that's clean and not the active one goes.
                const meta = metaStore.get();
                const victim = keys.findIndex((k) => {
                    const kk = k.split('~')[0];
                    return kk !== active && !(meta[kk] && meta[kk].dirty);
                });
                if (victim < 0) return false;
                keys.splice(victim, 1);
            }
            keys.push(parent ? `${key}~${parent}` : key);
            return write(o.activate === false ? active : key, keys, o.history ? o.history !== 'push' : false, o.args);
        },
        // Deeper (a descendant of the active tab) pushes; sideways or up replaces.
        activate: (key: string, o: any = {}) => {
            const open = openedKeys();
            let deeper = false;
            let cur = open.find((k) => k.split('~')[0] === key);
            while (cur) {
                const par = cur.split('~')[1];
                if (!par) break;
                if (par === active) {
                    deeper = true;
                    break;
                }
                cur = open.find((k) => k.split('~')[0] === par);
            }
            const replace = o.history ? o.history !== 'push' : !deeper;
            return write(key, open, replace, o.args);
        },
        async close(key: string, o: any = {}) {
            const open = openedKeys();
            // The tab and every descendant (the drill-down chain below it) close together.
            const gone = new Set([key]);
            let grew = true;
            while (grew) {
                grew = false;
                for (const k of open) {
                    const [kk, par] = k.split('~');
                    if (par && gone.has(par) && !gone.has(kk)) {
                        gone.add(kk);
                        grew = true;
                    }
                }
            }
            const keys = open.filter((k) => !gone.has(k.split('~')[0]));
            const st = statics.find((t) => t.key === key);
            if (st && st.onClose) st.onClose();
            // The nearest surviving ancestor becomes active.
            let next = active;
            if (gone.has(active)) {
                const entry = open.find((k) => k.split('~')[0] === key);
                let par = entry ? entry.split('~')[1] : '';
                while (par && gone.has(par)) {
                    const e = open.find((k) => k.split('~')[0] === par);
                    par = e ? e.split('~')[1] : '';
                }
                next = par || defaultKey;
            }
            return write(next, keys, o.history ? o.history !== 'push' : true);
        },
        replace: async (oldKey: string, desc: any) => {
            await api.close(oldKey);
            return api.open(desc);
        },
        reset: (o: any = {}) => write(o.activate || defaultKey, (o.keep || []) as string[], true),
        move: async (key: string, index: number) => {
            const keys = openedKeys();
            const from = keys.findIndex((k) => k.split('~')[0] === key);
            if (from < 0) return false;
            const [item] = keys.splice(from, 1);
            keys.splice(Math.max(0, Math.min(keys.length, index)), 0, item);
            return write(active, keys, true);
        },
        setArgs: (args: Record<string, string> | string) => write(active, openedKeys(), true, args),
        setMeta: (key: string, patch: Partial<TabDescriptor>) => setTabMeta(key, patch),
        kindOf,
        keyFor: (desc: any) => (typeof desc === 'string' ? desc : desc.key || ''),
    };
    return api;
}

/** Provides a useTabs() result to a strip, the outlet and the tabs' content. */
export function TabsProvider({ value, children }: { value: any; children?: React.ReactNode }) {
    return <TabsContext.Provider value={value}>{children}</TabsContext.Provider>;
}

/** The provided tabs, or null. */
export function useTabsContext() {
    return React.useContext(TabsContext);
}

/** Inside a tab's content; { inTab: false } elsewhere. */
export function useTab() {
    return React.useContext(TabContent) || { inTab: false };
}

/** The active tab (and kept-alive ones, hidden). */
export function TabOutlet({ className, style }: { className?: string; style?: Record<string, unknown> }) {
    const tabs = React.useContext(TabsContext);
    // Kept-alive tabs stay mounted (hidden and inert) once shown.
    const [kept, setKept] = React.useState<string[]>([]);
    const activeKey = tabs && tabs.activeTab ? tabs.activeTab.key : '';
    React.useEffect(() => {
        if (tabs && tabs.activeTab && tabs.activeTab.keepAlive && !kept.includes(activeKey))
            setKept(kept.concat([activeKey]));
    }, [activeKey]);
    if (!tabs || !tabs.activeTab) return null;
    const alive = (tabs.list as TabDescriptor[]).filter(
        (t) => t.keepAlive && kept.includes(t.key) && t.key !== activeKey
    );
    const shown = [tabs.activeTab as TabDescriptor].concat(alive);
    return (
        <>
            {shown.map((t) => {
                const isActive = t.key === activeKey;
                return (
                    <div
                        key={t.key}
                        id={tabDomId(t.key, 'panel')}
                        role="tabpanel"
                        className={className}
                        hidden={!isActive || undefined}
                        inert={!isActive || undefined}
                        style={{
                            ...(style as React.CSSProperties),
                            ...(isActive ? {} : { visibility: 'hidden', display: 'none' }),
                        }}
                    >
                        <TabBody tab={t} tabs={tabs} />
                    </div>
                );
            })}
        </>
    );
}

/**
 * One tab's content as its own component (keyed by the tab), so a static tab's render function may use hooks, and
 * the content API keeps stable callbacks across renders (its methods read the latest tabs through a ref).
 */
function TabBody({ tab, tabs }: { tab: TabDescriptor; tabs: any }) {
    const ref = React.useRef(tabs);
    ref.current = tabs;
    const key = tab.key;
    const actions = React.useMemo(
        () => ({
            setTitle: (title: string) => setTabMeta(key, { title }),
            setDirty: (dirty: boolean) => setTabMeta(key, { dirty }),
            setBadge: (badge?: number) => setTabMeta(key, { badge }),
            setIcon: (icon: string) => setTabMeta(key, { icon }),
            close: (o?: any) => ref.current.close(key, o),
            activate: (o?: any) => ref.current.activate(key, o),
            openChild: (desc: any, o: any) => ref.current.open(desc, { ...(o || {}), parent: key }),
            setArgs: (args: any, o?: any) => ref.current.setArgs(args, o),
        }),
        [key]
    );
    const params = tab.params || {};
    const api = React.useMemo(
        () => ({ inTab: true, key, kind: tab.kind, params, active: true, args: tabs.args, ...actions }),
        [key, tab.kind, JSON.stringify(params), JSON.stringify(tabs.args), actions]
    );
    return <TabContent.Provider value={api}>{tab.render ? tab.render(params, api) : null}</TabContent.Provider>;
}

/* ---------------- Formatters, cell renderers, namespaces ---------------- */

/** True in Studio; the dev host is never Studio. */
export function useDesignMode(): boolean {
    return false;
}

/**
 * Renders a formatter component. componentId is the component's uniqueId in rpf dev (the dev host has no
 * formatter rows yet: a later phase maps formatter records from portal.mjs).
 */
export function FormatterSlot({
    componentId,
    props,
    fallback,
}: {
    componentId: string;
    props?: Record<string, unknown>;
    fallback?: React.ReactNode;
}) {
    const b = boot();
    // The record form passes the component's sys_id; the dev host knows components by uniqueId (and their ids).
    const meta = Object.values(b.components).find((c) => c.id === componentId || c.uniqueId === componentId);
    const uid = meta ? meta.uniqueId : null;
    const mod = useComponentModule(uid);
    const page = useStore(pageStore, (s) => s.path);
    const info = React.useMemo(
        () =>
            meta
                ? {
                      instanceId: `formatter:${meta.id || meta.uniqueId}`,
                      uniqueId: meta.uniqueId,
                      name: meta.name,
                      serverMode: meta.serverMode,
                      options: meta.defaults || {},
                      page,
                  }
                : null,
        [meta, page]
    );
    if (!meta || !info) return <>{fallback || null}</>;
    if (mod.status !== 'ready' || !mod.ns || typeof mod.ns.default !== 'function')
        return <>{mod.status === 'error' ? fallback || null : null}</>;
    const Comp = mod.ns.default as React.ComponentType<any>;
    return (
        <InstanceContext.Provider value={info}>
            <ComponentBoundary label={meta.uniqueId}>
                <Comp instanceId={info.instanceId} options={info.options} {...(props || {})} />
            </ComponentBoundary>
        </InstanceContext.Provider>
    );
}

const CellCtx = React.createContext<{ value: any; set: boolean }>({ value: undefined, set: false });

/** The portal's list cell renderer rows for this user (kits keyed by uniqueId in rpf dev). */
export function useCellRendererConfig() {
    const over = React.useContext(CellCtx);
    const route = useStore(pageStore, (s) => (s.resolved ? s.resolved.page.route : ''));
    return React.useMemo(() => {
        if (over.set) return over.value;
        const b = boot();
        const rows = b.cellRenderers
            .filter((r) => inAudience(r.roles) && (!r.pages.length || r.pages.includes(route)))
            .map((r) => ({ ...r, roles: [] }));
        if (!rows.length) return null;
        const kits: Record<string, any> = {};
        const chains: Record<string, string[]> = {};
        for (const r of rows) {
            const c = b.components[r.kit];
            kits[r.kit] = {
                id: r.kit,
                uniqueId: r.kit,
                name: c ? c.name : r.kit,
                kind: c ? c.kind : 'primitive',
                serverMode: 'none',
                build: null,
            };
            if (r.table) chains[r.table] = [r.table];
        }
        return { kits, rows, chains };
    }, [over, route]);
}

/** Replaces the cell renderer rows for a subtree. */
export function CellRendererConfigProvider({ value, children }: { value: any; children?: React.ReactNode }) {
    return <CellCtx.Provider value={{ value, set: true }}>{children}</CellCtx.Provider>;
}

/** Loads component builds and returns their module namespaces keyed by ref id. */
export function useComponentNamespaces(refs: { id: string; uniqueId: string }[] | null | undefined) {
    const gen = useStore(genStore, (g) => g);
    const sig = (refs || []).map((r) => r.id + '=' + r.uniqueId).join('|');
    const [state, setState] = React.useState<{
        sig: string;
        status: 'empty' | 'loading' | 'ready';
        namespaces: Record<string, any>;
        error: Error | null;
    }>({
        sig: '',
        status: 'empty',
        namespaces: {},
        error: null,
    });
    React.useEffect(() => {
        if (!refs || !refs.length) return;
        let live = true;
        Promise.all(refs.map((r) => loadComponent(r.uniqueId, gen).then((ns) => [r.id, ns] as const))).then(
            (pairs) =>
                live &&
                setState({ sig: sig + gen, status: 'ready', namespaces: Object.fromEntries(pairs), error: null }),
            (error) => live && setState({ sig: sig + gen, status: 'ready', namespaces: {}, error })
        );
        return () => {
            live = false;
        };
    }, [sig, gen]);
    if (!refs || !refs.length) return { status: 'empty' as const, namespaces: {}, error: null };
    if (state.sig !== sig + gen) return { status: 'loading' as const, namespaces: {}, error: null };
    return { status: state.status, namespaces: state.namespaces, error: state.error };
}

/* Embeds live in embeds.tsx. */

/* ---------------- In view ---------------- */

/** [ref, inView]: inView turns true once the element nears the viewport and stays true. */
export function useInViewOnce(
    settings: { rootMargin?: string; disabled?: boolean } = {}
): [(el: Element | null) => void, boolean] {
    const [inView, setInView] = React.useState(!!settings.disabled);
    const obs = React.useRef<IntersectionObserver | null>(null);
    const ref = React.useCallback(
        (el: Element | null) => {
            if (obs.current) obs.current.disconnect();
            if (!el || inView) return;
            obs.current = new IntersectionObserver(
                (entries) => {
                    if (entries.some((e) => e.isIntersecting)) {
                        setInView(true);
                        if (obs.current) obs.current.disconnect();
                    }
                },
                { rootMargin: settings.rootMargin || '200px' }
            );
            obs.current.observe(el);
        },
        [inView, settings.rootMargin]
    );
    return [ref, inView];
}

/* Live updates live in amb.ts. */
export { useRecordWatch, useAmbChannel, useAmbStatus } from './amb.ts';
