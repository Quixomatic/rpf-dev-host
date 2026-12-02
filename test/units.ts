/**
 * Pure unit checks of the dev host (no browser): the runtime export list against portal-runtime.d.ts, param
 * conditions, the site URL format, route matching, the class extractor and the preview annotation's element
 * resolution (selector, placements, component, styles). These tables are public behavior, so
 * the same cases can run against the real host's exports later (plan §10).
 *
 *   bun run test/units.ts
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    matchParamCondition,
    parseParamCondition,
    serializeParamCondition,
    paramConditionFields,
} from '#src/runtime/conditions.ts';
import { buildSiteUrl, emptyRaw, normalize, parseSiteUrl } from '#src/runtime/location.ts';
import { extractCandidates } from '@quixomatic/rpf-core/dev/compile.ts';
import { metaStore, setTabMeta } from '#src/runtime/tabs-meta.ts';
import { clampWidth, dragWidth, keyWidth } from '#src/runtime/resize-handle.tsx';
import { readGck } from '@quixomatic/rpf-core/dev/session.ts';
import {
    describeElement,
    findPlacement,
    parentAcross,
    portalContext,
    reactComponentName,
    selectorFor,
    styleLines,
    type ElementLike,
    type PlacementSources,
} from '#src/runtime/annotate-context.ts';

let failures = 0;
/** One assertion line. */
function ok(label: string, cond: unknown, detail?: unknown): void {
    if (!cond) failures++;
    console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${cond ? '' : '  ' + JSON.stringify(detail)}`);
}

/* ---------------- Export list vs the d.ts ---------------- */
const dts = readFileSync(join(import.meta.dir, '..', 'kit', 'types', 'portal-runtime.d.ts'), 'utf8');
const declared = new Set(Array.from(dts.matchAll(/^\s{4}export (?:function|const) ([A-Za-z_]\w*)/gm), (m) => m[1]));
// runtime/index.ts imports React components; read its `values` keys statically instead of executing it.
const idx = readFileSync(join(import.meta.dir, '..', 'src', 'runtime', 'index.ts'), 'utf8');
const body = idx.slice(idx.indexOf('const values = {'), idx.indexOf('};', idx.indexOf('const values = {')));
const provided = new Set(
    Array.from(body.matchAll(/^\s{4}([A-Za-z_]\w*),$/gm), (m) => m[1]).concat(['RUNTIME_ABI', 'RUNTIME_EXPORTS'])
);
const missing = Array.from(declared).filter((n) => !provided.has(n));
const extra = Array.from(provided).filter((n) => !declared.has(n));
ok(`every declared runtime export is provided (${declared.size})`, !missing.length, missing);
ok('no undeclared runtime exports', !extra.length, extra);

/* ---------------- ResizeHandle width math (the real host's resize-handle.test.mjs cases) ---------------- */
ok('left edge: dragging left widens', dragWidth('left', 400, 1000, 900, 280, 720) === 500);
ok('right edge: dragging right widens', dragWidth('right', 400, 300, 400, 280, 720) === 500);
ok('drags clamp to the bounds', dragWidth('left', 400, 1000, 0, 280, 720) === 720);
ok('left edge: ArrowLeft widens by 16', keyWidth('left', 'ArrowLeft', false, 400, 280, 720) === 416);
ok('right edge: ArrowRight widens, Shift by 64', keyWidth('right', 'ArrowRight', true, 400, 280, 720) === 464);
ok('custom steps', keyWidth('right', 'ArrowLeft', false, 400, 280, 720, 8) === 392);
ok(
    'Home is min, End is max',
    keyWidth('left', 'Home', false, 400, 280, 720) === 280 && keyWidth('left', 'End', false, 400, 280, 720) === 720
);
ok('other keys are ignored', keyWidth('left', 'Enter', false, 400, 280, 720) === null);
ok('clampWidth keeps min when max is below it', clampWidth(500, 300, 200) === 300);

/* ---------------- Param conditions ---------------- */
const cond: [string, Record<string, string>, boolean][] = [
    ['', {}, true],
    ['tableINincident,sc_req_item', { table: 'incident' }, true],
    ['tableINincident,sc_req_item', { table: 'problem' }, false],
    ['table=Incident', { table: 'incident' }, true],
    ['table=incident^view=ess', { table: 'incident', view: 'ess' }, true],
    ['table=incident^view=ess', { table: 'incident' }, false],
    ['table=incident^ORtable=problem', { table: 'problem' }, true],
    ['table=incident^NQview=ess', { view: 'ess' }, true],
    ['sys_idISEMPTY', {}, true],
    ['sys_idISNOTEMPTY', { sys_id: 'x' }, true],
    ['qLIKEfoo', { q: 'a=foo' }, true],
    ['tableNOT INincident', { table: 'incident' }, false],
    ['!!bad', {}, false],
];
for (const [c, p, want] of cond)
    ok(`condition ${JSON.stringify(c)} on ${JSON.stringify(p)} = ${want}`, matchParamCondition(c, p) === want);
const parsed = parseParamCondition('table=incident^ORtable=problem^view=ess^NQq!=x');
ok(
    'serialize(parse(x)) round-trips',
    serializeParamCondition(parsed.groups) === 'table=incident^ORtable=problem^view=ess^NQq!=x',
    serializeParamCondition(parsed.groups)
);
ok('condition fields', paramConditionFields('table=a^view=b^NQtable=c').join(',') === 'table,view');

/* ---------------- URL format ---------------- */
const raw = { ...emptyRaw('sp'), pageId: 'form', table: 'incident', sysId: 'abc', panel: 'help', panelArgs: 'a=1' };
const url = buildSiteUrl(raw);
ok(
    'one /params/ segment, dash-cased pairs',
    url === '/x/312987/portal/site/sp/params/page-id/form/table/incident/sys-id/abc/panel/help/panel-args/a%3D1',
    url
);
ok('parse(build(x)) round-trips', JSON.stringify(parseSiteUrl(url)) === JSON.stringify(raw));
const loc = normalize({ ...emptyRaw('sp'), pageId: 'list', q: 'table=incident&sys_id=1&x=2&x=3' }, 'home');
ok('record params packed in q', loc.table === 'incident' && loc.sysId === '1' && Array.isArray(loc.qParams.x), loc);
ok(
    'explicit param wins over q',
    normalize({ ...emptyRaw('sp'), table: 'problem', q: 'table=incident' }, '').table === 'problem'
);
ok('home route is home', normalize({ ...emptyRaw('sp'), pageId: 'home' }, 'home').isHome);

/* ---------------- Class extraction ---------------- */
const c = extractCandidates(`<div className="grid h-(--rp-shell-header,3.5rem) sm:block! data-[x=y]:flex" />`);
for (const want of ['grid', 'h-(--rp-shell-header,3.5rem)', 'sm:block!', 'data-[x=y]:flex'])
    ok(`extracts ${want}`, c.includes(want), c);

/* ---------------- Preview annotations: element resolution (annotate-context.ts) ---------------- */
/** A fake element: tag, attributes, children; children's parents are linked by el(). */
type Fake = ElementLike & { kids: Fake[]; attrs: Record<string, string> };
function el(tag: string, attrs: Record<string, string> = {}, kids: Fake[] = []): Fake {
    const n: Fake = {
        tagName: tag.toUpperCase(),
        id: attrs.id || '',
        attrs,
        kids,
        parentElement: null,
        parentNode: null,
        children: kids,
        getAttribute: (k: string) => (k in attrs ? attrs[k]! : null),
    };
    for (const k of kids) {
        k.parentElement = n;
        k.parentNode = n;
    }
    return n;
}
const button = el('button', { class: 'inline-flex h-8 px-3' });
const span2 = el('span');
const card = el('div', { 'data-rp-placement': 'local:placement:page:home/card', 'data-rp-widget': 'acme/card' }, [
    el('div', {}, [el('span'), span2, button]),
]);
const grid = el('div', { 'data-rp-placement': 'local:placement:page:home/grid', 'data-rp-widget': 'grid' }, [
    el('div', { 'data-rp-region': 'cells' }, [card]),
]);
const main = el('main', { 'data-rp-region': 'main' }, [grid]);
const mount = el('div', { class: 'rp-dev-mount' }, [main]);
// The mount is the top of rp-dev-portal's shadow root: its parentNode is the root, whose host is the custom element.
const portalHost = el('rp-dev-portal');
mount.parentNode = { host: portalHost };
const embedHost = el('div', { 'data-rp-embed': 'e1', 'data-rp-component': 'acme/kpi' }, [el('p')]);
const embedded = embedHost.kids[0]!;
el('header', { 'data-rp-placement': 'sys1', 'data-rp-widget': 'app-header' }, [embedHost]);

const annotateSources: PlacementSources = {
    portal: {
        header: [{ id: 'sys1', unit: 'placement:portal/header', key: 'header', component: 'app-header' } as any],
    },
    page: {
        main: [
            {
                id: 'local:placement:page:home/grid',
                unit: 'placement:page:home/grid',
                key: 'grid',
                component: 'grid',
                children: {
                    cells: [
                        {
                            id: 'local:placement:page:home/card',
                            unit: 'placement:page:home/card',
                            key: 'card',
                            component: 'acme/card',
                        } as any,
                    ],
                },
            } as any,
        ],
    },
    panels: [],
    components: {
        'acme/card': { name: 'Acme card', kind: 'widget', source: 'workspace' },
        grid: { name: 'Grid', kind: 'block', source: 'library' },
        'app-header': { name: 'App header', kind: 'widget', source: 'library' },
    },
};

ok(
    'annotate selector: anchored at the placement root, nth-of-type where siblings share a tag',
    selectorFor(span2) === '[data-rp-placement="local:placement:page:home/card"] > div > span:nth-of-type(2)',
    selectorFor(span2)
);
ok(
    'annotate selector: a single child of its tag needs no index',
    selectorFor(button) === '[data-rp-placement="local:placement:page:home/card"] > div > button',
    selectorFor(button)
);
ok(
    'annotate selector: the placement root itself',
    selectorFor(card) === '[data-rp-placement="local:placement:page:home/card"]'
);
ok('annotate selector: a region anchors too', selectorFor(card.parentElement as Fake) === '[data-rp-region="cells"]');
ok(
    'annotate selector: quotes are escaped',
    selectorFor(el('div', { 'data-rp-placement': 'a"b' })) === '[data-rp-placement="a\\"b"]'
);
ok('annotate selector: a React id is no anchor', !selectorFor(el('div', { id: ':r1:' })).includes('#'));
ok(
    'annotate selector: a UI kit id is no anchor either (base-ui-_r_5_)',
    !selectorFor(el('a', { id: 'base-ui-_r_5_' })).includes('#') &&
        selectorFor(el('a', { id: 'cases-tab' })) === '#cases-tab'
);

ok('annotate: the parent across the shadow root is its host', parentAcross(mount) === portalHost);
const annotateCtx = portalContext(button, annotateSources);
ok(
    'annotate context: the innermost placement with unit, name, region (the block zone) and scope',
    annotateCtx?.placement?.unit === 'placement:page:home/card' &&
        annotateCtx.placement.name === 'Acme card' &&
        annotateCtx.placement.region === 'cells' &&
        annotateCtx.placement.scope === 'block',
    annotateCtx
);
ok(
    'annotate context: the block around it, region main, page scope',
    annotateCtx?.within.length === 1 &&
        annotateCtx.within[0]!.unit === 'placement:page:home/grid' &&
        annotateCtx.within[0]!.region === 'main' &&
        annotateCtx.within[0]!.scope === 'page',
    annotateCtx?.within
);
ok(
    'annotate context: kind and source from the components',
    annotateCtx?.kind === 'widget' && annotateCtx.source === 'workspace'
);
const portalCtx = portalContext(embedded, annotateSources);
ok(
    'annotate context: a portal-wide placement and the embed it sits in',
    portalCtx?.placement?.scope === 'portal' &&
        portalCtx.placement.region === 'header' &&
        portalCtx.embed === 'acme/kpi',
    portalCtx
);
const unknownCtx = portalContext(
    el('div', { 'data-rp-placement': 'gone', 'data-rp-widget': 'acme/card' }),
    annotateSources
);
ok(
    'annotate context: a placement the structure lacks still names its component',
    unknownCtx?.placement?.component === 'acme/card' &&
        unknownCtx.placement.name === 'Acme card' &&
        unknownCtx.placement.unit === null,
    unknownCtx
);
ok('annotate context: outside any placement is null', portalContext(el('p'), annotateSources) === null);
ok(
    'annotate findPlacement: by id in the portal regions',
    findPlacement('sys1', annotateSources)?.unit === 'placement:portal/header'
);

ok('annotate describe: tag and the first two classes', describeElement(button) === 'button.inline-flex.h-8');
const fiber = {
    type: 'div',
    return: { type: { name: 'ComponentBoundary' }, return: { type: function AcmeCard() {}, return: null } },
};
ok(
    'annotate react component: the nearest named one, wrappers skipped',
    reactComponentName({ __reactFiber$abc: fiber }) === 'AcmeCard'
);
ok('annotate react component: none without a fiber', reactComponentName({}) === null);
const computed: Record<string, string> = {
    display: 'flex',
    position: 'static',
    width: '120px',
    height: '32px',
    margin: '0px',
    padding: '0px 12px',
    color: 'rgb(255, 255, 255)',
    'background-color': 'rgba(0, 0, 0, 0)',
    'border-width': '0px',
    'border-style': 'none',
    'border-color': 'rgb(0, 0, 0)',
    'border-radius': '6px',
    opacity: '1',
};
const styleText = styleLines((p) => computed[p] || '');
ok(
    'annotate styles: what is set; defaults and a border color without a border left out',
    styleText.includes('display: flex') &&
        styleText.includes('padding: 0px 12px') &&
        styleText.includes('border-radius: 6px') &&
        !/position|margin|background-color|border-color|opacity/.test(styleText),
    styleText
);

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
