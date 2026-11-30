import type { DevPlacement } from '@quixomatic/rpf-core/dev/protocol.ts';
import type { AnnotationPlacement, AnnotationPortalContext } from '@quixomatic/rpf-core/annotations/annotation.ts';

/**
 * What the dev host knows about an element the user pointed at (preview annotations, .plans/forge-portal-builder.md
 * §7.6): a selector that finds it again across the portal's shadow root, the placements around it (the innermost
 * one, then the blocks it sits in), which component rendered it and where that component and placement are defined.
 * Pure over a minimal element shape, so the unit tests run it on plain objects; annotate.ts gives it real elements.
 */

/** The parts of an element these helpers read. */
export interface ElementLike {
    tagName: string;
    id?: string;
    parentElement: ElementLike | null;
    /** A shadow root's host is reached through its parentNode. */
    parentNode?: { host?: ElementLike } | ElementLike | null;
    assignedSlot?: ElementLike | null;
    children?: ArrayLike<ElementLike>;
    getAttribute(name: string): string | null;
}

/**
 * The parent across shadow boundaries and slots (the slot an element is assigned to, its parent element, or the host
 * of the shadow root it is the top of).
 * @param el the element
 */
export function parentAcross(el: ElementLike): ElementLike | null {
    if (el.assignedSlot) return el.assignedSlot;
    if (el.parentElement) return el.parentElement;
    const p = el.parentNode as { host?: ElementLike } | null | undefined;
    return (p && p.host) || null;
}

