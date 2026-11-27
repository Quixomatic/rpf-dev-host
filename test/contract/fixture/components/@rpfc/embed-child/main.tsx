import * as React from 'react';
import { useServer } from '@portal/runtime';

/**
 * Contract fixture embedded by rpfc/embed-parent: reports what its own server script saw (its options' label,
 * whether it ran embedded, its key) on `window.__RPC__.embeds[<label>]`.
 */
export default function EmbedChild() {
    const { data, pending, instanceId, options } = useServer();
    const label = String((data && data.label) || (options && (options as any).label) || '?');
    const w = window as any;
    w.__RPC__ = w.__RPC__ || {};
    w.__RPC__.embeds = w.__RPC__.embeds || {};
    if (data && !pending)
        w.__RPC__.embeds[label] = {
            label: data.label,
            embedded: data.embedded,
            key: data.key,
            instanceId,
        };
    return (
        <div data-rpc-embed={label} className="p-2 text-xs">
            child {label} {pending ? '…' : 'ready'}
        </div>
    );
}
