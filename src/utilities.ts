/**
 * The `utilities:*` host modules (runtime-api/host-kit.md "Data libraries"): the page's TanStack libraries, dnd-kit,
 * `cn` and the color code. Loaded lazily, so a page that doesn't use a table library never downloads it.
 */
export const UTILITY_LOADERS: Record<string, () => Promise<Record<string, unknown>>> = {
    'utilities:react-query': () => import('@tanstack/react-query') as any,
    'utilities:react-table': () => import('@tanstack/react-table') as any,
    'utilities:react-virtual': () => import('@tanstack/react-virtual') as any,
    'utilities:cn': () => import('cn') as any,
    'utilities:color': () => import('./kit-shims/color.ts') as any,
    'utilities:dnd-kit': async () => {
        const [core, sortable, utilities] = await Promise.all([
            import('@dnd-kit/core'),
            import('@dnd-kit/sortable'),
            import('@dnd-kit/utilities'),
        ]);
        // One module, as the docs describe: core + sortable + CSS.
        return { ...core, ...sortable, CSS: (utilities as any).CSS };
    },
};
