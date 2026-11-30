// components:code-block: read-only code with a title bar, copy and download, on the kit's CodeMirror
// editor (components:code-editor, lazily loaded engine; plain text until it arrives).
//
//   <CodeBlock code={css} language="css" filename="index.css" />
//   <CodeBlock code={json} language="json" title="tokens.json" maxHeight="20rem" showDownload={false} />
import * as React from 'react';
import { CheckIcon, CopyIcon, DownloadIcon } from 'lucide-react';
import { cn } from 'cn';
import { Button } from '#/components/ui/button';
import { CodeEditor } from '#/components/ui/code-editor';

const MIME = {
    css: 'text/css',
    json: 'application/json',
    javascript: 'text/javascript',
    typescript: 'text/plain',
    html: 'text/html',
    xml: 'application/xml',
};

/** Copy text to the clipboard: { copied, copy(text) }; copied stays true for 1.5 s. */
function useCopy() {
    const [copied, setCopied] = React.useState(false);
    const timer = React.useRef(0);
    React.useEffect(() => () => window.clearTimeout(timer.current), []);
    const copy = React.useCallback((text) => {
        const done = () => {
            setCopied(true);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => setCopied(false), 1500);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(done);
        return Promise.reject(new Error('Clipboard unavailable'));
    }, []);
    return { copied, copy };
}

function downloadText(text, filename, language) {
    const blob = new Blob([text], { type: (MIME[language] || 'text/plain') + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'code.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * CodeBlock props: code, language (code-editor languages), title / filename (shown in the bar; filename
 * also names the download), showCopy (true), showDownload (true when a filename is given), lineNumbers
 * (true), minLines (3), maxHeight ('24rem'), actions (extra nodes in the bar), className.
 */
function CodeBlock({
    code = '',
    language = 'text',
    title,
    filename,
    showCopy = true,
    showDownload,
    lineNumbers = true,
    minLines = 3,
    maxHeight = '24rem',
    actions,
    className,
    ...props
}) {
    const { copied, copy } = useCopy();
    const label = title || filename;
    const canDownload = showDownload === undefined ? !!filename : showDownload;
    return (
        <div
            data-slot="code-block"
            className={cn('flex min-w-0 flex-col overflow-hidden rounded-md border border-border bg-card', className)}
            {...props}
        >
            <div className="flex min-h-9 items-center gap-2 border-b border-border bg-muted/40 px-3 py-1">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
                    {label || language}
                </span>
                {actions}
                {showCopy ? (
                    <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={copied ? 'Copied' : 'Copy code'}
                        onClick={() => copy(code).catch(() => {})}
                    >
                        {copied ? <CheckIcon /> : <CopyIcon />}
                    </Button>
                ) : null}
                {canDownload ? (
                    <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Download ${filename || 'code'}`}
                        onClick={() => downloadText(code, filename, language)}
                    >
                        <DownloadIcon />
                    </Button>
                ) : null}
            </div>
            <CodeEditor
                value={code}
                language={language}
                readOnly
                lineNumbers={lineNumbers}
                minLines={minLines}
                maxHeight={maxHeight}
                aria-label={label ? `${label} (read only)` : 'Code (read only)'}
                className="rounded-none border-0 shadow-none dark:bg-transparent"
            />
        </div>
    );
}

export { CodeBlock, useCopy, downloadText };
