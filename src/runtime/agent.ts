import { problemsStore } from '../shell/app.tsx';

/**
 * Agent hooks of the dev host (.plans/rpf-dev-and-forge.md D7): what `rpf preview` and the rpf MCP dev tools read
 * from a rendered page, on `window.__RPF_AGENT__`:
 *
 *   idle()       { idle, pending, lastActivity }: no request to rpf or the instance in flight (AMB's long poll and
 *                the event stream don't count) and none for `quietMs`;
 *   problems()   the problems overlay (compile errors, missing components, staging notices);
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
};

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
                let error = '';
                if (!res.ok)
                    error = (
                        await res
                            .clone()
                            .text()
                            .catch(() => '')
                    ).slice(0, 300);
                push(serverLog, {
                    at: Date.now(),
                    kind: server[1] === 'initialize' ? 'initialize' : body && body.embed ? 'embed' : 'execute',
                    target: server[2] ? decodeURIComponent(server[2]) : String((body && body.page) || ''),
                    instances: body && Array.isArray(body.instances) ? body.instances.length : undefined,
                    action: body && body.action ? String(body.action) : undefined,
                    status: res.status,
                    ms: Math.round(performance.now() - t0),
                    error: error || undefined,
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
        problems: () => problemsStore.get(),
        console: () => consoleErrors.slice(),
        serverLog: () => serverLog.slice(),
        amb: () => (w.__RPF_AMB__ ? { state: w.__RPF_AMB__.state(), channels: w.__RPF_AMB__.channels() } : null),
    };
}
