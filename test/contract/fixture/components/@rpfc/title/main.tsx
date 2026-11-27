import * as React from 'react';
import { useDocumentTitle, useEntryTitle } from '@portal/runtime';

/**
 * Contract fixture for titles: sets this component's part of the browser-tab title (`options.title` /
 * `options.detail`, absent = not mine) and labels the history entry (`options.entry`).
 * @param props.options `{ title?, detail?, entry? }`
 */
export default function Title({ options }: { options: { title?: string; detail?: string; entry?: string } }) {
    const o = options || {};
    useDocumentTitle({
        title: o.title === undefined ? undefined : o.title,
        detail: o.detail === undefined ? undefined : o.detail,
    });
    useEntryTitle(o.entry || null);
    return (
        <div data-rpc-title="" className="p-2 text-xs">
            title fixture
        </div>
    );
}
