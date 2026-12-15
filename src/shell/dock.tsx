import * as React from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, GripVertical, MousePointerClick } from 'lucide-react';
import type { DevProblem } from '@quixomatic/rpf-core/dev/protocol.ts';
import { bootStore, genStore, host } from '#src/runtime/host.ts';
import { initCacheSummary } from '#src/runtime/server.ts';
import { useStore, type Store } from '#src/runtime/store.ts';
import { inForgePreview } from '#src/runtime/annotate.ts';

/**
 * rpf dev's diagnostics dock: the same interaction as the real host's in-instance Diagnostics pill (written fresh
 * from its behavior). A pill docked on a screen edge at a position along it; drag it anywhere and it snaps to the
 * nearest edge on release (a quick flick carries: the release velocity projects the drop point 150 ms ahead, then
 * a 300 ms ease-out snap). It compacts to a small tab flush with its edge (hover peeks the pill, click expands).
 * Keyboard: Escape closes the drawer, then compacts; Alt+arrow moves it to another edge. Position and compact state
 * persist per origin. The drawer opens towards the screen interior with the dev host's own sections: problems,
 * staged server scripts, server calls, record watch, cache and fetches, console errors.
 *
 * It lives in the portal's overlay layer (theme tokens apply) and carries data-rpf-overlay, so parity screenshots
 * hide it.
 */

type Edge = 'top' | 'right' | 'bottom' | 'left';
interface Dock {
    edge: Edge;
    /** 0 … 1 along the edge (left→right or top→bottom). */
    ratio: number;
    compact: boolean;
}

const KEY = 'rpf-dev.dock';
const GAP = 8;
const CORNER = 24;
const THRESHOLD = 5;
const PROJECT_MS = 150;
const SNAP_MS = 300;
const TAB = 14;
const ARROWS: Record<string, Edge> = { ArrowUp: 'top', ArrowRight: 'right', ArrowDown: 'bottom', ArrowLeft: 'left' };
const OPPOSITE: Record<Edge, Edge> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
const CHEVRON = { top: ChevronUp, right: ChevronRight, bottom: ChevronDown, left: ChevronLeft };

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
const horizontal = (e: Edge) => e === 'top' || e === 'bottom';

/** The stored dock, or bottom-right expanded. */
function readDock(): Dock {
    try {
        const v = JSON.parse(localStorage.getItem(KEY) || 'null') || {};
        const edge: Edge = ['top', 'right', 'bottom', 'left'].includes(v.edge) ? v.edge : 'bottom';
        return { edge, ratio: typeof v.ratio === 'number' ? clamp(v.ratio, 0, 1) : 1, compact: !!v.compact };
    } catch {
        return { edge: 'bottom', ratio: 1, compact: false };
    }
}

/** The viewport size. */
const viewport = () => ({ w: document.documentElement.clientWidth || innerWidth, h: innerHeight });

/**
 * Top-left of a box of size w × h docked at (edge, ratio).
 * @returns { x, y } in viewport pixels
 */
function place(d: Dock, w: number, h: number, vp = viewport()): { x: number; y: number } {
    const gap = d.compact ? 0 : GAP;
    if (horizontal(d.edge)) {
        const x = clamp(CORNER + d.ratio * (vp.w - 2 * CORNER - w), CORNER, vp.w - CORNER - w);
        return { x, y: d.edge === 'top' ? gap : vp.h - h - gap };
    }
    const y = clamp(CORNER + d.ratio * (vp.h - 2 * CORNER - h), CORNER, vp.h - CORNER - h);
    return { x: d.edge === 'left' ? gap : vp.w - w - gap, y };
}

/** The nearest edge to a box's center, and the ratio along it. */
function nearest(x: number, y: number, w: number, h: number, vp = viewport()): { edge: Edge; ratio: number } {
    const cx = x + w / 2;
    const cy = y + h / 2;
    const dist: [Edge, number][] = [
        ['top', cy],
        ['bottom', vp.h - cy],
        ['left', cx],
        ['right', vp.w - cx],
    ];
    dist.sort((a, b) => a[1] - b[1]);
    const edge = dist[0][0];
    const ratio = horizontal(edge)
        ? clamp((x - CORNER) / Math.max(1, vp.w - 2 * CORNER - w), 0, 1)
        : clamp((y - CORNER) / Math.max(1, vp.h - 2 * CORNER - h), 0, 1);
    return { edge, ratio };
}

