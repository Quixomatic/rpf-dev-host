import * as React from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from '#/components/ui/sonner';
import type { DevProblem } from '../protocol.ts';
import { boot, bootStore, currentLocation, genStore, host, panelsFor, resolvePage } from '../runtime/host.ts';
import { buildSiteUrl, packQ, rawStore, syncFromWindow } from '../runtime/location.ts';
import { syncEntry } from '../runtime/navigate.tsx';
import { sidebarStore } from '../runtime/ui-state.ts';
import {
    LayoutContext,
    pageStore,
    useComponentModule,
    ComponentBoundary,
    type LayoutInfo,
} from '../runtime/render.tsx';
import { createStore, useStore } from '../runtime/store.ts';
import { useScrollRestoration } from '../runtime/portal.tsx';

/**
 * The dev host's page tree: providers, the router (location → page → layout), the layout component with its
 * regions, the toaster, and rpf's own overlay (problems, a "rpf dev" badge). The tree under the router re-keys on
 * the module generation, so a rebuild remounts components while the URL, query cache and UI state stay.
 */

export const problemsStore = createStore<DevProblem[]>([]);

/** Keeps pageStore in sync with the URL (the page on screen). */
function useRouter(): void {
    const raw = useStore(rawStore, (r) => r);
    const b = useStore(bootStore, (x) => x);
    React.useLayoutEffect(() => {
        if (!b) return;
        const loc = currentLocation();
        const resolved = resolvePage(loc.page, loc);
        const regions = resolved ? (resolved.variant ? resolved.variant.regions : resolved.page.regions) : {};
        pageStore.set({ resolved, path: loc.page, regions });
        if (resolved && openDefaultPanel(resolved)) return;
    }, [raw, b]);
}

/** The page last arrived on (module state: a remount after a rebuild isn't an arrival). */
let arrivedOn = '';

/**
 * Default side panel on ARRIVAL (concepts/side-panels.md "Default panel"): arriving = a different page than the
 * one on screen (links, menus, cold loads, Back / Forward). Without a panel in the URL that applies here (and not
 * `…/panel/none`), the page's (or variant's own) default opens by REPLACING the entry with `/panel/<key>`, so Back
 * still goes where it did. Desktop and tablet only unless the default opts in to phones.
 * @returns true when it replaced the URL (the router runs again for the new URL)
 */
function openDefaultPanel(r: NonNullable<ReturnType<typeof resolvePage>>): boolean {
    const id = r.page.id;
    if (id === arrivedOn) return false;
    arrivedOn = id;
    const raw = rawStore.get();
    if (raw.panel === 'none') return false;
    const applicable = panelsFor(r.page.route);
    if (raw.panel && applicable.some((p) => p.key === raw.panel)) return false;
    // A variant's empty default means none, even when the base page has one.
    const dp = r.variant ? r.variant.defaultPanel : r.page.defaultPanel;
    if (!dp || !dp.key || !applicable.some((p) => p.key === dp.key)) return false;
    if (sidebarStore.get().isMobile && !dp.mobile) return false;
    const next = { ...raw, panel: dp.key, panelArgs: packQ(dp.args) };
    history.replaceState({ ...(history.state || {}), position: history.state?.position ?? 0 }, '', buildSiteUrl(next));
    syncFromWindow();
    syncEntry('replace');
    return true;
}

/** The layout for the page on screen, its merged options and regions. */
function useLayoutInfo(): { uid: string | null; info: LayoutInfo } {
    const page = useStore(pageStore, (s) => s);
    const b = boot();
    const r = page.resolved;
    const own = r ? (r.variant && r.variant.layout) || r.page.layout : null;
    const uid = own || b.layout;
    const meta = uid ? b.components[uid] : undefined;
    const regions = (meta && meta.regions) || [];
    // Layout defaults → portal settings.layoutOptions (default layout only) → the page's / variant's own.
    const options = {
        ...((meta && meta.defaults) || {}),
        ...(own ? {} : b.layoutOptions),
        ...((r && r.page.layoutOptions) || {}),
        ...((r && r.variant && r.variant.layoutOptions) || {}),
    };
    const main = regions.find((x) => x.name === 'main')
        ? 'main'
        : regions.find((x) => !x.acceptsContributions)?.name || 'main';
    return {
        uid,
        info: {
            layout: meta
                ? { uniqueId: meta.uniqueId, name: meta.name, kind: meta.kind, regions, defaults: meta.defaults }
                : null,
            options,
            mainRegion: main,
            regions,
        },
    };
}

/** Content width values (concepts/content-width.md). */
const WIDTHS: Record<string, string> = {
    full: 'none',
    '7xl': '80rem',
    '6xl': '72rem',
    '5xl': '64rem',
    '4xl': '56rem',
    '3xl': '48rem',
};

