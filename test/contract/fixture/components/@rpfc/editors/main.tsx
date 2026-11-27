import * as React from 'react';
import { useServer } from '@portal/runtime';
import { CodeEditor, isCodeEngineLoaded } from 'components:code-editor';
import { RichTextEditor, isRichTextEngineLoaded } from 'components:rich-text-editor';

/**
 * Contract fixture for the lazily loaded editor engines: a CodeMirror field and a TipTap field, and a Save that
 * sends both values to the server script (which echoes them). State on `window.__RPC__.editors`.
 */
export default function Editors() {
    const { data, server } = useServer();
    const [code, setCode] = React.useState('const a = 1;');
    const [html, setHtml] = React.useState('<p>Hello</p>');
    const w = window as any;
    w.__RPC__ = w.__RPC__ || {};
    w.__RPC__.editors = {
        code,
        html,
        // Read when the suite asks (getters): the component doesn't re-render when an engine chunk loads.
        get codeEngine() {
            return isCodeEngineLoaded();
        },
        get rteEngine() {
            return isRichTextEngineLoaded();
        },
        saved: data ? data.saved || null : null,
    };
    return (
        <div className="grid gap-3 p-3">
            <div data-rpc-editor="code">
                <CodeEditor value={code} onChange={setCode} language="javascript" aria-label="Contract code" />
            </div>
            <div data-rpc-editor="rte">
                <RichTextEditor value={html} onChange={setHtml} aria-label="Contract notes" />
            </div>
            <button
                type="button"
                data-rpc-editor-save=""
                className="w-fit rounded border px-2 py-1 text-xs"
                onClick={() => void server.update({ code, html })}
            >
                Save
            </button>
        </div>
    );
}
