// components:logo: React Portal's own logo as inline SVG (no image request, themeable).
// - Logomark: the blue / navy "P" portal mark.
// - Wordmark: the outlined "React Portal" lettering.
// - Lockup: the mark and the wordmark side by side.
// Colors default to the brand (primary #2563eb outer, secondary #102a43 inner, wordmark #102a43). Override them with
// `colors={{ primary, secondary, wordmark }}` or the single props of the same names. Values are any CSS
// color: '#fff', 'currentColor', 'var(--foreground)', or a bare theme token like '--primary' (→ var(--primary)).
// `variant`: 'color' (default), 'on-dark' (blue outer, white inner and wordmark: LOGO_COLORS_ON_DARK), 'mono'
// (everything currentColor).
// Size with `className` (height: `h-6`, width follows) or `height`. Accessible name: `title`
// (default "React Portal"); `decorative` hides it from assistive tech (when text next to it names it).
// The geometry is generated from brand/source by `npm run brand` (logo-geometry.js).
import * as React from 'react';
import { cn } from 'cn';
import {
    LOCKUP_MARK_TRANSFORM,
    LOCKUP_VIEWBOX,
    LOGO_COLORS,
    LOGO_COLORS_ON_DARK,
    MARK_PRIMARY_PATH,
    MARK_SECONDARY_PATH,
    MARK_VIEWBOX,
    WORDMARK_PATH,
    WORDMARK_VIEWBOX,
} from './logo-geometry';

/** '--primary' → 'var(--primary)'; anything else is used as written. */
function cssColor(value) {
    if (typeof value !== 'string' || !value) return undefined;
    return /^--[\w-]+$/.test(value) ? 'var(' + value + ')' : value;
}

/** The three fills for a variant, with `colors` and the single props layered on top. */
function resolveLogoColors({ variant, colors, primary, secondary, wordmark }) {
    const base =
        variant === 'mono'
            ? { primary: 'currentColor', secondary: 'currentColor', wordmark: 'currentColor' }
            : variant === 'on-dark'
              ? LOGO_COLORS_ON_DARK
              : LOGO_COLORS;
    const c = colors || {};
    return {
        primary: cssColor(primary) || cssColor(c.primary) || base.primary,
        secondary: cssColor(secondary) || cssColor(c.secondary) || base.secondary,
        wordmark: cssColor(wordmark) || cssColor(c.wordmark) || base.wordmark,
    };
}

function LogoSvg({
    viewBox,
    title = 'React Portal',
    decorative = false,
    height,
    className,
    style,
    children,
    ...props
}) {
    const titleId = React.useId();
    const a11y = decorative ? { 'aria-hidden': true, focusable: 'false' } : { role: 'img', 'aria-labelledby': titleId };
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox={viewBox}
            className={cn('inline-block h-6 w-auto shrink-0', className)}
            style={height != null ? { height, ...style } : style}
            {...a11y}
            {...props}
        >
            {decorative ? null : <title id={titleId}>{title}</title>}
            {children}
        </svg>
    );
}

// Fills go in `style` (not the fill attribute): presentation attributes don't resolve var(--token).
function MarkPaths({ fills }) {
    return (
        <>
            <path style={{ fill: fills.primary }} d={MARK_PRIMARY_PATH} />
            <path style={{ fill: fills.secondary }} d={MARK_SECONDARY_PATH} />
        </>
    );
}

function Logomark({ variant = 'color', colors, primary, secondary, ...props }) {
    const fills = resolveLogoColors({ variant, colors, primary, secondary });
    return (
        <LogoSvg data-slot="logomark" viewBox={MARK_VIEWBOX} {...props}>
            <MarkPaths fills={fills} />
        </LogoSvg>
    );
}

function Wordmark({ variant = 'color', colors, wordmark, ...props }) {
    const fills = resolveLogoColors({ variant, colors, wordmark });
    return (
        <LogoSvg data-slot="wordmark" viewBox={WORDMARK_VIEWBOX} {...props}>
            <path style={{ fill: fills.wordmark }} fillRule="evenodd" d={WORDMARK_PATH} />
        </LogoSvg>
    );
}

function Lockup({ variant = 'color', colors, primary, secondary, wordmark, ...props }) {
    const fills = resolveLogoColors({ variant, colors, primary, secondary, wordmark });
    return (
        <LogoSvg data-slot="lockup" viewBox={LOCKUP_VIEWBOX} {...props}>
            <g transform={LOCKUP_MARK_TRANSFORM}>
                <MarkPaths fills={fills} />
            </g>
            <path style={{ fill: fills.wordmark }} fillRule="evenodd" d={WORDMARK_PATH} />
        </LogoSvg>
    );
}

export { Logomark, Wordmark, Lockup, LOGO_COLORS, LOGO_COLORS_ON_DARK, resolveLogoColors };
