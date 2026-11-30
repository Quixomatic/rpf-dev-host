/**
 * Builds the dev host into dist/ (served by `rpf dev` at /__rpf/host/): boot.js plus code-split chunks (React, the
 * runtime, each kit module and library loaded lazily), the kit's CSS dependencies, kit-candidates.json (the kit's
 * Tailwind classes for the portal sheet) and kit-manifest.json (kit files + hashes, for drift checks).
 *
 * Kit guard: the only files allowed from kit/ (React Portal's host kit, synced) are kit/components/ui/* and the two
 * engine wrappers. Anything else from kit/ reaching the bundle fails the build.
 *
 *   bun run build
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import * as esbuild from 'esbuild';
import { KIT_DIR, KIT_ROOT, ROOT, kitFiles, kitSpecifiers } from './kit.ts';
import { extractCandidates } from '@quixomatic/rpf-core/dev/compile.ts';

const DIST = join(ROOT, 'dist');
/** The workspace root's node_modules (pnpm's hoisted layout puts every package there). */
const ROOT_NM = join(ROOT, '..', 'node_modules');
const SHIMS = join(ROOT, 'src', 'kit-shims');
/** The kit's two engine wrappers outside components/ui (the only other host files the build may read). */
const ENGINE_FILES = [join(KIT_ROOT, 'portal-code.js'), join(KIT_ROOT, 'portal-rte.js')];

/**
 * The license notices of every third-party package that reached the bundle. MIT and ISC require the copyright and
 * license text to travel with copies; esbuild's `.LEGAL.txt` files only keep inline `@license` comments, so this
 * collects each package's own LICENSE file (by package.json `name` and `version`, from the metafile inputs).
 * @param inputs the esbuild metafile input paths (relative to the dev-host folder)
 * @returns the notices file text
 */
function thirdPartyNotices(inputs: string[]): string {
    const pkgs = new Map<string, { name: string; version: string; license: string; text: string }>();
    for (const i of inputs) {
        const p = resolve(ROOT, i).split('\\').join('/');
        const at = p.lastIndexOf('/node_modules/');
        if (at < 0) continue;
        const rest = p.slice(at + '/node_modules/'.length).split('/');
        const dir =
            p.slice(0, at + '/node_modules/'.length) + (rest[0].startsWith('@') ? rest[0] + '/' + rest[1] : rest[0]);
        if (pkgs.has(dir) || !existsSync(join(dir, 'package.json'))) continue;
        const meta = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
        const lic = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license', 'LICENCE', 'license.md'].find((f) =>
            existsSync(join(dir, f))
        );
        const license = typeof meta.license === 'string' ? meta.license : (meta.license && meta.license.type) || '';
        pkgs.set(dir, {
            name: meta.name,
            version: meta.version,
            license,
            text: lic
                ? readFileSync(join(dir, lic), 'utf8').trim()
                : `(no license file in the package; license: ${license})`,
        });
    }
    // One entry per name@version (a package can sit in several node_modules folders).
    const seen = new Set<string>();
    const list = Array.from(pkgs.values())
        .filter((x) => !seen.has(x.name + '@' + x.version) && seen.add(x.name + '@' + x.version))
        .sort((a, b) => a.name.localeCompare(b.name));
    const head = [
        'Third-party software bundled in the rpf dev host (assets/dev-host).',
        "The dev host's own code and React Portal's host kit are under the package's MIT license (LICENSE).",
        '',
        list.map((x) => `- ${x.name} ${x.version} (${x.license})`).join('\n'),
        '',
    ].join('\n');
    return head + list.map((x) => `\n${'='.repeat(78)}\n${x.name} ${x.version}\n\n${x.text}\n`).join('');
}

/** The first node_modules that has a package (dev-host's own first, then the workspace root's). */
function pkgDir(name: string): string {
    for (const nm of [join(ROOT, 'node_modules'), ROOT_NM]) {
        const d = join(nm, name);
        if (existsSync(join(d, 'package.json'))) {
            const pj = JSON.parse(readFileSync(join(d, 'package.json'), 'utf8'));
            // The host's react / react-dom are a ServiceNow renderer shim: never use them.
            if (!/react-shim/.test(pj.name)) return d;
        }
    }
    throw new Error(`dev-host build: package ${name} not found (install dev-host's devDependencies)`);
}

