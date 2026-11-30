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
import { fieldText, parseFieldValue, stageFields, type StageField } from '@quixomatic/rpf-core/dev/schema-fields.ts';
import { STAGE_CSS } from './styles.ts';

/**
 * The component stage chrome (served at /__rpf/stage in a component workspace, .plans/component-workspaces.md §5):
 * a component picker, device widths, light / dark, and a side panel with the options form, the URL params and
 * context, and the theme, around an iframe of the real dev host showing the component on a one-page portal. Every
 * change is saved to stage.json through PUT /__rpf/stage/state; rpf rebuilds the stage portal and the frame
 * follows through its own SSE stream. Plain CSS (styles.ts), no Tailwind: the chrome must not depend on the
 * portal's sheet.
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

/** The whole stage page. */
function Stage() {
    const [info, setInfo] = React.useState<StageInfo | null>(null);
    const [state, setState] = React.useState<StageState>(emptyStageState());
    const [error, setError] = React.useState('');
    const [tab, setTab] = React.useState<'options' | 'context' | 'theme'>('options');
    const [frameKey, setFrameKey] = React.useState(0);
    const saveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

    const load = React.useCallback(async (component?: string) => {
        try {
            const i = await api<StageInfo>(
                '/__rpf/stage/info' + (component ? '?c=' + encodeURIComponent(component) : '')
            );
            setInfo(i);
            setState(cleanStageState(i.state));
            applyMode(i.state.mode);
            setError('');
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

    if (!info) return <div className="st-empty">{error || 'Loading the stage…'}</div>;
    const comp = info.components.find((c) => c.uniqueId === info.current);
    const width = stageWidthPx(state.width);
    const src = stageUrl(info.slug, state.params);

    return (
        <div className="st-root">
            <header className="st-bar">
                <strong className="st-brand">rpf stage</strong>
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
                            className={state.width === w ? 'on' : ''}
                            onClick={() => update({ width: w }, true)}
                            title={STAGE_WIDTHS[w] ? `${STAGE_WIDTHS[w]} px` : 'Fill the stage'}
                        >
                            {w}
                        </button>
                    ))}
                    <input
                        className="st-input st-px"
                        aria-label="Custom width (px)"
                        placeholder="px"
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
                            className={(state.mode || 'system') === m ? 'on' : ''}
                            onClick={() => update({ mode: m }, true)}
                        >
                            {m}
                        </button>
                    ))}
                </div>
                <span className="st-grow" />
                <button className="st-btn" onClick={() => setFrameKey((k) => k + 1)} title="Reload the frame">
                    Reload
                </button>
                <a className="st-btn" href={src} target="_blank" rel="noreferrer">
                    Open frame
                </a>
            </header>
            <div className="st-body">
                <aside className="st-side">
                    <div className="st-tabs" role="tablist">
                        {(['options', 'context', 'theme'] as const).map((t) => (
                            <button
                                key={t}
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
                    <footer className="st-foot">
                        {comp ? `${comp.kind} · server ${comp.serverMode}` : ''}
                        {comp && comp.serverMode !== 'none'
                            ? info.server.available
                                ? ' · server.js runs staged'
                                : ` · server script preview unavailable: ${info.server.message || 'off'}`
                            : ''}
                    </footer>
                </aside>
                <main className="st-stage">
                    <div className="st-frame-wrap" style={width ? { width: width + 'px' } : { width: '100%' }}>
                        {width ? <div className="st-size">{width} px</div> : null}
                        <iframe key={frameKey + ':' + src} className="st-frame" title="Component" src={src} />
                    </div>
                </main>
            </div>
        </div>
    );
}

/** The options form, plus a JSON view of the whole options object. */
function OptionsPanel(props: {
    fields: StageField[];
    value: Record<string, unknown>;
    onChange: (v: Record<string, unknown>) => void;
}) {
    const [json, setJson] = React.useState(false);
    const [problems, setProblems] = React.useState<Record<string, string>>({});
    const set = (name: string, v: unknown) => {
        const next = { ...props.value };
        if (v === undefined) delete next[name];
        else next[name] = v;
        props.onChange(next);
    };
    if (json) return <JsonEditor value={props.value} onChange={props.onChange} onClose={() => setJson(false)} />;
    return (
        <div className="st-panel">
            <div className="st-row-actions">
                <button className="st-link" onClick={() => setJson(true)}>
                    Edit as JSON
                </button>
                <button className="st-link" onClick={() => props.onChange({})}>
                    Reset to defaults
                </button>
            </div>
            {!props.fields.length ? <p className="st-muted">This component declares no options.</p> : null}
            {props.fields.map((f) => {
                const has = Object.prototype.hasOwnProperty.call(props.value, f.name);
                const v = has ? props.value[f.name] : f.defaultValue;
                const onText = (text: string) => {
                    try {
                        set(f.name, parseFieldValue(f, text));
                        setProblems((p) => ({ ...p, [f.name]: '' }));
                    } catch (e) {
                        setProblems((p) => ({ ...p, [f.name]: String((e as Error).message) }));
                    }
                };
                return (
                    <label key={f.name} className="st-field">
                        <span className="st-label">
                            {f.label}
                            {has ? (
                                <button
                                    className="st-link"
                                    title="Back to the default"
                                    onClick={(e) => {
                                        e.preventDefault();
                                        set(f.name, undefined);
                                    }}
                                >
                                    default
                                </button>
                            ) : null}
                        </span>
                        {f.kind === 'boolean' ? (
                            <input type="checkbox" checked={!!v} onChange={(e) => set(f.name, e.target.checked)} />
                        ) : f.kind === 'select' ? (
                            <select
                                className="st-input"
                                value={String(v ?? '')}
                                onChange={(e) => onText(e.target.value)}
                            >
                                <option value="">(default)</option>
                                {f.choices.map((c) => (
                                    <option key={String(c.value)} value={String(c.value)}>
                                        {c.label}
                                    </option>
                                ))}
                            </select>
                        ) : f.kind === 'textarea' || f.kind === 'json' ? (
                            <DeferredTextarea text={fieldText(f, v)} onCommit={onText} mono={f.kind === 'json'} />
                        ) : (
                            <input
                                className="st-input"
                                type={f.kind === 'number' || f.kind === 'integer' ? 'number' : 'text'}
                                min={f.min}
                                max={f.max}
                                value={fieldText(f, v)}
                                onChange={(e) => onText(e.target.value)}
                            />
                        )}
                        {f.kind === 'color' ? (
                            <span className="st-swatch" style={{ background: String(v || 'transparent') }} />
                        ) : null}
                        {problems[f.name] ? <span className="st-bad">{problems[f.name]}</span> : null}
                        {f.description ? <span className="st-muted">{f.description}</span> : null}
                    </label>
                );
            })}
        </div>
    );
}

/** A textarea that commits on blur (JSON that doesn't parse yet stays editable). */
function DeferredTextarea(props: { text: string; onCommit: (t: string) => void; mono?: boolean }) {
    const [text, setText] = React.useState(props.text);
    React.useEffect(() => setText(props.text), [props.text]);
    return (
        <textarea
            className={'st-input st-area' + (props.mono ? ' st-mono' : '')}
            value={text}
            rows={props.mono ? 6 : 3}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => props.onCommit(text)}
        />
    );
}

