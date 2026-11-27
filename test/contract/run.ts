/**
 * The rpf dev contract suite runner (.plans/rpf-dev-and-forge.md §10). Drives the lab portal `rpf-contract`
 * (fixtures in ./fixture) on one host and checks the public runtime contract:
 *
 *   - absolute checks: behavior the docs state (URL format, panel history rules, merge order, …), counted per host;
 *   - observations: values the docs leave open (labels, title sources, tab URL params, …), written to
 *     results-<host>.json; `--compare` diffs the dev host's observations against the real host's.
 *
 * Both hosts run in an ISOLATED browser context of the CDP Chrome (its own cookies and localStorage), so theme,
 * sidebar and history state never touch anyone's profile. The real host signs in with the credentials file
 * (RPF_CONTRACT_ENV: RP_INSTANCE / RP_USER / RP_PASSWORD lines; never printed).
 *
 *   bun run test/contract/run.ts --host dev --enter <rpf dev enter URL>
 *   bun run test/contract/run.ts --host real [--instance https://dev189813.service-now.com]
 *   bun run test/contract/run.ts --compare
 *
 * Env: PLAYWRIGHT_CORE (folder of playwright-core), RPF_CDP (default http://127.0.0.1:9333), RPF_CONTRACT_OUT.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const args = process.argv.slice(2);
const arg = (name: string, dflt = ''): string => {
    const i = args.indexOf('--' + name);
    return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : dflt;
};
const OUT = process.env.RPF_CONTRACT_OUT || join(import.meta.dir, 'out');
const SLUG = 'rpf-contract';

/* ---------------- Compare mode ---------------- */

if (args.includes('--compare')) {
    const real = JSON.parse(readFileSync(join(OUT, 'results-real.json'), 'utf8'));
    const dev = JSON.parse(readFileSync(join(OUT, 'results-dev.json'), 'utf8'));
    let same = 0;
    const diffs: string[] = [];
    for (const k of Object.keys(real.obs)) {
        const a = JSON.stringify(real.obs[k]);
        const b = JSON.stringify(dev.obs[k]);
        if (a === b) same++;
        else diffs.push(`${k}\n    real ${a}\n    dev  ${b}`);
    }
    console.log(`observations: ${same} / ${Object.keys(real.obs).length} identical`);
    for (const d of diffs) console.log('DIFF ' + d);
    process.exit(0);
}

/* ---------------- Setup ---------------- */

const host = arg('host') as 'dev' | 'real';
if (host !== 'dev' && host !== 'real') {
    console.error('usage: --host dev --enter <url> | --host real | --compare');
    process.exit(2);
}
const req = createRequire(join(process.env.PLAYWRIGHT_CORE || process.cwd(), 'x.js'));
const { chromium } = req('playwright-core');

/** Reads KEY=value lines (the credentials file); values never leave this process. */
function readEnv(file: string): Record<string, string> {
    const env: Record<string, string> = {};
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
        const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line);
        if (m && !line.trim().startsWith('#')) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
    return env;
}