rmSync(DIST, { recursive: true, force: true });
mkdirSync(join(DIST, 'css'), { recursive: true });

const specs = kitSpecifiers();
const kitIndex =
    'export const KIT_LOADERS = {\n' +
    Object.entries(specs)
        .map(([spec, files]) => {
            const imports = files.map((f) => `import(${JSON.stringify(join(KIT_DIR, f).split('\\').join('/'))})`);
            return files.length === 1
                ? `  ${JSON.stringify(spec)}: () => ${imports[0]},`
                : `  ${JSON.stringify(spec)}: () => Promise.all([${imports.join(', ')}]).then((m) => Object.assign({}, ...m)),`;
        })
        .join('\n') +
    '\n};\n';

const SHIM_OF: Record<string, string> = {
    overlay: 'overlay.ts',
    'theme-mode': 'theme-mode.ts',
    sidebar: 'sidebar.ts',
    fonts: 'fonts.ts',
    color: 'color.ts',
};

const t0 = Date.now();
const result = await esbuild.build({
    // boot: the portal page; stage: the component stage's chrome (component workspaces).
    entryPoints: { boot: join(ROOT, 'src', 'boot.tsx'), stage: join(ROOT, 'src', 'stage', 'main.tsx') },
    outdir: DIST,
    bundle: true,
    splitting: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    sourcemap: 'linked',
    metafile: true,
    jsx: 'automatic',
    loader: { '.js': 'jsx' },
    chunkNames: 'chunks/[name]-[hash]',
    // React's development build: readable errors and warnings (it's a dev runtime), at ~2x React's size.
    define: { 'process.env.NODE_ENV': '"development"' },
    legalComments: 'linked',
    alias: {
        react: pkgDir('react'),
        'react-dom': pkgDir('react-dom'),
        scheduler: pkgDir('scheduler'),
    },
    nodePaths: [join(ROOT, 'node_modules'), ROOT_NM],
    logLevel: 'warning',
    plugins: [
        {
            name: 'rpf-dev-host',
            setup(b) {
                b.onResolve({ filter: /^rpf:kit$/ }, () => ({ path: 'kit-index', namespace: 'rpf' }));
                // TipTap's exports map hides its package.json (the shim reads the version from it): point at the file.
                b.onResolve({ filter: /^@tiptap\/core\/package\.json$/ }, () => ({
                    path: join(pkgDir('@tiptap/core'), 'package.json'),
                }));
                b.onLoad({ filter: /.*/, namespace: 'rpf' }, () => ({
                    contents: kitIndex,
                    loader: 'js',
                    resolveDir: ROOT,
                }));
                b.onResolve({ filter: /^#\// }, (a) => {
                    const m = /^#\/(runtime|components\/ui)\/(.+)$/.exec(a.path);
                    if (m && m[1] === 'components/ui') {
                        for (const ext of ['.jsx', '.js'])
                            if (existsSync(join(KIT_DIR, m[2] + ext))) return { path: join(KIT_DIR, m[2] + ext) };
                    }
                    if (m && m[1] === 'runtime' && SHIM_OF[m[2]]) return { path: join(SHIMS, SHIM_OF[m[2]]) };
                    return {
                        errors: [
                            { text: `dev-host: no clean-room module for host import "${a.path}" (from ${a.importer})` },
                        ],
                    };
                });
                // The kit's lazily loaded engines, as lazy chunks of the dev host (bundled like every other host
                // library, at the host's pinned versions; scripts/check-registry.ts). Charts: the dev host's own
                // module (Recharts must render with the dev host's React). Code and rich text: the host's generic
                // engine wrappers (src/portal-code.js, src/portal-rte.js: CodeMirror / TipTap only, no React, no host
                // runtime), compiled like the kit pieces they belong to.
                b.onResolve({ filter: /^\.\.\/\.\.\/portal-(charts|code|rte)$/ }, (a) => {
                    if (!a.importer.startsWith(KIT_DIR)) return undefined;
                    if (a.path.endsWith('charts')) return { path: join(SHIMS, 'charts.ts') };
                    return { path: join(KIT_ROOT, a.path.slice('../../'.length) + '.js') };
                });
                // portal-rte.js reads TipTap from the host's pre-bundle; the dev host re-exports the packages.
                b.onResolve({ filter: /^\.\/vendor\/tiptap$/ }, (a) =>
                    ENGINE_FILES.includes(a.importer) ? { path: join(SHIMS, 'tiptap.ts') } : undefined
                );
            },
        },
    ],
});

