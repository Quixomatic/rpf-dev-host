/**
 * Param conditions (page variants' URL-param condition), written from the public docs
 * (runtime-api/utilities.md#param-conditions): an encoded-query string over URL params where `^` is AND, `^OR` is
 * OR and `^NQ` starts a new group. Values compare without case. An empty condition matches; an invalid one doesn't.
 */

export interface ParamTerm {
    field: string;
    op: string;
    value: string;
}
/** groups (^NQ) → AND clauses (^) → OR alternatives (^OR). */
export type ParamGroups = ParamTerm[][][];
export type ParamBag = { [name: string]: string | string[] | null | undefined };

/** Supported operators, longest first so parsing picks `NOT LIKE` before `LIKE`, `!=` before `=`. */
export const PARAM_OPERATORS = [
    'ISNOTEMPTY',
    'EMPTYSTRING',
    'STARTSWITH',
    'ENDSWITH',
    'NOT LIKE',
    'ISEMPTY',
    'ANYTHING',
    'NOT IN',
    'LIKE',
    'IN',
    '!=',
    '=',
];

export const PARAM_OPERATOR_LABELS: Record<string, string> = {
    '=': 'is',
    '!=': 'is not',
    LIKE: 'contains',
    'NOT LIKE': 'does not contain',
    STARTSWITH: 'starts with',
    ENDSWITH: 'ends with',
    IN: 'is one of',
    'NOT IN': 'is not one of',
    ISEMPTY: 'is empty',
    ISNOTEMPTY: 'is not empty',
    EMPTYSTRING: 'is empty string',
    ANYTHING: 'is anything',
};

/** Operators that take no value. */
const UNARY = new Set(['ISEMPTY', 'ISNOTEMPTY', 'EMPTYSTRING', 'ANYTHING']);

/** Parses one term (`field<OP>value`). Field names are letters, digits, `_`, `.` and `-`. */
function parseTerm(s: string): ParamTerm | null {
    // Operators are written straight after the field (`tableINincident`), so find the leftmost position where a
    // valid field name ends and an operator begins (operators are upper-case or symbols; param names aren't).
    for (let i = 1; i < s.length; i++) {
        const field = s.slice(0, i);
        if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(field)) return null;
        const rest = s.slice(i);
        for (const op of PARAM_OPERATORS) {
            if (!rest.startsWith(op)) continue;
            const value = rest.slice(op.length);
            if (UNARY.has(op) && value) continue;
            return { field, op, value };
        }
    }
    return null;
}

/** Parses an encoded condition into groups. */
export function parseParamCondition(encoded: string | null | undefined): {
    ok: boolean;
    groups: ParamGroups;
    error: string;
} {
    const text = String(encoded || '').trim();
    if (!text) return { ok: true, groups: [], error: '' };
    const groups: ParamGroups = [];
    for (const g of text.split('^NQ')) {
        const clauses: ParamTerm[][] = [];
        for (const c of g.split(/\^(?!OR)/)) {
            if (!c) continue;
            const alts: ParamTerm[] = [];
            for (const a of c.split('^OR')) {
                const t = parseTerm(a);
                if (!t) return { ok: false, groups: [], error: `Can't read "${a}"` };
                alts.push(t);
            }
            clauses.push(alts);
        }
        if (clauses.length) groups.push(clauses);
    }
    return { ok: true, groups, error: '' };
}

/** The encoded string for parsed groups. */
export function serializeParamCondition(groups: ParamGroups): string {
    return (groups || [])
        .map((g) => g.map((c) => c.map((t) => `${t.field}${t.op}${t.value}`).join('^OR')).join('^'))
        .join('^NQ');
}

/** The param names a condition reads. */
export function paramConditionFields(encoded: string | null | undefined): string[] {
    const p = parseParamCondition(encoded);
    const out = new Set<string>();
    for (const g of p.groups) for (const c of g) for (const t of c) out.add(t.field);
    return Array.from(out);
}

/** The bag's value(s) for a field, lower-cased. */
function valuesOf(params: ParamBag | null | undefined, field: string): string[] {
    const v = params ? params[field] : undefined;
    if (v === undefined || v === null) return [];
    return (Array.isArray(v) ? v : [v]).map((x) => String(x).toLowerCase());
}

/** One term against the params. */
function termMatches(t: ParamTerm, params: ParamBag | null | undefined): boolean {
    const vals = valuesOf(params, t.field);
    const present = vals.length > 0 && vals.some((v) => v !== '');
    const want = t.value.toLowerCase();
    const list = want.split(',').map((s) => s.trim());
    switch (t.op) {
        case 'ANYTHING':
            return true;
        case 'ISEMPTY':
        case 'EMPTYSTRING':
            return !present;
        case 'ISNOTEMPTY':
            return present;
        case '=':
            return vals.some((v) => v === want);
        case '!=':
            return !vals.some((v) => v === want);
        case 'LIKE':
            return vals.some((v) => v.includes(want));
        case 'NOT LIKE':
            return !vals.some((v) => v.includes(want));
        case 'STARTSWITH':
            return vals.some((v) => v.startsWith(want));
        case 'ENDSWITH':
            return vals.some((v) => v.endsWith(want));
        case 'IN':
            return vals.some((v) => list.includes(v));
        case 'NOT IN':
            return !vals.some((v) => list.includes(v));
        default:
            return false;
    }
}

/** Explains a condition term by term. */
export function explainParamCondition(
    encoded: string | null | undefined,
    params: ParamBag | null | undefined
): {
    matched: boolean;
    valid: boolean;
    error: string;
    terms: { group: number; term: string; field: string; op: string; value: string; matched: boolean }[];
} {
    const p = parseParamCondition(encoded);
    if (!p.ok) return { matched: false, valid: false, error: p.error, terms: [] };
    const terms: { group: number; term: string; field: string; op: string; value: string; matched: boolean }[] = [];
    if (!p.groups.length) return { matched: true, valid: true, error: '', terms };
    let any = false;
    p.groups.forEach((g, gi) => {
        let all = true;
        for (const clause of g) {
            let one = false;
            for (const t of clause) {
                const m = termMatches(t, params);
                terms.push({
                    group: gi,
                    term: `${t.field}${t.op}${t.value}`,
                    field: t.field,
                    op: t.op,
                    value: t.value,
                    matched: m,
                });
                if (m) one = true;
            }
            if (!one) all = false;
        }
        if (all) any = true;
    });
    return { matched: any, valid: true, error: '', terms };
}

/** True when the params match (empty = match; invalid = no match). */
export function matchParamCondition(encoded: string | null | undefined, params: ParamBag | null | undefined): boolean {
    return explainParamCondition(encoded, params).matched;
}
