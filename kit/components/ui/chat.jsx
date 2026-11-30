import * as React from 'react';
import { ArrowDownIcon, SendHorizontalIcon } from 'lucide-react';
import { cn } from 'cn';
import { Button } from './button';

// components:chat: generic chat chrome (no conversation semantics, no platform calls). The record
// primitives (components:app/conversation-view, app/message, app/composer) compose these over
// utilities:app/conversation; any other chat-like surface can use them directly.
//
//   <ChatLog label="Conversation" onReachTop={loadEarlier}>
//       <ChatDayDivider>Today</ChatDayDivider>
//       <ChatMessage align="start" avatar={<UserAvatar name="Virtual Agent" size="sm" />} author="Virtual Agent">
//           <ChatBubble>Hi, how can I help?</ChatBubble>
//       </ChatMessage>
//       <ChatMessage align="end" time="9:41"><ChatBubble tone="primary">My laptop won't boot</ChatBubble></ChatMessage>
//       <ChatNotice>Beth Anglin joined</ChatNotice>
//       <ChatTypingIndicator label="Beth is typing" />
//   </ChatLog>
//   <ChatSuggestions><ChatSuggestion onClick>Report an issue</ChatSuggestion></ChatSuggestions>
//   <ChatComposer value onValueChange onSubmit placeholder="Type a message…" />
//
// ChatLog sticks to the bottom while the reader is at the bottom (new content scrolls into view), stops
// when they scroll up (a "Jump to latest" pill appears when more arrives), and calls onReachTop near the
// top. role="log" + aria-live="polite": screen readers hear appended messages, not re-renders.
// ChatComposer: an autosizing textarea; Enter sends, Shift+Enter is a newline, IME composition is safe.

const STICK_PX = 48;

