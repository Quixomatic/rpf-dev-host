import * as React from 'react';
import { useServer } from '@portal/runtime';

/**
 * Contract fixture for on-load data (v2 semantics): its server script reads the URL params named in `options.reads`
 * and echoes the call input. Each render's state is published on `window.__RPC__.onload[<label>]` with a log of
 * the (pending, values) states it went through, and `run()` exercises the input merge order of the docs:
 * hook pins < imperative pins < staged inputs < the call's own input.
 */

type Bag = Record<string, any>;

/** The shared registry slot of this fixture kind. */
function slot(): Bag {
    const w = window as any;
    w.__RPC__ = w.__RPC__ || {};
    w.__RPC__.onload = w.__RPC__.onload || {};
    return w.__RPC__.onload;
}

/**
 * The on-load fixture widget.
 * @param props.options `{ label, reads }` (reads: comma-separated param names)
 */
export default function Onload({ options }: { options: { label?: string; reads?: string } }) {
    const label = String((options && options.label) || 'x');
    const h = useServer({ pinned: { a: 1, b: 1, c: 1, d: 1 } });
    const state = {
        instanceId: h.instanceId,
        pending: h.pending,
        values: h.data ? h.data.values : undefined,
        input: h.data ? h.data.input : undefined,
        isPreviousData: h.isPreviousData,
        previousValues: h.previousData ? h.previousData.values : undefined,
        error: h.error ? String(h.error.message) : null,
    };
    const ref = React.useRef(h);
    ref.current = h;
    const s = slot();
    const prev = s[label];
    const log: string[] = prev && prev.log ? prev.log : [];
    const line = `${state.pending ? 'pending' : 'ready'}:${JSON.stringify(state.values || null)}`;
    if (log[log.length - 1] !== line) log.push(line);
    s[label] = {
        ...state,
        log,
        /** The documented merge order, then the same call without the staged inputs, then an update. */
        run: async () => {
            const server = ref.current.server;
            server.pinInputs({ b: 2, c: 2, d: 2 });
            server.setInputs({ c: 3, d: 3 });
            const first = await server.get({ d: 4 });
            const second = await server.get();
            const updated = await server.update({ e: 5 });
            server.unpinInputs();
            return { first: first.input, second: second.input, updated: updated.input, dataInput: ref.current.data };
        },
    };

    return (
        <div data-rpc-onload={label} data-pending={h.pending ? 'true' : 'false'} className="p-2 text-xs">
            {label}: {h.pending ? '…' : JSON.stringify(h.data ? h.data.values : null)}
        </div>
    );
}
