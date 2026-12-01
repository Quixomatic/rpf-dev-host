import * as React from 'react';
import { boot } from './host.ts';
import { qToObject, rawStore, SITE_PREFIX } from './location.ts';
import { useStore } from './store.ts';

/**
 * In-shell mode (runtime API 0.4.0), following React Portal's docs (concepts/in-shell.md) and host behavior. A
 * portal renders full screen (`/x/312987/portal`) or inside the ServiceNow shell (`/x/312987/rp`). `rpf dev` always
 * renders full screen: the values below are the real host's full-screen ones, so portals display exactly as in
 * portal mode, while `settings` still reports the portal's normalized in-shell settings (the same in both chromes).
 */

/** Where the host renders: full screen or inside the ServiceNow shell. */
export type HostChrome = 'portal' | 'shell';
/** Where a portal may open. */
export type InShellMode = 'portal' | 'shell' | 'both';

/** A portal's normalized in-shell settings (every key present). */
export interface InShellSettings {
    mode: InShellMode;
    hideRegions: string[];
    stepAside: string[];
    layoutOptions: Record<string, string | number | boolean>;
    theme: 'portal' | 'servicenow';
}

/** usePortal().host. */
export interface PortalHostInfo {
    inShell: boolean;
    chrome: HostChrome;
    experience: string;
    siteBase: string;
    hiddenRegions: ReadonlySet<string>;
    stepAside: ReadonlySet<string>;
    settings: InShellSettings;
}

const PORTAL_EXPERIENCE = 'x/312987/portal';
const SHELL_EXPERIENCE = 'x/312987/rp';
/** The stepAside entry that hides the experience switch link (both directions). */
const FULL_SCREEN_LINK = 'fullScreenLink';

const MODES: InShellMode[] = ['portal', 'shell', 'both'];
const STEP_ASIDE_TOOLS = ['theme', 'notifications', 'cart', 'search', 'user', FULL_SCREEN_LINK];
const THEMES = ['portal', 'servicenow'];
const REGION_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
const MAX_ITEMS = 40;