const results: {
    host: string;
    at: string;
    checks: { name: string; ok: boolean; detail?: unknown }[];
    obs: Record<string, unknown>;
} = {
    host,
    at: new Date().toISOString(),
    checks: [],
    obs: {},
};
/** One absolute check. */
function check(name: string, ok: unknown, detail?: unknown): void {
    results.checks.push({ name, ok: !!ok, detail: ok ? undefined : detail });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + JSON.stringify(detail)}`);
}
/** One observation (compared across hosts). */
function observe(name: string, value: unknown): void {
    results.obs[name] = value === undefined ? null : JSON.parse(JSON.stringify(value));
}

/* ---------------- Page helpers ---------------- */

let page: any;
let base = '';
const inits: { url: string; ids: string[]; at: number }[] = [];

/** Polls fn in the page until it returns truthy (or the timeout passes); returns the last value. */
async function until<T>(fn: () => Promise<T>, ms = 8000, every = 150): Promise<T> {
    const end = Date.now() + ms;
    let v = await fn().catch(() => undefined as any);
    while (!v && Date.now() < end) {
        await page.waitForTimeout(every);
        v = await fn().catch(() => undefined as any);
    }
    return v;
}

/** The probe snapshot (null before the probe mounted). */
const snap = (): Promise<any> =>
    page.evaluate(() => {
        const r = (window as any).__RPC__;
        return r && r.probe ? r.probe.snap() : null;
    });

/** A fixture registry slot. */
const slot = (name: string): Promise<any> =>
    page.evaluate((n: string) => {
        const r = (window as any).__RPC__;
        return r && r[n] !== undefined ? JSON.parse(JSON.stringify(r[n])) : null;
    }, name);

/** Waits for the probe to report a page route (and optionally a predicate on the snapshot). */
async function onRoute(route: string, pred: (s: any) => boolean = () => true, ms = 15000): Promise<any> {
    return until(async () => {
        const s = await snap();
        return s && s.page && s.page.route === route && pred(s) ? s : null;
    }, ms);
}

/** Calls a probe action in the page. */
const probe = (fn: string, ...a: unknown[]): Promise<any> =>
    page.evaluate(([f, rest]: [string, unknown[]]) => (window as any).__RPC__.probe[f](...rest), [fn, a]);

/** The portal-relative part of the current URL (after /site/<slug>). */
function sitePath(): string {
    const u = new URL(page.url());
    return decodeURIComponent(u.pathname).replace(/^\/x\/312987\/portal\/site\//, '');
}

/**
 * The site path once it stopped changing for 700 ms (at most 6 s): the real host writes the URL through UI
 * Builder's navigation, a beat after its own state changes.
 */
async function settledPath(): Promise<string> {
    let last = sitePath();
    let since = Date.now();
    const end = Date.now() + 6000;
    while (Date.now() < end) {
        await page.waitForTimeout(150);
        const p = sitePath();
        if (p !== last) {
            last = p;
            since = Date.now();
        } else if (Date.now() - since >= 700) break;
    }
    return last;
}

/** The host element whose shadow root holds the probe: its dark class is the theme switch. */
const hostDark = (): Promise<boolean | null> =>
    page.evaluate(() => {
        const find = (root: any, d = 0): any => {
            if (!root || d > 12) return null;
            for (const el of root.querySelectorAll('*'))
                if (el.shadowRoot) {
                    if (el.shadowRoot.querySelector('[data-rpc-probe]')) return el;
                    const r = find(el.shadowRoot, d + 1);
                    if (r) return r;
                }
            return null;
        };
        const h = find(document);
        return h ? h.classList.contains('dark') : null;
    });

/** Initialize requests seen since `from` (ms timestamp). */
const initsSince = (from: number) => inits.filter((r) => r.at >= from);

/** Clicks a contract link (pierces the shadow roots). */
async function clickLink(name: string): Promise<void> {
    await page.locator(`[data-rpc-link="${name}"]`).first().click();
}

/** Cold-loads a portal-relative path. */
async function cold(path: string): Promise<void> {
    await page.goto(`${base}/x/312987/portal/site/${SLUG}${path ? '/params/page-id/' + encodeURIComponent(path) : ''}`);
}

/** Runs one named scenario, recording a failure (instead of stopping the suite) when it throws. */
async function scenario(name: string, fn: () => Promise<void>): Promise<void> {
    try {
        await fn();
    } catch (e: any) {
        check(`${name}: ran without error`, false, String((e && e.message) || e).slice(0, 300));
    }
}

/* ---------------- Run ---------------- */

const browser = await chromium.connectOverCDP(process.env.RPF_CDP || 'http://127.0.0.1:9333');
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
page = await ctx.newPage();
const consoleErrors: string[] = [];
page.on('console', (m: any) => {
    if (m.type() === 'error') consoleErrors.push(String(m.text()).slice(0, 300));
});
page.on('pageerror', (e: any) => consoleErrors.push('pageerror: ' + String((e && e.message) || e).slice(0, 300)));
page.on('request', (r: any) => {
    const u = r.url();
    if (!/\/__rpf\/server\/initialize$|\/api\/x_312987_portal\/rp\/instances\/initialize/.test(u)) return;
    let ids: string[] = [];
    try {
        const b = JSON.parse(r.postData() || '{}');
        ids = (b.instances || []).map((i: any) => (typeof i === 'string' ? i : i.id));
    } catch {
        ids = [];
    }
    inits.push({ url: u, ids, at: Date.now() });
});

try {
    if (host === 'dev') {
        const enter = arg('enter');
        if (!enter) throw new Error('--enter <rpf dev enter URL> is required for --host dev');
        base = enter.split('/__rpf/')[0];
        await page.goto(enter);
    } else {
        const env = readEnv(
            process.env.RPF_CONTRACT_ENV || join(import.meta.dir, '..', '..', '..', 'forge-mcp', '.env')
        );
        base = (arg('instance') || env.RP_INSTANCE || '').replace(/\/$/, '');
        await page.goto(base + '/login.do', { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#user_name', { timeout: 30000 });
        await page.fill('#user_name', env.RP_USER);
        await page.fill('#user_password', env.RP_PASSWORD);
        await Promise.all([page.waitForNavigation({ timeout: 60000 }).catch(() => {}), page.click('#sysverb_login')]);
        await cold('');
    }

    /* ---- Navigation and location ---- */
    await scenario('home', async () => {
        const s = await onRoute('home', () => true, 30000);
        check('home: probe mounted on the home route', s, s);
        if (!s) throw new Error('no probe');
        check(
            'home: isHome, portal slug, mode portal',
            s.location.isHome && s.location.portalSlug === SLUG && s.location.mode === 'portal',
            s.location
        );
        check('home: RUNTIME_ABI is set', /^\d+\.\d+\.\d+$/.test(s.abi), s.abi);
        check('home: not in design mode', s.designMode === false, s.designMode);
        check(
            'home: user is signed in, hasRole admin passes, hasAnyRole',
            s.user.signedIn && s.user.admin && s.user.anyRole,
            s.user
        );
        check('home: layout main region', s.layout.mainRegion === 'main', s.layout);
        check('home: portal default content width 5xl = 64rem', s.contentMax === '64rem', s.contentMax);
        check(
            'home: format() positional, named, rest',
            s.format[0] === 'Hello Ada' && s.format[1] === 'Hello Ada' && s.format[2] === '3 of 10',
            s.format
        );
        check('home: primary menu active item is Home', s.nav.active === 'Home', s.nav);
        check(
            'home: FormatterSlot without such a formatter renders the fallback',
            s.formatterFallback,
            s.formatterFallback
        );
        check('home: sidebar is available', s.sidebar.available, s.sidebar);
        check('home: theme list', JSON.stringify(s.theme.themes) === '["light","dark","system"]', s.theme);
        observe('home.location', s.location);
        observe('home.page', s.page);
        observe('home.title', s.title);
        observe('home.panel', s.panel);
        observe('home.back', s.back);
        observe('home.nav', s.nav);
        observe('home.layout', s.layout);
        observe('home.format', s.format);
        observe('home.shadows', s.shadows);
        observe('home.runtime', s.runtime);
        observe('home.documentTitle', await page.title());
    });

    await scenario('links', async () => {
        const hrefs: Record<string, string> = await page.evaluate(() => {
            const out: Record<string, string> = {};
            const walk = (root: any) => {
                for (const el of root.querySelectorAll('*')) {
                    const k = el.getAttribute && el.getAttribute('data-rpc-link');
                    if (k && !out[k]) out[k] = el.getAttribute('href');
                    if (el.shadowRoot) walk(el.shadowRoot);
                }
            };
            walk(document);
            return out;
        });
        observe('links.hrefs', hrefs);
        const pre = `/x/312987/portal/site/${SLUG}/params/page-id/`;
        check(
            'links: every in-portal link uses one /params/ segment',
            ['loc', 'record', 'q', 'to-panels', 'replace', 'titled', 'batch'].every(
                (k) => (hrefs[k] || '').startsWith(pre) && (hrefs[k].match(/\/params\//g) || []).length === 1
            ),
            hrefs
        );
        check(
            'links: record params as dash-cased pairs',
            /\/table\/incident\//.test(hrefs.record) &&
                /\/sys-id\/abc/.test(hrefs.record) &&
                /\/view\/ess/.test(hrefs.record),
            hrefs.record
        );
        check(
            'links: panel link carries panel + panel-args',
            /\/panel\/info/.test(hrefs.panel) && /\/panel-args\/x%3D1/.test(hrefs.panel),
            hrefs.panel
        );
        check('links: panel={false} gives /panel/none', /\/panel\/none/.test(hrefs['panel-none']), hrefs['panel-none']);
        check('links: portalSlug links to the other portal', /\/site\/sp(\/|$)/.test(hrefs.cross || ''), hrefs.cross);
    });

    await scenario('navigate', async () => {
        await clickLink('loc');
        let s = await onRoute('loc/:id');
        check(
            'loc: Link click navigates to the route with params',
            s && s.page.params.id === '42' && s.location.page === 'loc/42',
            s && s.location
        );
        const c1 = s.history.cursor;
        observe('loc.history', s.history);
        check(
            'loc: useEntryTitle labels the entry',
            s.history.entries[c1] && s.history.entries[c1].label === 'Loc entry',
            s.history
        );
        check('loc: Back target is available', s.back.available, s.back);
        observe('loc.back', s.back);
        observe('loc.title', s.title);
        await clickLink('record');
        s = await onRoute('loc/:id', (x) => x.page.params.id === '7');
        check(
            'record: table / sysId / view',
            s && s.location.table === 'incident' && s.location.sysId === 'abc' && s.location.view === 'ess',
            s && s.location
        );
        check('record: Link pushes an entry', s && s.history.cursor === c1 + 1, s && s.history);
        observe('record.location', s && s.location);
        await clickLink('replace');
        s = await onRoute('loc/:id', (x) => x.page.params.id === '9');
        check('replace: Link replace keeps the history position', s && s.history.cursor === c1 + 1, s && s.history);
        await page.goBack();
        s = await onRoute('loc/:id', (x) => x.page.params.id === '42');
        check('replace: browser Back skips the replaced entry', !!s, await snap());
        await probe('navigate', 'home', { q: { a: '1', b: 'two words' } });
        s = await onRoute('home', (x) => x.location.qParams && x.location.qParams.a === '1');
        check(
            'navigate q: qParams and params',
            s && s.location.qParams.b === 'two words' && s.location.params.a === '1',
            s && s.location
        );
        observe('navigate.q', s && { q: s.location.q, path: sitePath() });
        await clickLink('titled');
        s = await onRoute('loc/:id', (x) => x.page.params.id === '5');
        observe('titled.history', s && s.history.entries[s.history.cursor]);
        const ok = await probe('backGo');
        s = await onRoute('home');
        check('useBackTarget().go() goes back to the previous page', ok !== false && !!s, ok);
    });

    /* ---- Side panels ---- */
    await scenario('panels', async () => {
        await cold('');
        let s = await onRoute('home', () => true, 30000);
        const c0 = s.history.cursor;
        await clickLink('panel');
        s = await until(async () => {
            const x = await snap();
            return x && x.panel.open && x.panel.key === 'info' ? x : null;
        });
        check('panel link opens the panel with args', s && s.panel.args.x === '1', s && s.panel);
        observe('panel.locationAfterOpen', s && { panel: s.location.panel, panelArgs: s.location.panelArgs });
        check('panel: the URL names the panel', /\/panel\/info/.test(sitePath()), sitePath());
        check('panel: opening pushes an entry', s && s.history.cursor === c0 + 1, s && s.history);
        const content = await until(() => slot('panelContent').then((p) => (p && p.info ? p.info : null)));
        check(
            'panel content: useSidePanelContent inPanel, key, args',
            content && content.inPanel && content.key === 'info' && content.args.x === '1',
            content
        );
        const titled = await until(async () => ((await snap()).panel.title === 'info 1' ? true : null), 4000);
        check('panel: PanelHeaderTitle replaces the title', titled, (await snap()).panel.title);
        check('panel: panel key stays out of params', s && !('panel' in s.location.params), s && s.location.params);
        observe('panel.state', s && s.panel);
        await probe('closePanel');
        s = await until(async () => {
            const x = await snap();
            // Back is asynchronous (popstate): wait for the history to settle, not only the panel state.
            return x && !x.panel.open && x.history.cursor === c0 ? x : null;
        }, 5000);
        if (!s) s = await snap();
        check(
            'panel close goes back when the entry below is the same page',
            s && s.history.cursor === c0,
            s && s.history
        );
        await clickLink('to-panels');
        s = await onRoute('panels', (x) => x.panel.open);
        check(
            'default panel opens on arrival',
            s && s.panel.key === 'info' && s.panel.isDefault && s.panel.defaultKey === 'info',
            s && s.panel
        );
        check('default panel: the arrival replaces (one entry)', s && s.history.cursor === c0 + 1, s && s.history);
        const dpPath = await settledPath();
        check('default panel: URL gets /panel/info', /\/panel\/info/.test(dpPath), dpPath);
        await probe('closePanel');
        s = await onRoute('panels', (x) => !x.panel.open);
        check('default panel close replaces (stays on the page)', s && s.history.cursor === c0 + 1, s && s.history);
        await page.goBack();
        await onRoute('home');
        await page.goForward();
        s = await onRoute('panels', (x) => x.panel.open, 8000);
        check('default panel reopens on Forward onto the page', !!s, await snap());
        await probe('navigate', 'home');
        await onRoute('home');
        await clickLink('panel-none');
        s = await onRoute('panels');
        await page.waitForTimeout(800);
        s = await snap();
        check(
            'panel={false} arrives without the default',
            s && !s.panel.open && s.panel.defaultKey === 'info',
            s && s.panel
        );
        await probe('openPanel', 'other');
        await until(async () => ((await snap()).panel.key === 'other' ? true : null));
        await probe('navigate', 'tabs');
        s = await onRoute('tabs');
        await page.waitForTimeout(500);
        s = await snap();
        check('a global panel carries to the next page', s && s.panel.key === 'other', s && s.panel);
        await probe('closePanel');
        await probe('navigate', 'home');
        await onRoute('home');
        await probe('openPanel', 'info');
        await until(async () => ((await snap()).panel.key === 'info' ? true : null));
        await probe('navigate', 'tabs');
        await onRoute('tabs');
        await page.waitForTimeout(500);
        s = await snap();
        check('a scoped panel is dropped on a page outside its scope', s && !s.panel.open, s && s.panel);
        observe('panel.tabsPanels', s && s.panel.panels);
    });

    /* ---- Page tabs ---- */
    await scenario('tabs', async () => {
        await cold('tabs');
        await onRoute('tabs', () => true, 30000);
        let t = await until(() => slot('tabs'));
        check('tabs: static default tab active', t && t.active === 'overview' && t.list.length === 1, t);
        check('tabs: makeTabKey', t && t.keyFor === 'item:a1', t && t.keyFor);
        observe('tabs.initial', t && { list: t.list, supported: t.supported });
        const c0 = (await snap()).history.cursor;
        await page.evaluate(() => (window as any).__RPC__.tabs.open('a1'));
        t = await until(async () => {
            const x = await slot('tabs');
            return x && x.active === 'item:a1' ? x : null;
        });
        check('tabs: open activates the opened tab', !!t, await slot('tabs'));
        observe('tabs.urlAfterOpen', await settledPath());
        // The isolated context has never seen tab params: the first tab write replaces (concepts/page-tabs.md).
        const c1 = (await snap()).history.cursor; // read after settledPath above
        check('tabs: the first tab write in a fresh browser replaces (support not known yet)', c1 === c0, { c0, c1 });
        await page.evaluate(() => (window as any).__RPC__.tabs.open('b2', 'item:a1'));
        t = await until(async () => {
            const x = await slot('tabs');
            return x && x.active === 'item:b2' ? x : null;
        });
        observe('tabs.listAfterChild', t && t.list);
        observe('tabs.urlAfterChild', await settledPath());
        const c2 = (await snap()).history.cursor;
        check('tabs: once support is known, opening a tab pushes', c2 === c1 + 1, { c1, c2 });
        await page.evaluate(() => (window as any).__RPC__.tabs.close('item:a1'));
        await page.waitForTimeout(800);
        t = await slot('tabs');
        check(
            'tabs: closing a tab closes its descendants',
            t && !t.list.some((x: any) => x.key === 'item:b2' || x.key === 'item:a1'),
            t && t.list
        );
        observe('tabs.afterClose', t && { active: t.active, list: t.list, url: await settledPath() });
        await page.evaluate(() => (window as any).__RPC__.tabs.open('c3'));
        await until(async () => ((await slot('tabs')).active === 'item:c3' ? true : null));
        const before = await settledPath();
        await page.reload();
        await onRoute('tabs', () => true, 30000);
        t = await until(async () => {
            const x = await slot('tabs');
            return x && x.active === 'item:c3' ? x : null;
        });
        check('tabs: a cold load restores the opened tab from the URL', !!t, { before, after: await slot('tabs') });
    });

    /* ---- Titles, content width, variants ---- */
    await scenario('titles', async () => {
        await probe('navigate', 'width');
        let s = await onRoute('width', (x) => x.title && x.title.title === 'Custom title');
        check(
            'title: useDocumentTitle title + detail',
            s && s.title.text === 'Custom title · Detail | rpf contract | ServiceNow',
            s && s.title
        );
        const dt = await until(
            async () => ((await page.title()) === 'Custom title · Detail | rpf contract | ServiceNow' ? true : null),
            4000
        );
        check('title: the browser tab shows it', dt, await page.title());
        check('content width: page 3xl = 48rem', s && s.contentMax === '48rem', s && s.contentMax);
        check('content width: usePortal().page.contentWidth', s && s.page.contentWidth === '3xl', s && s.page);
        await probe('navigate', 'variant');
        s = await onRoute('variant');
        await page.waitForTimeout(400);
        s = await snap();
        check(
            'variant: no condition match = base page',
            s && s.page.variant === null && s.contentMax === '64rem',
            s && s.page
        );
        observe('variant.baseTitle', s && s.title);
        await probe('navigate', 'variant', { q: { mode: 'alt' } });
        s = await onRoute('variant', (x) => x.page.variant === 'alt');
        check('variant: URL param condition picks the variant', !!s, await snap());
        check('variant: its own content width (4xl = 56rem)', s && s.contentMax === '56rem', s && s.contentMax);
        observe('variant.altTitle', s && s.title);
        observe('variant.altPage', s && s.page);
    });

    /* ---- On-load data ---- */
    await scenario('onload', async () => {
        await probe('navigate', 'home');
        await onRoute('home');
        await page.waitForTimeout(1000);
        let t = Date.now();
        await probe('navigate', 'batch');
        await onRoute('batch');
        const ready = await until(async () => {
            const o = await slot('onload');
            return o && o.a && o.b && o.n && !o.a.pending && !o.b.pending && !o.n.pending ? o : null;
        }, 20000);
        check('onload: all three ready', !!ready, await slot('onload'));
        const ids = ready ? [ready.a.instanceId, ready.b.instanceId, ready.n.instanceId] : [];
        await page.waitForTimeout(500);
        let reqs = initsSince(t).filter((r) => r.ids.some((i) => ids.includes(i)));
        check(
            'onload: one initialize batch for the page',
            reqs.length === 1 && ids.every((i) => reqs[0].ids.includes(i)),
            reqs
        );
        check(
            'onload: values read from the URL',
            ready && ready.a.values.a === '' && ready.b.values.b === '' && JSON.stringify(ready.n.values) === '{}',
            ready
        );
        t = Date.now();
        await probe('navigate', 'batch', { q: { a: '2' } });
        const after = await until(async () => {
            const o = await slot('onload');
            return o && o.a && !o.a.pending && o.a.values && o.a.values.a === '2' ? o : null;
        }, 15000);
        await page.waitForTimeout(800);
        reqs = initsSince(t).filter((r) => r.ids.some((i) => ids.includes(i)));
        check(
            'onload: a param change re-inits only the placement that read it',
            reqs.length === 1 && reqs[0].ids.length === 1 && reqs[0].ids[0] === ids[0],
            reqs
        );
        check('onload: the new value arrives', !!after, await slot('onload'));
        check(
            'onload: other placements keep their data',
            after && after.b.values.b === '' && !after.b.pending,
            after && after.b
        );
        observe('onload.logA', after && after.a.log);
        check(
            "onload: data is never the old params' while pending",
            after && after.a.log.every((l: string) => !/^pending:\{/.test(l)),
            after && after.a.log
        );
        await probe('navigate', 'home');
        await onRoute('home');
        t = Date.now();
        await probe('navigate', 'batch', { q: { a: '2' } });
        await onRoute('batch');
        await page.waitForTimeout(1500);
        reqs = initsSince(t);
        check('onload: a revisit within 30 s is served from the cache', reqs.length === 0, reqs);
        const merged = await page.evaluate(() => (window as any).__RPC__.onload.a.run());
        check(
            'inputs: hook pins < imperative pins < staged < call input',
            JSON.stringify(merged.first) === '{"a":1,"b":2,"c":3,"d":4}',
            merged.first
        );
        check(
            'inputs: staged inputs go with one call only',
            JSON.stringify(merged.second) === '{"a":1,"b":2,"c":2,"d":2}',
            merged.second
        );
        check('inputs: update input', merged.updated && merged.updated.e === 5, merged.updated);
        const o = await until(async () => {
            const x = await slot('onload');
            return x && x.a && x.a.input && x.a.input.e === 5 ? x : null;
        }, 4000);
        check('update replaces local data; get does not', !!o, await slot('onload'));
    });

    /* ---- Embeds ---- */
    await scenario('embeds', async () => {
        await probe('navigate', 'embed');
        await onRoute('embed');
        const e = await until(async () => {
            const x = await slot('embeds');
            return x && x.server && x.fetched && x.declared ? x : null;
        }, 20000);
        check('embeds: server-built, fetched and declared all render', !!e, await slot('embeds'));
        check(
            'embeds: each ran embedded with its key',
            e && ['server', 'fetched', 'declared'].every((k) => e[k].embedded === true && e[k].key === k),
            e
        );
        check(
            'embeds: instance ids are <placement>~<key>',
            e && ['server', 'fetched', 'declared'].every((k) => String(e[k].instanceId).endsWith('~' + k)),
            e
        );
    });

    /* ---- Cell renderers ---- */
    await scenario('cells', async () => {
        await probe('navigate', 'cells');
        await onRoute('cells');
        const c = await until(async () => {
            const x = await slot('cells');
            return x && x.status === 'ready' ? x : null;
        }, 15000);
        check(
            'cells: the portal row for this user',
            c &&
                c.rows &&
                c.rows.length === 1 &&
                c.rows[0].table === 'sys_user' &&
                c.rows[0].field === 'user_name' &&
                c.rows[0].renderer === 'badge',
            c
        );
        check(
            'cells: useComponentNamespaces loads the kit with the renderer',
            c && c.kits === 1 && c.renderers.includes('badge'),
            c
        );
        observe('cells.chains', c && c.chains);
        const n = await until(
            () =>
                page
                    .locator('[data-rpc-cell="badge"]')
                    .count()
                    .then((k: number) => k || null),
            20000
        );
        check('cells: a list renders the column with the renderer', Number(n || 0) > 0, n);
    });

    /* ---- Record watch ---- */
    await scenario('watch', async () => {
        await probe('navigate', 'watch');
        await onRoute('watch');
        const w = await until(async () => {
            const x = await slot('watch');
            return x && x.record && x.record.status === 'subscribed' && x.pref && x.pref.status !== 'subscribing'
                ? x
                : null;
        }, 20000);
        check('watch: a readable record subscribes', w && w.record.status === 'subscribed', await slot('watch'));
        check('watch: AMB connection open', w && w.record.amb === 'open' && w.record.connection === 'open', w);
        check('watch: a channel AMB refuses reports denied', w && w.pref.status === 'denied', w && w.pref);
        const pinged = await page.evaluate(() =>
            (window as any).__RPC__.watch.record.ping().then(
                () => 'ok',
                (e: any) => String((e && e.message) || e)
            )
        );
        check('watch: the page wrote the test record (and restored it)', pinged === 'ok', pinged);
        const ev = await until(async () => {
            const x = await slot('watch');
            return x && x.record.events.length >= 2 ? x : null;
        }, 15000);
        check('watch: both changes to the watched record arrive', !!ev, await slot('watch'));
        observe('watch.events', ev && ev.record.events);
    });

    /* ---- Editor engines (lazy CodeMirror / TipTap chunks) ---- */
    await scenario('editors', async () => {
        const from = consoleErrors.length;
        await probe('navigate', 'editors');
        await onRoute('editors');
        // Ready = both editors report data-status="ready" (their engines loaded and mounted).
        const ready = await until(
            async () =>
                (await page
                    .locator('[data-rpc-editor="code"] [data-slot="code-editor"][data-status="ready"] .cm-content')
                    .count()) &&
                (await page
                    .locator(
                        '[data-rpc-editor="rte"] [data-slot="rich-text-editor"][data-status="ready"] [contenteditable="true"]'
                    )
                    .count())
                    ? true
                    : null,
            20000
        );
        check('editors: both engines load and mount', !!ready, await slot('editors'));
        const flags = await slot('editors');
        check(
            'editors: isCodeEngineLoaded / isRichTextEngineLoaded report the loaded engines',
            flags && flags.codeEngine === true && flags.rteEngine === true,
            flags
        );
        await page.locator('[data-rpc-editor="code"] .cm-content').first().click();
        await page.keyboard.press('End');
        await page.waitForTimeout(300);
        await page.keyboard.type(' typed', { delay: 20 });
        await page.locator('[data-rpc-editor="rte"] [role="textbox"]').first().click();
        await page.keyboard.press('End');
        await page.waitForTimeout(300);
        await page.keyboard.type(' world', { delay: 20 });
        const typed = await until(async () => {
            const x = await slot('editors');
            return x && /typed/.test(x.code) && /world/.test(x.html) ? x : null;
        }, 5000);
        check('editors: typing changes both values', !!typed, await slot('editors'));
        await page.locator('[data-rpc-editor-save]').first().click();
        const saved = await until(async () => {
            const x = await slot('editors');
            return x && x.saved && /typed/.test(x.saved.code) && /world/.test(x.saved.html) ? x : null;
        }, 15000);
        check('editors: save sends both values to the server', !!saved, await slot('editors'));
        observe('editors.saved', saved && saved.saved);
        const errs = consoleErrors.slice(from);
        check('editors: no console errors', errs.length === 0, errs.slice(0, 5));
    });

    /* ---- Theme ---- */
    await scenario('theme', async () => {
        await probe('setTheme', 'dark');
        let d = await until(async () => ((await hostDark()) ? true : null), 3000);
        let s = await snap();
        check(
            'theme: setTheme(dark) puts the dark class on the host',
            d && s.theme.resolvedTheme === 'dark' && s.theme.theme === 'dark',
            s.theme
        );
        check(
            'theme: persisted in localStorage rp-theme',
            (await page.evaluate(() => localStorage.getItem('rp-theme'))) === 'dark',
            null
        );
        observe('theme.darkShadows', s.shadows);
        await probe('setTheme', 'bogus');
        await page.waitForTimeout(200);
        check('theme: unknown values are ignored', (await snap()).theme.theme === 'dark', (await snap()).theme);
        await page.evaluate(() =>
            (window as any).__RPC__.probe.setTheme((m: string) => (m === 'dark' ? 'light' : 'dark'))
        );
        d = await until(async () => ((await hostDark()) === false ? true : null), 3000);
        s = await snap();
        check('theme: updater form', d && s.theme.theme === 'light', s.theme);
        await probe('setTheme', 'system');
    });
} finally {
    const pass = results.checks.filter((c) => c.ok).length;
    console.log(
        `\n${host}: ${pass} / ${results.checks.length} checks passed, ${Object.keys(results.obs).length} observations`
    );
    if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, `results-${host}.json`), JSON.stringify(results, null, 2));
    await ctx.close().catch(() => {});
    await browser.close().catch(() => {});
}
