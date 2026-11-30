import type { CompiledModule } from '@quixomatic/rpf-core/dev/protocol.ts';
import { host } from './runtime/host.ts';

/**
 * The module registry and component loader. Compiled components are CommonJS-style factories (forge-core
 * dev/compile.ts) that `require()` host specifiers synchronously; the loader first makes every dependency
 * available (kit chunks are imported lazily, record imports load recursively), then evaluates the factory once per
 * module generation. A missing named import is `undefined`, as on the instance.
 *
 * Namespaces handed to `require` carry `__esModule: true`, so esbuild's interop reads `default` from them
 * (`import X from 'components:app/foo'` is foo's default export, not the whole module).
 */

type Namespace = Record<string, unknown>;

/** Host modules that are always present (react, @portal/runtime). */
const fixed = new Map<string, Namespace>();
/** Kit / utility modules: lazy loaders, then their namespaces once loaded. */
const kitLoaders = new Map<string, () => Promise<Namespace>>();
const kitLoaded = new Map<string, Namespace>();
/** Wraps a widget's default export as an embeddable component (set by the runtime: runtime/embeds.tsx). */
let wrapWidget: ((uid: string, Raw: any) => any) | null = null;
export function setWidgetWrapper(fn: (uid: string, Raw: any) => any): void {
    wrapWidget = fn;
}
/** What OTHER components get when they import a widget: its namespace with the default export wrapped. */
const importedNs = new Map<string, Namespace>();

/** Record imports per generation: `${gen}|${uid}` → promise of the namespace. */
const records = new Map<string, Promise<Namespace>>();
const recordsDone = new Map<string, Namespace>();
/** Author CSS <style> per component (replaced on a new generation). */
const cssNodes = new Map<string, HTMLStyleElement>();

/** Marks a namespace as an ES module for esbuild's interop. */
function esm(ns: Namespace): Namespace {
    if (ns && (ns as any).__esModule) return ns;
    const out: Namespace = Object.create(null);
    for (const k of Object.keys(ns)) out[k] = ns[k];
    if (!('default' in out) && 'default' in ns) out.default = ns.default;
    Object.defineProperty(out, '__esModule', { value: true });
    return out;
}

/** Registers an always-present host module. */
export function provide(spec: string, ns: Namespace): void {
    fixed.set(spec, esm(ns));
}

/** Registers a lazily loaded kit or utility module. */
export function provideLazy(spec: string, load: () => Promise<Namespace>): void {
    kitLoaders.set(spec, load);
}

/** components:<ns>/<key> or utilities:<ns>/<key> → '<ns>/<key>'; null for kit / host specifiers. */
export function recordUid(spec: string): string | null {
    const m = /^(components|utilities):([a-z][a-z0-9_-]*\/[a-z][a-z0-9-]*)$/.exec(spec);
    return m ? m[2] : null;
}

/** The kit specifiers the dev host knows (diagnostics). */
export function kitSpecifiers(): string[] {
    return Array.from(kitLoaders.keys()).sort();
}

/** Loads one dependency so it can be required synchronously. */
async function ensure(spec: string, gen: number): Promise<void> {
    if (fixed.has(spec) || kitLoaded.has(spec)) return;
    const uid = recordUid(spec);
    if (uid) {
        await loadComponent(uid, gen);
        return;
    }
    const load = kitLoaders.get(spec);
    // Unknown host modules throw at evaluation, like the instance ("host does not provide").
    if (!load) return;
    kitLoaded.set(spec, esm(await load()));
}

/** A synchronous require for one generation. */
function requireFor(gen: number, from: string) {
    return (spec: string): unknown => {
        const f = fixed.get(spec) || kitLoaded.get(spec);
        if (f) return f;
        const uid = recordUid(spec);
        if (uid) {
            const ns = importedNs.get(`${gen}|${uid}`) || recordsDone.get(`${gen}|${uid}`);
            if (ns) return ns;
        }
        throw new Error(`React Portal dev host does not provide "${spec}" (required by ${from})`);
    };
}

/** Puts a component's author CSS into the shadow root (one <style> per component, replaced per generation). */
function injectCss(uid: string, css: string): void {
    const root = host.shadow;
    if (!root) return;
    let node = cssNodes.get(uid);
    if (!css) {
        if (node) node.textContent = '';
        return;
    }
    if (!node) {
        node = document.createElement('style');
        node.dataset.rpComponent = uid;
        // Author CSS is unlayered and comes after the framework and theme, before the portal sheet (§4.3).
        const sheet = root.querySelector('style[data-rp-sheet]');
        root.insertBefore(node, sheet);
        cssNodes.set(uid, node);
    }
    if (node.textContent !== css) node.textContent = css;
}

/**
 * Loads a component's module (and, first, everything it requires) for a generation.
 * @param uid '<ns>/<key>'
 * @param gen the module generation (part of the URL, so a rebuild is a fresh import)
 */
export function loadComponent(uid: string, gen: number): Promise<Namespace> {
    const key = `${gen}|${uid}`;
    let p = records.get(key);
    if (p) return p;
    p = (async () => {
        const mod = (await import(/* @vite-ignore */ `/__rpf/c/${gen}/${uid}.js`)) as CompiledModule;
        await Promise.all((mod.deps || []).map((d) => ensure(d, gen)));
        injectCss(uid, mod.css || '');
        const exportsObj = mod.factory(requireFor(gen, uid));
        const ns = esm(exportsObj as Namespace);
        recordsDone.set(key, ns);
        // Importing a widget record gives an embeddable component: only the default export is wrapped.
        const meta = host.boot && host.boot.components[uid];
        if (wrapWidget && meta && meta.kind === 'widget' && typeof ns.default === 'function') {
            const wrapped: Namespace = Object.create(null);
            for (const k of Object.keys(ns)) wrapped[k] = ns[k];
            wrapped.default = wrapWidget(uid, ns.default);
            Object.defineProperty(wrapped, '__esModule', { value: true });
            importedNs.set(key, wrapped);
        }
        return ns;
    })();
    records.set(key, p);
    p.catch(() => records.delete(key));
    return p;
}

/** The namespace if it's already loaded for this generation (sync render path), else undefined. */
export function loadedComponent(uid: string, gen: number): Namespace | undefined {
    return recordsDone.get(`${gen}|${uid}`);
}

/** Forgets older generations (their trees are unmounted; this lets the modules be collected). */
export function dropGenerationsBefore(gen: number): void {
    for (const k of Array.from(records.keys())) if (parseInt(k, 10) < gen) records.delete(k);
    for (const k of Array.from(recordsDone.keys())) if (parseInt(k, 10) < gen) recordsDone.delete(k);
    for (const k of Array.from(importedNs.keys())) if (parseInt(k, 10) < gen) importedNs.delete(k);
}
