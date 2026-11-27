import * as React from 'react';
import { defineCellRenderers } from 'components:app/cell-renderer';

/**
 * Contract fixture: a list cell renderer kit with one renderer, `badge`, that marks its cells
 * (`data-rpc-cell`) so the suite can see that lists on both hosts resolved the portal's renderer row.
 */

/** One cell: the display value in a marked span. */
function Badge(p: { displayValue?: string; value?: unknown }) {
    return (
        <span data-rpc-cell="badge" className="truncate rounded-sm bg-muted px-1 text-xs">
            {String(p.displayValue || p.value || '')}
        </span>
    );
}

export const cellRenderers = defineCellRenderers({
    badge: { render: Badge, defaults: {} },
});

/** Studio preview. */
export default function Preview() {
    return <div className="p-2 text-xs">Contract cells</div>;
}
