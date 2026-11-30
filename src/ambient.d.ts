/** The kit index the build generates (scripts/build.ts): kit specifier → lazy import of its module(s). */
declare module 'rpf:kit' {
    export const KIT_LOADERS: Record<string, () => Promise<Record<string, unknown>>>;
}

/** Kit files (kit/components/ui, synced from React Portal), compiled at build time (plain JSX, untyped). */
declare module '#/components/ui/*' {
    export const Toaster: any;
    export const Button: any;
    export const Icon: any;
    export const SidePanelHeader: any;
    export const SidePanelHeaderTitle: any;
    export const SidePanelHeaderMeta: any;
    export const SidePanelClose: any;
    export const SidePanelBody: any;
    export const SidePanelFooter: any;
    export const Tooltip: any;
    export const TooltipTrigger: any;
    export const TooltipContent: any;
    export const Sheet: any;
    export const SheetContent: any;
    export const SheetTitle: any;
}

/** TipTap's package.json (its exports map hides it; the build resolves the file directly): only the version is read. */
declare module '@tiptap/core/package.json' {
    const pkg: { version: string };
    export default pkg;
}
