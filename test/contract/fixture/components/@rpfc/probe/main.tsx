import * as React from 'react';
import {
    FormatterSlot,
    RUNTIME_ABI,
    format,
    goBack,
    useBackTarget,
    useDesignMode,
    useLayout,
    useNavHistory,
    useNavigate,
    useNavigation,
    usePortal,
    usePortalLocation,
    useSidePanel,
    useSidebar,
    useTheme,
    useTitleParts,
    useUser,
} from '@portal/runtime';

/**
 * Contract probe (rpf dev contract suite, packages/dev-host/test/contract): a portal-level widget that reads the
 * public runtime hooks and publishes a snapshot plus a few actions on `window.__RPC__`, so the same Playwright
 * assertions run against the real host and the rpf dev host. It renders a tiny visible marker and nothing else.
 */

type Bag = Record<string, any>;

/** The shared window registry every fixture writes into. */
function registry(): Bag {
    const w = window as any;
    w.__RPC__ = w.__RPC__ || {};
    return w.__RPC__;
}

/** Plain JSON copy (drops functions and cycles the hooks may hold). */
function plain<T>(v: T): T {
    try {
        return JSON.parse(JSON.stringify(v));
    } catch {
        return null as T;
    }
}

/**
 * The probe widget.
 * @returns a small marker element (its computed --rp-content-max is part of the snapshot)
 */
export default function Probe() {
    const portal = usePortal();
    const loc = usePortalLocation();
    const navigate = useNavigate();
    const panel = useSidePanel();
    const title = useTitleParts();
    const theme = useTheme();
    const hist = useNavHistory();
    const back = useBackTarget();
    const user = useUser();
    const layout = useLayout();
    const nav = useNavigation('primary');
    const sidebar = useSidebar();
    const design = useDesignMode();
    const ref = React.useRef<HTMLDivElement>(null);
    const page = portal ? portal.page : null;

    // Everything the suite compares, as plain data; recomputed every render and read through a ref.
    const snap: Bag = {
        abi: RUNTIME_ABI,
        designMode: design,
        portal: portal
            ? { slug: portal.portal.slug, homeRoute: portal.portal.homeRoute, pages: portal.pages.length }
            : null,
        runtime: portal ? plain(portal.runtime) : null,
        page: page
            ? {
                  route: page.route,
                  title: page.title,
                  params: plain(page.params),
                  contentWidth: page.contentWidth,
                  variant: page.variant ? page.variant.key : null,
              }
            : null,
        location: {
            portalSlug: loc.portalSlug,
            page: loc.page,
            isHome: loc.isHome,
            recordId: loc.recordId,
            table: loc.table,
            sysId: loc.sysId,
            view: loc.view,
            q: loc.q,
            qParams: plain(loc.qParams),
            params: plain(loc.params),
            panel: loc.panel,
            panelArgs: plain(loc.panelArgs),
            mode: loc.mode,
        },
        panel: {
            open: panel.open,
            key: panel.key,
            args: plain(panel.args),
            title: panel.title,
            defaultKey: panel.defaultKey,
            isDefault: panel.isDefault,
            available: panel.available,
            panels: panel.panels.map((p) => p.key).sort(),
        },
        title: title
            ? { title: title.title, detail: title.detail, portal: title.portal, source: title.source, text: title.text }
            : null,
        theme: { theme: theme.theme, resolvedTheme: theme.resolvedTheme, themes: plain(theme.themes) },
        history: {
            cursor: hist.cursor,
            entries: hist.entries.map((e) => ({
                page: e.page,
                label: e.label || '',
                sysId: e.params ? e.params.sysId : '',
            })),
        },
        back: { available: back.available, label: back.label, source: back.source },
        user: {
            userName: user.userName,
            signedIn: user.signedIn,
            admin: user.hasRole('admin'),
            anyRole: user.hasAnyRole(['nope', 'admin']),
        },
        layout: {
            layout: layout.layout ? (layout.layout as any).uniqueId || null : null,
            mainRegion: layout.mainRegion,
            regions: layout.regions.map((r) => r.name),
        },
        nav: {
            source: nav.source,
            active: nav.active ? nav.active.label : null,
            path: nav.activePath.map((i) => i.label),
            items: nav.items.length,
        },
        sidebar: { available: sidebar.available, state: sidebar.state, isMobile: sidebar.isMobile },
        format: [
            format('Hello {0}', ['Ada']),
            format('Hello {name}', { name: 'Ada' }),
            format('{0} of {1}', 3, 10),
            format('{x} and {0}', 'y'),
        ],
    };
    const latest = React.useRef(snap);
    latest.current = snap;
    const fns = React.useRef({ navigate, panel, theme, back });
    fns.current = { navigate, panel, theme, back };

    React.useEffect(() => {
        const r = registry();
        r.probe = {
            /** The latest snapshot, plus the computed content width at the probe. */
            snap: () => ({
                ...latest.current,
                contentMax: ref.current
                    ? getComputedStyle(ref.current).getPropertyValue('--rp-content-max').trim()
                    : null,
                shadows: ref.current
                    ? Array.from(ref.current.querySelectorAll('[data-rpc-shadow]')).map(
                          (el) => (el.getAttribute('data-rpc-shadow') || '') + ' = ' + getComputedStyle(el).boxShadow
                      )
                    : [],
                formatterFallback: !!(ref.current && ref.current.querySelector('[data-rpc-formatter-fallback]')),
            }),
            navigate: (to: any, opts?: any) => fns.current.navigate(to, opts),
            openPanel: (key: string, args?: any, opts?: any) => fns.current.panel.openPanel(key, args, opts),
            closePanel: () => fns.current.panel.close(),
            togglePanel: (key: string, args?: any) => fns.current.panel.toggle(key, args),
            setPanelArgs: (args: any) => fns.current.panel.setArgs(args),
            setTheme: (t: any) => fns.current.theme.setTheme(t),
            backGo: () => fns.current.back.go(),
            goBack: () => goBack(),
        };
        return () => {
            delete registry().probe;
        };
    }, []);

    return (
        // Visually hidden (it is a test probe, not portal content); the suite reads it from the DOM. Computed styles
        // (content width, shadows) still resolve on hidden elements.
        <div
            ref={ref}
            data-rpc-probe=""
            aria-hidden="true"
            style={{
                position: 'absolute',
                width: 1,
                height: 1,
                overflow: 'hidden',
                clipPath: 'inset(50%)',
                whiteSpace: 'nowrap',
            }}
        >
            {/* Theme shadow layers: the suite compares these computed box-shadows across hosts. */}
            <span data-rpc-shadow="md" className="inline-block size-1 shadow-md" />
            <span data-rpc-shadow="lg-tinted" className="inline-block size-1 shadow-lg shadow-black/50" />
            <span data-rpc-shadow="2xs" className="inline-block size-1 shadow-2xs" />
            <FormatterSlot
                componentId="00000000000000000000000000000000"
                fallback={<span data-rpc-formatter-fallback="" />}
            />
        </div>
    );
}
