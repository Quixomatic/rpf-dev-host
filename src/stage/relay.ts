import {
    ANNOTATE_MESSAGE,
    acceptAnnotateMessage,
    acceptAnnotateStart,
    type AnnotateMessage,
} from '@quixomatic/rpf-core/annotations/channel.ts';

/**
 * The component stage's relay for preview annotations (.plans/forge-portal-builder.md §7.6, B8). In a component
 * workspace Forge's Preview shows the stage page, which shows the dev host page in its own iframe, so Forge's
 * "Point at it" messages reach the stage, not the page that runs the picker. The stage passes them through:
 * - from Forge (its parent): a `start` at a loopback origin opens a session with Forge's nonce and goes to the
 *   component frame; a `cancel` of that session follows it;
 * - from the component frame (same origin): the session's `state`, `submit` and `cancel` go up to Forge's origin.
 *
 * Every message is checked with the session's nonce, window and origin both ways (rpf-core annotations/channel.ts),
 * and only the known fields are passed on. The picker runs inside the component frame, so only the component's
 * rendered area can be picked, never the stage chrome.
 */

/** The window the relay talks to on each side (a Window in the page; plain objects in tests). */
export interface RelayWindow {
    postMessage(message: unknown, targetOrigin: string): void;
}

/** What the relay needs from the page. */
export interface RelayHost {
    /** This page's parent (Forge), or null when the stage is not framed. */
    parent: RelayWindow | null;
    /** The component frame's window now (null while there is none). */
    frame: () => RelayWindow | null;
    /** This page's origin (the component frame's too). */
    origin: string;
    /** Called when the session starts or ends (the stage dims its chrome while pointing). */
    onActive?: (active: boolean) => void;
    /** Moves focus into the component frame (Esc and typing reach the picker). */
    focusFrame?: () => void;
}

/** The relay: feed it every message the stage page receives, and tell it when the component frame reloads. */
export interface AnnotateRelay {
    /**
     * Handles one message event of the stage page.
     * @param e the event (origin, source, data)
     * @returns whether it was an annotation message the relay took
     */
    onMessage(e: { origin: string; source: unknown; data: unknown }): boolean;
    /** The component frame loaded a new page: a running session is over (the new page starts without it). */
    frameLoaded(): void;
    /** Whether a session runs. */
    active(): boolean;
}

/**
 * The fields passed on for one message (nothing else of the sender's object travels).
 * @param m the checked message
 */
function passOn(m: AnnotateMessage): Record<string, unknown> {
    const out: Record<string, unknown> = { type: ANNOTATE_MESSAGE, op: m.op, nonce: m.nonce };
    if (m.op === 'start') out.send = !!m.send;
    if (m.op === 'state') out.active = !!m.active;
    if (m.op === 'submit') {
        out.submission = m.submission;
        out.annotation = m.annotation;
    }
    return out;
}

/**
 * Makes the stage's relay.
 * @param host the page's windows and hooks
 */
export function createAnnotateRelay(host: RelayHost): AnnotateRelay {
    let nonce = '';
    let forgeOrigin = '';

    /** Ends the session (its nonce is no longer accepted either way). */
    const end = () => {
        if (!nonce) return;
        nonce = '';
        forgeOrigin = '';
        host.onActive?.(false);
    };

    return {
        onMessage(e) {
            const frame = host.frame();
            if (host.parent && e.source === host.parent) {
                const start = acceptAnnotateStart(e, host.parent, host.origin);
                if (start) {
                    if (!frame) return true;
                    // A session already running ends in the frame first (under its own nonce).
                    if (nonce)
                        frame.postMessage(
                            { type: ANNOTATE_MESSAGE, op: 'cancel', nonce } satisfies Partial<AnnotateMessage>,
                            host.origin
                        );
                    nonce = start.nonce;
                    forgeOrigin = e.origin;
                    host.onActive?.(true);
                    frame.postMessage(passOn(start), host.origin);
                    host.focusFrame?.();
                    return true;
                }
                const m = acceptAnnotateMessage(e, { origin: forgeOrigin, source: host.parent, nonce: nonce || null });
                if (!m) return false;
                if (m.op === 'cancel') {
                    frame?.postMessage(passOn(m), host.origin);
                    end();
                }
                return true;
            }
            if (frame && e.source === frame) {
                const m = acceptAnnotateMessage(e, { origin: host.origin, source: frame, nonce: nonce || null });
                if (!m || !host.parent) return false;
                host.parent.postMessage(passOn(m), forgeOrigin);
                // A submit, a cancel or the mode going off ends the session (the page tears down after each).
                if (m.op === 'submit' || m.op === 'cancel' || (m.op === 'state' && !m.active)) end();
                return true;
            }
            return false;
        },
        frameLoaded() {
            if (!nonce) return;
            host.parent?.postMessage({ type: ANNOTATE_MESSAGE, op: 'cancel', nonce }, forgeOrigin);
            end();
        },
        active: () => !!nonce,
    };
}
