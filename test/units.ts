/**
 * Pure unit checks of the dev host (no browser): the runtime export list against portal-runtime.d.ts, param
 * conditions, the site URL format, route matching and the class extractor. These tables are public behavior, so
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
} from '../src/runtime/conditions.ts';
import { buildSiteUrl, emptyRaw, normalize, parseSiteUrl } from '../src/runtime/location.ts';
import { extractCandidates } from '../../forge-core/src/dev/compile.ts';
import { metaStore, setTabMeta } from '../src/runtime/tabs-meta.ts';
import { readGck } from '../../forge-core/src/dev/session.ts';

let failures = 0;
/** One assertion line. */
function ok(label: string, cond: unknown, detail?: unknown): void {
    if (!cond) failures++;
    console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${cond ? '' : '  ' + JSON.stringify(detail)}`);
}

/* ---------------- Export list vs the d.ts ---------------- */
const dts = readFileSync(join(import.meta.dir, '..', '..', 'portal-host', 'types', 'portal-runtime.d.ts'), 'utf8');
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

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
