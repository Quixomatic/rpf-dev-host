import { boot, host } from './host.ts';
import { pageStore } from './render.tsx';
import {
    describeElement,
    parentAcross,
    portalContext,
    reactComponentName,
    selectorFor,
    styleLines,
    type ElementLike,
    type PlacementSources,
} from './annotate-context.ts';
import {
    ANNOTATE_MESSAGE,
    acceptAnnotateMessage,
    acceptAnnotateStart,
} from '@quixomatic/rpf-core/annotations/channel.ts';
import {
    annotationId,
    deviceOf,
    normalizeAnnotation,
    type Annotation,
    type AnnotationPlacement,
    type AnnotationRect,
} from '@quixomatic/rpf-core/annotations/annotation.ts';

/**
 * Preview annotation in the page (.plans/forge-portal-builder.md §7.6, phase B8; T3 Code's PickPreload.ts is the
 * spec): while on, pointing highlights the element under the pointer with the component and region that rendered it
 * (the look of Studio's page builder: the placement's dashed box with its name chip, the element's solid outline); a
 * click picks it (Shift adds, a second click drops it), Alt picks the whole widget, a drag marks a region. A small
 * editor takes the comment: Enter adds it (T3's Attach), Ctrl/Cmd+Enter sends it, Esc cancels.
 *
 * Two hosts drive it:
 * - Forge's Preview tab (the page is its iframe, or the component stage's iframe inside it, the stage relaying):
 *   `{ type: 'rpf-annotate', op: 'start' | 'cancel', nonce, send }` messages from the parent; the result goes back
 *   to the parent as `{ type: 'rpf-annotate', op: 'submit', nonce, submission, annotation }`, and `op: 'state'` /
 *   `op: 'cancel'` report the mode. A start is taken only from the parent window at a loopback origin (or the
 *   page's own, the stage); every later message in either direction carries the session's nonce and is dropped
 *   once the session ends (rpf-core annotations/channel.ts).
 * - `rpf dev` in a plain browser (the dock's Annotate): the result is saved to the workspace (`POST
 *   /__rpf/annotations` → `.forge/annotations/<id>/`), where `rpf annotations` and the MCP's `annotation_read` find it.
 *
 * The overlay lives in its own shadow root on the document, outside the portal's, so the portal's styles never reach
 * it; page clicks are held in the capture phase while it is on (T3's isolation).
 */

/** Studio's accent and its portal-wide violet. */
const ACCENT = '#3b82f6';
const PORTAL = '#8b5cf6';
/** Pointer travel that turns a press into a region drag. */
const DRAG_PX = 4;

type Submission = 'attach' | 'send';

interface StartOptions {
    /** forge: the result goes to the parent frame; save: to the workspace through the dev server. */
    mode: 'forge' | 'save';
    /** Forge allows sending right away (T3 sendEnabled). */
    send?: boolean;
}

interface Picked {
    id: string;
    el: Element;
    box: HTMLDivElement;
    num: HTMLDivElement;
}

interface Marked {
    id: string;
    /** Viewport rectangle when it was drawn, and the scroll then (it follows the content when the page scrolls). */
    rect: AnnotationRect;
    scroll: { x: number; y: number; main: number };
    box: HTMLDivElement;
    num: HTMLDivElement;
}

