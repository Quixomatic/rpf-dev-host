# Changelog

All notable changes to @quixomatic/rpf-dev-host. The public rpf packages are released in lockstep:
every release round gives all of them the same version.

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
