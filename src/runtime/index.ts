/**
 * `@portal/runtime` as the dev host provides it: every export named in portal-runtime.d.ts / the runtime docs.
 * test/units.ts checks that RUNTIME_EXPORTS equals the declared names.
 */
import { toast } from 'sonner';
import { useServer, useComponent } from './server.ts';
import { Link, useNavigate, goBack, useNavigationGuard, useNavHistory } from './navigate.tsx';
import { Region, RegionPortal, useBlock, useLayout } from './render.tsx';
import { useSidebar, usePortalContainer, useTheme } from './ui-state.ts';
import {
    usePortal,
    usePortalLocation,
    useUser,
    useNavigation,
    useDocumentTitle,
    useTitleParts,
    useEntryTitle,
    useHistoryState,
    useBackTarget,
    useScrollRestoration,
    markEntries,
    useSidePanel,
    useSidePanelContent,
} from './portal.tsx';
import {
    useRecord,
    useTableQuery,
    useProperty,
    useProperties,
    useMessage,
    useMessages,
    usePortalUtils,
    format,
} from './data.ts';
import {
    SidePanelRegion,
    PanelHeaderTitle,
    PanelHeaderMeta,
    PanelFooter,
    useTabs,
    useTab,
    useTabsContext,
    TabsProvider,
    TabOutlet,
    registerTabKind,
    makeTabKey,
    tabDomId,
    FormatterSlot,
    useDesignMode,
    useCellRendererConfig,
    CellRendererConfigProvider,
    useComponentNamespaces,
    useInViewOnce,
    useRecordWatch,
    useAmbChannel,
    useAmbStatus,
} from './panels-tabs.tsx';
import { Embed, useEmbeddedWidget, useGetWidget } from './embeds.tsx';
import {
    PARAM_OPERATORS,
    PARAM_OPERATOR_LABELS,
    parseParamCondition,
    matchParamCondition,
    explainParamCondition,
    serializeParamCondition,
    paramConditionFields,
} from './conditions.ts';

import { useInShell, useExperienceSwitch } from './in-shell.ts';
import { ResizeHandle } from './resize-handle.tsx';

/**
 * The runtime ABI this dev host implements ('0.4.0': in-shell mode, served with full-screen values; '0.5.0':
 * ResizeHandle).
 */
export const RUNTIME_ABI = '0.5.0';

const values = {
    useServer,
    useComponent,
    usePortal,
    usePortalLocation,
    Link,
    useNavigate,
    Region,
    RegionPortal,
    useBlock,
    useLayout,
    useInShell,
    useExperienceSwitch,
    useNavigation,
    useSidebar,
    usePortalContainer,
    useTheme,
    useUser,
    useProperty,
    useProperties,
    useMessage,
    useMessages,
    toast,
    format,
    usePortalUtils,
    useRecord,
    useTableQuery,
    useRecordWatch,
    useAmbChannel,
    useAmbStatus,
    Embed,
    useEmbeddedWidget,
    useGetWidget,
    useInViewOnce,
    useBackTarget,
    goBack,
    useEntryTitle,
    useHistoryState,
    useScrollRestoration,
    markEntries,
    useNavigationGuard,
    useNavHistory,
    useSidePanel,
    useSidePanelContent,
    SidePanelRegion,
    PanelHeaderTitle,
    PanelHeaderMeta,
    PanelFooter,
    useTabs,
    useTab,
    useTabsContext,
    TabsProvider,
    TabOutlet,
    registerTabKind,
    makeTabKey,
    tabDomId,
    ResizeHandle,
    useDocumentTitle,
    useTitleParts,
    FormatterSlot,
    useDesignMode,
    useCellRendererConfig,
    CellRendererConfigProvider,
    useComponentNamespaces,
    PARAM_OPERATORS,
    PARAM_OPERATOR_LABELS,
    parseParamCondition,
    matchParamCondition,
    explainParamCondition,
    serializeParamCondition,
    paramConditionFields,
};

/** The value exports by name (Studio uses the real host's for autocomplete). */
export const RUNTIME_EXPORTS: string[] = Object.keys(values).concat(['RUNTIME_ABI', 'RUNTIME_EXPORTS']).sort();

/** The module namespace the registry hands to `require('@portal/runtime')`. */
export const runtimeModule: Record<string, unknown> = { ...values, RUNTIME_ABI, RUNTIME_EXPORTS };
