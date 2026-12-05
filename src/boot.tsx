import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as ReactDOMClient from 'react-dom/client';
import * as JsxRuntime from 'react/jsx-runtime';
import type { DevBoot, DevEvent } from '@quixomatic/rpf-core/dev/protocol.ts';
import { provide, provideLazy, dropGenerationsBefore } from './registry.ts';
import { KIT_LOADERS } from 'rpf:kit';
import { UTILITY_LOADERS } from './utilities.ts';
import { runtimeModule } from './runtime/index.ts';
import { bootStore, genStore, host } from './runtime/host.ts';
import { syncFromWindow } from './runtime/location.ts';
import { initSidebar, initTheme } from './runtime/ui-state.ts';
import { initHistory, writeTitle } from './runtime/portal.tsx';
import { syncEntry } from './runtime/navigate.tsx';
import { clearInitCache } from './runtime/server.ts';
import { DevApp, problemsStore } from './shell/app.tsx';
import { installAgentHooks } from './runtime/agent.ts';
import { installAnnotate } from './runtime/annotate.ts';
import { DEV_READY_MESSAGE } from '@quixomatic/rpf-core/dev/phase.ts';
import { ensureThemeFonts } from './kit-shims/fonts.ts';
import { hasShadowInputs, normalizeShadowToken, shadowDeclarations } from '@quixomatic/rpf-core/dev/shadows.ts';
import { setWidgetWrapper } from './registry.ts';
import { makeEmbeddable } from './runtime/embeds.tsx';

/**
 * The dev host entry (served at /__rpf/host/boot.js). Registers the host modules, builds the shadow root with its
 * style layers (framework → theme → author CSS → portal sheet), renders the app, and follows rpf's SSE stream for
 * rebuilds.
 */

/** Fetches text (styles) or JSON (boot) from rpf; throws on non-2xx. */
async function get(url: string): Promise<Response> {
    const r = await fetch(url, { credentials: 'same-origin' });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r;
}

/** Theme tokens → CSS custom properties on :host (light) and :host(.dark), then the theme's own CSS. */
function themeCss(b: DevBoot): string {
    const t = b.theme;
    if (!t) return '';
    const decl = (o: Record<string, string>) =>
        Object.entries(o || {})
            .map(([k, v]) => `--${k}: ${normalizeShadowToken(k, String(v))};`)
            .join(' ');
    // A theme with any shadow input gets every shadow size derived from the inputs (concepts/themes.md).
    const shadows =
        hasShadowInputs(t.tokens) || hasShadowInputs(t.tokensDark) ? ' ' + shadowDeclarations(true).join(' ') : '';
    return `:host { ${decl(t.tokens)}${shadows} }\n${t.tokensDark ? `:host(.dark) { ${decl(t.tokensDark)} }\n` : ''}${t.css || ''}`;
}

/** A <style> in the shadow root, found or created by its data attribute. */
function styleNode(root: ShadowRoot, attr: string, before?: Node | null): HTMLStyleElement {
    let el = root.querySelector(`style[${attr}]`) as HTMLStyleElement | null;
    if (!el) {
        el = document.createElement('style');
        el.setAttribute(attr, '');
        root.insertBefore(el, before || null);
    }
    return el;
}

/** Re-reads boot JSON, theme and sheet. */
async function refreshBoot(root: ShadowRoot): Promise<DevBoot> {
    const b = (await (await get('/__rpf/api/boot')).json()) as DevBoot;
    host.boot = b;
    styleNode(root, 'data-rp-theme', root.querySelector('style[data-rp-sheet]')).textContent = themeCss(b);
    styleNode(root, 'data-rp-sheet').textContent = await (await get(b.sheet)).text();
    // The theme's curated web fonts (from the instance, through rpf's cache).
    if (b.theme) {
        ensureThemeFonts(b.theme.tokens);
        ensureThemeFonts(b.theme.tokensDark);
    }
    problemsStore.set(b.problems);
    bootStore.set(b);
    return b;
}

