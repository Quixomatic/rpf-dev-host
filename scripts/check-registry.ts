/**
 * Library parity guard (James, 2026-11-27): the dev host must expose the same registry specifiers as the real host,
 * with the same pinned library versions. Reads kit/host-facts.json (derived from React Portal's host by the TurboForge
 * workspace sync): the real host's registry specifiers, its library version ranges (React's from its react shim) and
 * the installed versions of the editor engines' packages.
 * Fails when a specifier is missing on either side or a shared library's version differs from dev-host's pin.
 *
 *   bun run scripts/check-registry.ts
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KIT_ROOT, ROOT, kitSpecifiers } from './kit.ts';

let bad = 0;
const fail = (m: string) => {
    bad++;
    console.log('FAIL  ' + m);
};

const facts = JSON.parse(readFileSync(join(KIT_ROOT, 'host-facts.json'), 'utf8'));
const hostSpecs = new Set<string>(facts.specifiers);
const utilities = readFileSync(join(ROOT, 'src', 'utilities.ts'), 'utf8');
const devSpecs = new Set(
    Object.keys(kitSpecifiers()).concat(Array.from(utilities.matchAll(/'(utilities:[a-z0-9-]+)'/g), (m) => m[1]))
);
for (const s of hostSpecs) if (!devSpecs.has(s)) fail(`the real host provides ${s}; the dev host doesn't`);
for (const s of devSpecs) if (!hostSpecs.has(s)) fail(`the dev host provides ${s}; the real host doesn't`);

const clean = (v: string) => String(v || '').replace(/^[\^~=]/, '');
// The host's react / react-dom are a renderer shim; host-facts carries its version as React's.
const hostDeps: Record<string, string> = facts.dependencies;
const devPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const devDeps: Record<string, string> = devPkg.devDependencies || {};
// The tooling and type packages aren't runtime libraries.
const SKIP = new Set(['@types/bun', '@types/react', '@types/react-dom', 'typescript', 'esbuild', 'shadcn']);
let shared = 0;
for (const [name, v] of Object.entries(devDeps)) {
    if (SKIP.has(name) || !(name in hostDeps)) continue;
    shared++;
    if (clean(hostDeps[name]) !== clean(v)) fail(`${name}: dev host pins ${v}, the real host uses ${hostDeps[name]}`);
}

// The editor engines (the kit's lazy portal-code / portal-rte chunks): every package they import, and the TipTap
// packages the dev host's tiptap shim re-exports, must be pinned in dev-host at the version the host has installed
// (several are transitive in the host, e.g. @codemirror/lang-html; host-facts.json carries the host's installed ones).
const engineSpecs = new Set<string>();
const pkgOf = (spec: string) =>
    spec
        .split('/')
        .slice(0, spec.startsWith('@') ? 2 : 1)
        .join('/');
for (const f of ['portal-code.js', 'portal-rte.js'])
    for (const m of readFileSync(join(KIT_ROOT, f), 'utf8').matchAll(/from '([^'.][^']*)'/g))
        engineSpecs.add(pkgOf(m[1]));
for (const m of readFileSync(join(ROOT, 'src', 'kit-shims', 'tiptap.ts'), 'utf8').matchAll(/from '(@[^']+)'/g))
    engineSpecs.add(pkgOf(m[1]));
const hostInstalled: Record<string, string | null> = facts.installed;
let engineCount = 0;
for (const name of engineSpecs) {
    const installed = hostInstalled[name];
    if (!installed) {
        fail(`engine library ${name}: not installed in the real host (host-facts.json)`);
        continue;
    }
    engineCount++;
    if (!devDeps[name]) fail(`engine library ${name}: not pinned in dev-host (the real host has ${installed})`);
    else if (clean(devDeps[name]) !== installed)
        fail(`engine library ${name}: dev host pins ${devDeps[name]}, the real host has ${installed}`);
}

console.log(
    bad
        ? `\n${bad} problem(s)`
        : `registry ok: ${hostSpecs.size} specifiers match; ${shared} shared libraries and ${engineCount} editor engine libraries at the host's versions`
);
process.exit(bad ? 1 : 0);
