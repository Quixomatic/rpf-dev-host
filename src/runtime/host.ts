import { QueryClient } from '@tanstack/react-query';
import type { DevBoot, DevPage, DevPanel, DevVariant } from '@quixomatic/rpf-core/dev/protocol.ts';
import { createStore } from './store.ts';
import { normalize, rawStore, type PortalLocation, type RawParams } from './location.ts';
import { matchParamCondition } from './conditions.ts';

/**
 * The dev host's page-wide state: the boot data, the module generation, the shadow root and overlay layer, the
 * page query client, theme and sidebar stores, and route resolution. One portal per page (the dev server serves
 * one workspace), so these are module singletons rather than context values; hooks read them through stores so
 * re-render scope stays narrow, as the public docs promise.
 */

export const host = {
    boot: null as DevBoot | null,
    /** The <rp-dev-portal> element (theme class goes here). */
    element: null as HTMLElement | null,
    shadow: null as ShadowRoot | null,
    /** The overlay layer inside the shadow root (usePortalContainer). */
    overlay: null as HTMLElement | null,
    queryClient: new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } },
    }),
};

/** The boot data (throws before boot: every hook runs inside the rendered portal). */
export function boot(): DevBoot {
    if (!host.boot) throw new Error('rpf dev host: not booted');
    return host.boot;
}

/** Module generation (bumped by rebuilds); the portal tree re-keys on it. */
export const genStore = createStore(1);
/** Boot data revision (structure / theme changes re-read it). */
export const bootStore = createStore<DevBoot | null>(null);

/* ---------------- Location ---------------- */

let lastRaw: RawParams | null = null;
let lastLoc: PortalLocation | null = null;
/** The normalized location for the current URL (same object while the URL is unchanged). */
export function currentLocation(): PortalLocation {
    const raw = rawStore.get();
    if (raw !== lastRaw || !lastLoc) {
        lastRaw = raw;
        lastLoc = normalize(raw, host.boot ? host.boot.portal.homeRoute : '');
    }
    return lastLoc;
}

/* ---------------- Roles ---------------- */

/** gs.hasRole semantics: admin passes every check. */
export function hasRole(name: string): boolean {
    const roles = host.boot ? host.boot.user.roles : [];
    return roles.includes('admin') || roles.includes(name);
}

/** An audience list ([] = everyone) against the user's roles. */
export function inAudience(roles: string[] | undefined): boolean {
    if (!roles || !roles.length) return true;
    return roles.some((r) => hasRole(r));
}

/* ---------------- Routes ---------------- */

export interface Resolved {
    page: DevPage;
    variant: DevVariant | null;
    params: Record<string, string>;
}

/** One route pattern against a path: a score (static 100, param 10, splat 1) and params, or null. */
export function matchRoute(pattern: string, path: string): { score: number; params: Record<string, string> } | null {
    if (pattern === '') return path === '' ? { score: 1000, params: {} } : null;
    const ps = pattern.split('/');
    const segs = path === '' ? [] : path.split('/');
    const params: Record<string, string> = {};
    let score = 0;
    for (let i = 0; i < ps.length; i++) {
        const p = ps[i];
        if (p === '*') {
            params['*'] = segs.slice(i).join('/');
            return { score: score + 1, params };
        }
        if (i >= segs.length) return null;
        if (p.startsWith(':')) {
            params[p.slice(1)] = segs[i];
            score += 10;
        } else if (p === segs[i]) score += 100;
        else return null;
    }
    return segs.length === ps.length ? { score, params } : null;
}

/**
 * The page for a portal-relative path: the most specific route wins; '' resolves to the home route. Then the
 * first variant whose roles and URL-param condition match (else the base page). null = not found or no access.
 */
export function resolvePage(path: string, loc: PortalLocation): Resolved | null {
    const b = boot();
    const target = path === '' ? b.portal.homeRoute : path;
    let best: { page: DevPage; score: number; params: Record<string, string> } | null = null;
    for (const page of b.pages) {
        const m = matchRoute(page.route, target);
        if (m && (!best || m.score > best.score)) best = { page, score: m.score, params: m.params };
    }
    if (!best || !inAudience(best.page.roles)) return null;
    const bag: Record<string, string | string[]> = { ...loc.params, ...best.params };
    const variant =
        best.page.variants.find((v) => inAudience(v.roles) && matchParamCondition(v.condition, bag)) || null;
    return { page: best.page, variant, params: best.params };
}

/** The panels this user may open on a page (route). */
export function panelsFor(route: string): DevPanel[] {
    return boot().panels.filter((p) => inAudience(p.roles) && (!p.pages.length || p.pages.includes(route)));
}
