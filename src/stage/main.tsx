import * as React from 'react';
import * as ReactDOMClient from 'react-dom/client';
import {
    cleanStageState,
    emptyStageState,
    stageUrl,
    stageWidthPx,
    STAGE_WIDTHS,
    type StageInfo,
    type StageState,
} from '@quixomatic/rpf-core/dev/stage-protocol.ts';
import { stageFields } from '@quixomatic/rpf-core/dev/schema-fields.ts';
import { STAGE_CSS } from './styles.ts';
import { FieldRow, OptionsPanel, SectionHeader } from './fields.tsx';
import { createAnnotateRelay, type AnnotateRelay } from './relay.ts';
import { DEV_READY_MESSAGE } from '@quixomatic/rpf-core/dev/phase.ts';

/**
 * The component stage chrome (served at /__rpf/stage in a component workspace, .plans/component-workspaces.md §5):
 * a component picker, device widths, light / dark, and a side panel with the options form, the URL params and
 * context, and the theme, around an iframe of the real dev host showing the component on a one-page portal. Every
 * change is saved to stage.json through PUT /__rpf/stage/state; rpf rebuilds the stage portal and the frame
 * follows through its own SSE stream. Plain CSS (styles.ts), no Tailwind: the chrome must not depend on the
 * portal's sheet. In Forge's Preview the stage relays "Point at it" to the component frame (relay.ts).
 */

interface PortalRow {
    slug: string;
    name: string;
    theme: { key: string; name: string } | null;
}
interface ThemeRow {
    key: string;
    name: string;
}

/** JSON from rpf, or throws with the server's message. */
async function api<T>(path: string, init?: RequestInit): Promise<T> {
    const r = await fetch(path, { credentials: 'same-origin', ...init });
    const text = await r.text();
    const body = text ? JSON.parse(text) : null;
    if (!r.ok) throw new Error((body && body.error) || `${path}: HTTP ${r.status}`);
    return body as T;
}

