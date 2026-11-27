import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Where the host kit lives and which module specifiers its files provide (shared by the build and check-kit).
 * The kit is compiled from the host's own folder at build time, never copied into dev-host (plan §3.4).
 */

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO = resolve(ROOT, '..', '..');
export const KIT_DIR = join(REPO, 'packages', 'portal-host', 'src', 'components', 'ui');

/** Kit files (sorted) with their sha256. */
export function kitFiles(): { file: string; sha256: string }[] {
    return readdirSync(KIT_DIR)
        .filter((f) => /\.(jsx|js)$/.test(f))
        .sort()
        .map((file) => ({
            file,
            sha256: createHash('sha256')
                .update(readFileSync(join(KIT_DIR, file)))
                .digest('hex'),
        }));
}

/**
 * Specifier → the kit files that make it up. `components:chart` is chart.jsx plus chart-blocks.jsx ("ship under
 * the same module", per the chart file's header); helper files without a component of their own (logo-geometry)
 * and the host's own Toaster (sonner) aren't specifiers.
 */
export function kitSpecifiers(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const { file } of kitFiles()) {
        const name = basename(file).replace(/\.(jsx|js)$/, '');
        if (name === 'logo-geometry' || name === 'sonner' || name === 'chart-blocks') continue;
        out[`components:${name}`] = name === 'chart' ? ['chart.jsx', 'chart-blocks.jsx'] : [file];
    }
    return out;
}