/** Re-renders every `ms` while active (the drawer polls instead of subscribing everything). */
function usePoll(active: boolean, ms: number): number {
    const [t, setT] = React.useState(0);
    React.useEffect(() => {
        if (!active) return undefined;
        const id = setInterval(() => setT((n) => n + 1), ms);
        return () => clearInterval(id);
    }, [active, ms]);
    return t;
}

/** A collapsible drawer section. */
function Section({
    title,
    count,
    children,
    open,
}: {
    title: string;
    count?: number;
    children: React.ReactNode;
    open?: boolean;
}) {
    return (
        <details open={open} className="group rounded-md border bg-background/60">
            <summary className="flex cursor-pointer items-center gap-2 px-2 py-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase select-none">
                <ChevronRight size={12} className="transition-transform group-open:rotate-90" />
                {title}
                {count !== undefined ? <span className="ml-auto font-mono normal-case">{count}</span> : null}
            </summary>
            <div className="border-t px-2 py-1.5">{children}</div>
        </details>
    );
}

/** Monospace lines, scrolling. */
function Lines({ children }: { children: React.ReactNode }) {
    return <div className="max-h-48 overflow-auto font-mono text-[11px] leading-4 whitespace-pre-wrap">{children}</div>;
}

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour12: false });

/**
 * The dock's own tokens: dev tooling never takes the portal theme's colors, fonts, radius or shadows (James,
 * 2026-11-27). The variables the Tailwind utilities read are re-declared on the dock root (they inherit down from
 * there), a neutral zinc set in light and dark, following only the host's light / dark class.
 */
const DOCK_CSS = `
[data-rpf-overlay] {
    --background: oklch(1 0 0); --foreground: oklch(0.21 0.006 285.9);
    --card: oklch(1 0 0); --card-foreground: oklch(0.21 0.006 285.9);
    --muted: oklch(0.967 0.001 286.4); --muted-foreground: oklch(0.552 0.016 285.9);
    --border: oklch(0.92 0.004 286.3); --input: oklch(0.92 0.004 286.3); --ring: oklch(0.705 0.015 286.1);
    --destructive: oklch(0.577 0.245 27.3); --primary: oklch(0.21 0.006 285.9); --primary-foreground: oklch(0.985 0 0);
    --radius: 0.5rem;
    --font-sans: ui-sans-serif, system-ui, sans-serif; --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    --rp-shadow-lg-1-c: rgb(0 0 0 / 0.1); --rp-shadow-lg-2-c: rgb(0 0 0 / 0.1);
    --rp-shadow-xl-1-c: rgb(0 0 0 / 0.1); --rp-shadow-xl-2-c: rgb(0 0 0 / 0.1);
    --rp-shadow-lg-1-x: 0px; --rp-shadow-lg-1-y: 10px; --rp-shadow-lg-1-b: 15px; --rp-shadow-lg-1-s: -3px;
    --rp-shadow-lg-2-x: 0px; --rp-shadow-lg-2-y: 4px; --rp-shadow-lg-2-b: 6px; --rp-shadow-lg-2-s: -4px;
    --rp-shadow-xl-1-x: 0px; --rp-shadow-xl-1-y: 20px; --rp-shadow-xl-1-b: 25px; --rp-shadow-xl-1-s: -5px;
    --rp-shadow-xl-2-x: 0px; --rp-shadow-xl-2-y: 8px; --rp-shadow-xl-2-b: 10px; --rp-shadow-xl-2-s: -6px;
    font-family: var(--font-sans); letter-spacing: normal; color: var(--foreground);
}
:host(.dark) [data-rpf-overlay] {
    --background: oklch(0.21 0.006 285.9); --foreground: oklch(0.985 0 0);
    --card: oklch(0.21 0.006 285.9); --card-foreground: oklch(0.985 0 0);
    --muted: oklch(0.274 0.006 286); --muted-foreground: oklch(0.705 0.015 286.1);
    --border: oklch(1 0 0 / 12%); --input: oklch(1 0 0 / 15%); --ring: oklch(0.552 0.016 285.9);
    --destructive: oklch(0.704 0.191 22.2); --primary: oklch(0.92 0.004 286.3); --primary-foreground: oklch(0.21 0.006 285.9);
    --rp-shadow-lg-1-c: rgb(0 0 0 / 0.4); --rp-shadow-lg-2-c: rgb(0 0 0 / 0.4);
    --rp-shadow-xl-1-c: rgb(0 0 0 / 0.4); --rp-shadow-xl-2-c: rgb(0 0 0 / 0.4);
}
`;

