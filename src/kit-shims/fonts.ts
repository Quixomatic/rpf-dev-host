/**
 * Kit alias of `#/runtime/fonts`. The dev host doesn't self-host the curated web fonts yet (a later phase), so the
 * list names the families with their categories and ensureFont() is a no-op: text renders in the category's system
 * fallback until then.
 */
export interface FontInfo {
    key: string;
    family: string;
    category: 'sans-serif' | 'serif' | 'monospace' | 'display';
}

/** The curated families by name (as the docs list them; loading comes later). */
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

/** Loads a family's faces (later phase: no-op). */
export function ensureFont(_family: string): Promise<void> {
    return Promise.resolve();
}
