/**
 * Copies the contract fixtures (portal.mjs + components/@rpfc) into a lab workspace folder made by `rpf init`
 * (its forge.workspace.json, .forge/ and other files are left alone). Then `rpf push` there puts the lab portal on
 * the instance, and `rpf dev` there serves the same portal locally.
 *
 *   bun run test/contract/sync.ts <workspace folder>
 */
import { cpSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const target = process.argv[2];
if (!target || !existsSync(join(target, 'forge.workspace.json'))) {
    console.error('usage: bun run test/contract/sync.ts <workspace folder with forge.workspace.json>');
    process.exit(2);
}
const src = join(import.meta.dir, 'fixture');
cpSync(join(src, 'portal.mjs'), join(target, 'portal.mjs'));
// The fixture folder is the source of truth for @rpfc: stale components there are replaced as a whole.
rmSync(join(target, 'components', '@rpfc'), { recursive: true, force: true });
cpSync(join(src, 'components', '@rpfc'), join(target, 'components', '@rpfc'), { recursive: true });
console.log(`synced the contract fixtures into ${target}`);
