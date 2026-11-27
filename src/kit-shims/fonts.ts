/**
 * Kit alias of `#/runtime/fonts`, and the theme font loader. James's decision (2026-11-27): the curated web fonts
 * come from the instance, the files the real host already self-hosts (its `portal-font-<family>` ES modules, each
 * exporting FAMILY and FACES with the woff2 bytes), fetched by rpf with the user's session, cached in
 * `.forge/dev/fonts/` per React Portal version and served at `/__rpf/fonts/<key>.js`. Nothing is bundled and
 * nothing new is stored on the instance. Faces register at document level with FontFace, as
 * internals/host-architecture.md describes, so the shadow root and the overlay layer both see them.
 */
export interface FontInfo {
    key: string;
    family: string;
    category: 'sans-serif' | 'serif' | 'monospace' | 'display';
}

/** The curated families (the docs' list in concepts/themes.md "Fonts"). */
export const FONTS: FontInfo[] = [
    ['Inter', 'sans-serif'],
    ['Geist', 'sans-serif'],
    ['DM Sans', 'sans-serif'],
    ['Figtree', 'sans-serif'],
    ['IBM Plex Sans', 'sans-serif'],
    ['Lato', 'sans-serif'],
    ['Lexend', 'sans-serif'],
    ['Manrope', 'sans-serif'],
    ['Montserrat', 'sans-serif'],
    ['Nunito', 'sans-serif'],
    ['Open Sans', 'sans-serif'],
    ['Outfit', 'sans-serif'],
    ['Plus Jakarta Sans', 'sans-serif'],
    ['Poppins', 'sans-serif'],
    ['Public Sans', 'sans-serif'],
    ['Roboto', 'sans-serif'],
    ['Source Sans 3', 'sans-serif'],
    ['Work Sans', 'sans-serif'],
    ['Space Grotesk', 'display'],
    ['Oxanium', 'display'],
    ['EB Garamond', 'serif'],
    ['Fraunces', 'serif'],
    ['Libre Baskerville', 'serif'],
    ['Lora', 'serif'],
    ['Merriweather', 'serif'],
    ['Playfair Display', 'serif'],
    ['Source Serif 4', 'serif'],
    ['Fira Code', 'monospace'],
    ['Geist Mono', 'monospace'],
    ['IBM Plex Mono', 'monospace'],
    ['JetBrains Mono', 'monospace'],
    ['Roboto Mono', 'monospace'],
    ['Source Code Pro', 'monospace'],
    ['Space Mono', 'monospace'],
].map(([family, category]) => ({
    key: family.toLowerCase().replace(/\s+/g, '-'),
    family,
    category: category as FontInfo['category'],
}));

/** A curated family by name (case-insensitive), or null. */
export function fontForName(name: string): FontInfo | null {
    const n = String(name || '').toLowerCase();
    return FONTS.find((f) => f.family.toLowerCase() === n) || null;
}

const loading = new Map<string, Promise<void>>();

/** base64 → bytes (the faces' woff2 data). */
function bytesOf(b64: string): Uint8Array {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}

/**
 * Loads a curated family's faces once per page (later calls share the promise). Unknown families resolve at once
 * (they fall back to the category's system font).
 */
export function ensureFont(family: string): Promise<void> {
    const f = fontForName(family);
    if (!f) return Promise.resolve();
    let p = loading.get(f.key);
    if (p) return p;
    p = import(/* @vite-ignore */ `/__rpf/fonts/${f.key}.js`)
        .then(async (mod: any) => {
            const faces: any[] = Array.isArray(mod.FACES) ? mod.FACES : [];
            for (const face of faces) {
                const ff = new FontFace(mod.FAMILY || f.family, bytesOf(face.data), {
                    weight: face.weight,
                    style: face.style,
                    unicodeRange: face.unicodeRange,
                });
                document.fonts.add(await ff.load());
            }
        })
        .catch((e) => {
            loading.delete(f.key);
            console.warn(`[rpf dev] font ${f.family}:`, e && e.message);
        });
    loading.set(f.key, p);
    return p;
}

/** The first family of a CSS font stack (`"Inter", ui-sans-serif` → Inter). */
function firstFamily(stack: string): string {
    const first = String(stack || '').split(',')[0] || '';
    return first.trim().replace(/^["']|["']$/g, '');
}

/** Loads the curated families a theme's font tokens name (font-sans, font-serif, font-mono; light and dark). */
export function ensureThemeFonts(tokens: Record<string, string> | null | undefined): void {
    for (const k of ['font-sans', 'font-serif', 'font-mono']) {
        const fam = tokens ? firstFamily(tokens[k]) : '';
        if (fam) void ensureFont(fam);
    }
}
