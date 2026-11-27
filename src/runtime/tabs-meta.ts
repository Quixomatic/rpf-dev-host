import { createStore } from './store.ts';

/**
 * Page-tab meta set by the content (title, dirty, badge, icon), by tab key. Its own module so the no-op rule can be
 * unit tested without the kit (test/units.ts).
 */
export interface TabMeta {
    title?: string;
    dirty?: boolean;
    badge?: number;
    icon?: string;
}

export const metaStore = createStore<Record<string, TabMeta>>({});

/**
 * Patches a tab's meta. A no-op when every patched value is already the stored one, so content that reports its
 * state on each render (setDirty(false) from an effect) never loops through a re-render.
 */
export function setTabMeta(key: string, patch: TabMeta): void {
    const cur = metaStore.get()[key] || {};
    const changed = Object.keys(patch).some((k) => !Object.is((cur as any)[k], (patch as any)[k]));
    if (!changed) return;
    metaStore.set((m) => ({ ...m, [key]: { ...(m[key] || {}), ...patch } }));
}