// Kit guard: nothing from kit/ but the kit folder and the two engine wrappers.
const inputs = Object.keys(result.metafile!.inputs);
const leaked = inputs
    .map((i) => resolve(ROOT, i))
    .filter((p) => p.startsWith(KIT_ROOT + '\\') || p.startsWith(KIT_ROOT + '/'))
    .filter((p) => !p.startsWith(KIT_DIR) && !ENGINE_FILES.includes(p) && !p.includes('node_modules'));
if (leaked.length) {
    console.error('dev-host build: kit/ files outside the kit reached the bundle:\n  ' + leaked.join('\n  '));
    process.exit(1);
}

// CSS the portal sheet imports (MIT): tw-animate-css and shadcn's tailwind.css.
copyFileSync(join(pkgDir('tw-animate-css'), 'dist', 'tw-animate.css'), join(DIST, 'css', 'tw-animate.css'));
copyFileSync(join(pkgDir('shadcn'), 'dist', 'tailwind.css'), join(DIST, 'css', 'shadcn-tailwind.css'));

// The kit's and the shell's Tailwind classes, for the portal sheet.
const cands = new Set<string>();
for (const { file } of kitFiles())
    for (const c of extractCandidates(readFileSync(join(KIT_DIR, file), 'utf8'))) cands.add(c);
for (const f of ENGINE_FILES) for (const c of extractCandidates(readFileSync(f, 'utf8'))) cands.add(c);
for (const i of inputs) {
    const p = resolve(ROOT, i);
    if (p.startsWith(join(ROOT, 'src')) && /\.(tsx|ts)$/.test(p))
        for (const c of extractCandidates(readFileSync(p, 'utf8'))) cands.add(c);
}
writeFileSync(join(DIST, 'kit-candidates.json'), JSON.stringify(Array.from(cands).sort()));

const hostFacts = JSON.parse(readFileSync(join(KIT_ROOT, 'host-facts.json'), 'utf8'));
const files = kitFiles();
writeFileSync(
    join(DIST, 'kit-manifest.json'),
    JSON.stringify(
        {
            // The host kit folder, named without a repository path (this file ships in the public package).
            source: 'components/ui',
            hostVersion: hostFacts.hostVersion,
            kitHash: createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 16),
            specifiers: specs,
            files,
        },
        null,
        2
    )
);

writeFileSync(join(DIST, 'THIRD_PARTY_NOTICES.txt'), thirdPartyNotices(inputs));

const outs = Object.entries(result.metafile!.outputs).filter(([f]) => f.endsWith('.js'));
const total = outs.reduce((n, [, o]) => n + o.bytes, 0);
const bootOut = outs.find(([f]) => /boot\.js$/.test(f));
console.log(
    `dev-host: ${outs.length} chunks, ${(total / 1024).toFixed(0)} KB total, boot ${(((bootOut && bootOut[1].bytes) || 0) / 1024).toFixed(0)} KB, ${Object.keys(specs).length} kit modules, ${cands.size} kit classes, ${Date.now() - t0} ms`
);
console.log(`kit: ${relative(ROOT, KIT_DIR)} (${files.length} files)`);

const check = spawnSync(process.execPath, ['run', join(ROOT, 'scripts', 'check-kit.ts')], { stdio: 'inherit' });
if (check.status !== 0) process.exit(1);
const reg = spawnSync(process.execPath, ['run', join(ROOT, 'scripts', 'check-registry.ts')], { stdio: 'inherit' });
if (reg.status !== 0) process.exit(1);
