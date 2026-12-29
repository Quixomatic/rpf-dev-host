# Changelog

All notable changes to @quixomatic/rpf-dev-host. The public rpf packages are released in lockstep:
every release round gives all of them the same version.

## 1.0.16 (2026-12-29)

- Lockstep release with the other rpf packages. No changes in this package.

## 1.0.15 (2026-12-15)

- Lockstep release with the other rpf packages. No changes in this package.

## 1.0.14 (2026-12-15)

- The dock's Annotate button isn't offered in a read-only browser, where nothing can be saved.
- Kit synced from React Portal 1.96.0: `RichText` always sanitizes `html`; `trustedHtml` replaces `sanitize={false}`.

## 1.0.13 (2026-12-12)

- Host facts synced from React Portal 1.95.1.

## 1.0.12 (2026-12-11)

- Host facts synced from React Portal 1.94.0.

## 1.0.11 (2026-12-11)

- Lockstep release with the other rpf packages. No changes in this package.

## 1.0.10 (2026-12-09)

- Kit synced from React Portal 1.93.0: `host-facts.json` reports host version 1.93.0; no API change.

## 1.0.9 (2026-12-08)

- Kit synced from React Portal 1.92.0: `portal-runtime.d.ts` and `host-kit.d.ts` gain `@effects` JSDoc tags
  (`pure`, `read`, `write`) on the runtime hooks and kit utilities; no API change.

## 1.0.8 (2026-12-06)

- Kit synced from React Portal 1.89.0: `components:rich-text` gains `openUrl(url, { newTab })`,
  which navigates from code only when `safeUrl` allows the URL (security audit M3), and `safeUrl` accepts `'link'` /
  `'image'` as aliases of `'href'` / `'src'`. The sync copies `kit/components/ui/rich-text.jsx` and
  `kit/types/host-kit.d.ts` (rpf-core's `types/host-kit.d.ts` too). The seeded search, catalog search bar, form,
  g_form / g_list, message and reference field components import `openUrl`, so `rpf dev` needs the synced kit to
  run them. `kit/host-facts.json` updated. No dev-host code change.

## 1.0.7 (2026-12-05)

- Lockstep release with the other rpf packages (rpf-forge 1.0.7: the Build plan tab). No changes in this package.

## 1.0.6 (2026-12-05)

- Forge's "Point at it" now works on the component stage. The stage wraps the dev host in its own iframe, so
  Forge's messages reached the stage page and stopped there. The stage now relays the session to the component
  frame and the results back (`src/stage/relay.ts`): element and region picks, the cropped screenshot, the note,
  the component that rendered it and the chat chip, as for portals. On the stage page only elements inside the
  stage frame (`[data-rp-stage]`, the component's rendered area) can be picked, and the stage chrome dims while
  you point.
- Annotation messages are checked with the session's nonce, window and origin in both directions (rpf-core
  `annotations/channel.ts`): a start only from the parent at a loopback origin, everything after it only with
  that nonce, nothing once the session ends. `window.__RPF_ANNOTATE__.start()` (version 2) only saves to the
  workspace; Forge sessions start only by Forge's message.
- The dock's Annotate button now also shows on a component stage opened in a plain tab (`inForgePreview()`).
- The stage sidebar, redone in Forge's look (its tokens, light and dark): boolean options are a switch at the
  right of their label, with the label and description wrapping on the left; consistent field rows with
  dividers; a section header per tab (Options, Context, Theme, and a new Server tab that replaces the footer);
  selects name their default ("Default (Inset)"); number inputs show their range; JSON fields grow with their
  content; Reset per field and "Reset all"; segmented tabs and width/mode controls. The form pieces live in
  `src/stage/fields.tsx`. Tests: `test/units.ts` (the switch row, the relay).

- The dev host page posts `{ type: 'rpf-dev-ready' }` to the frame around it after its first render, so Forge's
  Preview and the component stage drop their "Loading the page…" loader when the page has drawn.
- The stage's loading states: "Loading the stage…" (or the error and Retry when its info can't be read) and a
  centered loader over the component frame until it has drawn. They wait 150 ms before showing, so a fast load
  shows nothing; reduced motion slows the ring and drops the fade.

## 1.0.5 (2026-12-05)

- Synced `kit/types/host-kit.d.ts` (React Portal 1.88.2): `utilities:dnd-kit` declares its exports, the input
  components take `ref`, `SelectValue` takes a render function as children (types only; no runtime change).

## 1.0.4 (2026-12-04)

- Lockstep release with the other rpf packages (rpf-core 1.0.4: workspace editor types, `rpf types`). No changes in this package.

## 1.0.3 (2026-12-04)

- Synced `kit/types/portal-runtime.d.ts`: a list cell renderer row is a `x_312987_portal_view_config` row of kind
  `cell_renderer` since React Portal 1.85.0 (a comment; no API change).

## 1.0.2 (2026-12-02)

- Runtime API 0.5.0 (React Portal 1.76.0): `<ResizeHandle>` from `@portal/runtime`, the drag and keyboard handle on a
  resizable edge (`side` left or right, `width` / `min` / `max`, `onResize` / `onCommit`, `targetRef` + `cssVar` for a
  live width without re-renders, `step` / `largeStep`, `label`), matching the real host's. `RUNTIME_ABI` is `'0.5.0'`,
  the synced `portal-runtime.d.ts` declares it, and the side panel region uses it on its inner edge. The side panel's
  keys now match the real host: Home is the minimum width and End the maximum (they were swapped), and the width
  follows the pointer through `--rp-side-panel-width` without re-rendering the panel.

## 1.0.1 (2026-12-01)

- Host kit synced with React Portal 1.75.5: runtime API 0.4.0 types (`useInShell`, `usePortal().host`, `useExperienceSwitch`, `useLayout().hiddenRegions`) and the host facts. The dev runtime implements them (`RUNTIME_ABI` 0.4.0) with the real host's full-screen values: `useInShell()` is false, `usePortal().host` is `chrome: 'portal'` with nothing hidden or stepped aside (its `settings` are the portal's normalized `settings.inShell`), `useLayout()` adds `hiddenRegions` (empty) and `inShell: false`, the root carries `data-rp-chrome="portal"`, and `useExperienceSwitch()` returns the "Open in ServiceNow" link (`/x/312987/rp/site/…`, same page and params) when the portal's mode allows it and it doesn't step aside `fullScreenLink`, else null. Portals render exactly as in portal mode.

## 1.0.0 (2026-11-30)

- First release as its own repository, split out of the React Portal tooling with its history. Earlier changes are in
  the history of this repository and in [rpf's changelog](https://github.com/Quixomatic/rpf-cli/blob/main/CHANGELOG.md).
