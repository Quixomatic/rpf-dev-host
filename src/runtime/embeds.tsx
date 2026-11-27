import * as React from 'react';
import { boot } from './host.ts';
import { ComponentBoundary } from './render.tsx';
import { InstanceContext, ServerError, callContext, instanceMeta, seedInit, type InstanceInfo } from './server.ts';
import { useInViewOnce } from './panels-tabs.tsx';

/**
 * Embedded widgets, written from authoring/embedded-widgets.md. Importing a widget record gives an embeddable
 * component (the registry wraps its default export); `<X model>` seeds it from a server-built EmbedModel;
 * `useEmbeddedWidget` / `useGetWidget` fetch a model from the client; `<X.Raw>` is the unwrapped component.
 *
 * An embed is a full instance: id `<parent id>~<key>`, root = the placement (or layout:/formatter: root), path =
 * the embedded uniqueIds outermost first, its own options and server script. Its server calls go to the ROOT with
 * an `embed` body; on-load embeds share the page's initialize batches as embed descriptors.
 */

export interface EmbedModel {
    $embed: 1;
    component: string;
    key: string;
    ok: boolean;
    data?: Record<string, unknown>;
    options: Record<string, unknown>;
    token: string | null;
    build: string | null;
    error?: { status: number; code: string; message: string };
    messages?: unknown[];
}

/** uniqueId → its embeddable wrapper (for <Embed model>), filled as widget imports are loaded. */
const wrappers = new Map<string, React.ComponentType<any>>();
/** Marks wrapped components with their uniqueId (useEmbeddedWidget(component) reads it). */
const UID = Symbol.for('rpf.embed.uid');

/** The default embed key of a widget (`server-clock` for app/server-clock). */
const keyOf = (uid: string) => uid.split('/').pop() || uid;
const KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** The child InstanceInfo under a parent instance. */
function childInfo(
    parent: InstanceInfo,
    uid: string,
    key: string,
    options: Record<string, unknown>,
    token: string | null
): InstanceInfo {
    const meta = boot().components[uid];
    return {
        instanceId: `${parent.instanceId}~${key}`,
        uniqueId: uid,
        name: (meta && meta.name) || uid,
        serverMode: (meta && meta.serverMode) || 'none',
        options: { ...((meta && meta.defaults) || {}), ...options },
        page: parent.page,
        panel: parent.panel,
        embed: {
            root: parent.embed ? parent.embed.root : parent.instanceId,
            path: (parent.embed ? parent.embed.path : []).concat([uid]),
            keys: (parent.embed ? parent.embed.keys : []).concat([key]),
            options,
            token,
        },
    };
}

/**
 * Wraps a widget's default export as an embeddable component (only the default export; named exports, primitives,
 * utilities and blocks are untouched by the registry).
 */
export function makeEmbeddable(uid: string, Raw: React.ComponentType<any>): React.ComponentType<any> {
    function Embedded(props: Record<string, any>) {
        const { options, embedKey, model, fallback, lazy, ...rest } = props;
        const parent = React.useContext(InstanceContext);
        const key =
            embedKey && KEY_RE.test(String(embedKey)) ? String(embedKey) : model && model.key ? model.key : keyOf(uid);
        const opts = (model && model.options) || options || {};
        const token = (model && model.token) || null;
        const info = React.useMemo(
            () => (parent ? childInfo(parent, uid, key, opts, token) : null),
            [parent && parent.instanceId, key, JSON.stringify(opts), token]
        );
        // A server-built model seeds the instance (no request).
        React.useMemo(() => {
            if (info && model && model.ok) seedInit(info, model.data || {}, model.options);
        }, [info, model]);
        const lazyCfg = !model && lazy ? (lazy === true ? {} : lazy) : null;
        const [ref, inView] = useInViewOnce({
            rootMargin: lazyCfg ? lazyCfg.rootMargin : undefined,
            disabled: !lazyCfg,
        });
        if (!info) return <Raw {...rest} options={opts} embedded />;
        if (lazyCfg && !inView) {
            const h =
                lazyCfg.height === undefined
                    ? '10rem'
                    : typeof lazyCfg.height === 'number'
                      ? `${lazyCfg.height}px`
                      : lazyCfg.height;
            return (
                <div
                    ref={ref as any}
                    data-rp-lazy
                    aria-busy="true"
                    className="animate-pulse rounded-md bg-muted"
                    style={{ minHeight: h }}
                />
            );
        }
        return (
            <div
                style={{ display: 'contents' }}
                data-rp-embed={info.instanceId}
                data-rp-component={uid}
                data-rp-embed-root={info.embed!.root}
                data-rp-embed-depth={info.embed!.path.length}
            >
                <InstanceContext.Provider value={info}>
                    <ComponentBoundary label={uid} fallback={fallback}>
                        <Raw
                            {...rest}
                            instanceId={info.instanceId}
                            options={info.options}
                            region={parent ? undefined : undefined}
                            embedded
                        />
                    </ComponentBoundary>
                </InstanceContext.Provider>
            </div>
        );
    }
    Embedded.displayName = `Embedded(${uid})`;
    (Embedded as any).Raw = Raw;
    (Embedded as any)[UID] = uid;
    wrappers.set(uid, Embedded);
    return Embedded;
}

