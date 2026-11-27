import * as React from 'react';
import { TabOutlet, TabsProvider, makeTabKey, useTab, useTabs } from '@portal/runtime';

/**
 * Contract fixture for page tabs: one static tab and an `item` kind of opened tabs (`item:<id>`). The tab set's
 * state and its operations are published on `window.__RPC__.tabs`.
 */

/** An opened item tab's content: reports itself through useTab(). */
function ItemTab({ id }: { id: string }) {
    const t = useTab();
    return (
        <div data-rpc-tab={'item:' + id} data-in-tab={t.inTab ? 'true' : 'false'} className="p-2 text-xs">
            item {id}
        </div>
    );
}

const KINDS = {
    item: {
        keyOf: (p: Record<string, string>) => p.id,
        paramsOf: (id: string) => (/^[a-z0-9]+$/.test(id) ? { id } : null),
        title: (p: Record<string, string>) => 'Item ' + p.id,
        render: (p: Record<string, string>) => <ItemTab id={p.id} />,
    },
};

const STATIC = [
    {
        key: 'overview',
        title: 'Overview',
        render: () => (
            <div data-rpc-tab="overview" className="p-2 text-xs">
                overview
            </div>
        ),
    },
];

/**
 * The tabs fixture widget.
 * @returns a strip of buttons and the outlet
 */
export default function Tabs() {
    const tabs = useTabs({ static: STATIC, kinds: KINDS, defaultKey: 'overview' });
    const ref = React.useRef(tabs);
    ref.current = tabs;
    const w = window as any;
    w.__RPC__ = w.__RPC__ || {};
    w.__RPC__.tabs = {
        list: tabs.list.map((t) => ({ key: t.key, title: t.title || '', opened: !!t.opened, parent: t.parent || '' })),
        active: tabs.active,
        defaultKey: tabs.defaultKey,
        args: JSON.parse(JSON.stringify(tabs.args || {})),
        supported: tabs.supported,
        invalid: tabs.invalid.slice(),
        keyFor: makeTabKey('item', 'a1'),
        open: (id: string, parent?: string) =>
            ref.current.open({ kind: 'item', params: { id } }, parent ? { parent } : undefined),
        activate: (key: string) => ref.current.activate(key),
        close: (key: string) => ref.current.close(key),
        setArgs: (args: Record<string, string>) => ref.current.setArgs(args),
    };
    return (
        <TabsProvider value={tabs}>
            <div role="tablist" className="flex gap-1 p-2 text-xs">
                {tabs.list.map((t) => (
                    <button
                        key={t.key}
                        type="button"
                        role="tab"
                        aria-selected={t.key === tabs.active}
                        onClick={() => tabs.activate(t.key)}
                    >
                        {t.title || t.key}
                    </button>
                ))}
            </div>
            <TabOutlet />
        </TabsProvider>
    );
}