/** Applies the chosen mode to the chrome and to the frame (localStorage['rp-theme'], which the dev host follows). */
function applyMode(mode: StageState['mode']): void {
    const m = mode || 'system';
    try {
        if (localStorage.getItem('rp-theme') !== m) localStorage.setItem('rp-theme', m);
    } catch {
        // Private mode: only the chrome follows.
    }
    const dark = m === 'dark' || (m === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
}

/** The side panel's tabs. */
const TABS = ['options', 'context', 'theme', 'server'] as const;
type Tab = (typeof TABS)[number];

/** The whole stage page. */
function Stage() {
    const [info, setInfo] = React.useState<StageInfo | null>(null);
    const [state, setState] = React.useState<StageState>(emptyStageState());
    const [error, setError] = React.useState('');
    const [tab, setTab] = React.useState<Tab>('options');
    const [frameKey, setFrameKey] = React.useState(0);
    const [pointing, setPointing] = React.useState(false);
    // The component frame is loading (a new URL or a reload): a centered loader covers it until its load event.
    const [frameLoading, setFrameLoading] = React.useState(true);
    const saveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const frameRef = React.useRef<HTMLIFrameElement>(null);
    const relayRef = React.useRef<AnnotateRelay | null>(null);

    // Forge's "Point at it" reaches this page; the relay passes it to the component frame and the result back.
    React.useEffect(() => {
        const relay = createAnnotateRelay({
            parent: window.parent === window ? null : window.parent,
            frame: () => frameRef.current?.contentWindow || null,
            origin: location.origin,
            onActive: setPointing,
            focusFrame: () => frameRef.current?.focus(),
        });
        relayRef.current = relay;
        const onMessage = (e: MessageEvent) => {
            relay.onMessage(e);
        };
        window.addEventListener('message', onMessage);
        // The component frame has drawn (the dev host's ready message): its loader goes.
        const onReady = (e: MessageEvent) => {
            if (
                e.origin === location.origin &&
                e.source === frameRef.current?.contentWindow &&
                e.data &&
                e.data.type === DEV_READY_MESSAGE
            )
                setFrameLoading(false);
        };
        window.addEventListener('message', onReady);
        return () => {
            window.removeEventListener('message', onReady);
            window.removeEventListener('message', onMessage);
            relay.frameLoaded();
            relayRef.current = null;
        };
    }, []);

    const load = React.useCallback(async (component?: string) => {
        try {
            const i = await api<StageInfo>(
                '/__rpf/stage/info' + (component ? '?c=' + encodeURIComponent(component) : '')
            );
            setInfo(i);
            setState(cleanStageState(i.state));
            applyMode(i.state.mode);
            setError('');
            // Forge's Preview drops its own loader once the stage has drawn (the stage covers its frame itself).
            if (window.parent !== window) window.parent.postMessage({ type: DEV_READY_MESSAGE }, '*');
        } catch (e) {
            setError(String((e as Error).message));
        }
    }, []);
    React.useEffect(() => {
        load(new URLSearchParams(location.search).get('c') || undefined);
    }, [load]);

    /** Updates the state now and saves it shortly after (typing in a field doesn't rebuild per keystroke). */
    const update = React.useCallback(
        (patch: Partial<StageState>, immediate = false) => {
            setState((cur) => {
                const next = { ...cur, ...patch };
                if (patch.mode) applyMode(patch.mode);
                if (saveTimer.current) clearTimeout(saveTimer.current);
                const save = () => {
                    if (!info) return;
                    api<{ slug: string }>('/__rpf/stage/state', {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ component: info.current, state: next }),
                    })
                        .then((r) => {
                            setInfo((i) => (i && i.slug !== r.slug ? { ...i, slug: r.slug } : i));
                            setError('');
                        })
                        .catch((e) => setError(String(e.message)));
                };
                saveTimer.current = setTimeout(save, immediate ? 0 : 350);
                return next;
            });
        },
        [info]
    );

    if (!info)
        return error ? (
            <div className="st-loading" role="alert">
                <strong>Couldn't open the stage</strong>
                <span className="st-desc">{error}</span>
                <button
                    type="button"
                    className="st-btn st-btn-sm"
                    onClick={() => load(new URLSearchParams(location.search).get('c') || undefined)}
                >
                    Retry
                </button>
            </div>
        ) : (
            <div className="st-loading st-wait" role="status" aria-busy="true">
                <span className="st-ring" aria-hidden="true" />
                Loading the stage…
            </div>
        );
    const comp = info.components.find((c) => c.uniqueId === info.current);
    const width = stageWidthPx(state.width);
    const src = stageUrl(info.slug, state.params);

    return (
        <div className={'st-root' + (pointing ? ' st-pointing' : '')}>
            <header className="st-bar">
                <strong className="st-brand">Stage</strong>
                <select
                    className="st-input st-picker"
                    aria-label="Component"
                    value={info.current}
                    onChange={(e) => {
                        history.replaceState(null, '', '?c=' + encodeURIComponent(e.target.value));
                        load(e.target.value);
                    }}
                >
                    {info.components.map((c) => (
                        <option key={c.uniqueId} value={c.uniqueId}>
                            {c.name} ({c.uniqueId}, {c.kind})
                        </option>
                    ))}
                </select>
                <div className="st-seg" role="group" aria-label="Device width">
                    {(Object.keys(STAGE_WIDTHS) as (keyof typeof STAGE_WIDTHS)[]).map((w) => (
                        <button
                            key={w}
                            type="button"
                            className={state.width === w ? 'on' : ''}
                            aria-pressed={state.width === w}
                            onClick={() => update({ width: w }, true)}
                            title={STAGE_WIDTHS[w] ? `${STAGE_WIDTHS[w]} px` : 'Fill the stage'}
                        >
                            {w}
                        </button>
                    ))}
                    <input
                        className="st-px"
                        aria-label="Custom width (px)"
                        placeholder="px"
                        inputMode="numeric"
                        value={typeof state.width === 'number' ? String(state.width) : ''}
                        onChange={(e) => {
                            const n = parseInt(e.target.value, 10);
                            if (n > 0) update({ width: n });
                        }}
                    />
                </div>
                <div className="st-seg" role="group" aria-label="Color mode">
                    {(['light', 'dark', 'system'] as const).map((m) => (
                        <button
                            key={m}
                            type="button"
                            className={(state.mode || 'system') === m ? 'on' : ''}
                            aria-pressed={(state.mode || 'system') === m}
                            onClick={() => update({ mode: m }, true)}
                        >
                            {m}
                        </button>
                    ))}
                </div>
                <span className="st-grow" />
                <button
                    type="button"
                    className="st-btn st-btn-sm"
                    onClick={() => setFrameKey((k) => k + 1)}
                    title="Reload the frame"
                >
                    Reload
                </button>
                <a className="st-btn st-btn-sm" href={src} target="_blank" rel="noreferrer">
                    Open frame
                </a>
            </header>
            <div className="st-body">
                <aside className="st-side" aria-label="Stage settings">
                    <div className="st-tabs" role="tablist" aria-label="Stage settings">
                        {TABS.map((t) => (
                            <button
                                key={t}
                                type="button"
                                role="tab"
                                aria-selected={tab === t}
                                className={tab === t ? 'on' : ''}
                                onClick={() => setTab(t)}
                            >
                                {t}
                            </button>
                        ))}
                    </div>
                    {error ? (
                        <div className="st-error" role="alert">
                            {error}
                        </div>
                    ) : null}
                    <div className="st-scroll" role="tabpanel">
                        {tab === 'options' && comp ? (
                            <OptionsPanel
                                key={comp.uniqueId}
                                fields={stageFields(comp.optionsSchema, comp.defaults)}
                                value={state.options}
                                onChange={(options) => update({ options })}
                            />
                        ) : null}
                        {tab === 'context' ? (
                            <ContextPanel value={state.params} onChange={(params) => update({ params })} />
                        ) : null}
                        {tab === 'theme' ? <ThemePanel state={state} onChange={(p) => update(p, true)} /> : null}
                        {tab === 'server' ? <ServerPanel info={info} comp={comp} /> : null}
                    </div>
                </aside>
                <main className="st-stage">
                    <div className="st-frame-wrap" style={width ? { width: width + 'px' } : { width: '100%' }}>
                        {width ? <div className="st-size">{width} px</div> : null}
                        <div className="st-frame-box">
                            <FrameLoading key={frameKey + ':' + src} onDone={setFrameLoading} />
                            <iframe
                                key={frameKey + ':' + src}
                                ref={frameRef}
                                className="st-frame"
                                title="Component"
                                src={src}
                                onLoad={() => {
                                    setFrameLoading(false);
                                    relayRef.current?.frameLoaded();
                                }}
                            />
                            {frameLoading ? (
                                <div className="st-frame-loading st-wait" role="status" aria-busy="true">
                                    <span className="st-ring" aria-hidden="true" />
                                    Loading {comp ? comp.name : 'the component'}…
                                </div>
                            ) : null}
                        </div>
                    </div>
                </main>
            </div>
        </div>
    );
}