/** The drawer's content (rendered only while open; polls the agent hooks and /__rpf/status). */
function Drawer({ problems }: { problems: DevProblem[] }) {
    const tick = usePoll(true, 1000);
    const [status, setStatus] = React.useState<any>(null);
    const b = useStore(bootStore, (x) => x);
    const gen = useStore(genStore, (g) => g);
    React.useEffect(() => {
        let alive = true;
        fetch('/__rpf/status')
            .then((r) => r.json())
            .then((s) => alive && setStatus(s))
            .catch(() => {});
        return () => {
            alive = false;
        };
    }, [Math.floor(tick / 2)]);
    const agent = (window as any).__RPF_AGENT__;
    const log: any[] = agent ? agent.serverLog().slice().reverse() : [];
    const errs: any[] = agent ? agent.console().slice().reverse() : [];
    const amb = agent ? agent.amb() : null;
    const idle = agent ? agent.idle() : null;
    const queries = host.queryClient.getQueryCache().getAll();
    const inits = initCacheSummary();
    const staged = status && status.staging ? status.staging : null;
    return (
        <div className="grid gap-2 p-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 px-1">
                <span className="font-semibold">rpf dev</span>
                <span className="rounded border px-1.5 font-mono">gen {gen}</span>
                <span className="rounded border px-1.5">
                    {b && b.session === 'header' ? 'header-signed (no record watch)' : 'UI session'}
                </span>
                <span className="rounded border px-1.5">
                    {b && b.portal.onInstance ? 'on the instance' : 'local portal'}
                </span>
                <span className="ml-auto truncate text-muted-foreground">window.__RPF_AGENT__</span>
            </div>
            <Section title="Problems" count={problems.length} open={problems.length > 0}>
                {problems.length ? (
                    <Lines>
                        {problems.map((p, i) => (
                            <div key={i} className={p.level === 'error' ? 'text-destructive' : ''}>
                                {p.component ? <b>{p.component}</b> : null}
                                {p.file
                                    ? ` ${p.file}${p.line ? ':' + p.line + (p.column ? ':' + p.column : '') : ''}`
                                    : ''}{' '}
                                {p.message}
                            </div>
                        ))}
                    </Lines>
                ) : (
                    <div className="text-muted-foreground">No compile errors or missing components.</div>
                )}
            </Section>
            <Section title="Staged server scripts" count={staged ? staged.components.length : undefined}>
                {staged ? (
                    <Lines>
                        <div className="text-muted-foreground">
                            staging{' '}
                            {staged.available === null
                                ? 'not asked yet'
                                : staged.available
                                  ? 'available'
                                  : 'unavailable: ' + (staged.message || '')}
                        </div>
                        {staged.components.map((c: any) => (
                            <div key={c.uid} className={c.ok === false ? 'text-destructive' : ''}>
                                {c.uid} {c.hash} {c.ok === null ? 'staging…' : c.ok ? 'staged' : 'refused ' + c.code}
                            </div>
                        ))}
                    </Lines>
                ) : (
                    <div className="text-muted-foreground">Loading…</div>
                )}
            </Section>
            <Section title="Server calls" count={log.length}>
                <Lines>
                    {log.slice(0, 40).map((l, i) => (
                        <div key={i} className={l.status >= 400 || l.status === 0 ? 'text-destructive' : ''}>
                            {time(l.at)} {l.kind}
                            {l.action ? ' ' + l.action : ''} {l.target || '(page)'}
                            {l.instances !== undefined ? ` ×${l.instances}` : ''} {l.status} {l.ms}ms
                            {l.error ? ' ' + l.error : ''}
                        </div>
                    ))}
                    {!log.length ? <span className="text-muted-foreground">No server calls yet.</span> : null}
                </Lines>
            </Section>
            <Section title="Record watch" count={amb ? amb.channels.length : 0}>
                <Lines>
                    <div>connection: {amb ? amb.state.connection : 'not started'}</div>
                    {amb
                        ? amb.channels.map((c: any) => (
                              <div
                                  key={c.channel}
                                  className={c.status === 'denied' || c.status === 'error' ? 'text-destructive' : ''}
                              >
                                  {c.status} ×{c.listeners} {c.channel}
                                  {c.actual !== c.channel ? ' → ' + c.actual : ''}
                              </div>
                          ))
                        : null}
                </Lines>
            </Section>
            <Section title="Cache and fetches">
                <Lines>
                    <div>
                        fetches in flight: {idle ? idle.pending : '?'} · {idle && idle.idle ? 'idle' : 'busy'}
                    </div>
                    {status ? (
                        <div>
                            proxy: {status.proxied} requests, mean {status.proxyMsMean}ms · compiles: {status.compiles},
                            mean {status.compileMsMean}ms · {status.components} components
                        </div>
                    ) : null}
                    <div className="mt-1 text-muted-foreground">on-load results ({inits.length} instances)</div>
                    {inits.map((e) => (
                        <div key={e.id}>
                            {e.id} {e.ready} ready{e.pending ? ` · ${e.pending} pending` : ''}
                            {e.error ? ` · ${e.error} error` : ''}
                        </div>
                    ))}
                    <div className="mt-1 text-muted-foreground">query cache ({queries.length})</div>
                    {queries.slice(0, 40).map((q) => (
                        <div key={q.queryHash}>
                            {q.state.status}/{q.state.fetchStatus} {q.queryHash.slice(0, 120)}
                        </div>
                    ))}
                </Lines>
            </Section>
            <Section title="Console errors" count={errs.length} open={errs.length > 0}>
                <Lines>
                    {errs.slice(0, 30).map((e, i) => (
                        <div key={i} className="text-destructive">
                            {time(e.at)} {e.text}
                        </div>
                    ))}
                    {!errs.length ? <span className="text-muted-foreground">None.</span> : null}
                </Lines>
            </Section>
        </div>
    );
}

