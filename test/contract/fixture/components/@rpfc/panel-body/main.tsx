import * as React from 'react';
import { PanelHeaderTitle, useSidePanelContent } from '@portal/runtime';

/**
 * Contract fixture inside a side panel: publishes useSidePanelContent() on `window.__RPC__.panelContent[<name>]`
 * and sets the panel chrome's title from its args (`<name> <x>`), so the suite checks title replacement.
 * @param props.options `{ name }`
 */
export default function PanelBody({ options }: { options: { name?: string } }) {
    const name = String((options && options.name) || 'panel');
    const c = useSidePanelContent();
    const w = window as any;
    w.__RPC__ = w.__RPC__ || {};
    w.__RPC__.panelContent = w.__RPC__.panelContent || {};
    const args = c.inPanel ? c.args : {};
    w.__RPC__.panelContent[name] = c.inPanel
        ? { inPanel: true, key: c.key, args: JSON.parse(JSON.stringify(args)), title: c.panel ? c.panel.title : '' }
        : { inPanel: false };
    React.useEffect(
        () => () => {
            delete (window as any).__RPC__.panelContent[name];
        },
        [name]
    );
    const x = args && args.x ? ' ' + String(args.x) : '';
    return (
        <div data-rpc-panel-body={name} className="p-3 text-sm">
            <PanelHeaderTitle>{name + x}</PanelHeaderTitle>
            {name} panel body
        </div>
    );
}