/**
 * Marks the frame as loading whenever it is remounted (a new URL or a reload); the frame's load event clears it.
 * @param props.onDone sets the loading flag
 */
function FrameLoading(props: { onDone: (loading: boolean) => void }) {
    const { onDone } = props;
    React.useEffect(() => onDone(true), [onDone]);
    return null;
}

/**
 * URL params and context: table, record, view, encoded query, and extra pairs (carried in `q`).
 * @param props.value the params
 * @param props.onChange called with the new params
 */
function ContextPanel(props: { value: StageState['params']; onChange: (v: StageState['params']) => void }) {
    const p = props.value;
    const set = (k: 'table' | 'sysId' | 'view' | 'query', v: string) => props.onChange({ ...p, [k]: v || undefined });
    const pairs = p.q || [];
    return (
        <div className="st-panel">
            <SectionHeader title="Context" hint="The page's URL params, read through usePortalLocation()" />
            <div className="st-fields">
                <FieldRow id="st-ctx-table" label="Table">
                    <input
                        id="st-ctx-table"
                        className="st-input st-mono"
                        placeholder="incident"
                        value={p.table || ''}
                        onChange={(e) => set('table', e.target.value.trim())}
                    />
                </FieldRow>
                <FieldRow
                    id="st-ctx-sysid"
                    label="Record"
                    description={p.table ? undefined : 'Pick a table to search its records.'}
                >
                    <input
                        id="st-ctx-sysid"
                        className="st-input st-mono"
                        placeholder="sys_id"
                        value={p.sysId || ''}
                        onChange={(e) => set('sysId', e.target.value.trim())}
                    />
                    {p.table ? <RecordPicker table={p.table} onPick={(id) => set('sysId', id)} /> : null}
                </FieldRow>
                <FieldRow id="st-ctx-view" label="View">
                    <input
                        id="st-ctx-view"
                        className="st-input"
                        value={p.view || ''}
                        onChange={(e) => set('view', e.target.value)}
                    />
                </FieldRow>
                <FieldRow id="st-ctx-query" label="Encoded query">
                    <input
                        id="st-ctx-query"
                        className="st-input st-mono"
                        placeholder="active=true^priority=1"
                        value={p.query || ''}
                        onChange={(e) => set('query', e.target.value)}
                    />
                </FieldRow>
                <FieldRow id="st-ctx-q0" label="Other params" description="Name and value pairs, carried in q.">
                    {pairs.map(([k, v], i) => (
                        <div key={i} className="st-pair">
                            <input
                                id={i === 0 ? 'st-ctx-q0' : undefined}
                                className="st-input"
                                placeholder="name"
                                aria-label={`Param ${i + 1} name`}
                                value={k}
                                onChange={(e) =>
                                    props.onChange({
                                        ...p,
                                        q: pairs.map((x, j) => (j === i ? [e.target.value, x[1]] : x)),
                                    })
                                }
                            />
                            <input
                                className="st-input"
                                placeholder="value"
                                aria-label={`Param ${i + 1} value`}
                                value={v}
                                onChange={(e) =>
                                    props.onChange({
                                        ...p,
                                        q: pairs.map((x, j) => (j === i ? [x[0], e.target.value] : x)),
                                    })
                                }
                            />
                            <button
                                type="button"
                                className="st-icon-btn"
                                aria-label={`Remove param ${i + 1}`}
                                title="Remove"
                                onClick={() => props.onChange({ ...p, q: pairs.filter((_, j) => j !== i) })}
                            >
                                ×
                            </button>
                        </div>
                    ))}
                    <div>
                        <button
                            type="button"
                            className="st-btn st-btn-sm"
                            onClick={() => props.onChange({ ...p, q: pairs.concat([['', '']]) })}
                        >
                            + Add a param
                        </button>
                    </div>
                </FieldRow>
            </div>
        </div>
    );
}

