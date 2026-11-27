import * as React from 'react';
import { Embed, useEmbeddedWidget, useServer } from '@portal/runtime';
import EmbedChild from 'components:rpfc/embed-child';

/**
 * Contract fixture for embeds: the same child three ways (a server-built model from $sp.getWidget, a fetched model
 * from useEmbeddedWidget, and a declared embed with its own embedKey). Each child reports itself.
 */
export default function EmbedParent() {
    const { data } = useServer();
    const fetched = useEmbeddedWidget(EmbedChild, { label: 'fetched' }, { key: 'fetched' });
    const C = EmbedChild as any;
    return (
        <div className="grid gap-2 p-2">
            <Embed model={data ? (data.child as any) : null} fallback={<span>server model…</span>} />
            {fetched.model ? <Embed model={fetched.model} /> : <span>fetched…</span>}
            <C embedKey="declared" options={{ label: 'declared' }} />
        </div>
    );
}
