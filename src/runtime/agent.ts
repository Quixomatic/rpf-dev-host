import { allProblemsStore, runProblemsStore } from '#src/shell/app.tsx';
import type { DevProblem } from '@quixomatic/rpf-core/dev/protocol.ts';

/**
 * Agent hooks of the dev host (.plans/rpf-dev-and-forge.md D7): what `rpf preview` and the rpf MCP dev tools read
 * from a rendered page, on `window.__RPF_AGENT__`:
 *
 *   idle()       { idle, pending, lastActivity }: no request to rpf or the instance in flight (AMB's long poll and
 *                the event stream don't count) and none for `quietMs`;
 *   problems()   the problems overlay (compile errors, missing components, staging notices, and server runs of
 *                this page that failed or got no answer, even inside a 200 initialize batch);
 *   console()    console errors, uncaught errors and unhandled rejections, oldest first (last 200);
 *   serverLog()  every server call (initialize batches and actions): when, what, how long, the outcome;
 *   amb()        record watch channels and the connection (__RPF_AMB__), or null before AMB started.
 *
 * Installed before the app renders, so nothing a page does on load is missed.
 */

type LogEntry = {
    at: number;
    kind: 'initialize' | 'execute' | 'embed';
    target: string;
    instances?: number;
    action?: string;
    status: number;
    ms: number;
    error?: string;
    /** Initialize: how many of the batch's instances failed or got no answer (the call itself can still be 200). */
    failed?: number;
};

/** Failed server runs by instance id (and kind): a later success of the same instance clears its entry. */
const runFailures = new Map<string, DevProblem>();

/**
 * Records the outcome of one instance's server run in the problems list: a failure sets its entry, a success
 * clears it. Entries name the page they happened on, since a portal-level placement keeps its entry across pages.
 * @param key the instance id and kind
 * @param problem the problem, or null on success
 */
function setRunProblem(key: string, problem: DevProblem | null): void {
    if (problem) runFailures.set(key, problem);
    else if (!runFailures.delete(key)) return;
    // Oldest dropped past 50 (a long session of failing pages).
    while (runFailures.size > 50) runFailures.delete(runFailures.keys().next().value as string);
    runProblemsStore.set(Array.from(runFailures.values()));
}

/**
 * The problems an initialize answer shows: every instance of the batch that failed, or that the answer leaves out.
 * @param body the request body (instances, meta)
 * @param answer the parsed answer ({ instances })
 * @returns how many failed
 */
function noteInitialize(body: any, answer: any): number {
    let failed = 0;
    const results = answer && answer.instances && typeof answer.instances === 'object' ? answer.instances : null;
    for (const i of Array.isArray(body && body.instances) ? body.instances : []) {
        const id = String(typeof i === 'string' ? i : i && i.id);
        const uid = String((body.meta && body.meta[id] && body.meta[id].uid) || '');
        const r = results ? results[id] : undefined;
        if (r && r.ok) {
            setRunProblem('init:' + id, null);
            continue;
        }
        failed++;
        const e = (r && r.error) || {};
        const why = !results
            ? 'no answer from rpf'
            : !r
              ? 'the answer has no result for this instance'
              : `${e.code ? e.code + ': ' : ''}${e.message || 'failed'}`;
        setRunProblem('init:' + id, {
            level: 'error',
            component: uid || undefined,
            file: 'server.js',
            message: `initialize failed on page "${String(body.page || '')}" (${id}): ${why}`,
        });
    }
    return failed;
}

/**
 * Records an action call's outcome (execute / embed) in the problems list. Read-only refusals are expected in the
 * agent browser and show as warnings.
 * @param target the instance id the call went to
 * @param body the request body
 * @param status the HTTP status
 * @param text the answer text (errors only)
 */
function noteExecute(target: string, body: any, status: number, text: string): void {
    const key = 'exec:' + target;
    if (status >= 200 && status < 400) return setRunProblem(key, null);
    let e: any = {};
    try {
        const j = JSON.parse(text);
        e = (j && j.result && j.result.error) || (j && j.error) || {};
    } catch {
        e = { message: text.slice(0, 200) };
    }
    const uid = String((body && body.meta && body.meta.uid) || '');
    setRunProblem(key, {
        level: e.code === 'rpf_read_only' ? 'warning' : 'error',
        component: uid || undefined,
        file: 'server.js',
        message: `${(body && body.action) || 'execute'} failed (${status}) on page "${String(
            (body && body.page) || ''
        )}" (${target}): ${e.code ? e.code + ': ' : ''}${e.message || 'failed'}`,
    });
}

