import * as React from 'react';
import { createPortal } from 'react-dom';
import type { DevPlacement, RegionDef } from '@quixomatic/rpf-core/dev/protocol.ts';
import { loadComponent, loadedComponent } from '#src/registry.ts';
import { boot, genStore, inAudience, type Resolved } from './host.ts';
import { InstanceContext, type InstanceInfo } from './server.ts';
import { instanceCss, useInstanceCssRef } from './instance-css.ts';
import { createStore, useStore } from './store.ts';

/**
 * Rendering of layouts, regions, blocks and placements, from the public docs (layout-and-navigation.md,
 * placements-and-blocks.md, client-script.md "Props by kind"). A layout renders <Region> where its zones go; a
 * Region shows the portal-level placements, then the page's placements, then RegionPortal contributions.
 */

/* ---------------- Contexts ---------------- */

export interface PageInfo {
    resolved: Resolved | null;
    /** The page path the URL names ('' = home). */
    path: string;
    regions: Record<string, DevPlacement[]>;
}

/** The page on screen (the router updates it). */
export const pageStore = createStore<PageInfo>({ resolved: null, path: '', regions: {} });

export interface LayoutInfo {
    layout: {
        uniqueId: string;
        name: string;
        kind: string;
        regions: RegionDef[];
        defaults: Record<string, unknown>;
    } | null;
    options: Record<string, unknown>;
    mainRegion: string;
    regions: RegionDef[];
}
export const LayoutContext = React.createContext<LayoutInfo>({
    layout: null,
    options: {},
    mainRegion: 'main',
    regions: [],
});

export interface BlockInfo {
    placementId: string;
    options: Record<string, unknown>;
    regions: RegionDef[];
    rootProps: Record<string, string | undefined> & { className?: string };
    children: Record<string, DevPlacement[]>;
}
const BlockContext = React.createContext<BlockInfo | null>(null);

/** Extra placement sets rendered by a Region (side panels render their own `main`). */
const RegionSource = React.createContext<Record<string, DevPlacement[]> | null>(null);

/** Region outlets for RegionPortal: region name → element. */
const outletStore = createStore<Record<string, HTMLElement | null>>({});

/* ---------------- Component modules ---------------- */

/**
 * The module of a component for the current generation: { status, ns, error }. Synchronous when already loaded,
 * so a remount of loaded components doesn't flash.
 */
export function useComponentModule(uid: string | null): {
    status: 'loading' | 'ready' | 'error';
    ns?: Record<string, any>;
    error?: Error;
} {
    const gen = useStore(genStore, (g) => g);
    const now = uid ? loadedComponent(uid, gen) : undefined;
    const [state, setState] = React.useState<{ key: string; ns?: Record<string, any>; error?: Error }>({ key: '' });
    const key = `${gen}|${uid}`;
    React.useEffect(() => {
        if (!uid || now) return;
        let live = true;
        loadComponent(uid, gen).then(
            (ns) => live && setState({ key, ns }),
            (error) => live && setState({ key, error })
        );
        return () => {
            live = false;
        };
    }, [key, !!now]);
    if (!uid) return { status: 'error', error: new Error('No component') };
    if (now) return { status: 'ready', ns: now };
    if (state.key === key && state.error) return { status: 'error', error: state.error };
    if (state.key === key && state.ns) return { status: 'ready', ns: state.ns };
    return { status: 'loading' };
}

/* ---------------- Error boundary ---------------- */

interface BoundaryProps {
    label: string;
    /** Embeds: `(error, retry) => ReactNode` instead of the default placeholder. */
    fallback?: (error: Error, retry: () => void) => React.ReactNode;
    children?: React.ReactNode;
}

