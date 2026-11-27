import * as React from 'react';
import { createStore, useStore } from './store.ts';
import { host } from './host.ts';

/**
 * Theme mode, sidebar and overlay container: page-wide UI state the kit reads too (the kit's `#/runtime/*`
 * imports are aliased to these at build time). Behavior from runtime-api/theme.md and layout-and-navigation.md.
 */

/* ---------------- Theme mode ---------------- */

type Mode = 'light' | 'dark' | 'system';
const THEME_KEY = () => 'rp-theme';

function readMode(): Mode {
    try {
        const v = localStorage.getItem(THEME_KEY());
        return v === 'light' || v === 'dark' || v === 'system' ? v : 'system';
    } catch {
        return 'system';
    }
}

const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
export const themeStore = createStore<{ theme: Mode; system: 'light' | 'dark' }>({
    theme: 'system',
    system: media && media.matches ? 'dark' : 'light',
});
if (media)
    media.addEventListener('change', (e) => themeStore.set((s) => ({ ...s, system: e.matches ? 'dark' : 'light' })));

/** Applies the resolved mode to the host element (`:host(.dark)` in the sheets). */
function applyTheme(): void {
    const s = themeStore.get();
    const dark = (s.theme === 'system' ? s.system : s.theme) === 'dark';
    if (host.element) {
        host.element.classList.toggle('dark', dark);
        host.element.style.colorScheme = dark ? 'dark' : 'light';
    }
}
themeStore.subscribe(applyTheme);
// One choice per origin, synced across tabs (runtime-api/theme.md: localStorage['rp-theme']).
if (typeof window !== 'undefined')
    window.addEventListener('storage', (e) => {
        if (e.key === THEME_KEY()) themeStore.set((s) => ({ ...s, theme: readMode() }));
    });

/** Reads the stored mode once the portal slug is known. */
export function initTheme(): void {
    themeStore.set((s) => ({ ...s, theme: readMode() }));
    applyTheme();
}

/** Light / dark mode (the next-themes API). */
export function useTheme() {
    const s = useStore(themeStore, (x) => x);
    const setTheme = React.useCallback((t: Mode | ((c: Mode) => Mode)) => {
        const cur = themeStore.get().theme;
        const next = typeof t === 'function' ? t(cur) : t;
        if (next !== 'light' && next !== 'dark' && next !== 'system') return;
        try {
            localStorage.setItem(THEME_KEY(), next);
        } catch {
            // Private mode: the choice lasts for the page.
        }
        themeStore.set((x) => ({ ...x, theme: next }));
    }, []);
    return {
        theme: s.theme,
        setTheme,
        resolvedTheme: (s.theme === 'system' ? s.system : s.theme) as 'light' | 'dark',
        systemTheme: s.system,
        themes: ['light', 'dark', 'system'],
    };
}

/* ---------------- Sidebar ---------------- */

const SIDEBAR_KEY = () => `rp-sidebar:${host.boot ? host.boot.portal.slug : ''}`;
export const sidebarStore = createStore({ open: true, openMobile: false, isMobile: false, registered: 0 });

/** Reads the stored open state and starts tracking the portal frame's width (mobile < 768px). */
export function initSidebar(): void {
    let open = true;
    try {
        open = localStorage.getItem(SIDEBAR_KEY()) !== 'false';
    } catch {
        open = true;
    }
    sidebarStore.set((s) => ({ ...s, open }));
    if (host.element && typeof ResizeObserver === 'function') {
        new ResizeObserver((entries) => {
            const w = entries[0].contentRect.width;
            const isMobile = w > 0 && w < 768;
            if (isMobile !== sidebarStore.get().isMobile) sidebarStore.set((s) => ({ ...s, isMobile }));
        }).observe(host.element);
    }
    // Ctrl/⌘+B toggles while a collapsible sidebar is mounted.
    window.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b' && sidebarStore.get().registered > 0) {
            e.preventDefault();
            toggleSidebar();
        }
    });
}

function setOpen(open: boolean): void {
    try {
        localStorage.setItem(SIDEBAR_KEY(), String(open));
    } catch {
        // Not persisted in private mode.
    }
    sidebarStore.set((s) => ({ ...s, open }));
}
function setOpenMobile(openMobile: boolean): void {
    sidebarStore.set((s) => ({ ...s, openMobile }));
}
function toggleSidebar(): void {
    const s = sidebarStore.get();
    if (s.isMobile) setOpenMobile(!s.openMobile);
    else setOpen(!s.open);
}

/** The portal shell's sidebar state. */
export function useSidebar() {
    const s = useStore(sidebarStore, (x) => x);
    return {
        state: (s.open ? 'expanded' : 'collapsed') as 'expanded' | 'collapsed',
        open: s.open,
        setOpen,
        toggleSidebar,
        isMobile: s.isMobile,
        openMobile: s.openMobile,
        setOpenMobile,
        available: s.registered > 0,
    };
}

/** The kit's Sidebar registers itself while mounted (collapsible ones only). */
export function useRegisterSidebar(collapsible: boolean): void {
    React.useEffect(() => {
        if (!collapsible) return;
        sidebarStore.set((s) => ({ ...s, registered: s.registered + 1 }));
        return () => sidebarStore.set((s) => ({ ...s, registered: s.registered - 1 }));
    }, [collapsible]);
}

/* ---------------- Overlay container ---------------- */

/** The element overlays render into (inside the portal's shadow root). */
export function usePortalContainer(): Element {
    return (host.overlay || document.body) as Element;
}
