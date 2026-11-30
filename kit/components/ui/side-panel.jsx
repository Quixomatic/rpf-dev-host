import * as React from 'react';
import { XIcon } from 'lucide-react';
import { cn } from 'cn';
import { Button } from './button';

// components:side-panel: composable chrome for a slide-in side surface (header / body / footer). No
// domain logic: the runtime's <SidePanelRegion> (@portal/runtime) composes these around a portal side
// panel, and a layout that wants its own frame can use them directly.
//
// Ported from ChannelGuide's @airwave/ui side-panel (itself from BasicTimeTracker, whose header layout
// follows Twenty's record side panel: close on the LEFT, the title next to it, meta on the right).
//
//   <SidePanelHeader>
//       <SidePanelClose onClick={close} />
//       <SidePanelHeaderTitle>INC0010023</SidePanelHeaderTitle>
//       <SidePanelHeaderMeta>Updated 2h ago</SidePanelHeaderMeta>
//   </SidePanelHeader>
//   <SidePanelBody>…</SidePanelBody>                 variant "full": no padding, the content scrolls itself
//   <SidePanelFooter><Button>Open</Button></SidePanelFooter>

function SidePanelHeader({ className, children, ...props }) {
    return (
        <div
            data-slot="side-panel-header"
            className={cn('flex h-10 shrink-0 items-center gap-2 border-b border-border px-2', className)}
            {...props}
        >
            {children}
        </div>
    );
}

function SidePanelHeaderTitle({ className, children, ...props }) {
    return (
        <div
            data-slot="side-panel-header-title"
            className={cn('flex min-w-0 flex-1 items-center truncate text-sm font-semibold', className)}
            {...props}
        >
            {children}
        </div>
    );
}

function SidePanelHeaderMeta({ className, children, ...props }) {
    return (
        <div
            data-slot="side-panel-header-meta"
            className={cn('flex shrink-0 items-center gap-1 text-xs text-muted-foreground', className)}
            {...props}
        >
            {children}
        </div>
    );
}

function SidePanelHeaderActions({ className, ...props }) {
    return (
        <div
            data-slot="side-panel-header-actions"
            className={cn('flex shrink-0 items-center gap-1', className)}
            {...props}
        />
    );
}

function SidePanelClose({ className, label = 'Close panel', ...props }) {
    return (
        <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            title={label}
            className={cn('shrink-0', className)}
            {...props}
        >
            <XIcon />
        </Button>
    );
}

/** variant 'default': padded and scrolling; 'full': no padding, each child fills the body and manages its own scroll. */
function SidePanelBody({ className, variant = 'default', ...props }) {
    return (
        <div
            data-slot="side-panel-body"
            data-variant={variant}
            className={cn(
                'flex min-h-0 flex-1 flex-col',
                // 'full': each child (a placement's wrapper) fills the body, so the content can scroll itself.
                variant === 'full'
                    ? 'overflow-hidden *:flex *:min-h-0 *:flex-1 *:flex-col'
                    : 'gap-4 overflow-y-auto p-3',
                className
            )}
            {...props}
        />
    );
}

function SidePanelFooter({ className, ...props }) {
    return (
        <div
            data-slot="side-panel-footer"
            className={cn(
                'flex shrink-0 items-center justify-end gap-2 border-t border-border bg-muted/30 px-3 py-2',
                className
            )}
            {...props}
        />
    );
}

export {
    SidePanelHeader,
    SidePanelHeaderTitle,
    SidePanelHeaderMeta,
    SidePanelHeaderActions,
    SidePanelClose,
    SidePanelBody,
    SidePanelFooter,
};
