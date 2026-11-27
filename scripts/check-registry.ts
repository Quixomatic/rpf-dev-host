/**
 * Library parity guard (James, 2026-11-27): the dev host must expose the same registry specifiers as the real host,
 * with the same pinned library versions. Reads, at build time and in the repo only:
 *   - the real host's registry specifiers (the quoted `components:*` / `utilities:*` strings in
 *     packages/portal-host/src/runtime/registry.js; only the names are read, nothing is copied);
 *   - the version ranges in packages/portal-host/package.json (and its react shim's version).
 * Fails when a specifier is missing on either side or a shared library's version differs from dev-host's pin.
 *
 *   bun run scripts/check-registry.ts
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO, ROOT, kitSpecifiers } from './kit.ts';

let bad = 0;
const fail = (m: string) => {
    bad++;
    console.log('FAIL  ' + m);
};

const HOST = join(REPO, 'packages', 'portal-host');
const registry = readFileSync(join(HOST, 'src', 'runtime', 'registry.js'), 'utf8');
const hostSpecs = new Set(Array.from(registry.matchAll(/'((?:components|utilities):[a-z0-9-]+)'/g), (m) => m[1]));
const utilities = readFileSync(join(ROOT, 'src', 'utilities.ts'), 'utf8');
const devSpecs = new Set(
    Object.keys(kitSpecifiers()).concat(Array.from(utilities.matchAll(/'(utilities:[a-z0-9-]+)'/g), (m) => m[1]))
);
for (const s of hostSpecs) if (!devSpecs.has(s)) fail(`the real host provides ${s}; the dev host doesn't`);
for (const s of devSpecs) if (!hostSpecs.has(s)) fail(`the dev host provides ${s}; the real host doesn't`);

const clean = (v: string) => String(v || '').replace(/^[\^~=]/, '');
const hostPkg = JSON.parse(readFileSync(join(HOST, 'package.json'), 'utf8'));
const hostDeps: Record<string, string> = { ...hostPkg.devDependencies, ...hostPkg.dependencies };
// The host's react / react-dom are a renderer shim; its version is React's.
const shim = JSON.parse(readFileSync(join(HOST, 'react-shim', 'package.json'), 'utf8'));
hostDeps.react = shim.version;
hostDeps['react-dom'] = shim.version;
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

console.log(
    bad
        ? `\n${bad} problem(s)`
        : `registry ok: ${hostSpecs.size} specifiers match; ${shared} shared libraries at the host's versions`
);
process.exit(bad ? 1 : 0);