/** Catches a component's render errors so one broken widget doesn't take the page down. */
export class ComponentBoundary extends React.Component<BoundaryProps, { error: Error | null }> {
    state = { error: null as Error | null };
    static getDerivedStateFromError(error: Error) {
        return { error };
    }
    componentDidCatch(error: Error) {
        // The overlay and agents read console errors.
        console.error(`[rpf dev] ${this.props.label}:`, error);
    }
    render() {
        if (this.state.error && this.props.fallback)
            return this.props.fallback(this.state.error, () => this.setState({ error: null }));
        if (this.state.error)
            return (
                <div
                    role="alert"
                    data-rp-error={this.props.label}
                    className="m-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
                >
                    <strong>{this.props.label}</strong>: {String(this.state.error.message || this.state.error)}
                </div>
            );
        return this.props.children;
    }
}

/* ---------------- Placements ---------------- */

/** Effective options: component defaults ← the placement's own. */
function effectiveOptions(p: DevPlacement): Record<string, unknown> {
    const c = boot().components[p.component];
    return { ...((c && c.defaults) || {}), ...(p.options || {}) };
}

/** Renders one placement: its component with the instance context, inside an error boundary. */
export const PlacementView = React.memo(function PlacementView({
    p,
    page,
    panel,
}: {
    p: DevPlacement;
    page: string;
    panel?: InstanceInfo['panel'];
}) {
    const meta = boot().components[p.component];
    const mod = useComponentModule(p.component);
    const options = React.useMemo(() => effectiveOptions(p), [p]);
    // The placement's instance CSS (style tokens, grid layout, x-css-var options), while it's mounted.
    const css = React.useMemo(() => instanceCss(p, options), [p, options]);
    React.useLayoutEffect(() => (css ? useInstanceCssRef(p.id, css) : undefined), [p.id, css]);
    const info = React.useMemo<InstanceInfo>(
        () => ({
            instanceId: p.id,
            uniqueId: p.component,
            name: (meta && meta.name) || p.component,
            serverMode: (meta && meta.serverMode) || 'none',
            options,
            page,
            panel,
        }),
        [p, options, page, panel, meta]
    );
    if (!inAudience(p.roles)) return null;
    if (mod.status === 'loading')
        return <div data-rp-placement={p.id} data-rp-loading={p.component} className="min-h-4" />;
    if (mod.status === 'error')
        return (
            <div
                role="alert"
                data-rp-error={p.component}
                className="m-2 rounded-md border border-destructive/40 p-3 text-sm text-destructive"
            >
                <strong>{p.component}</strong>: {String(mod.error && mod.error.message)}
            </div>
        );
    const Comp = mod.ns && (mod.ns.default as React.ComponentType<any>);
    if (typeof Comp !== 'function' && typeof Comp !== 'object')
        return (
            <div role="alert" data-rp-error={p.component} className="m-2 text-sm text-destructive">
                {p.component} has no default export
            </div>
        );
    const kind = meta ? meta.kind : 'widget';
    const rootProps = { 'data-rp-placement': p.id, 'data-rp-widget': p.component, className: p.classes || undefined };
    if (kind === 'block') {
        const block: BlockInfo = {
            placementId: p.id,
            options,
            regions: (meta && meta.regions) || [],
            rootProps,
            children: p.children || {},
        };
        return (
            <InstanceContext.Provider value={info}>
                <BlockContext.Provider value={block}>
                    <ComponentBoundary label={p.component}>
                        <Comp />
                    </ComponentBoundary>
                </BlockContext.Provider>
            </InstanceContext.Provider>
        );
    }
    return (
        <InstanceContext.Provider value={info}>
            <div {...rootProps} className={p.classes || undefined}>
                <ComponentBoundary label={p.component}>
                    <Comp instanceId={p.id} options={options} region={p.region} />
                </ComponentBoundary>
            </div>
        </InstanceContext.Provider>
    );
});

/** A list of placements (sorted by order). */
function Placements({
    list,
    page,
    panel,
}: {
    list: DevPlacement[] | undefined;
    page: string;
    panel?: InstanceInfo['panel'];
}) {
    if (!list || !list.length) return null;
    // Block children don't need the BlockContext of their parent block: each block provides its own.
    return (
        <BlockContext.Provider value={null}>
            {list.map((p) => (
                <PlacementView key={p.id + '|' + p.unit} p={p} page={page} panel={panel} />
            ))}
        </BlockContext.Provider>
    );
}

