import type { DevPlacement } from '@quixomatic/rpf-core/dev/protocol.ts';
import { boot, host } from './host.ts';

/**
 * Placement instance CSS, written from the public docs (concepts/placements-and-blocks.md "Instance styling",
 * authoring/options.md `x-css-var`): style tokens, the placement's grid layout and block options marked `x-css-var`
 * become declarations scoped to `[data-rp-placement="<id>"][data-rp-placement]`, with `tablet` / `mobile`
 * overrides as container queries on the page frame (`rp-page`). On the instance the server compiles this into the
 * placement's `instance_css`; the dev host compiles it in the page from portal.mjs. Unlayered, so it wins over
 * utilities, as on the instance.
 */

/** Style token → CSS property (the documented allowlist; anything else is ignored). */
const STYLE_PROPS: Record<string, string[]> = {
    padding: ['padding'],
    paddingX: ['padding-left', 'padding-right'],
    paddingY: ['padding-top', 'padding-bottom'],
    margin: ['margin'],
    marginX: ['margin-left', 'margin-right'],
    marginY: ['margin-top', 'margin-bottom'],
    background: ['background'],
    color: ['color'],
    border: ['border'],
    borderColor: ['border-color'],
    radius: ['border-radius'],
    shadow: ['box-shadow'],
    minHeight: ['min-height'],
    maxWidth: ['max-width'],
    width: ['width'],
    gap: ['gap'],
    opacity: ['opacity'],
    textAlign: ['text-align'],
    overflow: ['overflow'],
};

/** Theme color names that resolve to their token (bare `muted` → `var(--muted)`). */
const THEME_COLORS = new Set([
    'background',
    'foreground',
    'card',
    'card-foreground',
    'popover',
    'primary',
    'primary-foreground',
    'secondary',
    'secondary-foreground',
    'muted',
    'muted-foreground',
    'accent',
    'accent-foreground',
    'destructive',
    'border',
    'input',
    'ring',
    'success',
    'warning',
    'info',
    'chart-1',
    'chart-2',
    'chart-3',
    'chart-4',
    'chart-5',
    'sidebar',
]);

/** A value is safe inside a declaration (no braces, semicolons, comments or angle brackets). */
function safe(v: unknown): string | null {
    if (v === undefined || v === null || v === '') return null;
    const s = String(v).trim();
    if (!s || /[{};<>]|\/\*|\*\/|\\/.test(s) || s.length > 300) return null;
    return s;
}

/** Declarations for one level (base, tablet or mobile) of the three inputs. */
function declarations(
    style: Record<string, unknown>,
    layout: Record<string, unknown>,
    options: Record<string, unknown>,
    cssVars: Record<string, string>
): string[] {
    const out: string[] = [];
    for (const [k, props] of Object.entries(STYLE_PROPS)) {
        let v = safe(style[k]);
        if (v === null) continue;
        if ((k === 'background' || k === 'color' || k === 'borderColor') && THEME_COLORS.has(v)) v = `var(--${v})`;
        for (const p of props) out.push(`${p}: ${v}`);
    }
    const span = layout.colSpan;
    if (span === 'full') out.push('grid-column: 1 / -1');
    else if (typeof span === 'number' || /^\d+$/.test(String(span || ''))) {
        const n = Math.max(1, Math.min(48, parseInt(String(span), 10)));
        out.push(
            layout.colStart
                ? `grid-column: ${parseInt(String(layout.colStart), 10)} / span ${n}`
                : `grid-column: span ${n} / span ${n}`
        );
    } else if (layout.colStart) out.push(`grid-column-start: ${parseInt(String(layout.colStart), 10)}`);
    if (layout.rowSpan) {
        const n = Math.max(1, Math.min(48, parseInt(String(layout.rowSpan), 10)));
        out.push(
            layout.rowStart
                ? `grid-row: ${parseInt(String(layout.rowStart), 10)} / span ${n}`
                : `grid-row: span ${n} / span ${n}`
        );
    } else if (layout.rowStart) out.push(`grid-row-start: ${parseInt(String(layout.rowStart), 10)}`);
    if (layout.order !== undefined && /^-?\d+$/.test(String(layout.order))) out.push(`order: ${layout.order}`);
    const as = safe(layout.alignSelf);
    if (as) out.push(`align-self: ${as}`);
    const js = safe(layout.justifySelf);
    if (js) out.push(`justify-self: ${js}`);
    for (const [opt, name] of Object.entries(cssVars)) {
        const raw = options[opt];
        // Arrays of { size } (columns' tracks) join with spaces.
        const v = Array.isArray(raw)
            ? safe(raw.map((x: any) => (x && typeof x === 'object' ? x.size : x)).join(' '))
            : safe(raw);
        if (v !== null) out.push(`${name}: ${v}`);
    }
    return out;
}

/** The sub-object for a breakpoint, or {}. */
const at = (o: Record<string, unknown>, k: 'tablet' | 'mobile') =>
    o && typeof o[k] === 'object' && o[k] ? (o[k] as Record<string, unknown>) : {};

/** The instance CSS of one placement ('' when it has none). */
export function instanceCss(p: DevPlacement, options: Record<string, unknown>): string {
    const meta = boot().components[p.component];
    const cssVars = (meta && meta.cssVars) || {};
    const sel = `[data-rp-placement="${p.id.replace(/"/g, '')}"][data-rp-placement]`;
    const parts: string[] = [];
    const base = declarations(p.style || {}, p.layout || {}, options || {}, cssVars);
    if (base.length) parts.push(`${sel} { ${base.join('; ')} }`);
    for (const [k, max] of [
        ['tablet', 1023],
        ['mobile', 639],
    ] as const) {
        const d = declarations(at(p.style, k), at(p.layout, k), at(options, k), cssVars);
        if (d.length) parts.push(`@container rp-page (max-width: ${max}px) { ${sel} { ${d.join('; ')} } }`);
    }
    return parts.join('\n');
}

/* ---------------- One <style> for all mounted placements ---------------- */

const mounted = new Map<string, { css: string; count: number }>();
let node: HTMLStyleElement | null = null;
let scheduled = false;

/** Rewrites the shared style element (batched per frame). */
function flush(): void {
    scheduled = false;
    if (!host.shadow) return;
    if (!node) {
        node = document.createElement('style');
        node.setAttribute('data-rp-instances', '');
        host.shadow.appendChild(node);
    }
    const text = Array.from(mounted.values())
        .map((m) => m.css)
        .filter(Boolean)
        .join('\n');
    if (node.textContent !== text) node.textContent = text;
}

/** Adds a placement's CSS while it's mounted; returns the release function. */
export function useInstanceCssRef(id: string, css: string): () => void {
    const cur = mounted.get(id);
    if (cur) {
        cur.count++;
        cur.css = css;
    } else mounted.set(id, { css, count: 1 });
    if (!scheduled) {
        scheduled = true;
        queueMicrotask(flush);
    }
    return () => {
        const m = mounted.get(id);
        if (!m) return;
        m.count--;
        if (m.count <= 0) mounted.delete(id);
        if (!scheduled) {
            scheduled = true;
            queueMicrotask(flush);
        }
    };
}
