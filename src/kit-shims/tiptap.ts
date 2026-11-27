/**
 * TipTap for the rich-text engine (the host's portal-rte.js imports `./vendor/tiptap`, a pre-bundle the real host
 * makes because its CLI's babel rejects TipTap's JSX pragmas). esbuild has no such problem, so the dev host
 * re-exports the same names straight from the packages, pinned at the host's versions (scripts/check-registry.ts).
 */
import tiptapCore from '@tiptap/core/package.json';

export { Editor, Extension, Mark, Node, mergeAttributes, getSchema } from '@tiptap/core';
export { default as StarterKit } from '@tiptap/starter-kit';
export { default as Image } from '@tiptap/extension-image';
export { Placeholder } from '@tiptap/extensions';
export { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table';
export { default as CodeBlock } from '@tiptap/extension-code-block';
export { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
export { Decoration, DecorationSet } from '@tiptap/pm/view';
export const TIPTAP_VERSION: string = (tiptapCore as { version: string }).version;
