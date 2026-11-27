import * as React from 'react';
import { createPortal } from 'react-dom';
import {
    SidePanelHeader,
    SidePanelHeaderTitle,
    SidePanelHeaderMeta,
    SidePanelClose,
    SidePanelBody,
    SidePanelFooter,
} from '#/components/ui/side-panel';
import { Icon } from '#/components/ui/icon';
import { Tooltip, TooltipTrigger, TooltipContent } from '#/components/ui/tooltip';
import { Sheet, SheetContent, SheetTitle } from '#/components/ui/sheet';
import { boot, panelsFor } from './host.ts';
import { PanelContentContext, setPanelTitle, useSidePanel, useSidePanelContent } from './portal.tsx';
import { PlacementList, pageStore } from './render.tsx';
import { createStore, useStore } from './store.ts';
import { sidebarStore } from './ui-state.ts';

/**
 * The side panel region and its chrome slots (runtime-api/side-panels.md, concepts/side-panels.md "Layouts").
 *
 * Behavior matched against the running instance (2026-11-27, quote builder): the open push panel is a card beside
 * main (`mr-2 mb-2 rounded-md border shadow-sm`) whose width and margin transition over 300 ms ease-in-out (none
 * with reduced motion or while resizing); the content keeps the panel's width (`--rp-side-panel-width`), so it
 * doesn't reflow during the slide; a 6px separator on the inner edge resizes it (280–720 px, keyboard too); with
 * `rail`, a closed region is a 44px column of the page's panels as icon buttons with tooltips.
 */

/** Outlets of the open panel's chrome (header title / meta / footer). */
const chromeStore = createStore<{ title: HTMLElement | null; meta: HTMLElement | null; footer: HTMLElement | null }>({
    title: null,
    meta: null,
    footer: null,
});

function setChrome(slot: 'title' | 'meta' | 'footer', el: HTMLElement | null): void {
    if (chromeStore.get()[slot] !== el) chromeStore.set((s) => ({ ...s, [slot]: el }));
}

const widthKey = (key: string) => `x_312987_portal.panel.${boot().portal.slug}.${key}.width`;

/** Saved (resized) width per portal and panel, as the docs name the key. */
function savedWidth(key: string): number | null {
    try {
        const v = parseInt(localStorage.getItem(widthKey(key)) || '', 10);
        return v > 0 ? v : null;
    } catch {
        return null;
    }
}

/** Remembers a resized width (per portal and panel). */
function saveWidth(key: string, w: number): void {
    try {
        localStorage.setItem(widthKey(key), String(Math.round(w)));
    } catch {
        // Private mode: the width lasts for the page.
    }
}

/** How long the slide takes (the region's duration-300 transition). */
const SLIDE_MS = 300;

const cls = (...c: (string | undefined | false)[]) => c.filter(Boolean).join(' ') || undefined;

/**
 * Rendered by layouts where the side panel goes. 'push': a card beside main (main shrinks); 'overlay': the same
 * card as a drawer over main (the layout positions the parent). Carries data-rp-side-panel = push | overlay | rail
 * and data-state = open | closed, which layouts style.
 */