const CSS = `
:host { all: initial; }
.layer { position: fixed; inset: 0; pointer-events: none; font: 12px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; color: #18181b; --a: ${ACCENT}; }
.box { position: fixed; left: 0; top: 0; box-sizing: border-box; pointer-events: none; display: none; border-radius: 3px; }
.hover { border: 2px solid var(--a); background: color-mix(in srgb, var(--a) 10%, transparent); }
.place { outline: 1px dashed color-mix(in srgb, var(--a) 75%, transparent); outline-offset: -1px; border-radius: 2px; }
.portal { --a: ${PORTAL}; }
.sel { border: 2px solid var(--a); background: color-mix(in srgb, var(--a) 12%, transparent); }
.region { border: 2px dashed var(--a); background: color-mix(in srgb, var(--a) 7%, transparent); }
.chip { position: fixed; left: 0; top: 0; display: none; align-items: center; gap: 4px; max-width: 360px; padding: 1px 6px; border-radius: 3px; background: var(--a); color: #fff; font: 11px/16px system-ui, sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 1px 4px rgba(0,0,0,.25); pointer-events: none; }
.chip b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
.chip .badge { padding: 0 4px; border-radius: 2px; background: rgba(255,255,255,.22); font-size: 10px; text-transform: uppercase; letter-spacing: .04em; }
.chip .tag { opacity: .8; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; overflow: hidden; text-overflow: ellipsis; }
.num { position: fixed; left: 0; top: 0; display: none; min-width: 18px; height: 18px; padding: 0 4px; box-sizing: border-box; border-radius: 9px; background: var(--a); color: #fff; font: 600 11px/18px system-ui, sans-serif; text-align: center; box-shadow: 0 1px 3px rgba(0,0,0,.3); pointer-events: none; }
.toolbar { position: fixed; top: 10px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 10px; max-width: calc(100vw - 24px); padding: 5px 5px 5px 12px; border-radius: 999px; background: rgba(24,24,27,.94); color: #fafafa; box-shadow: 0 8px 28px rgba(0,0,0,.32); pointer-events: auto; white-space: nowrap; }
.toolbar .hint { overflow: hidden; text-overflow: ellipsis; color: #d4d4d8; }
.toolbar .hint b { color: #fafafa; font-weight: 600; }
.toolbar svg { flex: none; }
button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 26px; padding: 0 10px; border-radius: 6px; font: 500 12px/1 system-ui, sans-serif; cursor: pointer; white-space: nowrap; }
button:focus-visible { outline: 2px solid var(--a); outline-offset: 1px; }
.toolbar button { border-radius: 999px; color: #fafafa; background: rgba(255,255,255,.1); }
.toolbar button:hover { background: rgba(255,255,255,.18); }
.editor { position: fixed; left: 0; top: 0; display: none; flex-direction: column; width: min(360px, calc(100vw - 16px)); box-sizing: border-box; border: 1px solid rgba(0,0,0,.12); border-radius: 12px; background: #fff; color: #18181b; box-shadow: 0 18px 44px rgba(0,0,0,.24); pointer-events: auto; overflow: hidden; }
.dark .editor { background: #18181b; color: #fafafa; border-color: rgba(255,255,255,.12); }
.targets { display: flex; flex-wrap: wrap; gap: 4px; padding: 8px 10px 0; }
.target { display: inline-flex; align-items: center; gap: 2px; max-width: 100%; height: 20px; padding: 0 2px 0 6px; border-radius: 4px; background: color-mix(in srgb, var(--a) 14%, transparent); color: inherit; font-size: 11px; }
.target span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }
.target button { height: 16px; width: 16px; padding: 0; border-radius: 3px; opacity: .6; }
.target button:hover { opacity: 1; background: color-mix(in srgb, var(--a) 22%, transparent); }
textarea { all: unset; box-sizing: border-box; display: block; width: 100%; min-height: 56px; max-height: 160px; padding: 8px 10px; font: 13px/1.45 system-ui, sans-serif; white-space: pre-wrap; overflow-y: auto; cursor: text; }
textarea::placeholder { color: #a1a1aa; }
.foot { display: flex; align-items: center; gap: 6px; padding: 6px 8px 8px 10px; }
.foot .keys { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #71717a; font-size: 11px; }
.foot button.ghost { color: inherit; }
.foot button.ghost:hover { background: rgba(127,127,127,.14); }
.foot button.primary { background: var(--a); color: #fff; }
.foot button.primary:hover { background: color-mix(in srgb, var(--a) 88%, black); }
.foot button.secondary { background: rgba(127,127,127,.16); color: inherit; }
.foot button.secondary:hover { background: rgba(127,127,127,.24); }
.foot button[disabled] { opacity: .5; pointer-events: none; }
.toast { font: 12px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; position: fixed; left: 50%; bottom: 18px; transform: translateX(-50%); max-width: calc(100vw - 32px); padding: 8px 12px; border-radius: 8px; background: rgba(24,24,27,.94); color: #fafafa; box-shadow: 0 8px 24px rgba(0,0,0,.3); pointer-events: auto; font-size: 12px; }
.toast code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #93c5fd; }
`;