/**
 * The dock: pill (grip, status dot, label, compact chevron) or compact tab, plus the drawer.
 * @param props.problems the problems store
 */
export function DevDock({ problems: store }: { problems: Store<DevProblem[]> }) {
    const problems = useStore(store, (p) => p);
    const gen = useStore(genStore, (g) => g);
    // In Forge's Preview (an iframe) annotations start from Forge's toolbar; on its own, or in a component stage
    // opened in a plain tab, the dock offers them.
    const standalone = !inForgePreview();
    // The agent's read-only browser can't save one (the server refuses it), so the button isn't offered there.
    const readOnly = useStore(bootStore, (b) => !!b?.readOnly);
    const [dock, setDockState] = React.useState<Dock>(readDock);
    const [open, setOpen] = React.useState(false);
    const [peek, setPeek] = React.useState(false);
    const [drag, setDrag] = React.useState<{ x: number; y: number } | null>(null);
    const [animating, setAnimating] = React.useState(false);
    const [size, setSize] = React.useState({ w: 0, h: 0 });
    const [vp, setVp] = React.useState(viewport);
    const boxRef = React.useRef<HTMLDivElement>(null);
    const press = React.useRef<{
        x: number;
        y: number;
        ox: number;
        oy: number;
        moved: boolean;
        t: number;
        vx: number;
        vy: number;
    } | null>(null);
    const suppressClick = React.useRef(false);
    const peekTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    const errors = problems.filter((p) => p.level === 'error').length;
    const warnings = problems.length - errors;
    const dot = errors ? 'bg-destructive' : warnings ? 'bg-amber-500' : 'bg-emerald-500';
    const showPill = !dock.compact || peek || open;

    /** Persists and applies a dock change (animated). */
    const setDock = (patch: Partial<Dock>) =>
        setDockState((d) => {
            const next = { ...d, ...patch };
            try {
                localStorage.setItem(KEY, JSON.stringify(next));
            } catch {
                // Storage blocked: the dock just doesn't persist.
            }
            return next;
        });

    React.useLayoutEffect(() => {
        const el = boxRef.current;
        if (!el) return undefined;
        const ro = new ResizeObserver(() => setSize({ w: el.offsetWidth, h: el.offsetHeight }));
        ro.observe(el);
        setSize({ w: el.offsetWidth, h: el.offsetHeight });
        return () => ro.disconnect();
    }, [showPill]);
    React.useEffect(() => {
        const onResize = () => setVp(viewport());
        addEventListener('resize', onResize);
        return () => removeEventListener('resize', onResize);
    }, []);

    const docked = place(dock.compact && !showPill ? dock : { ...dock, compact: false }, size.w, size.h, vp);
    const pos = drag || docked;

    // Latest values for the window-level drag listeners (they outlive the render that started the drag).
    const live = React.useRef({ size, vp, drag });
    live.current = { size, vp, drag };

    /** A press on the dock: below the threshold it stays a click; past it, the pill follows the pointer. */
    const onPointerDown = (e: React.PointerEvent) => {
        if (e.button !== 0) return;
        const p = {
            x: e.clientX,
            y: e.clientY,
            ox: e.clientX - pos.x,
            oy: e.clientY - pos.y,
            moved: false,
            t: performance.now(),
            vx: 0,
            vy: 0,
        };
        press.current = p;
        // Window listeners, not pointer capture: capture would retarget the click to the dock and the buttons
        // inside it would never see it.
        const move = (ev: PointerEvent) => {
            if (!p.moved && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < THRESHOLD) return;
            p.moved = true;
            const now = performance.now();
            const nx = ev.clientX - p.ox;
            const ny = ev.clientY - p.oy;
            const prev = live.current.drag;
            const dt = Math.max(1, now - p.t);
            if (prev) {
                p.vx = (nx - prev.x) / dt;
                p.vy = (ny - prev.y) / dt;
            }
            p.t = now;
            setAnimating(false);
            setDrag({ x: nx, y: ny });
            live.current.drag = { x: nx, y: ny };
        };
        const up = () => {
            removeEventListener('pointermove', move);
            removeEventListener('pointerup', up);
            removeEventListener('pointercancel', up);
            press.current = null;
            const last = live.current.drag;
            if (!p.moved || !last) return;
            suppressClick.current = true;
            const { size: sz, vp: v } = live.current;
            const target = nearest(last.x + p.vx * PROJECT_MS, last.y + p.vy * PROJECT_MS, sz.w, sz.h, v);
            setAnimating(true);
            setDrag(null);
            setDock(target);
            setTimeout(() => setAnimating(false), SNAP_MS);
        };
        addEventListener('pointermove', move);
        addEventListener('pointerup', up);
        addEventListener('pointercancel', up);
    };
    const onClickCapture = (e: React.MouseEvent) => {
        if (!suppressClick.current) return;
        suppressClick.current = false;
        e.stopPropagation();
        e.preventDefault();
    };
    const onKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Escape') {
            if (open) setOpen(false);
            else if (!dock.compact || peek) {
                setPeek(false);
                setDock({ compact: true });
            } else return;
            e.stopPropagation();
        } else if (e.altKey && ARROWS[e.key]) {
            e.preventDefault();
            setAnimating(true);
            setDock({ edge: ARROWS[e.key] });
            setTimeout(() => setAnimating(false), SNAP_MS);
        }
    };
    const onEnter = (e: React.PointerEvent) => {
        clearTimeout(peekTimer.current);
        if (e.pointerType === 'mouse' && dock.compact && !peek)
            peekTimer.current = setTimeout(() => setPeek(true), 120);
    };
    const onLeave = () => {
        clearTimeout(peekTimer.current);
        if (peek && !drag) peekTimer.current = setTimeout(() => setPeek(false), 350);
    };

    // The drawer opens towards the interior: above / below a horizontal-edge pill, beside a vertical one.
    const drawerStyle: React.CSSProperties = { position: 'fixed', zIndex: 2147483001, width: Math.min(560, vp.w - 16) };
    if (horizontal(dock.edge)) {
        drawerStyle.left = clamp(
            docked.x + size.w - (drawerStyle.width as number),
            8,
            vp.w - (drawerStyle.width as number) - 8
        );
        if (dock.edge === 'bottom') drawerStyle.bottom = vp.h - docked.y + 6;
        else drawerStyle.top = docked.y + size.h + 6;
        drawerStyle.maxHeight = Math.min(
            vp.h * 0.7,
            dock.edge === 'bottom' ? docked.y - 14 : vp.h - docked.y - size.h - 14
        );
    } else {
        if (dock.edge === 'right') drawerStyle.right = vp.w - docked.x + 6;
        else drawerStyle.left = docked.x + size.w + 6;
        drawerStyle.top = clamp(docked.y - 40, 8, vp.h * 0.3);
        drawerStyle.maxHeight = vp.h * 0.7;
    }
    const peeking = dock.compact && showPill;
    const Chevron = CHEVRON[peeking ? OPPOSITE[dock.edge] : dock.edge];

    const ui = (
        <div data-rpf-overlay="" className="text-xs">
            <style>{DOCK_CSS}</style>
            {open ? (
                <div
                    data-rpf-dock-drawer=""
                    className="overflow-auto rounded-lg border bg-card text-card-foreground shadow-xl"
                    style={{ ...drawerStyle, visibility: drag ? 'hidden' : 'visible' }}
                    onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                            e.stopPropagation();
                            setOpen(false);
                        }
                    }}
                >
                    <Drawer problems={problems} />
                </div>
            ) : null}
            <div
                ref={boxRef}
                role="group"
                aria-label="rpf dev diagnostics"
                data-rpf-dock=""
                data-edge={dock.edge}
                data-compact={dock.compact ? '' : undefined}
                style={{
                    position: 'fixed',
                    left: 0,
                    top: 0,
                    zIndex: 2147483000,
                    transform: `translate3d(${Math.round(pos.x)}px, ${Math.round(pos.y)}px, 0)`,
                    transition: animating && !drag ? `transform ${SNAP_MS}ms cubic-bezier(0.22, 1, 0.36, 1)` : 'none',
                    touchAction: 'none',
                    userSelect: 'none',
                    opacity: size.w ? 1 : 0,
                    cursor: drag ? 'grabbing' : undefined,
                }}
                onPointerDown={onPointerDown}
                onClickCapture={onClickCapture}
                onKeyDown={onKeyDown}
                onPointerEnter={onEnter}
                onPointerLeave={onLeave}
            >
                {showPill ? (
                    <div className="flex w-max items-center gap-px rounded-full border bg-card p-0.5 whitespace-nowrap text-card-foreground shadow-lg">
                        <span
                            aria-hidden="true"
                            title="Drag to move"
                            className="flex cursor-grab pr-px pl-1 text-muted-foreground"
                        >
                            <GripVertical size={12} />
                        </span>
                        <button
                            type="button"
                            onClick={() => setOpen((v) => !v)}
                            aria-expanded={open}
                            title={open ? 'Close diagnostics' : 'Open diagnostics'}
                            data-rpf-dock-toggle=""
                            className="flex cursor-pointer items-center gap-2 rounded-full px-2 py-[3px] font-semibold hover:bg-muted"
                        >
                            <span className={'inline-block size-2 rounded-full ' + dot} />
                            rpf dev · gen {gen}
                            {problems.length ? (
                                <span
                                    className={
                                        'rounded-full px-1.5 font-mono text-[10px] ' +
                                        (errors ? 'bg-destructive text-white' : 'bg-amber-500 text-black')
                                    }
                                >
                                    {problems.length}
                                </span>
                            ) : null}
                        </button>
                        {standalone && !readOnly && (
                            <button
                                type="button"
                                onClick={() => {
                                    setOpen(false);
                                    (window as any).__RPF_ANNOTATE__?.start({ mode: 'save' });
                                }}
                                aria-label="Annotate the page"
                                title="Annotate: point at something and describe the change; it is saved to the workspace for your agent (annotation_read)"
                                data-rpf-dock-annotate=""
                                className="flex cursor-pointer items-center rounded-full p-[3px] text-muted-foreground hover:bg-muted"
                            >
                                <MousePointerClick size={14} />
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => {
                                setPeek(false);
                                if (peeking) setDock({ compact: false });
                                else {
                                    setOpen(false);
                                    setDock({ compact: true });
                                }
                            }}
                            aria-label={peeking ? 'Keep diagnostics expanded' : 'Compact diagnostics'}
                            title={peeking ? 'Keep expanded' : 'Compact to the edge (Esc)'}
                            className="flex cursor-pointer items-center rounded-full p-[3px] text-muted-foreground hover:bg-muted"
                        >
                            <Chevron size={14} />
                        </button>
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={() => setDock({ compact: false })}
                        aria-label="Expand rpf dev diagnostics"
                        title="rpf dev: click to expand, drag to move"
                        className="flex cursor-pointer items-center justify-center border bg-card shadow-lg hover:bg-muted"
                        style={{
                            width: horizontal(dock.edge) ? 28 : TAB,
                            height: horizontal(dock.edge) ? TAB : 28,
                            borderRadius:
                                dock.edge === 'bottom'
                                    ? '8px 8px 0 0'
                                    : dock.edge === 'top'
                                      ? '0 0 8px 8px'
                                      : dock.edge === 'left'
                                        ? '0 8px 8px 0'
                                        : '8px 0 0 8px',
                        }}
                    >
                        <span className={'inline-block size-2 rounded-full ' + dot} />
                    </button>
                )}
            </div>
        </div>
    );
    return host.overlay ? createPortal(ui, host.overlay) : ui;
}
