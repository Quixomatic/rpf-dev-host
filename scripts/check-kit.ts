/**
 * Kit drift guard (plan §3.4, James 2026-11-27): the host kit must be compiled from
 * packages/portal-host/src/components/ui at build time, never forked by hand into dev-host. Fails when:
 *   - any file under dev-host/src has the same name as a kit file, or the same content (sha256) as one;
 *   - dist/kit-manifest.json (after a build) doesn't list exactly the current kit files and hashes.
 *
 *   bun run scripts/check-kit.ts
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { kitFiles, ROOT } from './kit.ts';

let bad = 0;
const fail = (m: string) => {
    bad++;
    console.log('FAIL  ' + m);
};

const kit = kitFiles();
const names = new Set(kit.map((k) => k.file.replace(/\.(jsx|js)$/, '')));
const hashes = new Set(kit.map((k) => k.sha256));

/** Every file under a folder. */
function walk(dir: string): string[] {
    const out: string[] = [];
    for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) out.push(...walk(p));
        else out.push(p);
    }
    return out;
}

for (const f of walk(join(ROOT, 'src'))) {
    const rel = relative(ROOT, f).split('\\').join('/');
    const stem = rel
        .split('/')
        .pop()!
        .replace(/\.(jsx|js|tsx|ts)$/, '');
    // Shim modules are named after the host runtime modules they replace, never after kit files.
    if (/\.(jsx|js)$/.test(f) && names.has(stem)) fail(`${rel} looks like a hand copy of the kit file ${stem}`);
    const h = createHash('sha256').update(readFileSync(f)).digest('hex');
    if (hashes.has(h)) fail(`${rel} is a byte copy of a kit file`);
}

const manifestFile = join(ROOT, 'dist', 'kit-manifest.json');
if (existsSync(manifestFile)) {
    const m = JSON.parse(readFileSync(manifestFile, 'utf8'));
    const want = JSON.stringify(kit);
    if (JSON.stringify(m.files) !== want) fail('dist/kit-manifest.json is stale: rebuild dev-host (bun run build)');
} else console.log('note  no dist/kit-manifest.json yet (build first to check it)');

console.log(bad ? `\n${bad} problem(s)` : `kit ok: ${kit.length} files compiled from the host's components/ui`);
process.exit(bad ? 1 : 0);