/* ---------------- Region ---------------- */

export interface RegionProps {
    name: string;
    className?: string;
    contents?: boolean;
    as?: string;
}

/**
 * Rendered by layouts (portal-level placements, then the page's, then contributions) and inside blocks (the block
 * instance's children in that drop zone). `contents` renders no wrapper element.
 */
export const Region = React.memo(function Region({ name, className, contents, as }: RegionProps) {
    const block = React.useContext(BlockContext);
    const source = React.useContext(RegionSource);
    const page = useStore(pageStore, (s) => s);
    const Tag = (as || 'div') as any;
    if (block) {
        const kids = <Placements list={block.children[name]} page={page.path} />;
        return contents ? (
            kids
        ) : (
            <Tag className={className} data-rp-region={name}>
                {kids}
            </Tag>
        );
    }
    if (source) {
        return (
            <Tag className={className} data-rp-region={name}>
                <Placements list={source[name]} page={page.path} />
            </Tag>
        );
    }
    const portalList = boot().regions[name];
    const pageList = page.regions[name];
    return (
        <Tag className={className} data-rp-region={name}>
            <Placements list={portalList} page={page.path} />
            <Placements list={pageList} page={page.path} />
            {/* The contributions outlet is a plain block element after the placements, as on the instance: in a
                grid or flex region it takes its own (empty) track, and layouts' spacing counts it. */}
            <div
                data-rp-outlet={name}
                ref={(el) => {
                    if (outletStore.get()[name] !== el) outletStore.set((m) => ({ ...m, [name]: el }));
                }}
            />
        </Tag>
    );
});

/** Lets a page or widget contribute into a layout region; unmounts with its owner. */
export function RegionPortal({ region, children }: { region: string; children?: React.ReactNode }) {
    const el = useStore(outletStore, (m) => m[region] || null);
    const layout = React.useContext(LayoutContext);
    const def = layout.regions.find((r) => r.name === region);
    React.useEffect(() => {
        if (layout.layout && (!def || def.acceptsContributions === false))
            console.warn(`[rpf dev] RegionPortal: region "${region}" doesn't accept contributions`);
    }, [region, !!def]);
    if (!el || (def && def.acceptsContributions === false)) return null;
    return createPortal(children, el);
}

/** Renders a set of placements as if they were regions (side panels: { main: [...] }). */
export function RegionSourceProvider({
    value,
    children,
}: {
    value: Record<string, DevPlacement[]>;
    children?: React.ReactNode;
}) {
    return <RegionSource.Provider value={value}>{children}</RegionSource.Provider>;
}

/** Placements of a panel / region set rendered directly. */
export function PlacementList(props: {
    list: DevPlacement[] | undefined;
    page: string;
    panel?: InstanceInfo['panel'];
}) {
    return <Placements {...props} />;
}

/* ---------------- useBlock / useLayout ---------------- */

/** Blocks only: placement, options, drop zones and root props. */
export function useBlock() {
    const b = React.useContext(BlockContext);
    if (!b) return { placementId: '', options: {}, regions: [], rootProps: {} };
    return { placementId: b.placementId, options: b.options, regions: b.regions, rootProps: b.rootProps };
}

/** Full screen hides no region. */
const NO_REGIONS: ReadonlySet<string> = Object.freeze(new Set<string>());

/** The effective layout, its options, and the regions the portal hides in this host (none: full screen). */
export function useLayout() {
    const l = React.useContext(LayoutContext);
    return {
        layout: l.layout
            ? {
                  id: '',
                  uniqueId: l.layout.uniqueId,
                  name: l.layout.name,
                  kind: 'layout',
                  serverMode: 'none',
                  build: null,
                  regions: l.regions,
                  defaultOptions: l.layout.defaults,
              }
            : null,
        options: l.options,
        mainRegion: l.mainRegion,
        regions: l.regions,
        // rpf dev renders full screen, where the real host hides nothing (runtime API 0.4.0).
        hiddenRegions: NO_REGIONS,
        inShell: false,
    };
}
