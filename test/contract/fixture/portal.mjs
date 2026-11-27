// rpf dev contract suite lab portal (packages/dev-host/test/contract). Owned by x_312987_r19test on dev189813.
// sync.ts copies this file and components/@rpfc into the lab workspace; the suite runs the same assertions against
// the real host and the rpf dev host.
export default {
    slug: 'rpf-contract',
    name: 'rpf contract',
    description: 'rpf dev contract suite lab portal (fixtures)',
    app: 'x_312987_r19test',
    updateSet: 'rpf contract lab',
    active: false,
    isDefault: false,
    isTemplate: false,
    roles: '',
    theme: 'bubblegum',
    layout: 'app-shell',
    home: 'home',
    settings: {
        contentWidth: '5xl',
    },
    portalWidgets: [
        {
            key: 'sidebar',
            c: 'app-sidebar',
            region: 'sidebar',
            order: 100,
            options: {
                collapsible: 'icon',
                brand: 'rpf contract',
            },
        },
        {
            key: 'header',
            c: 'app-header',
            region: 'header',
            order: 100,
            options: {
                sidebarTrigger: true,
            },
        },
        {
            key: 'probe',
            c: 'rpfc/probe',
            // In the header, next to app-header: an empty footer region would otherwise render (and add height)
            // only for the probe, which sp and SalesWon don't have.
            region: 'header',
            order: 900,
        },
    ],
    pages: [
        {
            route: 'home',
            name: 'Home',
            order: 100,
            widgets: [
                { key: 'links', c: 'rpfc/links', order: 100 },
                { key: 'title', c: 'rpfc/title', order: 200 },
            ],
        },
        {
            route: 'loc/:id',
            name: 'Location',
            order: 110,
            widgets: [
                { key: 'links', c: 'rpfc/links', order: 100 },
                { key: 'title', c: 'rpfc/title', order: 200, options: { entry: 'Loc entry' } },
            ],
        },
        {
            route: 'batch',
            name: 'Batch',
            order: 120,
            widgets: [
                { key: 'a', c: 'rpfc/onload', order: 100, options: { label: 'a', reads: 'a' } },
                { key: 'b', c: 'rpfc/onload', order: 200, options: { label: 'b', reads: 'b' } },
                { key: 'n', c: 'rpfc/onload', order: 300, options: { label: 'n', reads: '' } },
                { key: 'links', c: 'rpfc/links', order: 400 },
            ],
        },
        {
            route: 'panels',
            name: 'Panels',
            order: 130,
            defaultPanel: 'info',
            widgets: [{ key: 'links', c: 'rpfc/links', order: 100 }],
        },
        {
            route: 'tabs',
            name: 'Tabs',
            order: 140,
            widgets: [{ key: 'tabs', c: 'rpfc/tabs', order: 100 }],
        },
        {
            route: 'embed',
            name: 'Embed',
            order: 150,
            widgets: [{ key: 'parent', c: 'rpfc/embed-parent', order: 100 }],
        },
        {
            route: 'cells',
            name: 'Cells',
            order: 160,
            widgets: [
                { key: 'probe', c: 'rpfc/cells-probe', order: 100 },
                {
                    key: 'users',
                    c: 'list-view',
                    order: 200,
                    options: {
                        table: 'sys_user',
                        columns: 'user_name,name',
                        query: 'active=true',
                        orderBy: 'user_name',
                        pageSize: 5,
                        syncUrl: false,
                    },
                },
            ],
        },
        {
            route: 'width',
            name: 'Width',
            order: 170,
            contentWidth: '3xl',
            widgets: [
                { key: 'title', c: 'rpfc/title', order: 100, options: { title: 'Custom title', detail: 'Detail' } },
            ],
        },
        {
            route: 'variant',
            name: 'Variant',
            order: 180,
            widgets: [{ key: 'title', c: 'rpfc/title', order: 100 }],
            variants: [
                {
                    key: 'alt',
                    name: 'Alt',
                    title: 'Variant alt',
                    order: 100,
                    condition: 'mode=alt',
                    contentWidth: '4xl',
                    widgets: [{ key: 'title', c: 'rpfc/title', order: 100, options: { detail: 'alt' } }],
                },
            ],
        },
        {
            route: 'editors',
            name: 'Editors',
            order: 200,
            widgets: [{ key: 'editors', c: 'rpfc/editors', order: 100 }],
        },
        {
            route: 'watch',
            name: 'Watch',
            order: 190,
            widgets: [
                { key: 'watch', c: 'rpfc/watch', order: 100, options: { name: 'pref', pref: true } },
                {
                    key: 'record',
                    c: 'rpfc/watch',
                    order: 200,
                    // A SalesWon test record on dev189813 (the D3 record watch check used it too); ping restores it.
                    options: {
                        name: 'record',
                        table: 'x_saw_crm_opportunity',
                        sysId: '6702241983305750e8fbc9a6feaad339',
                        field: 'description',
                    },
                },
            ],
        },
    ],
    panels: [
        {
            key: 'info',
            title: 'Info',
            icon: 'info',
            pages: ['panels', 'home'],
            order: 100,
            widgets: [{ key: 'body', c: 'rpfc/panel-body', order: 100, options: { name: 'info' } }],
        },
        {
            key: 'other',
            title: 'Other',
            icon: 'circle-help',
            pages: [],
            order: 200,
            widgets: [{ key: 'body', c: 'rpfc/panel-body', order: 100, options: { name: 'other' } }],
        },
    ],
    menus: [
        { key: 'account', name: 'Account', items: [] },
        { key: 'footer', name: 'Footer', items: [] },
        {
            key: 'primary',
            name: 'Primary',
            items: [
                { page: 'home', label: 'Home', icon: 'house', order: 100 },
                { page: 'batch', label: 'Batch', icon: 'layers', order: 200 },
                { page: 'panels', label: 'Panels', icon: 'panel-right', order: 300 },
                { page: 'tabs', label: 'Tabs', icon: 'folder', order: 400 },
            ],
        },
    ],
    cellRenderers: [
        {
            table: 'sys_user',
            field: 'user_name',
            c: 'rpfc/cells',
            renderer: 'badge',
            order: 100,
        },
    ],
};
