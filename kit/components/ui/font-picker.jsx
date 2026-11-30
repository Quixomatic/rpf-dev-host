// components:font-picker: pick a font family from the host's curated, self-hosted list (runtime/fonts.js),
// on the kit Combobox. Each option previews in its own face: a family loads when it's highlighted or
// selected, never all at once.
//
//   <FontPicker category="sans-serif" value={family} onValueChange={setFamily} />
//   const stack = fontStack(family, 'sans-serif');   // "Inter, ui-sans-serif, system-ui, sans-serif"
//
// value / onValueChange are family names ('Inter'); '' = the system font of the category. `category`:
// 'sans-serif' (includes display faces), 'serif', 'monospace' or 'all' (grouped). Typing filters.
import * as React from 'react';
import { cn } from 'cn';
import {
    Combobox,
    ComboboxInput,
    ComboboxContent,
    ComboboxList,
    ComboboxItem,
    ComboboxEmpty,
    ComboboxGroup,
    ComboboxLabel,
    ComboboxCollection,
} from '#/components/ui/combobox';
import { FONTS, ensureFont, fontForName } from '#/runtime/fonts';

/** CSS fallbacks per category (the system font of each). */
const FALLBACKS = {
    'sans-serif': 'ui-sans-serif, system-ui, sans-serif',
    display: 'ui-sans-serif, system-ui, sans-serif',
    serif: 'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
    monospace: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
};

const GROUP_LABELS = { 'sans-serif': 'Sans serif', display: 'Display', serif: 'Serif', monospace: 'Monospace' };

/** A family as a CSS stack with its category's system fallbacks; '' = the fallback stack alone. */
function fontStack(family, category) {
    const font = family ? fontForName(family) : null;
    const cat = (font && font.category) || category || 'sans-serif';
    const fallback = FALLBACKS[cat] || FALLBACKS['sans-serif'];
    if (!family) return fallback;
    const name = /[^\w-]/.test(family) ? `"${family}"` : family;
    return `${name}, ${fallback}`;
}

function inCategory(font, category) {
    if (!category || category === 'all') return true;
    if (category === 'sans-serif') return font.category === 'sans-serif' || font.category === 'display';
    return font.category === category;
}

const SYSTEM = { key: '', family: '', label: 'System font' };

/**
 * FontPicker props: value, onValueChange(family), category ('sans-serif' | 'serif' | 'monospace' | 'all'),
 * placeholder, disabled, id, aria-label, className, showSystem (true: a "System font" option, value '').
 */
function FontPicker({
    value = '',
    onValueChange,
    category = 'sans-serif',
    placeholder = 'Choose a font',
    disabled = false,
    showSystem = true,
    className,
    id,
    'aria-label': ariaLabel,
}) {
    const fonts = React.useMemo(() => FONTS.filter((f) => inCategory(f, category)), [category]);
    const items = React.useMemo(() => {
        const list = fonts.map((f) => ({ key: f.key, family: f.family, label: f.family, category: f.category }));
        if (category === 'all') {
            const groups = ['sans-serif', 'display', 'serif', 'monospace']
                .map((cat) => ({ value: GROUP_LABELS[cat], items: list.filter((f) => f.category === cat) }))
                .filter((g) => g.items.length);
            return showSystem ? [{ value: 'System', items: [SYSTEM] }].concat(groups) : groups;
        }
        return showSystem ? [SYSTEM].concat(list) : list;
    }, [fonts, category, showSystem]);
    const selected = React.useMemo(() => {
        if (!value) return showSystem ? SYSTEM : null;
        const f = fontForName(value);
        return f
            ? { key: f.key, family: f.family, label: f.family, category: f.category }
            : { key: value, family: value, label: value };
    }, [value, showSystem]);

    // The selected family's face, so the input itself previews it.
    React.useEffect(() => {
        if (value) ensureFont(value);
    }, [value]);

    const row = (item) => (
        <ComboboxItem key={item.key || 'system'} value={item}>
            <span
                className="truncate"
                style={{
                    fontFamily: item.family ? fontStack(item.family, item.category) : FALLBACKS[category] || undefined,
                }}
            >
                {item.label}
            </span>
        </ComboboxItem>
    );

    return (
        <Combobox
            items={items}
            value={selected}
            onValueChange={(item) => onValueChange && onValueChange(item ? item.family : '')}
            onItemHighlighted={(item) => item && item.family && ensureFont(item.family)}
            itemToStringLabel={(item) => (item ? item.label : '')}
            isItemEqualToValue={(a, b) => !!a && !!b && a.key === b.key}
            disabled={disabled}
        >
            <ComboboxInput
                id={id}
                aria-label={ariaLabel}
                placeholder={placeholder}
                disabled={disabled}
                className={cn('w-full', className)}
                style={{ fontFamily: value ? fontStack(value, category) : undefined }}
            />
            <ComboboxContent>
                <ComboboxEmpty>No font matches.</ComboboxEmpty>
                <ComboboxList>
                    {category === 'all'
                        ? (group) => (
                              <ComboboxGroup key={group.value} items={group.items}>
                                  <ComboboxLabel>{group.value}</ComboboxLabel>
                                  <ComboboxCollection>{row}</ComboboxCollection>
                              </ComboboxGroup>
                          )
                        : row}
                </ComboboxList>
            </ComboboxContent>
        </Combobox>
    );
}

export { FontPicker, fontStack, FONTS };
