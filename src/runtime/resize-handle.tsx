import * as React from 'react';
import { cn } from 'cn';

/**
 * `<ResizeHandle>` (runtime-api/side-panels.md "ResizeHandle", RUNTIME_ABI 0.5.0): the drag and keyboard handle on a
 * resizable edge, the same as the real host's runtime/resize-handle.js. A 6px separator straddling the edge with a
 * 1px ring line on hover and focus, absolutely positioned (the resized element needs `position: relative`).
 *
 * `side` is the edge it sits on: 'left' (default) for a right-hand element (the side panels), where dragging left or
 * ArrowLeft widens it; 'right' for a left-hand element, where dragging right or ArrowRight widens it. Arrows step 16px
 * (Shift 64), Home / End go to min / max.
 */

export interface ResizeHandleProps {
    side?: 'left' | 'right';
    width: number;
    min: number;
    max: number;
    onResize?: (px: number) => void;
    onCommit: (px: number) => void;
    targetRef?: React.RefObject<HTMLElement | null>;
    cssVar?: string;
    step?: number;
    largeStep?: number;
    label?: string;
    className?: string;
    [attribute: `data-${string}`]: string | undefined;
}

/** Arrow-key step in px. */
const STEP = 16;
/** Shift + arrow step in px. */
const LARGE_STEP = 64;

/**
 * Keeps a width within its bounds (a max below min collapses to min).
 * @param v the width
 * @param min the lower bound
 * @param max the upper bound
 * @returns v within [min, max]
 */
export function clampWidth(v: number, min: number, max: number): number {
    return Math.max(min, Math.min(Math.max(min, max), v));
}

/**
 * The width while dragging: the start width plus how far the pointer moved toward the outside of the edge.
 * @param side the edge the handle is on
 * @param startWidth the element's width when the drag started
 * @param startX the pointer's clientX when the drag started
 * @param x the pointer's clientX now
 * @param min the lower bound
 * @param max the upper bound
 * @returns the new width, clamped
 */
export function dragWidth(
    side: 'left' | 'right',
    startWidth: number,
    startX: number,
    x: number,
    min: number,
    max: number
): number {
    return clampWidth(startWidth + (side === 'right' ? x - startX : startX - x), min, max);
}

/**
 * The width a key asks for: arrows by step (Shift: largeStep) toward or away from the edge, Home min, End max.
 * @param side the edge the handle is on
 * @param key the KeyboardEvent key
 * @param shift Shift is held
 * @param width the current width
 * @param min the lower bound
 * @param max the upper bound
 * @param step the arrow step (default 16)
 * @param largeStep the Shift + arrow step (default 64)
 * @returns the new width, clamped, or null for any other key
 */
export function keyWidth(
    side: 'left' | 'right',
    key: string,
    shift: boolean,
    width: number,
    min: number,
    max: number,
    step?: number,
    largeStep?: number
): number | null {
    const by = shift ? (largeStep && largeStep > 0 ? largeStep : LARGE_STEP) : step && step > 0 ? step : STEP;
    const grow = side === 'right' ? 'ArrowRight' : 'ArrowLeft';
    const shrink = side === 'right' ? 'ArrowLeft' : 'ArrowRight';
    if (key === grow) return clampWidth(width + by, min, max);
    if (key === shrink) return clampWidth(width - by, min, max);
    if (key === 'Home') return clampWidth(min, min, max);
    if (key === 'End') return clampWidth(max, min, max);
    return null;
}

/**
 * The resize handle. Dragging reports the live width (`onResize`, and `cssVar` on `targetRef` without a re-render)
 * and commits on release (`onCommit`); each resize key commits at once.
 * @param props see ResizeHandleProps; other data-* attributes go on the separator
 * @returns the separator
 */
export function ResizeHandle(props: ResizeHandleProps): React.ReactElement {
    const {
        side,
        width,
        min,
        max,
        onResize,
        onCommit,
        targetRef,
        cssVar,
        step,
        largeStep,
        label = 'Resize panel',
        className,
        ...rest
    } = props;
    const edge = side === 'right' ? 'right' : 'left';
    // The drag in progress: where the pointer and the width started, and the last width it reached.
    const drag = React.useRef<{ x: number; w: number; last: number } | null>(null);
    const target = () => (targetRef && targetRef.current) || null;
    const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        const el = target();
        // With a target, a missing element (unmounted) means there's nothing to resize.
        if (targetRef && !el) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, w: el ? el.getBoundingClientRect().width : width, last: width };
        if (el) el.setAttribute('data-resizing', '');
    };
    const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
        const d = drag.current;
        if (!d) return;
        d.last = dragWidth(edge, d.w, d.x, event.clientX, min, max);
        const el = target();
        if (el && cssVar) el.style.setProperty(cssVar, `${d.last}px`);
        if (onResize) onResize(d.last);
    };
    const end = () => {
        const d = drag.current;
        const el = target();
        drag.current = null;
        if (el) el.removeAttribute('data-resizing');
        if (d && onCommit) onCommit(d.last);
    };
    const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        const next = keyWidth(edge, event.key, event.shiftKey, width, min, max, step, largeStep);
        if (next === null) return;
        event.preventDefault();
        if (onCommit) onCommit(next);
    };
    return (
        <div
            role="separator"
            aria-orientation="vertical"
            aria-label={label}
            aria-valuenow={Math.round(width)}
            aria-valuemin={min}
            aria-valuemax={max}
            tabIndex={0}
            data-slot="resize-handle"
            data-side={edge}
            {...rest}
            className={cn(
                'absolute inset-y-0 z-10 w-1.5 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-px after:bg-transparent hover:after:bg-ring focus-visible:after:bg-ring',
                edge === 'right' ? 'right-0 translate-x-1/2' : 'left-0 -translate-x-1/2',
                className
            )}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={end}
            onPointerCancel={end}
            onKeyDown={onKeyDown}
        />
    );
}