/** The whole options object as JSON. */
function JsonEditor(props: {
    value: Record<string, unknown>;
    onChange: (v: Record<string, unknown>) => void;
    onClose: () => void;
}) {
    const [text, setText] = React.useState(JSON.stringify(props.value, null, 2));
    const [bad, setBad] = React.useState('');
    return (
        <div className="st-panel">
            <textarea
                className="st-input st-area st-mono"
                rows={18}
                value={text}
                onChange={(e) => setText(e.target.value)}
            />
            {bad ? <span className="st-bad">{bad}</span> : null}
            <div className="st-row-actions">
                <button
                    className="st-btn"
                    onClick={() => {
                        try {
                            const v = JSON.parse(text || '{}');
                            if (!v || typeof v !== 'object' || Array.isArray(v))
                                throw new Error('Options are an object');
                            props.onChange(v);
                            props.onClose();
                        } catch (e) {
                            setBad(String((e as Error).message));
                        }
                    }}
                >
                    Apply
                </button>
                <button className="st-link" onClick={props.onClose}>
                    Cancel
                </button>
            </div>
        </div>
    );
}

/** URL params and context: table, record, view, encoded query, and extra pairs (carried in `q`). */
function ContextPanel(props: { value: StageState['params']; onChange: (v: StageState['params']) => void }) {
    const p = props.value;
    const set = (k: 'table' | 'sysId' | 'view' | 'query', v: string) => props.onChange({ ...p, [k]: v || undefined });
    const pairs = p.q || [];
    return (
        <div className="st-panel">
            <label className="st-field">
                <span className="st-label">Table</span>
                <input
                    className="st-input"
                    placeholder="incident"
                    value={p.table || ''}
                    onChange={(e) => set('table', e.target.value.trim())}
                />
            </label>
            <label className="st-field">
                <span className="st-label">Record (sys_id)</span>
                <input
                    className="st-input st-mono"
                    value={p.sysId || ''}
                    onChange={(e) => set('sysId', e.target.value.trim())}
                />
            </label>
            {p.table ? <RecordPicker table={p.table} onPick={(id) => set('sysId', id)} /> : null}
            <label className="st-field">
                <span className="st-label">View</span>
                <input className="st-input" value={p.view || ''} onChange={(e) => set('view', e.target.value)} />
            </label>
            <label className="st-field">
                <span className="st-label">Encoded query</span>
                <input
                    className="st-input st-mono"
                    placeholder="active=true^priority=1"
                    value={p.query || ''}
                    onChange={(e) => set('query', e.target.value)}
                />
            </label>
            <div className="st-field">
                <span className="st-label">Other params (q)</span>
                {pairs.map(([k, v], i) => (
                    <div key={i} className="st-pair">
                        <input
                            className="st-input"
                            placeholder="name"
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
                            value={v}
                            onChange={(e) =>
                                props.onChange({
                                    ...p,
                                    q: pairs.map((x, j) => (j === i ? [x[0], e.target.value] : x)),
                                })
                            }
                        />
                        <button
                            className="st-link"
                            aria-label="Remove"
                            onClick={() => props.onChange({ ...p, q: pairs.filter((_, j) => j !== i) })}
                        >
                            ×
                        </button>
                    </div>
                ))}
                <button className="st-link" onClick={() => props.onChange({ ...p, q: pairs.concat([['', '']]) })}>
                    Add a param
                </button>
            </div>
        </div>
    );
}