async function main(): Promise<void> {
    // Agent hooks first: console errors and server calls of the very first render are recorded too.
    installAgentHooks();
    provide('react', React as any);
    provide('react-dom', ReactDOM as any);
    provide('react-dom/client', ReactDOMClient as any);
    provide('react/jsx-runtime', JsxRuntime as any);
    provide('react/jsx-dev-runtime', JsxRuntime as any);
    provide('@portal/runtime', runtimeModule);
    setWidgetWrapper(makeEmbeddable);
    for (const [spec, load] of Object.entries(KIT_LOADERS)) provideLazy(spec, load);
    for (const [spec, load] of Object.entries(UTILITY_LOADERS)) provideLazy(spec, load);

    const el = document.querySelector('rp-dev-portal') as HTMLElement;
    const root = el.attachShadow({ mode: 'open' });
    host.element = el;
    host.shadow = root;
    // Style order: framework (preflight, base) → theme tokens → author CSS (inserted before the sheet) → sheet.
    styleNode(root, 'data-rp-framework').textContent = await (await get('/__rpf/framework.css')).text();
    styleNode(root, 'data-rp-theme');
    styleNode(root, 'data-rp-sheet');
    // Tailwind's @property rules only register in the document, not in a shadow root.
    const props = document.createElement('style');
    document.head.appendChild(props);

    const mount = document.createElement('div');
    mount.className = 'rp-dev-mount';
    // The portal fills the viewport, as the site page gives the host the full height under the platform header.
    mount.style.height = '100%';
    root.appendChild(mount);
    const overlay = document.createElement('div');
    overlay.className = 'rp-overlay';
    overlay.setAttribute('data-rp-overlay', '');
    root.appendChild(overlay);
    host.overlay = overlay;

    syncFromWindow();
    const b = await refreshBoot(root);
    props.textContent =
        (root.querySelector('style[data-rp-sheet]')?.textContent || '').match(/@property[^}]+\}/g)?.join('\n') || '';
    genStore.set(b.gen);
    initTheme();
    initSidebar();
    initHistory();
    writeTitle();
    window.addEventListener('popstate', () => {
        syncFromWindow();
        syncEntry('pop');
    });

    ReactDOMClient.createRoot(mount).render(<DevApp />);
    // A frame around this page (Forge's Preview, the component stage) shows a loader until the page has drawn: tell
    // it once the first render is on screen. The message carries nothing but its type, so any parent may hear it.
    if (window.parent !== window)
        requestAnimationFrame(() => setTimeout(() => window.parent.postMessage({ type: DEV_READY_MESSAGE }, '*'), 0));
    (window as any).__RPF_DEV__ = { host, version: '0.1.0', ready: true };
    // Preview annotations: Forge's Preview starts them by message; the dock's Annotate without Forge.
    installAnnotate();

    // Rebuilds: a remount re-imports components under the new generation; structure / theme re-read boot.
    const es = new EventSource('/__rpf/events');
    es.onmessage = async (msg) => {
        const e = JSON.parse(msg.data) as DevEvent;
        if (e.type === 'problems') problemsStore.set(e.problems);
        else if (e.type === 'remount' || e.type === 'css' || e.type === 'structure') {
            const t0 = performance.now();
            await refreshBoot(root);
            if (e.type !== 'css') {
                clearInitCache();
                genStore.set(e.gen);
                dropGenerationsBefore(e.gen - 1);
            }
            (window as any).__RPF_DEV__.lastUpdate = {
                gen: e.gen,
                type: e.type,
                at: Date.now(),
                ms: Math.round(performance.now() - t0),
            };
        } else if (e.type === 'reload') location.reload();
    };
}

main().catch((e) => {
    console.error('[rpf dev] boot failed', e);
    document.body.innerHTML = `<pre style="padding:16px;color:#b91c1c;white-space:pre-wrap">rpf dev: ${String(e && e.message)}</pre>`;
});