/**
 * Recent records of a table (Table API through rpf's proxy, as the signed-in user), to fill the sys_id.
 * @param props.table the table
 * @param props.onPick called with the picked record's sys_id
 */
function RecordPicker(props: { table: string; onPick: (id: string) => void }) {
    const [term, setTerm] = React.useState('');
    const [rows, setRows] = React.useState<{ id: string; label: string }[] | null>(null);
    const [bad, setBad] = React.useState('');
    const search = async () => {
        setBad('');
        const q = term.trim() ? `123TEXTQUERY321=${term.trim()}` : 'ORDERBYDESCsys_updated_on';
        try {
            const r = await api<{ result: Record<string, any>[] }>(
                `/api/now/table/${encodeURIComponent(props.table)}?sysparm_limit=15&sysparm_display_value=true` +
                    `&sysparm_exclude_reference_link=true&sysparm_query=${encodeURIComponent(q)}`
            );
            setRows(
                (r.result || []).map((x) => ({
                    id: String(x.sys_id),
                    label: String(x.number || x.name || x.short_description || x.title || x.sys_id),
                }))
            );
        } catch (e) {
            setBad(String((e as Error).message));
        }
    };
    return (
        <div className="st-picker-box">
            <div className="st-pair">
                <input
                    className="st-input"
                    aria-label={`Search ${props.table}`}
                    placeholder={`Search ${props.table} (empty: most recent)`}
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && search()}
                />
                <button type="button" className="st-btn" onClick={search}>
                    Find
                </button>
            </div>
            {bad ? <p className="st-bad">{bad}</p> : null}
            {rows ? (
                <ul className="st-list">
                    {rows.length ? null : <li className="st-desc">No records</li>}
                    {rows.map((r) => (
                        <li key={r.id}>
                            <button type="button" className="st-list-item" onClick={() => props.onPick(r.id)}>
                                {r.label}
                            </button>
                        </li>
                    ))}
                </ul>
            ) : null}
        </div>
    );
}