const MAX = 200;
const consoleErrors: { at: number; text: string }[] = [];
const serverLog: LogEntry[] = [];
let pending = 0;
let lastActivity = Date.now();

/** Keeps a ring buffer at MAX entries. */
function push<T>(list: T[], v: T): void {
    list.push(v);
    if (list.length > MAX) list.splice(0, list.length - MAX);
}

/** A console argument as text (errors with their message, objects as JSON). */
function textOf(a: unknown): string {
    if (a instanceof Error) return `${a.name}: ${a.message}`;
    if (typeof a === 'string') return a;
    try {
        return JSON.stringify(a);
    } catch {
        return String(a);
    }
}

/** Requests that never "finish" by design: AMB's long poll and rpf's event stream. */
const background = (url: string) => /\/amb(\?|$)|\/__rpf\/events/.test(url);

/** Installs the hooks (once per page). */
export function installAgentHooks(): void {
    const w = window as any;
    if (w.__RPF_AGENT__) return;
    const origError = console.error.bind(console);
    console.error = (...args: unknown[]) => {
        push(consoleErrors, { at: Date.now(), text: args.map(textOf).join(' ').slice(0, 2000) });
        origError(...args);
    };
    window.addEventListener('error', (e) =>
        push(consoleErrors, { at: Date.now(), text: `uncaught: ${e.message || textOf(e.error)}`.slice(0, 2000) })
    );
    window.addEventListener('unhandledrejection', (e) =>
        push(consoleErrors, { at: Date.now(), text: `unhandled rejection: ${textOf(e.reason)}`.slice(0, 2000) })
    );

    const origFetch = window.fetch.bind(window);
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const counted = !background(url);
        const t0 = performance.now();
        if (counted) {
            pending++;
            lastActivity = Date.now();
        }
        const server = /\/__rpf\/server\/(initialize|execute\/(.+))$/.exec(url.split('?')[0]);
        let body: any = null;
        if (server && init && typeof init.body === 'string')
            try {
                body = JSON.parse(init.body);
            } catch {
                body = null;
            }
        try {
            const res = await origFetch(input as any, init);
            if (server) {
                // Read a copy so the caller still gets the body.
                const isInit = server[1] === 'initialize';
                const target = server[2] ? decodeURIComponent(server[2]) : String((body && body.page) || '');
                let error = '';
                let failed: number | undefined;
                if (!res.ok || isInit) {
                    const text = await res
                        .clone()
                        .text()
                        .catch(() => '');
                    if (!res.ok) error = text.slice(0, 300);
                    // A 200 initialize can still carry failed instances: each one becomes a problem.
                    if (isInit && body) {
                        let answer: any = null;
                        try {
                            answer = res.ok ? JSON.parse(text) : null;
                        } catch {
                            answer = null;
                        }
                        failed = noteInitialize(body, answer);
                        if (failed && !error) error = `${failed} instance(s) failed (see problems)`;
                    }
                }
                if (!isInit) noteExecute(target, body, res.status, error);
                push(serverLog, {
                    at: Date.now(),
                    kind: isInit ? 'initialize' : body && body.embed ? 'embed' : 'execute',
                    target,
                    instances: body && Array.isArray(body.instances) ? body.instances.length : undefined,
                    action: body && body.action ? String(body.action) : undefined,
                    status: res.status,
                    ms: Math.round(performance.now() - t0),
                    error: error || undefined,
                    failed: failed || undefined,
                });
            }
            return res;
        } catch (e) {
            if (server)
                push(serverLog, {
                    at: Date.now(),
                    kind: server[1] === 'initialize' ? 'initialize' : 'execute',
                    target: server[2] ? decodeURIComponent(server[2]) : '',
                    status: 0,
                    ms: Math.round(performance.now() - t0),
                    error: textOf(e).slice(0, 300),
                });
            throw e;
        } finally {
            if (counted) {
                pending--;
                lastActivity = Date.now();
            }
        }
    }) as typeof fetch;

    w.__RPF_AGENT__ = {
        version: 1,
        /** @param quietMs how long nothing may have been in flight (default 500 ms) */
        idle: (quietMs = 500) => ({
            idle: pending === 0 && Date.now() - lastActivity >= quietMs,
            pending,
            lastActivity,
        }),
        problems: () => allProblemsStore.get(),
        console: () => consoleErrors.slice(),
        serverLog: () => serverLog.slice(),
        amb: () => (w.__RPF_AMB__ ? { state: w.__RPF_AMB__.state(), channels: w.__RPF_AMB__.channels() } : null),
    };
}