export function SidePanelRegion(props: {
    variant?: 'push' | 'overlay';
    width?: number;
    minWidth?: number;
    maxWidth?: number;
    resizable?: boolean;
    rail?: boolean;
    minMainWidth?: number;
    showTitle?: boolean;
    className?: string;
    openClassName?: string;
    closedClassName?: string;
}) {
    const sp = useSidePanel();
    const mobile = useStore(sidebarStore, (s) => s.isMobile);
    const route = useStore(pageStore, (s) => (s.resolved ? s.resolved.page.route : ''));
    const path = useStore(pageStore, (s) => s.path);
    const current = sp.open ? panelsFor(route).find((p) => p.key === sp.key) : undefined;
    // While closing, the last panel stays rendered until the slide ends.
    const [shown, setShown] = React.useState(current);
    React.useEffect(() => {
        if (current) {
            setShown(current);
            return;
        }
        const t = setTimeout(() => setShown(undefined), SLIDE_MS);
        return () => clearTimeout(t);
    }, [current && current.key]);
    const panel = current || shown;
    const open = !!current;
    // Push only: when pushing would leave main narrower than minMainWidth, the panel opens as an overlay.
    const asideRef = React.useRef<HTMLElement | null>(null);
    const [rowWidth, setRowWidth] = React.useState(0);
    React.useLayoutEffect(() => {
        const row = asideRef.current && asideRef.current.parentElement;
        if (!row || typeof ResizeObserver !== 'function') return;
        const ro = new ResizeObserver((entries) => setRowWidth(entries[0].contentRect.width));
        ro.observe(row);
        return () => ro.disconnect();
    });
    const asked = props.variant || 'push';
    const min = props.minWidth || 280;
    const max = props.maxWidth || 720;
    const [drag, setDrag] = React.useState<number | null>(null);
    const [, bump] = React.useReducer((x: number) => x + 1, 0);
    const base = panel ? savedWidth(panel.key) || parseInt(panel.width, 10) || props.width || 400 : props.width || 400;
    const width = Math.max(min, Math.min(max, drag !== null ? drag : base));
    const variant =
        asked === 'push' && rowWidth > 0 && rowWidth - width < (props.minMainWidth ?? 560) ? 'overlay' : asked;
    const panelInfo = React.useMemo(() => (panel ? { key: panel.key, args: sp.args } : undefined), [panel, sp.args]);

    if (!panel) {
        // Phones get no rail (panels open as a sheet there).
        const offered = props.rail && !mobile ? panelsFor(route) : [];
        if (!offered.length)
            return (
                <aside
                    data-rp-side-panel={variant}
                    data-state="closed"
                    aria-hidden="true"
                    className={cls('w-0 shrink-0', props.className, props.closedClassName)}
                />
            );
        return (
            <aside
                data-rp-side-panel="rail"
                aria-label="Side panels"
                className={cls(
                    'mr-2 mb-2 flex w-11 shrink-0 flex-col items-center gap-1 py-2',
                    props.className,
                    props.closedClassName
                )}
            >
                {offered.map((p) => (
                    <Tooltip key={p.key}>
                        <TooltipTrigger
                            render={
                                <button
                                    type="button"
                                    aria-label={p.title}
                                    className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                                    onClick={() => void sp.openPanel(p.key)}
                                />
                            }
                        >
                            <Icon name={p.icon || 'panel-right'} className="size-4" />
                        </TooltipTrigger>
                        <TooltipContent side="left">{p.title}</TooltipContent>
                    </Tooltip>
                ))}
            </aside>
        );
    }

    /** Pointer drag on the inner edge: the panel grows to the left. */
    const startDrag = (e: React.PointerEvent) => {
        e.preventDefault();
        const x0 = e.clientX;
        const w0 = width;
        const clamp = (ev: PointerEvent) => Math.max(min, Math.min(max, w0 + (x0 - ev.clientX)));
        const move = (ev: PointerEvent) => setDrag(clamp(ev));
        const up = (ev: PointerEvent) => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            saveWidth(panel.key, clamp(ev));
            setDrag(null);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    };
    /** Keyboard resize: arrows by 16px (Shift 64), Home / End to the limits. */
    const keyResize = (e: React.KeyboardEvent) => {
        const step = e.shiftKey ? 64 : 16;
        const next =
            e.key === 'ArrowLeft'
                ? width + step
                : e.key === 'ArrowRight'
                  ? width - step
                  : e.key === 'Home'
                    ? max
                    : e.key === 'End'
                      ? min
                      : null;
        if (next === null) return;
        e.preventDefault();
        saveWidth(panel.key, Math.max(min, Math.min(max, next)));
        bump();
    };
    const body = (
        <SidePanelBody variant={panel.body === 'full' ? 'full' : 'default'}>
            <PanelContentContext.Provider
                value={{
                    key: panel.key,
                    panel: { key: panel.key, title: panel.title, icon: panel.icon, body: panel.body },
                }}
            >
                <PlacementList list={panel.regions.main} page={path} panel={panelInfo} />
            </PanelContentContext.Provider>
        </SidePanelBody>
    );
    if (mobile)
        return (
            <Sheet open={open} onOpenChange={(o: boolean) => !o && void sp.close()}>
                <SheetContent side="right" showCloseButton={false} className="w-full gap-0 p-0 sm:max-w-none">
                    <SheetTitle className="sr-only">{sp.title || panel.title}</SheetTitle>
                    <SidePanelHeader>
                        <SidePanelClose onClick={() => void sp.close()} />
                        <SidePanelHeaderTitle ref={(el: HTMLElement | null) => setChrome('title', el)}>
                            {sp.title || panel.title}
                        </SidePanelHeaderTitle>
                        <SidePanelHeaderMeta ref={(el: HTMLElement | null) => setChrome('meta', el)} />
                    </SidePanelHeader>
                    {body}
                    <SidePanelFooter
                        className="empty:hidden"
                        ref={(el: HTMLElement | null) => setChrome('footer', el)}
                    />
                </SheetContent>
            </Sheet>
        );
    const style = {
        ['--rp-side-panel-width' as string]: `${width}px`,
        ...(variant === 'overlay' ? { position: 'absolute' as const, top: 0, right: 0, bottom: 0, zIndex: 40 } : {}),
    } as React.CSSProperties;
    return (
        <aside
            ref={asideRef}
            role="complementary"
            aria-label={sp.title || panel.title}
            aria-hidden={open ? 'false' : 'true'}
            data-rp-side-panel={variant}
            data-state={open ? 'open' : 'closed'}
            data-panel={panel.key}
            data-resizing={drag !== null ? '' : undefined}
            className={cls(
                'relative flex shrink-0 flex-col overflow-hidden bg-background text-foreground motion-reduce:transition-none data-[resizing]:transition-none transition-[width,margin] duration-300 ease-in-out',
                open
                    ? 'mr-2 mb-2 w-(--rp-side-panel-width) rounded-md border border-border shadow-sm'
                    : 'm-0 w-0 border-0',
                variant === 'overlay' && open && 'shadow-lg',
                props.className,
                open ? props.openClassName : props.closedClassName
            )}
            style={style}
        >
            <div className="flex h-full min-h-0 flex-col w-(--rp-side-panel-width)">
                {props.showTitle === false ? null : (
                    <SidePanelHeader>
                        <SidePanelClose onClick={() => void sp.close()} />
                        <SidePanelHeaderTitle ref={(el: HTMLElement | null) => setChrome('title', el)}>
                            {sp.title || panel.title}
                        </SidePanelHeaderTitle>
                        <SidePanelHeaderMeta ref={(el: HTMLElement | null) => setChrome('meta', el)} />
                    </SidePanelHeader>
                )}
                {body}
                <SidePanelFooter className="empty:hidden" ref={(el: HTMLElement | null) => setChrome('footer', el)} />
            </div>
            {props.resizable === false || !open ? null : (
                <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Resize panel"
                    aria-valuenow={Math.round(width)}
                    aria-valuemin={min}
                    aria-valuemax={max}
                    tabIndex={0}
                    data-slot="side-panel-resize"
                    className="absolute inset-y-0 left-0 z-10 w-1.5 -translate-x-1/2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-px after:bg-transparent hover:after:bg-ring focus-visible:after:bg-ring"
                    onPointerDown={startDrag}
                    onKeyDown={keyResize}
                />
            )}
        </aside>
    );
}

/** Panel content → the chrome's title (replaces the panel's title while mounted). */
export function PanelHeaderTitle({ children }: { children?: React.ReactNode }) {
    const c = useSidePanelContent();
    React.useEffect(() => {
        if (!c.inPanel) return;
        if (typeof children === 'string') setPanelTitle(c.key, children);
        return () => setPanelTitle(c.key, null);
    }, [c.inPanel && c.key, typeof children === 'string' ? children : '']);
    const el = useStore(chromeStore, (s) => s.title);
    if (!c.inPanel || typeof children === 'string' || !el) return null;
    return createPortal(children, el);
}

/** Panel content → the header's right-side meta slot. */
export function PanelHeaderMeta({ children }: { children?: React.ReactNode }) {
    const el = useStore(chromeStore, (s) => s.meta);
    return el ? createPortal(children, el) : null;
}

/** Panel content → the panel footer (hidden while empty). */
export function PanelFooter({ children }: { children?: React.ReactNode }) {
    const el = useStore(chromeStore, (s) => s.footer);
    return el ? createPortal(children, el) : null;
}