/** A plain object (not null, not an array). */
function isObject(v: unknown): v is Record<string, unknown> {
    return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** A mode value, or null when it isn't one. */
function normalizeMode(value: unknown): InShellMode | null {
    const v = String(value === undefined || value === null ? '' : value)
        .trim()
        .toLowerCase();
    return (MODES as string[]).includes(v) ? (v as InShellMode) : null;
}

/**
 * A portal's `settings.inShell`, normalized the way React Portal's bootstrap does: defaults for missing keys,
 * invalid entries dropped (the instance refuses them on save; a hand-edited workspace may still carry them).
 * @param value the raw settings.inShell value
 * @returns the normalized settings
 */
export function normalizeInShell(value: unknown): InShellSettings {
    const settings: InShellSettings = {
        mode: 'portal',
        hideRegions: [],
        stepAside: [],
        layoutOptions: {},
        theme: 'portal',
    };
    if (!isObject(value)) return settings;
    const mode = normalizeMode(value.mode);
    if (mode) settings.mode = mode;
    if (Array.isArray(value.hideRegions)) {
        for (let i = 0; i < value.hideRegions.length && settings.hideRegions.length < MAX_ITEMS; i++) {
            const name = String(value.hideRegions[i] === null ? '' : value.hideRegions[i]).trim();
            if (REGION_NAME.test(name) && !settings.hideRegions.includes(name)) settings.hideRegions.push(name);
        }
    }
    if (Array.isArray(value.stepAside)) {
        for (const entry of value.stepAside) {
            const tool = String(entry === null ? '' : entry).trim();
            if (STEP_ASIDE_TOOLS.includes(tool) && !settings.stepAside.includes(tool)) settings.stepAside.push(tool);
        }
    }
    if (isObject(value.layoutOptions)) {
        for (const key of Object.keys(value.layoutOptions).slice(0, MAX_ITEMS)) {
            const v = value.layoutOptions[key];
            if (typeof v === 'string' ? v !== '' : typeof v === 'number' || typeof v === 'boolean')
                settings.layoutOptions[key] = v as string | number | boolean;
        }
    }
    if (typeof value.theme === 'string' && THEMES.includes(value.theme))
        settings.theme = value.theme as InShellSettings['theme'];
    return settings;
}

/**
 * Does a portal's mode open it with this chrome? 'both' opens everywhere.
 * @param mode the portal's mode
 * @param chrome the chrome asked about
 */
export function modeAllows(mode: unknown, chrome: HostChrome): boolean {
    const m = normalizeMode(mode) || 'portal';
    if (m === 'both') return true;
    return chrome === 'shell' ? m === 'shell' : m === 'portal';
}

/* ---------------- usePortal().host ---------------- */

/** Full screen hides nothing and steps nothing aside. */
const NO_NAMES: ReadonlySet<string> = Object.freeze(new Set<string>());
let cached: { key: string; info: PortalHostInfo } | null = null;

/**
 * usePortal().host for the booted portal: always full screen. Rebuilt only when the portal's in-shell settings
 * change (a structure refresh after a settings edit), so the object stays stable across renders like the real host's.
 * @returns the host info
 */
export function hostInfo(): PortalHostInfo {
    const raw = (boot().portal.settings || {}) as Record<string, unknown>;
    const key = JSON.stringify(raw.inShell === undefined ? null : raw.inShell);
    if (cached && cached.key === key) return cached.info;
    const info: PortalHostInfo = Object.freeze({
        inShell: false,
        chrome: 'portal' as const,
        experience: PORTAL_EXPERIENCE,
        // The site route base links are built on (the real host reads it from the URL; the dev server serves this one).
        siteBase: SITE_PREFIX.replace(/\/+$/, ''),
        hiddenRegions: NO_NAMES,
        stepAside: NO_NAMES,
        settings: Object.freeze(normalizeInShell(raw.inShell)),
    });
    cached = { key, info };
    return info;
}

/* ---------------- Hooks ---------------- */

/**
 * Is this host rendering inside the ServiceNow shell? `rpf dev` renders full screen, so never.
 * @returns false
 */
export function useInShell(): boolean {
    return false;
}

/** URL pair names in the order the real host writes them, with the field each takes. */
const SWITCH_PAIRS: [string, string][] = [
    ['page-id', 'page'],
    ['id', 'recordId'],
    ['table', 'table'],
    ['sys-id', 'sysId'],
    ['view', 'view'],
    ['query', 'query'],
    ['q', 'q'],
    ['panel', 'panel'],
    ['panel-args', 'panelArgs'],
    ['tab', 'tab'],
    ['tabs', 'tabs'],
    ['tab-args', 'tabArgs'],
];

/**
 * A query string with its keys (then values) sorted, optionally without the record keys, as the real host
 * canonicalizes `q` for its site links (the record keys travel as their own params).
 * @param q the query string
 * @param dropRecordKeys leave out table / sys_id / view / query
 */
function canonicalQ(q: string, dropRecordKeys: boolean): string {
    const params = new URLSearchParams(q || '');
    if (dropRecordKeys) ['table', 'sys_id', 'view', 'query'].forEach((k) => params.delete(k));
    const pairs: [string, string][] = [];
    params.forEach((value, k) => pairs.push([k, value]));
    pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
    const out = new URLSearchParams();
    pairs.forEach(([k, v]) => out.append(k, v));
    return out.toString();
}

/**
 * The page on screen (same portal, page and params) on the ServiceNow shell's site base, built like the real host's
 * site links: record params explicit (hoisted out of `q`), sys-id left out when it equals the record id, `q`
 * canonical, panel and tab args only with their panel / tab.
 * @returns the href, e.g. '/x/312987/rp/site/sp/params/page-id/orders'
 */
function shellHref(): string {
    const raw = rawStore.get();
    const qObj = qToObject(raw.q);
    const fromQ = (explicit: string, k: string): string => {
        if (explicit) return explicit;
        const v = qObj[k];
        return Array.isArray(v) ? v[0] || '' : v || '';
    };
    const recordId = raw.recordId;
    const sysId = fromQ(raw.sysId, 'sys_id') || recordId;
    const f: Record<string, string> = {
        page: raw.pageId === boot().portal.homeRoute ? '' : raw.pageId,
        recordId,
        table: fromQ(raw.table, 'table'),
        sysId: sysId && sysId !== recordId ? sysId : recordId ? '' : sysId,
        view: fromQ(raw.view, 'view'),
        query: fromQ(raw.query, 'query'),
        q: canonicalQ(raw.q, true),
        panel: raw.panel,
        panelArgs: raw.panel ? canonicalQ(raw.panelArgs, false) : '',
        tab: raw.tab,
        tabs: raw.tabs,
        tabArgs: raw.tab ? canonicalQ(raw.tabArgs, false) : '',
    };
    const pairs: string[] = [];
    for (const [name, k] of SWITCH_PAIRS) if (f[k]) pairs.push(name, encodeURIComponent(f[k]));
    const root = '/' + SHELL_EXPERIENCE + '/site/' + encodeURIComponent(raw.portalSlug);
    return pairs.length ? root + '/params/' + pairs.join('/') : root;
}

/**
 * The header link to the page on screen in the other experience. Full screen that is 'Open in ServiceNow', only when
 * the portal's mode is 'both' (or 'shell') and it doesn't step aside 'fullScreenLink'; otherwise null. The href is
 * the instance path, as the real host builds it (the dev server itself serves only the full-screen path).
 * @returns the link, or null
 */
export function useExperienceSwitch(): {
    href: string;
    label: string;
    icon: string;
    target: '_blank';
    chrome: HostChrome;
} | null {
    // Tracks the URL: the link follows the page and params on screen.
    const raw = useStore(rawStore, (r) => r);
    const host = hostInfo();
    return React.useMemo(() => {
        if (!raw.portalSlug) return null;
        if (!modeAllows(host.settings.mode, 'shell')) return null;
        if (host.settings.stepAside.includes(FULL_SCREEN_LINK)) return null;
        return {
            href: shellHref(),
            label: 'Open in ServiceNow',
            icon: 'external-link',
            target: '_blank' as const,
            chrome: 'shell' as const,
        };
    }, [raw, host]);
}