function ChatLog({ className, children, label = 'Conversation', onReachTop, jumpLabel = 'Jump to latest', ...props }) {
    const viewport = React.useRef(null);
    const content = React.useRef(null);
    const stuck = React.useRef(true);
    const [showJump, setShowJump] = React.useState(false);
    const topCalled = React.useRef(false);
    const reachTop = React.useRef(onReachTop);
    reachTop.current = onReachTop;

    const toBottom = React.useCallback((smooth) => {
        const el = viewport.current;
        if (!el) return;
        if (smooth && typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
        else el.scrollTop = el.scrollHeight;
    }, []);

    const onScroll = React.useCallback(() => {
        const el = viewport.current;
        if (!el) return;
        const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_PX;
        stuck.current = atBottom;
        if (atBottom) setShowJump(false);
        if (el.scrollTop <= STICK_PX) {
            if (!topCalled.current && reachTop.current) {
                topCalled.current = true;
                const before = el.scrollHeight;
                Promise.resolve(reachTop.current()).finally(() => {
                    // Keep the reader's place when earlier messages are prepended.
                    requestAnimationFrame(() => {
                        if (viewport.current) viewport.current.scrollTop += viewport.current.scrollHeight - before;
                        topCalled.current = false;
                    });
                });
            }
        }
    }, []);

    React.useLayoutEffect(() => {
        toBottom(false);
    }, [toBottom]);

    React.useEffect(() => {
        const el = content.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;
        const ro = new ResizeObserver(() => {
            if (stuck.current) toBottom(false);
            else setShowJump(true);
        });
        ro.observe(el);
        // The log itself shrinking (a banner above it, the keyboard) keeps the newest message in view too.
        if (viewport.current) ro.observe(viewport.current);
        return () => ro.disconnect();
    }, [toBottom]);

    return (
        <div data-slot="chat-log-frame" className={cn('relative flex min-h-0 flex-1 flex-col', className)} {...props}>
            <div
                ref={viewport}
                data-slot="chat-log"
                role="log"
                aria-live="polite"
                aria-relevant="additions"
                aria-label={label}
                tabIndex={0}
                onScroll={onScroll}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
            >
                <div ref={content} data-slot="chat-log-content" className="flex flex-col gap-2">
                    {children}
                </div>
            </div>
            {showJump ? (
                <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
                    <Button
                        type="button"
                        size="xs"
                        variant="secondary"
                        className="pointer-events-auto rounded-full shadow-md"
                        onClick={() => {
                            stuck.current = true;
                            setShowJump(false);
                            toBottom(true);
                        }}
                    >
                        <ArrowDownIcon />
                        {jumpLabel}
                    </Button>
                </div>
            ) : null}
        </div>
    );
}

/** One message row: avatar column, author line, the bubbles, a time / status line. align 'end' = mine. */
function ChatMessage({
    className,
    align = 'start',
    avatar,
    author,
    time,
    status,
    grouped = false,
    children,
    ...props
}) {
    const end = align === 'end';
    return (
        <div
            data-slot="chat-message"
            data-align={end ? 'end' : 'start'}
            className={cn(
                'flex w-full gap-2',
                end ? 'flex-row-reverse' : 'flex-row',
                grouped ? '-mt-1' : '',
                className
            )}
            {...props}
        >
            {!end ? (
                <div data-slot="chat-message-avatar" className="flex w-6 shrink-0 items-end">
                    {grouped ? null : avatar}
                </div>
            ) : null}
            <div className={cn('flex max-w-[85%] min-w-0 flex-col gap-1', end ? 'items-end' : 'items-start')}>
                {author && !grouped ? (
                    <div data-slot="chat-message-author" className="px-1 text-xs font-medium text-muted-foreground">
                        {author}
                    </div>
                ) : null}
                {children}
                {time || status ? (
                    <div
                        data-slot="chat-message-meta"
                        className="flex items-center gap-1 px-1 text-[11px] leading-none text-muted-foreground"
                    >
                        {time ? <span>{time}</span> : null}
                        {status ? <span>{status}</span> : null}
                    </div>
                ) : null}
            </div>
        </div>
    );
}

/** tone 'default' (the other side), 'primary' (mine), 'muted' (quiet / system), 'destructive' (failed). */
function ChatBubble({ className, tone = 'default', ...props }) {
    const tones = {
        default: 'bg-muted text-foreground',
        primary: 'bg-primary text-primary-foreground',
        muted: 'border border-border bg-background text-foreground',
        destructive: 'border border-destructive/40 bg-destructive/10 text-foreground',
    };
    return (
        <div
            data-slot="chat-bubble"
            data-tone={tone}
            className={cn(
                'max-w-full rounded-2xl px-3 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap',
                tones[tone] || tones.default,
                className
            )}
            {...props}
        />
    );
}

function ChatTimestamp({ className, ...props }) {
    return (
        <span data-slot="chat-timestamp" className={cn('text-[11px] text-muted-foreground', className)} {...props} />
    );
}

function ChatDayDivider({ className, children, ...props }) {
    return (
        <div
            data-slot="chat-day-divider"
            role="separator"
            className={cn('my-1 flex items-center gap-2 text-[11px] font-medium text-muted-foreground', className)}
            {...props}
        >
            <span className="h-px flex-1 bg-border" />
            <span>{children}</span>
            <span className="h-px flex-1 bg-border" />
        </div>
    );
}

/** A centred system line ("Beth Anglin joined", "Chat ended"). tone 'info' | 'warning' | 'error'. */
function ChatNotice({ className, tone = 'info', ...props }) {
    const tones = {
        info: 'text-muted-foreground',
        warning: 'text-amber-700 dark:text-amber-400',
        error: 'text-destructive',
    };
    return (
        <div
            data-slot="chat-notice"
            data-tone={tone}
            className={cn('px-4 py-1 text-center text-xs', tones[tone] || tones.info, className)}
            {...props}
        />
    );
}

/** Three bouncing dots (still under prefers-reduced-motion) and a visually hidden label. */
function ChatTypingIndicator({ className, label = 'Typing', ...props }) {
    return (
        <div data-slot="chat-typing" className={cn('flex items-center gap-1 px-1 py-1', className)} {...props}>
            <span className="sr-only">{label}</span>
            <span className="flex items-center gap-1 rounded-2xl bg-muted px-3 py-2.5" aria-hidden="true">
                <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground/70 motion-reduce:animate-none" />
                <span
                    className="size-1.5 animate-bounce rounded-full bg-muted-foreground/70 motion-reduce:animate-none"
                    style={{ animationDelay: '150ms' }}
                />
                <span
                    className="size-1.5 animate-bounce rounded-full bg-muted-foreground/70 motion-reduce:animate-none"
                    style={{ animationDelay: '300ms' }}
                />
            </span>
        </div>
    );
}

function ChatSuggestions({ className, ...props }) {
    return <div data-slot="chat-suggestions" className={cn('flex flex-wrap gap-1.5', className)} {...props} />;
}

function ChatSuggestion({ className, selected = false, ...props }) {
    return (
        <Button
            type="button"
            size="sm"
            variant={selected ? 'default' : 'outline'}
            data-slot="chat-suggestion"
            data-selected={selected ? '' : undefined}
            className={cn('h-auto min-h-8 rounded-full py-1.5 text-left whitespace-normal', className)}
            {...props}
        />
    );
}

/**
 * An autosizing textarea with a send button. Controlled: value + onValueChange. onSubmit(value) runs on
 * Enter (not Shift+Enter, not during IME composition) and on the button; it isn't called for blank text
 * unless allowEmpty. `start` / `end` slots hold extra buttons (attach, emoji).
 */
function ChatComposer({
    className,
    value = '',
    onValueChange,
    onSubmit,
    placeholder = 'Type a message…',
    disabled = false,
    busy = false,
    maxRows = 6,
    allowEmpty = false,
    submitLabel = 'Send',
    label,
    start,
    end,
    autoFocus = false,
    inputRef,
    onKeyDown,
    ...props
}) {
    const ref = React.useRef(null);
    const setRefs = React.useCallback(
        (el) => {
            ref.current = el;
            if (typeof inputRef === 'function') inputRef(el);
            else if (inputRef) inputRef.current = el;
        },
        [inputRef]
    );
    const resize = React.useCallback(() => {
        const el = ref.current;
        if (!el) return;
        el.style.height = 'auto';
        const line = parseFloat(getComputedStyle(el).lineHeight) || 20;
        const max = line * maxRows + 16;
        el.style.height = Math.min(el.scrollHeight, max) + 'px';
        el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden';
    }, [maxRows]);
    React.useLayoutEffect(resize, [value, resize]);

    const canSend = !disabled && !busy && (allowEmpty || String(value).trim() !== '');
    const submit = () => {
        if (!canSend || !onSubmit) return;
        onSubmit(String(value));
    };
    return (
        <form
            data-slot="chat-composer"
            data-disabled={disabled ? '' : undefined}
            className={cn(
                'flex items-end gap-1 rounded-xl border border-input bg-background p-1.5 shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50',
                disabled ? 'opacity-60' : '',
                className
            )}
            onSubmit={(e) => {
                e.preventDefault();
                submit();
            }}
            {...props}
        >
            {start}
            <textarea
                ref={setRefs}
                rows={1}
                value={value}
                disabled={disabled}
                placeholder={placeholder}
                aria-label={label || placeholder}
                autoFocus={autoFocus}
                onChange={(e) => onValueChange && onValueChange(e.target.value)}
                onKeyDown={(e) => {
                    if (onKeyDown) onKeyDown(e);
                    if (e.defaultPrevented) return;
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                        e.preventDefault();
                        submit();
                    }
                }}
                className="max-h-60 min-h-8 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm leading-5 outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
            />
            {end}
            <Button type="submit" size="icon-sm" disabled={!canSend} aria-label={submitLabel} title={submitLabel}>
                <SendHorizontalIcon />
            </Button>
        </form>
    );
}

export {
    ChatLog,
    ChatMessage,
    ChatBubble,
    ChatTimestamp,
    ChatDayDivider,
    ChatNotice,
    ChatTypingIndicator,
    ChatSuggestions,
    ChatSuggestion,
    ChatComposer,
};