/** The pointer icon of the toolbar (lucide mouse-pointer-click). */
const POINTER_ICON =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4.1 12 6"/><path d="m5.1 8-2.9-.8"/><path d="m6 12-1.9 2"/><path d="M7.2 2.2 8 5.1"/><path d="M9.037 9.69a.498.498 0 0 1 .653-.653l11 4.5a.5.5 0 0 1-.074.949l-4.349 1.041a1 1 0 0 0-.74.739l-1.04 4.35a.5.5 0 0 1-.95.074z"/></svg>';
const X_ICON =
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';

let session: { teardown: (notify: boolean) => void } | null = null;
/** The parent's origin and nonce while a session started by the parent runs ('' otherwise). */
let parentOrigin = '';
let sessionNonce = '';

/** Six random hex characters. */
function randomHex(): string {
    const b = new Uint8Array(3);
    crypto.getRandomValues(b);
    return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/**
 * Posts a message of the running session to the frame around this page (Forge, or the stage relaying to it): only
 * to the origin that started the session, with its nonce. Nothing goes out without a session started by the parent.
 * @param msg the op and its fields
 */
function toParent(msg: Record<string, unknown>): void {
    if (window.parent === window || !parentOrigin || !sessionNonce) return;
    window.parent.postMessage({ ...msg, type: ANNOTATE_MESSAGE, nonce: sessionNonce }, parentOrigin);
}

/**
 * Whether this page is inside Forge's Preview, where annotations start from Forge's toolbar. The component stage
 * wraps the page in its own iframe, so a page whose parent is the stage is in Forge only when the stage is framed.
 * @returns true in Forge's Preview, false in a plain browser tab (with or without the stage)
 */
export function inForgePreview(): boolean {
    if (window.parent === window) return false;
    try {
        const parent = window.parent as any;
        if (parent.__RPF_STAGE__) return parent.parent !== parent;
    } catch {
        // A cross-origin parent: Forge.
    }
    return true;
}

/** Where the dev host keeps placements right now (the structure can change between rebuilds). */
function sources(): PlacementSources {
    const b = boot();
    const components: PlacementSources['components'] = {};
    for (const [id, c] of Object.entries(b.components || {}))
        components[id] = { name: c.name, kind: c.kind, source: c.source };
    return {
        portal: b.regions || {},
        page: pageStore.get().regions || {},
        panels: (b.panels || []).map((p) => ({ regions: p.regions || {} })),
        components,
    };
}

/** The main region's scroller (the portal scrolls inside it rather than the window). */
function mainScroller(): Element | null {
    const root = host.shadow;
    let el: Element | null = root ? root.querySelector('[data-rp-region="main"]') : null;
    while (el) {
        const cs = getComputedStyle(el);
        if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight) return el;
        el = el.parentElement;
    }
    return null;
}

/** The scroll position now (window and main scroller). */
function scrollNow(): { x: number; y: number; main: number } {
    return { x: window.scrollX, y: window.scrollY, main: mainScroller()?.scrollTop || 0 };
}

/** A DOMRect as a plain rectangle. */
function rectOf(el: Element): AnnotationRect {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
}

/**
 * The element under a point, inside open shadow roots (T3 pickElementAtPoint): hit testing retargets shadow content
 * to its host, so it descends; the overlay, the rpf dock and the page's root elements never count.
 * @param scope the document or a shadow root
 * @param x viewport x
 * @param y viewport y
 * @param skip elements to ignore
 */
function pickAt(scope: Document | ShadowRoot, x: number, y: number, skip: (el: Element) => boolean): Element | null {
    for (const el of scope.elementsFromPoint(x, y)) {
        if (scope !== document && !(scope as ShadowRoot).contains(el)) continue;
        if (skip(el)) continue;
        if (el.shadowRoot) {
            const inner = pickAt(el.shadowRoot, x, y, skip);
            if (inner) return inner;
            continue;
        }
        return el;
    }
    return null;
}

/**
 * Whether an element may be picked on this page: anywhere on a portal page; on the component stage's page only
 * inside the stage frame (`[data-rp-stage]`, the component's rendered area), never the frame itself or its padding.
 * Looked up per call: a structure rebuild re-renders the frame.
 * @param el the element under the pointer
 */
function inStage(el: Element): boolean {
    if (!boot().stage) return true;
    const root = host.shadow?.querySelector('[data-rp-stage]');
    if (!root || el === root) return false;
    for (let cur: ElementLike | null = el as unknown as ElementLike; cur; cur = parentAcross(cur))
        if ((cur as unknown) === root) return true;
    return false;
}

