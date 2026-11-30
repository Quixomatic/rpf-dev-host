import * as React from 'react';
import { cn } from 'cn';
import { ChevronLeft, ChevronRight } from 'lucide-react';

// components:scroll-row: a horizontal, scroll-snapping row of cards (shelves, carousels without
// auto-rotate). Native scrolling (touch, trackpad, Shift+wheel), Previous / Next buttons that page by
// the visible width, and ← / → on the focused row. The buttons can sit anywhere inside <ScrollRow>
// (e.g. a shelf header):
//
//   <ScrollRow label="Popular">
//     <div className="flex justify-between"><h2>Popular</h2><ScrollRowPrevious /><ScrollRowNext /></div>
//     <ScrollRowViewport>{items.map((i) => <ScrollRowItem key={i.id} className="w-60">…</ScrollRowItem>)}</ScrollRowViewport>
//   </ScrollRow>
//
// Edge state is written as data attributes (data-can-prev / data-can-next) rather than class swaps,
// so scrolling never restyles the page.

const ScrollRowContext = React.createContext(null);

function useScrollRow() {
    return React.useContext(ScrollRowContext);
}

function ScrollRow({ className, label, children, ...props }) {
    const viewportRef = React.useRef(null);
    const [edges, setEdges] = React.useState({ prev: false, next: false });
    const frame = React.useRef(0);
    const measure = React.useCallback(() => {
        cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(() => {
            const el = viewportRef.current;
            if (!el) return;
            const prev = el.scrollLeft > 4;
            const next = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
            setEdges((e) => (e.prev === prev && e.next === next ? e : { prev, next }));
        });
    }, []);
    React.useEffect(() => {
        const el = viewportRef.current;
        if (!el) return undefined;
        measure();
        el.addEventListener('scroll', measure, { passive: true });
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
        if (ro) ro.observe(el);
        return () => {
            el.removeEventListener('scroll', measure);
            if (ro) ro.disconnect();
            cancelAnimationFrame(frame.current);
        };
    }, [measure]);
    const page = React.useCallback((dir) => {
        const el = viewportRef.current;
        if (!el) return;
        const reduce =
            typeof window !== 'undefined' &&
            window.matchMedia &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        el.scrollBy({ left: dir * Math.max(160, el.clientWidth * 0.85), behavior: reduce ? 'auto' : 'smooth' });
    }, []);
    const value = React.useMemo(
        () => ({ viewportRef, canPrev: edges.prev, canNext: edges.next, page, measure, label }),
        [edges, page, measure, label]
    );
    return (
        <ScrollRowContext.Provider value={value}>
            <div
                data-slot="scroll-row"
                data-can-prev={edges.prev ? '' : undefined}
                data-can-next={edges.next ? '' : undefined}
                className={cn('group/scroll-row relative min-w-0', className)}
                {...props}
            >
                {children}
            </div>
        </ScrollRowContext.Provider>
    );
}

function ScrollRowViewport({ className, children, ...props }) {
    const ctx = useScrollRow();
    const onKeyDown = (e) => {
        if (!ctx || e.target !== e.currentTarget) return;
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            ctx.page(e.key === 'ArrowRight' ? 1 : -1);
        }
    };
    return (
        <ul
            ref={ctx ? ctx.viewportRef : undefined}
            data-slot="scroll-row-viewport"
            aria-label={ctx && ctx.label ? ctx.label : undefined}
            tabIndex={0}
            onKeyDown={onKeyDown}
            className={cn(
                'flex snap-x snap-mandatory scroll-px-1 gap-4 overflow-x-auto overscroll-x-contain scroll-smooth px-1 pt-1 pb-3 outline-none [scrollbar-width:none] focus-visible:ring-[3px] focus-visible:ring-ring/40 motion-reduce:scroll-auto [&::-webkit-scrollbar]:hidden',
                className
            )}
            {...props}
        >
            {children}
        </ul>
    );
}

function ScrollRowItem({ className, ...props }) {
    return <li data-slot="scroll-row-item" className={cn('flex shrink-0 snap-start', className)} {...props} />;
}

function RowButton({ dir, className, variant = 'inline', ...props }) {
    const ctx = useScrollRow();
    if (!ctx) return null;
    const enabled = dir < 0 ? ctx.canPrev : ctx.canNext;
    const overlay = variant === 'overlay';
    return (
        <button
            type="button"
            data-slot={dir < 0 ? 'scroll-row-previous' : 'scroll-row-next'}
            aria-label={dir < 0 ? 'Scroll back' : 'Scroll forward'}
            disabled={!enabled}
            onClick={() => ctx.page(dir)}
            className={cn(
                'inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-background text-foreground shadow-xs outline-none transition-[opacity,background-color] hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-35',
                overlay &&
                    'absolute top-1/2 z-10 size-10 -translate-y-1/2 opacity-0 shadow-md group-hover/scroll-row:opacity-100 focus-visible:opacity-100 disabled:opacity-0 max-sm:hidden',
                overlay && (dir < 0 ? '-left-3' : '-right-3'),
                className
            )}
            {...props}
        >
            {dir < 0 ? <ChevronLeft className="size-4" /> : <ChevronRight className="size-4" />}
        </button>
    );
}

function ScrollRowPrevious(props) {
    return <RowButton dir={-1} {...props} />;
}

function ScrollRowNext(props) {
    return <RowButton dir={1} {...props} />;
}

export { ScrollRow, ScrollRowViewport, ScrollRowItem, ScrollRowPrevious, ScrollRowNext, useScrollRow };
