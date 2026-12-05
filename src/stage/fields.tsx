import * as React from 'react';
import { fieldText, parseFieldValue, type StageField } from '@quixomatic/rpf-core/dev/schema-fields.ts';

/**
 * The stage chrome's form pieces (.plans/component-workspaces.md §5.1): a switch, a field row, a section header and
 * the Options panel generated from options.schema.json. Plain elements with `st-*` classes (styles.ts), sized and
 * toned like Forge's own controls; kept apart from main.tsx so they render in unit tests without a browser.
 */

/** How a field lays out: inline (label and description left, the control right) or stacked (control below). */
export type FieldLayout = 'inline' | 'stacked';

/**
 * The layout of a schema field: booleans are a switch at the right of their label; everything else stacks.
 * @param kind the field kind
 */
export function fieldLayout(kind: StageField['kind']): FieldLayout {
    return kind === 'boolean' ? 'inline' : 'stacked';
}

/**
 * A switch (role="switch"): a pill track, primary when on, with a sliding thumb (Forge's Switch, in plain CSS).
 * @param props.id the element id (its label points at it)
 * @param props.checked on or off
 * @param props.onChange called with the new value
 * @param props.label the accessible name when no label element points at it
 */
export function Switch(props: { id?: string; checked: boolean; onChange: (v: boolean) => void; label?: string }) {
    return (
        <button
            type="button"
            role="switch"
            id={props.id}
            aria-checked={props.checked}
            aria-label={props.label}
            className="st-switch"
            data-state={props.checked ? 'on' : 'off'}
            onClick={() => props.onChange(!props.checked)}
        >
            <span className="st-switch-thumb" aria-hidden="true" />
        </button>
    );
}

/**
 * One form row: the label (with a Reset button when the value differs from the default) and the description, and
 * the control either at the right (inline: the text wraps, the control keeps its size) or below (stacked).
 * @param props.id the control's id (the label's htmlFor)
 * @param props.label the field label
 * @param props.description help text under the label (inline) or under the control (stacked)
 * @param props.layout inline or stacked
 * @param props.onReset shown as "Reset" when given (the value is set, not the default)
 * @param props.error a parse problem, shown under the control
 * @param props.children the control
 */
export function FieldRow(props: {
    id: string;
    label: React.ReactNode;
    description?: React.ReactNode;
    layout?: FieldLayout;
    onReset?: () => void;
    error?: string;
    children: React.ReactNode;
}) {
    const reset = props.onReset ? (
        <button type="button" className="st-reset" title="Back to the default" onClick={props.onReset}>
            Reset
        </button>
    ) : null;
    const description = props.description ? <p className="st-desc">{props.description}</p> : null;
    const error = props.error ? (
        <p className="st-bad" role="alert">
            {props.error}
        </p>
    ) : null;
    if (props.layout === 'inline')
        return (
            <div className="st-field st-field-inline">
                <div className="st-field-text">
                    <div className="st-label-row">
                        <label className="st-label" htmlFor={props.id}>
                            {props.label}
                        </label>
                        {reset}
                    </div>
                    {description}
                    {error}
                </div>
                <div className="st-field-control">{props.children}</div>
            </div>
        );
    return (
        <div className="st-field">
            <div className="st-label-row">
                <label className="st-label" htmlFor={props.id}>
                    {props.label}
                </label>
                {reset}
            </div>
            {props.children}
            {description}
            {error}
        </div>
    );
}

/**
 * A panel section's header: its title, a line about it, and actions at the right.
 * @param props.title the section title (Options, Context, Theme, Server)
 * @param props.hint one line under the title
 * @param props.actions buttons at the right
 */
export function SectionHeader(props: { title: string; hint?: React.ReactNode; actions?: React.ReactNode }) {
    return (
        <header className="st-section-head">
            <div className="st-section-text">
                <h2 className="st-section-title">{props.title}</h2>
                {props.hint ? <p className="st-desc">{props.hint}</p> : null}
            </div>
            {props.actions ? <div className="st-section-actions">{props.actions}</div> : null}
        </header>
    );
}

/**
 * A textarea that commits on blur (JSON that doesn't parse yet stays editable).
 * @param props.id the element id
 * @param props.text the committed text
 * @param props.onCommit called with the text on blur
 * @param props.mono monospace (JSON)
 */
export function DeferredTextarea(props: { id?: string; text: string; onCommit: (t: string) => void; mono?: boolean }) {
    const [text, setText] = React.useState(props.text);
    React.useEffect(() => setText(props.text), [props.text]);
    const lines = text.split('\n').length;
    return (
        <textarea
            id={props.id}
            className={'st-input st-area' + (props.mono ? ' st-mono' : '')}
            value={text}
            spellCheck={!props.mono}
            rows={Math.max(props.mono ? 3 : 2, Math.min(12, lines))}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => props.onCommit(text)}
        />
    );
}

/**
 * The control of one schema field.
 * @param props.field the field
 * @param props.id the control's id
 * @param props.value the current value (the default when unset)
 * @param props.onBoolean sets a boolean
 * @param props.onText parses and sets the text of any other kind
 */