/** The placement root around an element (Alt: the whole widget), or the element itself. */
function placementRoot(el: Element): Element {
    for (let cur: ElementLike | null = el as unknown as ElementLike; cur; cur = parentAcross(cur))
        if (cur.getAttribute('data-rp-placement')) return cur as unknown as Element;
    return el;
}

/** Placements whose roots overlap a region (at least a quarter of the smaller box), outermost first. */
function placementsIn(rect: AnnotationRect, s: PlacementSources): AnnotationPlacement[] {
    const root = host.shadow;
    if (!root) return [];
    const out: AnnotationPlacement[] = [];
    for (const el of Array.from(root.querySelectorAll('[data-rp-placement]'))) {
        const r = el.getBoundingClientRect();
        const w = Math.min(r.right, rect.x + rect.width) - Math.max(r.left, rect.x);
        const h = Math.min(r.bottom, rect.y + rect.height) - Math.max(r.top, rect.y);
        if (w <= 0 || h <= 0) continue;
        const smaller = Math.min(r.width * r.height, rect.width * rect.height) || 1;
        if ((w * h) / smaller < 0.25) continue;
        const ctx = portalContext(el as unknown as ElementLike, s);
        if (ctx?.placement && !out.some((p) => p.id === ctx.placement!.id)) out.push(ctx.placement);
    }
    return out.slice(0, 20);
}

/**
 * Everything the record says about one element: its selector, HTML, styles, text, React component and the portal
 * context (component, placement, region, blocks around it, embed).
 * @param el the element
 * @param s where placements are
 */
function captureElement(el: Element, s: PlacementSources) {
    const like = el as unknown as ElementLike;
    const cs = getComputedStyle(el);
    const html = el.outerHTML;
    return {
        tagName: el.tagName.toLowerCase(),
        selector: selectorFor(like),
        htmlPreview: html.length > 4000 ? html.slice(0, 4000) : html,
        componentName: reactComponentName(el),
        styles: styleLines((p) => cs.getPropertyValue(p)),
        text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160),
        portal: portalContext(like, s),
    };
}

/**
 * Starts annotating (a running session is replaced).
 * @param o who receives the result, and whether it may be sent right away
 */
