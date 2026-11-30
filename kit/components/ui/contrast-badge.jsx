// components:contrast-badge: the WCAG contrast of a foreground on a background, as a small badge.
//
//   <ContrastBadge fg="oklch(0.98 0 0)" bg="var(--primary)" />            "AA 5.1"
//   <ContrastBadge fg={muted} bg={card} kind="ui" onFix={applyFix} />      UI parts need 3:1; Fix button when failing
//
// Text pairs need 4.5:1 (AA) and 7:1 (AAA); UI parts (input boundaries, focus rings, chart marks) need 3:1
// (WCAG 1.4.11). Translucent colors are composited first (utilities:color). The tooltip explains the result.
// `fg` / `bg` take any CSS color the color utilities read; a var(--token) is resolved against the badge's
// own element, so a badge inside a themed preview measures that theme.
import * as React from 'react';
import { CheckIcon, TriangleAlertIcon, WandSparklesIcon } from 'lucide-react';
import { cn } from 'cn';
import { Badge } from '#/components/ui/badge';
import { Tooltip, TooltipTrigger, TooltipContent } from '#/components/ui/tooltip';
import { contrast, contrastLevel, fixContrast, CONTRAST_TARGETS } from '#/runtime/color';
import { useTheme } from '#/runtime/theme-mode';

/** Resolve var(--x) against an element (the badge's), so tokens measure the theme it renders in. */
function resolveVar(value, el) {
    const text = String(value || '').trim();
    const m = /^var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)$/.exec(text);
    if (!m) return text;
    if (!el) return '';
    const v = getComputedStyle(el).getPropertyValue(m[1]).trim();
    return v || (m[2] || '').trim();
}

/**
 * { ratio, level ('AAA' | 'AA' | 'fail' | 'unknown'), pass, target, fix() } for a pair; `ref` resolves
 * var(--token) values against that element after mount.
 */
function useContrast(fg, bg, kind = 'text', ref) {
    const [resolved, setResolved] = React.useState(() => ({ fg: resolveVar(fg, null), bg: resolveVar(bg, null) }));
    const resolve = React.useCallback(() => {
        const el = ref && ref.current;
        const next = { fg: resolveVar(fg, el), bg: resolveVar(bg, el) };
        setResolved((prev) => (prev.fg === next.fg && prev.bg === next.bg ? prev : next));
    }, [fg, bg, ref]);
    React.useLayoutEffect(resolve);
    // Light / dark switches change what var(--token) resolves to; the host toggles its .dark class in its
    // own effect, so read again on the next frame.
    const { resolvedTheme } = useTheme();
    React.useEffect(() => {
        const id = requestAnimationFrame(resolve);
        return () => cancelAnimationFrame(id);
    }, [resolvedTheme, resolve]);
    const ratio = contrast(resolved.fg, resolved.bg);
    const result = contrastLevel(ratio, null, kind);
    const target = (CONTRAST_TARGETS[kind] || CONTRAST_TARGETS.text).AA;
    return {
        ...result,
        foreground: resolved.fg,
        background: resolved.bg,
        fix: () => fixContrast(resolved.fg, resolved.bg, target),
    };
}

const LEVEL_TEXT = {
    AAA: 'Passes AAA',
    AA: 'Passes AA',
    fail: 'Below AA',
    unknown: "Can't measure",
};

/**
 * ContrastBadge props: fg, bg (CSS colors or var(--token)), kind ('text' | 'ui'), showRatio (true),
 * size ('sm' | 'default'), onFix(fixedForeground) (shows a Fix button when the pair fails), label (tooltip
 * subject, e.g. "primary-foreground on primary"), className.
 */
function ContrastBadge({
    fg,
    bg,
    kind = 'text',
    showRatio = true,
    size = 'default',
    onFix,
    label,
    className,
    ...props
}) {
    const ref = React.useRef(null);
    const c = useContrast(fg, bg, kind, ref);
    const ratioText = c.ratio === null ? '–' : c.ratio >= 10 ? c.ratio.toFixed(0) : c.ratio.toFixed(1);
    const tone =
        c.level === 'fail'
            ? 'bg-destructive/10 text-destructive dark:bg-destructive/20'
            : c.level === 'unknown'
              ? 'bg-muted text-muted-foreground'
              : 'bg-success/10 text-success-foreground dark:bg-success/15 dark:text-success';
    const Icon = c.level === 'fail' ? TriangleAlertIcon : CheckIcon;
    const target = (CONTRAST_TARGETS[kind] || CONTRAST_TARGETS.text).AA;
    return (
        <span ref={ref} data-slot="contrast-badge" data-level={c.level} className="inline-flex items-center gap-1">
            <Tooltip>
                <TooltipTrigger
                    render={
                        <Badge
                            variant="outline"
                            className={cn(
                                'border-transparent font-mono tabular-nums',
                                size === 'sm' && 'h-4 px-1.5 text-[10px]',
                                tone,
                                className
                            )}
                            {...props}
                        />
                    }
                >
                    <Icon aria-hidden="true" />
                    <span>{c.level === 'unknown' ? '?' : c.level === 'fail' ? 'Fail' : c.level}</span>
                    {showRatio ? <span className="opacity-80">{ratioText}</span> : null}
                </TooltipTrigger>
                <TooltipContent>
                    {label ? `${label}: ` : ''}
                    {c.ratio === null ? LEVEL_TEXT.unknown : `${c.ratio.toFixed(2)}:1. ${LEVEL_TEXT[c.level]}`}
                    {c.ratio !== null ? ` (needs ${target}:1 for ${kind === 'ui' ? 'UI parts' : 'text'})` : ''}
                </TooltipContent>
            </Tooltip>
            {onFix && c.level === 'fail' ? (
                <button
                    type="button"
                    onClick={() => onFix(c.fix())}
                    className="inline-flex h-5 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-primary hover:bg-muted"
                    aria-label={label ? `Fix contrast of ${label}` : 'Fix contrast'}
                >
                    <WandSparklesIcon className="size-3" aria-hidden="true" />
                    Fix
                </button>
            ) : null}
        </span>
    );
}

export { ContrastBadge, useContrast };