/**
 * Theme: any portal's theme (as if placed in that portal), or a theme directly, or none (kit defaults).
 * @param props.state the stage state
 * @param props.onChange called with the theme fields to change
 */
function ThemePanel(props: { state: StageState; onChange: (p: Partial<StageState>) => void }) {
    const [portals, setPortals] = React.useState<PortalRow[] | null>(null);
    const [themes, setThemes] = React.useState<ThemeRow[] | null>(null);
    const [bad, setBad] = React.useState('');
    React.useEffect(() => {
        api<PortalRow[]>('/__rpf/stage/portals').then(setPortals, (e) => setBad(String(e.message)));
        api<ThemeRow[]>('/__rpf/stage/themes').then(setThemes, (e) => setBad(String(e.message)));
    }, []);
    const s = props.state;
    return (
        <div className="st-panel">
            <SectionHeader title="Theme" hint="The light / dark switch is in the top bar" />
            {bad ? <p className="st-bad">{bad}</p> : null}
            <div className="st-fields">
                <FieldRow
                    id="st-theme-portal"
                    label="Theme of a portal"
                    description="The component renders under that portal's slug and theme, as if it were placed there."
                >
                    <select
                        id="st-theme-portal"
                        className="st-input st-select"
                        value={s.themePortal || ''}
                        onChange={(e) => props.onChange({ themePortal: e.target.value || undefined, theme: undefined })}
                    >
                        <option value="">None (the shadcn-neutral preset)</option>
                        {(portals || []).map((p) => (
                            <option key={p.slug} value={p.slug}>
                                {p.name} ({p.slug}){p.theme ? ` · ${p.theme.name}` : ' · no theme'}
                            </option>
                        ))}
                    </select>
                </FieldRow>
                <FieldRow id="st-theme-key" label="Or a theme" description="Wins over the portal's theme.">
                    <select
                        id="st-theme-key"
                        className="st-input st-select"
                        value={s.theme || ''}
                        onChange={(e) => props.onChange({ theme: e.target.value || undefined })}
                    >
                        <option value="">The portal's (or none)</option>
                        {(themes || []).map((t) => (
                            <option key={t.key} value={t.key}>
                                {t.name} ({t.key})
                            </option>
                        ))}
                    </select>
                </FieldRow>
            </div>
        </div>
    );
}

/**
 * Server: how the component's server script runs on the stage (staged in the workspace app, or none), and where.
 * @param props.info the stage info
 * @param props.comp the current component
 */
function ServerPanel(props: { info: StageInfo; comp: StageInfo['components'][number] | undefined }) {
    const { info, comp } = props;
    const hasServer = !!comp && comp.serverMode !== 'none';
    const rows: [string, React.ReactNode][] = [
        ['Component', comp ? `${comp.name} (${comp.uniqueId})` : '—'],
        ['Kind', comp?.kind || '—'],
        ['Server mode', comp?.serverMode || '—'],
        [
            'server.js',
            !hasServer ? (
                'None'
            ) : info.server.available ? (
                <span className="st-status st-status-ok">Runs staged</span>
            ) : (
                <span className="st-status st-status-bad">Unavailable: {info.server.message || 'off'}</span>
            ),
        ],
        ['Portal slug', <code key="slug">{info.slug}</code>],
        ['Instance', info.instance || '—'],
    ];
    return (
        <div className="st-panel">
            <SectionHeader
                title="Server"
                hint="Server calls and staged runs are listed in the rpf dev dock inside the frame"
            />
            <dl className="st-kv">
                {rows.map(([k, v]) => (
                    <div key={k} className="st-kv-row">
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                    </div>
                ))}
            </dl>
            {hasServer && !info.server.available ? (
                <p className="st-desc">
                    Staged server scripts need the property x_312987_portal.dev.server_script_preview on the instance.
                </p>
            ) : null}
        </div>
    );
}

const style = document.createElement('style');
style.textContent = STAGE_CSS;
document.head.appendChild(style);
ReactDOMClient.createRoot(document.getElementById('rpf-stage')!).render(<Stage />);
(window as any).__RPF_STAGE__ = { ready: true };