function start(o: StartOptions): void {
    session?.teardown(false);
    let finished = false;
    // The structure as the session starts (hover runs on every pointer move; the submit reads it fresh).
    const s0 = sources();
    const picked = new Map<Element, Picked>();
    const marked: Marked[] = [];
    let seq = 0;

    const hostEl = document.createElement('rpf-annotate');
    hostEl.style.cssText = 'position:fixed;inset:0;z-index:2147483646;pointer-events:none;';
    const shadow = hostEl.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    const layer = document.createElement('div');
    layer.className = 'layer' + (host.element?.classList.contains('dark') ? ' dark' : '');
    shadow.append(style, layer);
    document.documentElement.appendChild(hostEl);
    const cursor = document.createElement('style');
    cursor.textContent = 'html, body, rp-dev-portal { cursor: crosshair !important; }';
    document.head.appendChild(cursor);
    // The portal's own elements show their cursors inside its shadow root; one rule there makes them a crosshair too.
    const innerCursor = document.createElement('style');
    innerCursor.textContent = '* { cursor: crosshair !important; }';
    host.shadow?.appendChild(innerCursor);

    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, html?: string) => {
        const n = document.createElement(tag);
        n.className = cls;
        if (html !== undefined) n.innerHTML = html;
        return n;
    };
    const placeBox = make('div', 'box place');
    const hoverBox = make('div', 'box hover');
    const chip = make('div', 'chip');
    const marquee = make('div', 'box region');
    layer.append(placeBox, hoverBox, marquee, chip);

    const toolbar = make('div', 'toolbar');
    toolbar.innerHTML = `${POINTER_ICON}<span class="hint"><b>Point at it</b> · click an element, drag a box · Shift adds · Alt picks the whole widget</span>`;
    const stop = make('button', '', 'Cancel');
    stop.title = 'Stop annotating (Esc)';
    toolbar.appendChild(stop);
    layer.appendChild(toolbar);

    const editor = make('div', 'editor');
    const targets = make('div', 'targets');
    const comment = document.createElement('textarea');
    comment.placeholder = 'Describe the change…';
    comment.rows = 2;
    const foot = make('div', 'foot');
    const keys = make('span', 'keys');
    keys.textContent =
        o.mode === 'save'
            ? 'Enter saves · Shift+Enter new line'
            : o.send
              ? 'Enter adds to chat · Ctrl+Enter sends'
              : 'Enter adds to chat · Shift+Enter new line';
    const cancel = make('button', 'ghost', 'Cancel');
    const attach = make('button', o.send ? 'secondary' : 'primary', o.mode === 'save' ? 'Save' : 'Add to chat');
    attach.title = o.mode === 'save' ? 'Save to the workspace (Enter)' : 'Add to the chat composer (Enter)';
    const send = make('button', 'primary', 'Send');
    send.title = 'Send now (Ctrl/Cmd+Enter)';
    foot.append(keys, cancel, attach);
    if (o.mode === 'forge' && o.send) foot.appendChild(send);
    editor.append(targets, comment, foot);
    layer.appendChild(editor);

    /** Shows a box at a rectangle (hidden when empty). */
    const placeAt = (node: HTMLElement, r: AnnotationRect) => {
        if (r.width <= 0 || r.height <= 0) {
            node.style.display = 'none';
            return;
        }
        node.style.display = 'block';
        node.style.transform = `translate(${r.x}px, ${r.y}px)`;
        node.style.width = `${r.width}px`;
        node.style.height = `${r.height}px`;
    };
    /** A number badge at a box's top-right corner. */
    const badgeAt = (node: HTMLElement, r: AnnotationRect) => {
        node.style.display = r.width > 0 ? 'block' : 'none';
        node.style.transform = `translate(${Math.max(2, r.x + r.width - 10)}px, ${Math.max(2, r.y - 9)}px)`;
    };
    /** A region's rectangle now, following the content since it was drawn. */
    const regionNow = (m: Marked): AnnotationRect => {
        const n = scrollNow();
        return {
            ...m.rect,
            x: m.rect.x - (n.x - m.scroll.x),
            y: m.rect.y - (n.y - m.scroll.y) - (n.main - m.scroll.main),
        };
    };
    /** The chip for an element: component name, region badge, element description. */
    const showChip = (el: Element, r: AnnotationRect) => {
        const ctx = portalContext(el as unknown as ElementLike, s0);
        const p = ctx?.placement;
        chip.classList.toggle('portal', p?.scope === 'portal');
        placeBox.classList.toggle('portal', p?.scope === 'portal');
        hoverBox.classList.toggle('portal', p?.scope === 'portal');
        chip.innerHTML = '';
        if (p) {
            const b = document.createElement('b');
            b.textContent = p.name || p.component;
            chip.appendChild(b);
            if (p.region) chip.appendChild(make('span', 'badge')).textContent = p.region;
            if (p.scope === 'portal') chip.appendChild(make('span', 'badge')).textContent = 'portal-wide';
        }
        chip.appendChild(make('span', 'tag')).textContent = describeElement(el as unknown as ElementLike);
        chip.style.display = 'flex';
        const y = r.y > 22 ? r.y - 20 : r.y + 2;
        chip.style.transform = `translate(${Math.max(2, Math.min(r.x, window.innerWidth - 200))}px, ${Math.max(2, y)}px)`;
    };
    const hideHover = () => {
        hoverBox.style.display = 'none';
        placeBox.style.display = 'none';
        chip.style.display = 'none';
    };

    /** Redraws picked elements, regions and the editor (scroll, resize, changes). */
    const repaint = () => {
        let n = 0;
        for (const p of picked.values()) {
            n++;
            const r = p.el.isConnected ? rectOf(p.el) : { x: 0, y: 0, width: 0, height: 0 };
            placeAt(p.box, r);
            p.num.textContent = String(n);
            badgeAt(p.num, r);
        }
        marked.forEach((m, i) => {
            const r = regionNow(m);
            placeAt(m.box, r);
            m.num.textContent = `R${i + 1}`;
            badgeAt(m.num, r);
        });
        layoutEditor();
    };

    /** Lists the targets in the editor (each removable) and shows or hides it. */
    const refreshTargets = () => {
        targets.innerHTML = '';
        let n = 0;
        for (const p of picked.values()) {
            n++;
            const ctx = portalContext(p.el as unknown as ElementLike, s0);
            const name = ctx?.placement ? ctx.placement.name || ctx.placement.component : '';
            const label = `${n} · ${name ? name + ' · ' : ''}${describeElement(p.el as unknown as ElementLike)}`;
            targets.appendChild(targetChip(label, () => drop(p.el)));
        }
        marked.forEach((m, i) =>
            targets.appendChild(
                targetChip(`R${i + 1} · region ${Math.round(m.rect.width)}×${Math.round(m.rect.height)}`, () => {
                    const at = marked.indexOf(m);
                    if (at >= 0) marked.splice(at, 1);
                    m.box.remove();
                    m.num.remove();
                    refreshTargets();
                })
            )
        );
        const any = picked.size > 0 || marked.length > 0;
        editor.style.display = any ? 'flex' : 'none';
        attach.toggleAttribute('disabled', !any);
        send.toggleAttribute('disabled', !any);
        repaint();
        if (any) comment.focus({ preventScroll: true });
    };
    /** One removable target in the editor. */
    const targetChip = (label: string, onRemove: () => void) => {
        const t = make('span', 'target');
        const text = document.createElement('span');
        text.textContent = label;
        text.title = label;
        const x = make('button', '', X_ICON);
        x.setAttribute('aria-label', `Remove ${label}`);
        x.addEventListener('click', onRemove);
        t.append(text, x);
        return t;
    };

    /** Places the editor below the targets, or above them, inside the viewport. */
    const layoutEditor = () => {
        if (editor.style.display === 'none') return;
        const rects = [...Array.from(picked.values()).map((p) => rectOf(p.el)), ...marked.map(regionNow)].filter(
            (r) => r.width > 0
        );
        if (!rects.length) return;
        const left = Math.min(...rects.map((r) => r.x));
        const top = Math.min(...rects.map((r) => r.y));
        const bottom = Math.max(...rects.map((r) => r.y + r.height));
        const w = editor.offsetWidth || 360;
        const h = editor.offsetHeight || 150;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        let y = bottom + 10;
        if (y + h > vh - 8) y = top - h - 10;
        if (y < 56) y = Math.max(56, Math.min(vh - h - 8, bottom + 10));
        const x = Math.max(8, Math.min(left, vw - w - 8));
        editor.style.transform = `translate(${x}px, ${Math.max(8, Math.min(y, vh - h - 8))}px)`;
    };

    const add = (el: Element) => {
        const p: Picked = { id: `element-${++seq}`, el, box: make('div', 'box sel'), num: make('div', 'num') };
        const scope = portalContext(el as unknown as ElementLike, s0)?.placement?.scope;
        if (scope === 'portal') {
            p.box.classList.add('portal');
            p.num.classList.add('portal');
        }
        layer.insertBefore(p.box, chip);
        layer.insertBefore(p.num, chip);
        picked.set(el, p);
    };
    const drop = (el: Element) => {
        const p = picked.get(el);
        if (!p) return;
        p.box.remove();
        p.num.remove();
        picked.delete(el);
        refreshTargets();
    };
    /** T3 toggleSelected: a picked element is dropped; otherwise it replaces the picks, or joins them with Shift. */
    const toggle = (el: Element, additive: boolean) => {
        if (picked.has(el)) return drop(el);
        if (!additive) for (const p of Array.from(picked.values())) drop(p.el);
        add(el);
        refreshTargets();
    };

    const isOverlay = (e: Event) => e.composedPath().includes(hostEl);
    const skip = (el: Element) =>
        el === hostEl ||
        el === document.documentElement ||
        el === document.body ||
        el.matches('[data-rp-overlay], [data-rpf-dock], .rp-dev-mount') ||
        !!el.closest('[data-rpf-dock]');
    const targetAt = (e: MouseEvent): Element | null => {
        const el = pickAt(document, e.clientX, e.clientY, skip);
        if (!el || !inStage(el)) return null;
        return e.altKey ? placementRoot(el) : el;
    };

    let down: { x: number; y: number; shift: boolean; alt: boolean } | null = null;
    let dragging = false;

    const onMove = (e: PointerEvent) => {
        if (isOverlay(e)) return hideHover();
        if (down) {
            if (!dragging && Math.hypot(e.clientX - down.x, e.clientY - down.y) > DRAG_PX) dragging = true;
            if (dragging) {
                hideHover();
                placeAt(marquee, {
                    x: Math.min(down.x, e.clientX),
                    y: Math.min(down.y, e.clientY),
                    width: Math.abs(e.clientX - down.x),
                    height: Math.abs(e.clientY - down.y),
                });
            }
            return;
        }
        const el = targetAt(e);
        if (!el) return hideHover();
        const r = rectOf(el);
        placeAt(hoverBox, r);
        const root = placementRoot(el);
        if (root !== el) placeAt(placeBox, rectOf(root));
        else placeBox.style.display = 'none';
        showChip(el, r);
    };
    const onDown = (e: PointerEvent) => {
        if (e.button !== 0 || isOverlay(e)) return;
        e.preventDefault();
        e.stopPropagation();
        down = { x: e.clientX, y: e.clientY, shift: e.shiftKey, alt: e.altKey };
        dragging = false;
    };
    const onUp = (e: PointerEvent) => {
        if (!down || isOverlay(e)) {
            down = null;
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        const start = down;
        down = null;
        if (dragging) {
            dragging = false;
            marquee.style.display = 'none';
            const rect = {
                x: Math.min(start.x, e.clientX),
                y: Math.min(start.y, e.clientY),
                width: Math.abs(e.clientX - start.x),
                height: Math.abs(e.clientY - start.y),
            };
            if (rect.width < 3 || rect.height < 3) return;
            const m: Marked = {
                id: `region-${++seq}`,
                rect,
                scroll: scrollNow(),
                box: make('div', 'box region'),
                num: make('div', 'num'),
            };
            layer.insertBefore(m.box, chip);
            layer.insertBefore(m.num, chip);
            marked.push(m);
            refreshTargets();
            return;
        }
        const el = targetAt(e);
        if (el) toggle(el, start.shift);
    };
    // Clicks (and the mouse events around them) never reach the page while annotating.
    const hold = (e: Event) => {
        if (isOverlay(e)) return;
        e.preventDefault();
        e.stopPropagation();
    };
    const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && !e.isComposing) {
            e.preventDefault();
            e.stopPropagation();
            teardown(true);
        }
    };
    const onScroll = () => {
        hideHover();
        repaint();
    };

    comment.addEventListener('keydown', (e) => {
        // T3 resolveAnnotationSubmission: Enter attaches, Ctrl/Cmd+Enter sends, Shift+Enter is a new line.
        if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
        e.preventDefault();
        if (e.metaKey || e.ctrlKey) {
            if (o.mode === 'forge' && o.send) submit('send');
        } else submit('attach');
    });
    comment.addEventListener('input', layoutEditor);
    attach.addEventListener('click', () => submit('attach'));
    send.addEventListener('click', () => submit('send'));
    cancel.addEventListener('click', () => teardown(true));
    stop.addEventListener('click', () => teardown(true));

    /** Builds the annotation (T3 submitAnnotation) and hands it to the host. */
    const submit = (submission: Submission) => {
        if (finished || (!picked.size && !marked.length)) return;
        const s = sources();
        const b = boot();
        const scroll = scrollNow();
        const width = window.innerWidth;
        const raw: Annotation = {
            version: 1,
            id: annotationId(new Date(), randomHex()),
            pageUrl: location.href,
            pageTitle: document.title.trim() || null,
            route: pageStore.get().path || '',
            portal: b.portal?.slug || null,
            layout:
                pageStore.get().resolved?.variant?.layout || pageStore.get().resolved?.page.layout || b.layout || null,
            comment: comment.value.trim(),
            viewport: {
                width,
                height: window.innerHeight,
                device: deviceOf(width),
                theme: host.element?.classList.contains('dark') ? 'dark' : 'light',
                devicePixelRatio: window.devicePixelRatio || 1,
                scrollX: Math.round(scroll.x),
                scrollY: Math.round(scroll.y),
                mainScrollTop: Math.round(scroll.main),
            },
            elements: Array.from(picked.values()).map((p) => ({
                id: p.id,
                element: captureElement(p.el, s),
                rect: rectOf(p.el),
            })),
            regions: marked.map((m) => {
                const rect = regionNow(m);
                return { id: m.id, rect, placements: placementsIn(rect, s) };
            }),
            screenshot: null,
            createdAt: new Date().toISOString(),
        };
        const annotation = normalizeAnnotation(raw);
        if (!annotation) return;
        // The result goes out before the teardown, which ends the session (and its nonce).
        if (o.mode === 'forge') toParent({ op: 'submit', submission, annotation });
        else void saveToWorkspace(annotation);
        teardown(false);
    };

    const listeners: [string, EventListener, AddEventListenerOptions][] = [
        ['pointermove', onMove as EventListener, { capture: true, passive: true }],
        ['pointerdown', onDown as EventListener, { capture: true }],
        ['pointerup', onUp as EventListener, { capture: true }],
        ['mousedown', hold, { capture: true }],
        ['mouseup', hold, { capture: true }],
        ['click', hold, { capture: true }],
        ['dblclick', hold, { capture: true }],
        ['contextmenu', hold, { capture: true }],
        ['keydown', onKey as EventListener, { capture: true }],
        ['scroll', onScroll, { capture: true, passive: true }],
        ['resize', onScroll, { passive: true }],
    ];
    for (const [type, fn, opts] of listeners) window.addEventListener(type, fn, opts);

    /** Ends the session (and tells the host when the user cancelled). */
    const teardown = (notify: boolean) => {
        if (finished) return;
        finished = true;
        for (const [type, fn, opts] of listeners) window.removeEventListener(type, fn, opts);
        hostEl.remove();
        cursor.remove();
        innerCursor.remove();
        session = null;
        toParent({ op: 'state', active: false });
        if (notify) toParent({ op: 'cancel' });
        parentOrigin = '';
        sessionNonce = '';
    };
    session = { teardown };
    toParent({ op: 'state', active: true });
}

