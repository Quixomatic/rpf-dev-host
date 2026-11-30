// components:slider: shadcn's Slider (base-nova) on Base UI Slider, added with `shadcn add slider` and
// servicenow-shadcn-fix. value / defaultValue are arrays (one thumb per value); onValueChange(values).
// SliderWithInput (ours): one number, a slider plus a typed value with a unit, for theme-style controls.
import * as React from 'react';
import { Slider as SliderPrimitive } from '@base-ui/react/slider';
import { cn } from 'cn';

function Slider({ className, defaultValue, value, min = 0, max = 100, ...props }) {
    const _values = Array.isArray(value) ? value : Array.isArray(defaultValue) ? defaultValue : [min, max];

    return (
        <SliderPrimitive.Root
            className={cn('data-horizontal:w-full data-vertical:h-full', className)}
            data-slot="slider"
            defaultValue={defaultValue}
            value={value}
            min={min}
            max={max}
            thumbAlignment="edge"
            {...props}
        >
            <SliderPrimitive.Control className="relative flex w-full touch-none items-center select-none data-disabled:opacity-50 data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col">
                <SliderPrimitive.Track
                    data-slot="slider-track"
                    className="relative grow overflow-hidden rounded-full bg-muted select-none data-horizontal:h-1 data-horizontal:w-full data-vertical:h-full data-vertical:w-1"
                >
                    <SliderPrimitive.Indicator
                        data-slot="slider-range"
                        className="bg-primary select-none data-horizontal:h-full data-vertical:w-full"
                    />
                </SliderPrimitive.Track>
                {Array.from({ length: _values.length }, (_, index) => (
                    <SliderPrimitive.Thumb
                        data-slot="slider-thumb"
                        key={index}
                        className="relative block size-3 shrink-0 rounded-full border border-ring bg-white ring-ring/50 transition-[color,box-shadow] select-none after:absolute after:-inset-2 hover:ring-3 focus-visible:ring-3 focus-visible:outline-hidden active:ring-3 disabled:pointer-events-none disabled:opacity-50"
                    />
                ))}
            </SliderPrimitive.Control>
        </SliderPrimitive.Root>
    );
}

const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

/**
 * SliderWithInput props: value (number), onValueChange(number), min (0), max (100), step (1), unit
 * ('rem' | 'em' | 'px' | '' …, shown after the input), label, id, disabled, className. The input accepts
 * any number; values outside min…max are clamped on blur / Enter.
 */
function SliderWithInput({
    value,
    onValueChange,
    min = 0,
    max = 100,
    step = 1,
    unit = '',
    label,
    id,
    disabled,
    className,
}) {
    const autoId = React.useId();
    const inputId = id || autoId;
    const [text, setText] = React.useState(String(value ?? ''));
    React.useEffect(() => setText(String(value ?? '')), [value]);
    const commit = () => {
        const n = parseFloat(text);
        if (Number.isNaN(n)) return setText(String(value ?? ''));
        const next = clamp(n, min, max);
        setText(String(next));
        if (next !== value && onValueChange) onValueChange(next);
    };
    return (
        <div data-slot="slider-with-input" className={cn('flex min-w-0 flex-col gap-2', className)}>
            <div className="flex items-center justify-between gap-2">
                {label ? (
                    <label htmlFor={inputId} className="text-sm font-medium select-none">
                        {label}
                    </label>
                ) : (
                    <span />
                )}
                <span className="flex items-center gap-1">
                    <input
                        id={inputId}
                        type="number"
                        inputMode="decimal"
                        value={text}
                        min={min}
                        max={max}
                        step={step}
                        disabled={disabled}
                        onChange={(e) => setText(e.target.value)}
                        onBlur={commit}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') commit();
                        }}
                        className="h-7 w-20 rounded-md border border-input bg-transparent px-2 text-right text-sm tabular-nums shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30"
                    />
                    {unit ? <span className="w-7 text-xs text-muted-foreground">{unit}</span> : null}
                </span>
            </div>
            <Slider
                value={[clamp(Number(value) || 0, min, max)]}
                onValueChange={(v) => onValueChange && onValueChange(Array.isArray(v) ? v[0] : v)}
                min={min}
                max={max}
                step={step}
                disabled={disabled}
                aria-label={label || undefined}
            />
        </div>
    );
}

export { Slider, SliderWithInput };