/** Escapes a value for a double-quoted attribute selector. */
function cssString(v: string): string {
    return v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** Ids React makes (`:r1:`, `«r1»`) change between renders: never anchor on them. */
const STABLE_ID = /^[A-Za-z][\w-]{0,80}$/;
/** Generated ids that pass that pattern: React's `_r_5_` (useId in 19.2) and the UI kits' prefixes around it. */
const GENERATED_ID = /_r_[0-9a-z]+_|^(base-ui|radix|react-aria|headlessui|mui)-/i;

/** Whether an id is one to anchor a selector on (written by the author, not generated). */
const stableId = (id: string | undefined): id is string => !!id && STABLE_ID.test(id) && !GENERATED_ID.test(id);

/**
 * A selector that finds the element again (DevPage.locate / dev_inspect find match it against every element across
 * open shadow roots): anchored at the nearest placement root (`[data-rp-placement="…"]`), region, or stable id, then
 * a `tag:nth-of-type(n)` step per level. Stays inside the element's own shadow root.
 * @param el the element
 * @param maxDepth the most steps below the anchor (default 12)
 */
export function selectorFor(el: ElementLike, maxDepth = 12): string {
    const steps: string[] = [];
    let cur: ElementLike | null = el;
    for (let depth = 0; cur && depth <= maxDepth; depth++) {
        const placement = cur.getAttribute('data-rp-placement');
        if (placement) return [`[data-rp-placement="${cssString(placement)}"]`, ...steps].join(' > ');
        const region = cur.getAttribute('data-rp-region');
        if (region) return [`[data-rp-region="${cssString(region)}"]`, ...steps].join(' > ');
        if (stableId(cur.id)) return [`#${cur.id}`, ...steps].join(' > ');
        const tag = cur.tagName.toLowerCase();
        const parent: ElementLike | null = cur.parentElement;
        if (!parent) {
            steps.unshift(tag);
            break;
        }
        const same = Array.from(parent.children || []).filter((c) => c.tagName === cur!.tagName);
        steps.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(cur) + 1})` : tag);
        cur = parent;
    }
    return steps.join(' > ');
}

/** Where the dev host keeps placements: the portal's regions, the page's, and each side panel's. */
export interface PlacementSources {
    portal: Record<string, DevPlacement[]>;
    page: Record<string, DevPlacement[]>;
    panels: { regions: Record<string, DevPlacement[]> }[];
    /** Component names and kinds by unique id. */
    components: Record<string, { name: string; kind: string; source: 'workspace' | 'library' }>;
}

/**
 * Finds a placement by id in the portal, page and panel regions (and inside blocks, by drop zone).
 * @param id the placement id (the `data-rp-placement` value)
 * @param s where placements are
 */
export function findPlacement(id: string, s: PlacementSources): AnnotationPlacement | null {
    const visit = (
        list: Record<string, DevPlacement[]> | undefined,
        scope: AnnotationPlacement['scope']
    ): AnnotationPlacement | null => {
        for (const [region, items] of Object.entries(list || {}))
            for (const p of items || []) {
                if (p.id === id) {
                    const c = s.components[p.component];
                    return {
                        id: p.id,
                        unit: p.unit || null,
                        component: p.component,
                        name: (c && c.name) || null,
                        region,
                        scope,
                    };
                }
                const inner = visit(p.children, 'block');
                if (inner) return inner;
            }
        return null;
    };
    return (
        visit(s.page, 'page') ||
        visit(s.portal, 'portal') ||
        s.panels.reduce<AnnotationPlacement | null>((hit, panel) => hit || visit(panel.regions, 'panel'), null)
    );
}

/**
 * The portal context of an element: walks up across shadow roots collecting placement roots (innermost first) and
 * the nearest embedded widget, then resolves them against the structure. A placement the structure doesn't list (a
 * page being rebuilt) still names its component from `data-rp-widget`.
 * @param el the element
 * @param s where placements are
 */
export function portalContext(el: ElementLike, s: PlacementSources): AnnotationPortalContext | null {
    const chain: AnnotationPlacement[] = [];
    let embed: string | null = null;
    for (let cur: ElementLike | null = el, i = 0; cur && i < 200; cur = parentAcross(cur), i++) {
        if (!embed && cur.getAttribute('data-rp-embed')) embed = cur.getAttribute('data-rp-component');
        const id = cur.getAttribute('data-rp-placement');
        if (!id || chain.some((p) => p.id === id)) continue;
        const found = findPlacement(id, s);
        const component = cur.getAttribute('data-rp-widget') || cur.getAttribute('data-rp-loading') || '';
        if (found) chain.push(found);
        else if (component)
            chain.push({
                id,
                unit: null,
                component,
                name: s.components[component]?.name || null,
                region: null,
                scope: null,
            });
    }
    if (!chain.length && !embed) return null;
    const placement = chain[0] || null;
    const meta = placement ? s.components[placement.component] : undefined;
    return {
        placement,
        within: chain.slice(1),
        kind: meta ? meta.kind : null,
        source: meta ? meta.source : null,
        embed,
    };
}

/** React's own wrappers and the dev host's: skipped when naming the component an element belongs to. */
const INTERNAL = new Set([
    'ComponentBoundary',
    'PlacementView',
    'Placements',
    'Region',
    'Fragment',
    'Suspense',
    'StrictMode',
]);

/**
 * The nearest named React component above an element's fiber (T3's componentName from React internals).
 * @param el the element (its `__reactFiber$…` property)
 */
export function reactComponentName(el: object): string | null {
    const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
    let fiber: any = key ? (el as any)[key] : null;
    for (let i = 0; fiber && i < 40; i++, fiber = fiber.return) {
        const t = fiber.type;
        const name = t && typeof t !== 'string' ? t.displayName || t.name || (t.render && t.render.name) : '';
        if (name && !INTERNAL.has(name) && /^[A-Z]/.test(name)) return String(name);
    }
    return null;
}

/** The computed properties a visual change is usually about, with the values that mean "nothing set". */
const STYLE_PROPS: [string, RegExp | null][] = [
    ['display', null],
    ['position', /^static$/],
    ['width', null],
    ['height', null],
    ['margin', /^0px$/],
    ['padding', /^0px$/],
    ['gap', /^normal$/],
    ['flex-direction', /^row$/],
    ['align-items', /^normal$/],
    ['justify-content', /^normal$/],
    ['grid-template-columns', /^none$/],
    ['font-family', null],
    ['font-size', null],
    ['font-weight', null],
    ['line-height', null],
    ['letter-spacing', /^normal$/],
    ['text-align', /^(start|left)$/],
    ['color', null],
    ['background-color', /^(rgba\(0, 0, 0, 0\)|transparent)$/],
    ['background-image', /^none$/],
    ['border-width', /^0px$/],
    ['border-style', /^none$/],
    ['border-color', null],
    ['border-radius', /^0px$/],
    ['box-shadow', /^none$/],
    ['opacity', /^1$/],
    ['overflow', /^visible$/],
    ['z-index', /^auto$/],
];

/**
 * The element's computed styles that matter for a visual change, as `property: value` lines (defaults left out;
 * the border color only with a border).
 * @param get reads one computed property
 */
export function styleLines(get: (property: string) => string): string {
    const out: string[] = [];
    const hasBorder = !/^0px$/.test(get('border-width') || '0px') && get('border-style') !== 'none';
    for (const [prop, unset] of STYLE_PROPS) {
        const v = (get(prop) || '').trim();
        if (!v || (unset && unset.test(v))) continue;
        if ((prop === 'border-color' || prop === 'border-style') && !hasBorder) continue;
        out.push(`${prop}: ${v}`);
    }
    return out.join('\n');
}

/**
 * A short description of an element (T3 describeRawElement): tag, id and the first two classes.
 * @param el the element (its class attribute)
 */
export function describeElement(el: ElementLike): string {
    const tag = el.tagName.toLowerCase();
    const id = stableId(el.id) ? `#${el.id}` : '';
    const classes = (el.getAttribute('class') || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((c) => `.${c}`)
        .join('');
    return `${tag}${id}${classes}`;
}
