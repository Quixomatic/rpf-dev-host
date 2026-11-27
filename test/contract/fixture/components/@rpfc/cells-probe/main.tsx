import * as React from 'react';
import { useCellRendererConfig, useComponentNamespaces } from '@portal/runtime';

/**
 * Contract fixture: the portal's cell renderer rows as the runtime hands them to this user, and whether the kits
 * load through useComponentNamespaces with the renderer the row names. Published on `window.__RPC__.cells`.
 */
export default function CellsProbe() {
    const cfg = useCellRendererConfig();
    const kits = cfg ? Object.values(cfg.kits) : null;
    const ns = useComponentNamespaces(kits);
    const w = window as any;
    w.__RPC__ = w.__RPC__ || {};
    const renderers: string[] = [];
    for (const m of Object.values(ns.namespaces || {}))
        if (m && m.cellRenderers) for (const k of Object.keys(m.cellRenderers)) renderers.push(k);
    w.__RPC__.cells = {
        rows: cfg ? cfg.rows.map((r) => ({ table: r.table, field: r.field, renderer: r.renderer })) : null,
        kits: kits ? kits.length : 0,
        status: ns.status,
        renderers: renderers.sort(),
        chains: cfg && cfg.chains ? Object.keys(cfg.chains).sort() : [],
    };
    return (
        <div data-rpc-cells={ns.status} className="p-2 text-xs">
            cells {ns.status}
        </div>
    );
}
