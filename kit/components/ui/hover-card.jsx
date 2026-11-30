'use client';

import * as React from 'react';
import { PreviewCard as PreviewCardPrimitive } from '@base-ui/react/preview-card';
import { cn } from 'cn';
import { usePortalContainer } from '#/runtime/overlay';

// shadcn/ui Hover Card (base-nova) on Base UI Preview Card, rendered into the overlay layer
// (usePortalContainer). Base UI opens it on mouse hover and on keyboard focus of the trigger (after
// `delay`, default 600 ms), keeps it open while the pointer moves into the card, closes it after
// `closeDelay` (default 300 ms), on Escape or on an outside press.
//   <HoverCard> <HoverCardTrigger href="…" delay={300}>Beth Anglin</HoverCardTrigger>
//     <HoverCardContent>…</HoverCardContent> </HoverCard>
//
// One addition to shadcn's file: touch has no hover, so a tap on the trigger opens the card (the
// link isn't followed); a second tap while it's open follows the link. Base UI's handle does the
// opening, so the card is anchored to the tapped trigger. Pass `touchOpen={false}` to opt out.

const HoverCardTouchContext = React.createContext(null);

function HoverCard({ handle: handleProp, ...props }) {
    const [ownHandle] = React.useState(() => PreviewCardPrimitive.createHandle());
    const handle = handleProp || ownHandle;
    return (
        <HoverCardTouchContext.Provider value={handle}>
            <PreviewCardPrimitive.Root data-slot="hover-card" handle={handle} {...props} />
        </HoverCardTouchContext.Provider>
    );
}

function HoverCardTrigger({ id: idProp, touchOpen = true, onPointerDown, onClick, ...props }) {
    const contextHandle = React.useContext(HoverCardTouchContext);
    const handle = props.handle || contextHandle;
    const autoId = React.useId();
    const id = idProp || 'hover-card-trigger-' + autoId.replace(/[^a-zA-Z0-9_-]/g, '');
    const pointerType = React.useRef('');
    return (
        <PreviewCardPrimitive.Trigger
            data-slot="hover-card-trigger"
            id={id}
            handle={handle || undefined}
            onPointerDown={(event) => {
                pointerType.current = event.pointerType;
                if (onPointerDown) onPointerDown(event);
            }}
            onClick={(event) => {
                if (onClick) onClick(event);
                const touch = pointerType.current === 'touch' || pointerType.current === 'pen';
                pointerType.current = '';
                if (!touchOpen || !touch || !handle || event.defaultPrevented) return;
                if (!handle.isOpen) {
                    event.preventDefault();
                    try {
                        handle.open(id);
                    } catch (e) {
                        // No root mounted for this handle: leave the tap as a plain link press.
                    }
                }
            }}
            {...props}
        />
    );
}

function HoverCardContent({ className, side = 'bottom', sideOffset = 4, align = 'center', alignOffset = 4, ...props }) {
    return (
        <PreviewCardPrimitive.Portal container={usePortalContainer()} data-slot="hover-card-portal">
            <PreviewCardPrimitive.Positioner
                align={align}
                alignOffset={alignOffset}
                side={side}
                sideOffset={sideOffset}
                className="isolate z-50"
            >
                <PreviewCardPrimitive.Popup
                    data-slot="hover-card-content"
                    className={cn(
                        'z-50 w-64 origin-(--transform-origin) rounded-lg bg-popover p-2.5 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
                        className
                    )}
                    {...props}
                />
            </PreviewCardPrimitive.Positioner>
        </PreviewCardPrimitive.Portal>
    );
}

export { HoverCard, HoverCardTrigger, HoverCardContent };