/** Saves an annotation to the workspace (rpf dev without Forge) and says where it went. */
async function saveToWorkspace(annotation: Annotation): Promise<void> {
    let text = '';
    try {
        const r = await fetch('/__rpf/annotations', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(annotation),
        });
        const j = await r.json().catch(() => ({}));
        text = r.ok
            ? `Saved annotation <code>${annotation.id}</code>: ask your agent to read it (annotation_read, or rpf annotations show ${annotation.id}).`
            : `Could not save the annotation: ${String((j && j.error) || r.status)}`;
    } catch (e) {
        text = `Could not save the annotation: ${String((e as Error).message || e)}`;
    }
    const hostEl = document.createElement('rpf-annotate');
    hostEl.style.cssText = 'position:fixed;inset:0;z-index:2147483646;pointer-events:none;';
    const shadow = hostEl.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = text
        .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
        .replace(/&lt;code&gt;/g, '<code>')
        .replace(/&lt;\/code&gt;/g, '</code>');
    shadow.append(style, toast);
    document.documentElement.appendChild(hostEl);
    setTimeout(() => hostEl.remove(), 8000);
}

/**
 * Installs annotation mode (once per page): the parent frame's messages (Forge's Preview, directly or through the
 * component stage) and `window.__RPF_ANNOTATE__` for the dock and scripts.
 */
export function installAnnotate(): void {
    const w = window as any;
    if (w.__RPF_ANNOTATE__) return;
    w.__RPF_ANNOTATE__ = {
        version: 2,
        /**
         * Starts annotating to the workspace (the dock's Annotate). Forge's sessions start only by its message, so a
         * script can't open one that posts to the parent.
         */
        start: () => start({ mode: 'save' }),
        cancel: () => session?.teardown(true),
        active: () => !!session,
        /** In Forge's Preview: annotations go to its composer, not the workspace. */
        embedded: inForgePreview,
    };
    window.addEventListener('message', (e: MessageEvent) => {
        if (window.parent === window) return;
        const begin = acceptAnnotateStart(e, window.parent, location.origin);
        if (begin) {
            // A session already running ends quietly under its own nonce, before the new one takes over.
            session?.teardown(false);
            parentOrigin = e.origin;
            sessionNonce = begin.nonce;
            start({ mode: 'forge', send: !!begin.send });
            return;
        }
        const m = acceptAnnotateMessage(e, {
            origin: parentOrigin,
            source: window.parent,
            nonce: sessionNonce || null,
        });
        if (m?.op === 'cancel') session?.teardown(false);
    });
}