/** Renders whatever widget a model names; a placeholder when it isn't a widget the current component imports. */
export function Embed({
    model,
    fallback,
    embedKey,
    ...rest
}: {
    model?: EmbedModel | null;
    fallback?: React.ReactNode;
    embedKey?: string;
    [k: string]: unknown;
}) {
    if (!model) return <>{fallback || null}</>;
    const W = wrappers.get(model.component);
    if (!W)
        return (
            <div data-rp-error={model.component} className="m-2 text-sm text-muted-foreground">
                {model.component} isn't imported by this component
            </div>
        );
    return <W {...rest} model={model} embedKey={embedKey} />;
}

/** The uniqueId of a component argument (a wrapped import or 'ns/key'). */
function uidOf(component: unknown): string {
    if (typeof component === 'string') return component.replace(/^components:/, '');
    return (component && (component as any)[UID]) || '';
}

/** Fetches one embed model through the page's initialize route (an embed descriptor). */
async function fetchModel(
    parent: InstanceInfo,
    uid: string,
    options: Record<string, unknown>,
    key: string
): Promise<EmbedModel> {
    const info = childInfo(parent, uid, key, options, null);
    const res = await fetch('/__rpf/server/initialize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
            page: parent.page,
            instances: [
                {
                    id: info.instanceId,
                    placement: info.embed!.root,
                    path: info.embed!.path,
                    keys: info.embed!.keys,
                    options,
                    token: null,
                },
            ],
            context: callContext(parent),
            meta: instanceMeta([info]),
        }),
    });
    const j: any = await res.json().catch(() => null);
    const r = j && j.instances ? j.instances[info.instanceId] : null;
    if (!r) throw new ServerError({ status: res.status, code: 'embed_failed', message: `Could not load ${uid}` });
    return {
        $embed: 1,
        component: uid,
        key,
        ok: !!r.ok,
        data: r.data,
        options: r.options || options,
        token: r.token || null,
        build: r.build || null,
        error: r.ok ? undefined : r.error,
        messages: r.messages,
    };
}

/** The imperative model fetcher bound to the calling widget instance. */
export function useGetWidget() {
    const parent = React.useContext(InstanceContext);
    return React.useCallback(
        async (component: unknown, options: Record<string, unknown> = {}, settings: { key?: string } = {}) => {
            const uid = uidOf(component);
            if (!parent || !uid)
                throw new ServerError({ status: 400, code: 'no_server', message: 'No instance to embed under' });
            return fetchModel(parent, uid, options, settings.key || keyOf(uid));
        },
        [parent && parent.instanceId]
    );
}

/**
 * Fetches an embed model on mount and when the component, options or key change. `model` is only the model for the
 * current inputs; while a new one loads, the old one is `previousModel`.
 */
export function useEmbeddedWidget(
    component: unknown,
    options: Record<string, unknown> = {},
    settings: { key?: string; enabled?: boolean } = {}
) {
    const getWidget = useGetWidget();
    const sig = `${uidOf(component)}|${settings.key || ''}|${JSON.stringify(options)}`;
    const [state, setState] = React.useState<{
        sig: string;
        model: EmbedModel | null;
        prev: EmbedModel | null;
        error: unknown;
    }>({
        sig: '',
        model: null,
        prev: null,
        error: null,
    });
    const run = React.useCallback(async () => {
        try {
            const m = await getWidget(component, options, { key: settings.key });
            setState((s) => ({ sig, model: m, prev: s.model, error: null }));
            return m;
        } catch (e) {
            setState((s) => ({ sig, model: null, prev: s.model, error: e }));
            return null;
        }
    }, [sig, getWidget]);
    React.useEffect(() => {
        if (settings.enabled === false) return;
        void run();
    }, [run, settings.enabled]);
    const current = state.sig === sig;
    return {
        model: current ? state.model : null,
        previousModel: current ? state.prev : state.model,
        pending: settings.enabled !== false && !current,
        error: current ? state.error : null,
        refetch: run,
    };
}