/** Recent records of a table (Table API through rpf's proxy, as the signed-in user), to fill the sys_id. */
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
        <div className="st-field">
            <div className="st-pair">
                <input
                    className="st-input"
                    placeholder={`Search ${props.table} (empty: most recent)`}
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && search()}
                />
                <button className="st-btn" onClick={search}>
                    Find
                </button>
            </div>
            {bad ? <span className="st-bad">{bad}</span> : null}
            {rows ? (
                <ul className="st-list">
                    {rows.length ? null : <li className="st-muted">No records</li>}
                    {rows.map((r) => (
                        <li key={r.id}>
                            <button className="st-link" onClick={() => props.onPick(r.id)}>
                                {r.label}
                            </button>
                        </li>
                    ))}
                </ul>
            ) : null}
        </div>
    );
}

/** Theme: any portal's theme (as if placed in that portal), or a theme directly, or none (kit defaults). */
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
            {bad ? <span className="st-bad">{bad}</span> : null}
            <label className="st-field">
                <span className="st-label">Theme of a portal</span>
                <select
                    className="st-input"
                    value={s.themePortal || ''}
                    onChange={(e) => props.onChange({ themePortal: e.target.value || undefined, theme: undefined })}
                >
                    <option value="">(none: the shadcn-neutral preset)</option>
                    {(portals || []).map((p) => (
                        <option key={p.slug} value={p.slug}>
                            {p.name} ({p.slug}){p.theme ? ` · ${p.theme.name}` : ' · no theme'}
                        </option>
                    ))}
                </select>
                <span className="st-muted">
                    The component renders under that portal's slug and theme, as if it were placed there.
                </span>
            </label>
            <label className="st-field">
                <span className="st-label">Or a theme</span>
                <select
                    className="st-input"
                    value={s.theme || ''}
                    onChange={(e) => props.onChange({ theme: e.target.value || undefined })}
                >
                    <option value="">(the portal's / none)</option>
                    {(themes || []).map((t) => (
                        <option key={t.key} value={t.key}>
                            {t.name} ({t.key})
                        </option>
                    ))}
                </select>
            </label>
        </div>
    );
}

const style = document.createElement('style');
style.textContent = STAGE_CSS;
document.head.appendChild(style);
ReactDOMClient.createRoot(document.getElementById('rpf-stage')!).render(<Stage />);
(window as any).__RPF_STAGE__ = { ready: true };