function FieldControl(props: {
    field: StageField;
    id: string;
    value: unknown;
    onBoolean: (v: boolean) => void;
    onText: (t: string) => void;
}) {
    const { field: f, id, value: v } = props;
    if (f.kind === 'boolean') return <Switch id={id} checked={!!v} onChange={props.onBoolean} />;
    if (f.kind === 'select') {
        const def = f.choices.find((c) => String(c.value) === String(f.defaultValue));
        return (
            <select
                id={id}
                className="st-input st-select"
                value={String(v ?? '')}
                onChange={(e) => props.onText(e.target.value)}
            >
                <option value="">{def ? `Default (${def.label})` : 'Default'}</option>
                {f.choices.map((c) => (
                    <option key={String(c.value)} value={String(c.value)}>
                        {c.label}
                    </option>
                ))}
            </select>
        );
    }
    if (f.kind === 'textarea' || f.kind === 'json')
        return <DeferredTextarea id={id} text={fieldText(f, v)} onCommit={props.onText} mono={f.kind === 'json'} />;
    const numeric = f.kind === 'number' || f.kind === 'integer';
    const input = (
        <input
            id={id}
            className={'st-input' + (numeric ? ' st-num' : '')}
            type={numeric ? 'number' : 'text'}
            inputMode={f.kind === 'integer' ? 'numeric' : numeric ? 'decimal' : undefined}
            step={f.kind === 'integer' ? 1 : undefined}
            min={f.min}
            max={f.max}
            placeholder={
                f.kind === 'list'
                    ? 'Comma-separated values'
                    : numeric && (f.min !== undefined || f.max !== undefined)
                      ? `${f.min ?? '…'} to ${f.max ?? '…'}`
                      : undefined
            }
            value={fieldText(f, v)}
            onChange={(e) => props.onText(e.target.value)}
        />
    );
    if (f.kind !== 'color') return input;
    return (
        <div className="st-pair">
            <span className="st-swatch" style={{ background: String(v || 'transparent') }} aria-hidden="true" />
            {input}
        </div>
    );
}

/**
 * The options form generated from options.schema.json (seeded from component.json defaults), with a JSON view of
 * the whole options object.
 * @param props.fields the schema's fields (rpf-core stageFields)
 * @param props.value the option values set over the defaults
 * @param props.onChange called with the new values
 */
export function OptionsPanel(props: {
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
    const changed = Object.keys(props.value).length;
    return (
        <div className="st-panel">
            <SectionHeader
                title="Options"
                hint={
                    props.fields.length
                        ? `${props.fields.length} from options.schema.json${changed ? ` · ${changed} changed` : ''}`
                        : 'From options.schema.json'
                }
                actions={
                    <>
                        <button type="button" className="st-btn st-btn-sm st-btn-ghost" onClick={() => setJson(true)}>
                            JSON
                        </button>
                        <button
                            type="button"
                            className="st-btn st-btn-sm st-btn-ghost"
                            disabled={!changed}
                            onClick={() => props.onChange({})}
                            title="Every option back to its default"
                        >
                            Reset all
                        </button>
                    </>
                }
            />
            {!props.fields.length ? <p className="st-empty-note">This component declares no options.</p> : null}
            <div className="st-fields">
                {props.fields.map((f) => {
                    const has = Object.prototype.hasOwnProperty.call(props.value, f.name);
                    const id = 'st-opt-' + f.name;
                    const onText = (text: string) => {
                        try {
                            set(f.name, parseFieldValue(f, text));
                            setProblems((p) => ({ ...p, [f.name]: '' }));
                        } catch (e) {
                            setProblems((p) => ({ ...p, [f.name]: String((e as Error).message) }));
                        }
                    };
                    return (
                        <FieldRow
                            key={f.name}
                            id={id}
                            label={f.label}
                            description={f.description}
                            layout={fieldLayout(f.kind)}
                            onReset={has ? () => set(f.name, undefined) : undefined}
                            error={problems[f.name]}
                        >
                            <FieldControl
                                field={f}
                                id={id}
                                value={has ? props.value[f.name] : f.defaultValue}
                                onBoolean={(b) => set(f.name, b)}
                                onText={onText}
                            />
                        </FieldRow>
                    );
                })}
            </div>
        </div>
    );
}

/**
 * The whole options object as JSON (Apply checks it is an object).
 * @param props.value the option values
 * @param props.onChange called with the parsed object
 * @param props.onClose back to the form
 */
export function JsonEditor(props: {
    value: Record<string, unknown>;
    onChange: (v: Record<string, unknown>) => void;
    onClose: () => void;
}) {
    const [text, setText] = React.useState(JSON.stringify(props.value, null, 2));
    const [bad, setBad] = React.useState('');
    const apply = () => {
        try {
            const v = JSON.parse(text || '{}');
            if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Options are an object');
            props.onChange(v);
            props.onClose();
        } catch (e) {
            setBad(String((e as Error).message));
        }
    };
    return (
        <div className="st-panel">
            <SectionHeader
                title="Options"
                hint="As JSON: only the values set over the defaults"
                actions={
                    <>
                        <button type="button" className="st-btn st-btn-sm st-btn-ghost" onClick={props.onClose}>
                            Cancel
                        </button>
                        <button type="button" className="st-btn st-btn-sm st-btn-primary" onClick={apply}>
                            Apply
                        </button>
                    </>
                }
            />
            <textarea
                className="st-input st-area st-mono st-json"
                aria-label="Options as JSON"
                spellCheck={false}
                rows={18}
                value={text}
                onChange={(e) => {
                    setText(e.target.value);
                    setBad('');
                }}
            />
            {bad ? (
                <p className="st-bad" role="alert">
                    {bad}
                </p>
            ) : null}
        </div>
    );
}
