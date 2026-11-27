/**
 * The lazily loaded editor engines the kit imports (`../../portal-code`, `../../portal-rte`). The dev host doesn't
 * provide them yet (plan §3.4 "Lazy engines", a later phase): the kit's editors show their own load-error state.
 */
export const ENGINE = 'unavailable';
export function createCodeEditor(): never {
    throw new Error('The code editor engine is not in rpf dev yet');
}
export function createEditor(): never {
    throw new Error('The rich text engine is not in rpf dev yet');
}
export const LANGUAGES: string[] = [];
export default createCodeEditor;