/** The page's (or variant's) own width, else the portal default, else 7xl. */
function contentMax(): string {
    const r = pageStore.get().resolved;
    const own = r ? (r.variant ? r.variant.contentWidth : r.page.contentWidth) : 'inherit';
    const portal = String((boot().portal.settings as any).contentWidth || '');
    return WIDTHS[own] || WIDTHS[portal] || WIDTHS['7xl'];
}

/** Renders the layout component (or the bare main region when the portal has no layout). */
function PortalTree() {
    useRouter();
    // The host restores the main region's scroll per history entry (history-and-back.md).
    useScrollRestoration('main');
    const { uid, info } = useLayoutInfo();
    const mod = useComponentModule(uid);
    // Not found (or no access) still renders the layout; the main region is then empty.
    if (!uid) return <div className="p-6 text-sm text-muted-foreground">This portal has no layout.</div>;
    if (mod.status === 'loading') return <div data-rp-loading="layout" />;
    if (mod.status === 'error')
        return (
            <div role="alert" className="p-6 text-destructive">
                Layout {uid}: {String(mod.error && mod.error.message)}
            </div>
        );
    const Layout = (mod.ns && mod.ns.default) as React.ComponentType<any>;
    return (
        <LayoutContext.Provider value={info}>
            {/* The effective content width as --rp-content-max on a box-less wrapper (content-width.md), so a
                page change never remounts the layout. */}
            <div style={{ display: 'contents', ['--rp-content-max' as string]: contentMax() }}>
                <ComponentBoundary label={uid}>
                    <Layout regions={info.regions} options={info.options} />
                </ComponentBoundary>
            </div>
        </LayoutContext.Provider>
    );
}

/** rpf's own overlay: compile errors and missing components, plus a small badge. Lives outside the portal tree. */
function DevOverlay() {
    const problems = useStore(problemsStore, (p) => p);
    const [open, setOpen] = React.useState(true);
    const errors = problems.filter((p) => p.level === 'error');
    return (
        <div
            data-rpf-overlay
            style={{
                position: 'fixed',
                left: 12,
                bottom: 12,
                zIndex: 2147483000,
                font: '12px ui-sans-serif, system-ui',
                maxWidth: 560,
            }}
        >
            {errors.length && open ? (
                <div
                    role="alert"
                    style={{
                        background: '#1f1f23',
                        color: '#fafafa',
                        borderRadius: 8,
                        padding: '10px 12px',
                        marginBottom: 6,
                        boxShadow: '0 4px 16px #0004',
                        maxHeight: '40vh',
                        overflow: 'auto',
                    }}
                >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                        <strong style={{ color: '#f87171' }}>
                            {errors.length} problem{errors.length === 1 ? '' : 's'}
                        </strong>
                        <button
                            type="button"
                            onClick={() => setOpen(false)}
                            style={{ color: '#aaa', background: 'none', border: 0, cursor: 'pointer' }}
                        >
                            hide
                        </button>
                    </div>
                    {errors.map((p, i) => (
                        <div key={i} style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>
                            <span style={{ color: '#93c5fd' }}>{p.component}</span>
                            {p.file
                                ? ` ${p.file}${p.line ? ':' + p.line + (p.column ? ':' + p.column : '') : ''}`
                                : ''}{' '}
                            {p.message}
                        </div>
                    ))}
                </div>
            ) : null}
            <button
                type="button"
                onClick={() => setOpen(true)}
                title="rpf dev: a local preview with live instance data"
                style={{
                    background: errors.length ? '#b91c1c' : '#18181b',
                    color: '#fff',
                    border: 0,
                    borderRadius: 999,
                    padding: '3px 10px',
                    opacity: 0.85,
                    cursor: 'pointer',
                }}
            >
                rpf dev{errors.length ? ` · ${errors.length}` : ''}
            </button>
        </div>
    );
}

/** The whole page: providers, the generation-keyed portal tree, the toaster and the overlay. */
export function DevApp() {
    const gen = useStore(genStore, (g) => g);
    const b = useStore(bootStore, (x) => x);
    if (!b) return null;
    return (
        <QueryClientProvider client={host.queryClient}>
            {/* The page frame: placement instance CSS queries it as the rp-page container (tablet ≤ 1023px,
                mobile ≤ 639px). */}
            <div
                className="rp-dev-root"
                data-rp-gen={gen}
                style={{ height: '100%', containerType: 'inline-size', containerName: 'rp-page' }}
            >
                <PortalTree key={gen} />
            </div>
            <Toaster />
            <DevOverlay />
        </QueryClientProvider>
    );
}
