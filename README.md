# rpf-dev-host

`@quixomatic/rpf-dev-host` is the browser host behind `rpf dev`, the local preview of a React Portal workspace. React
Portal is a ServiceNow application for building portals with React. The application is a paid product, sold
separately; the rpf tools that work with it are free and MIT-licensed.

The dev host is a React 19 shell that implements the React Portal runtime contract (routing, pages, regions, side
panels, server calls, record watch, theming), with the React Portal host kit (shadcn-style components) compiled in.
`rpf dev` serves it next to your workspace's locally compiled components and proxies data calls to the instance, so a
portal renders on your machine with live data and updates when you save a file. The package ships a prebuilt `dist/`;
you don't install or run it on its own.

## Requirements

- Node 24 or newer. Bun 1.4 or newer to build and test it.
- A ServiceNow instance with React Portal installed and Forge enabled, for the `rpf dev` that serves it.

## Install and use

Install the CLI; it carries this package's build:

```sh
npm i -g @quixomatic/rpf

cd hr-portal          # a workspace made by `rpf init` or `rpf pull`
rpf dev --open        # serves the dev host and opens the preview
```

What the build contains (`dist/`):

| File | What |
|---|---|
| `boot.js` | The entry, served by `rpf dev` at `/__rpf/host/boot.js`: registers the host modules, builds the shadow root with its style layers (framework, theme, author CSS, portal sheet), renders the portal and follows rpf's event stream for rebuilds |
| `stage.js` | The component stage, for component-only workspaces: one component with chosen options, URL params, theme, mode and width |
| `chunks/`, `css/` | React, the runtime, each kit module and the heavier libraries, loaded on demand |
| `kit-candidates.json`, `kit-manifest.json` | The kit's Tailwind classes (for the portal sheet) and its files and hashes (for drift checks) |
| `THIRD_PARTY_NOTICES.txt` | The licenses of the bundled libraries |

The shell also draws `rpf dev`'s diagnostics dock: problems, staged server scripts, server calls, record watch and
caches.

## How it fits

| Repository | npm | What |
|---|---|---|
| [rpf-core](https://github.com/Quixomatic/rpf-core) | `@quixomatic/rpf-core` | The shared core, TypeScript source |
| [rpf-dev-host](https://github.com/Quixomatic/rpf-dev-host) (this one) | `@quixomatic/rpf-dev-host` | The browser host behind `rpf dev` |
| [rpf-mcp](https://github.com/Quixomatic/rpf-mcp) | bundled in `@quixomatic/rpf` (not on npm) | The Forge MCP server |
| [rpf-cli](https://github.com/Quixomatic/rpf-cli) | `@quixomatic/rpf` | The `rpf` command |
| [rpf-forge](https://github.com/Quixomatic/rpf-forge) | `@quixomatic/rpf-forge` | `rpf forge`, the local agent workspace (add-on) |
| [rpf-desktop](https://github.com/Quixomatic/rpf-desktop) | not on npm | React Portal Forge, the desktop app |

The CLI bundles rpf-core, rpf-mcp and the rpf-dev-host build, so `@quixomatic/rpf` is the one package most people
install. Forge is an add-on installed next to it. The desktop app bundles rpf and rpf-forge. All public packages are
released in lockstep with the same version (1.x).

## Contributing / development

The rpf repositories are developed side by side in one folder, linked by a pnpm workspace:

```yaml
# pnpm-workspace.yaml, in the folder that holds the checkouts
packages:
  - rpf-core
  - rpf-dev-host
  - rpf-mcp
  - rpf-cli
  - rpf-forge
  - rpf-desktop
nodeLinker: hoisted
```

`pnpm install` at the workspace root links them; dependencies between the packages are `workspace:*` (publishing
replaces them with the exact version). The hoisted layout matters here: the build resolves React's scheduler and the
kit's CSS packages from the top-level `node_modules`. The package scripts run with Bun, so install Bun 1.4+ as well.

- **`kit/` is generated.** It is a copy of the React Portal host kit (`components/ui`, the `portal-code.js` and
  `portal-rte.js` editor wrappers, the runtime type declarations and `host-facts.json`), synced from the React Portal
  application, which is the source of truth. Never edit it here (see [kit/README.md](./kit/README.md));
  `pnpm sync:check` fails on hand edits, and `pnpm check:kit` fails when a file under `src/` copies a kit file.
- **Imports.** This repository's own code is imported through the `#src/*` alias (package.json
  `"imports": { "#src/*": "./src/*" }` plus the matching tsconfig `paths`), never through `../` chains. Other packages
  are imported by name, e.g. `@quixomatic/rpf-core/dev/protocol.ts`.
- **Style.** Prettier with the shared `.prettierrc.json`: semicolons, single quotes, 4 spaces, 120 columns. JSDoc on
  every function.
- **Changelog.** Every change gets a `CHANGELOG.md` entry.

Scripts:

| Script | What |
|---|---|
| `pnpm build` | Builds `dist/`. Only `kit/components/ui/*` and the two editor wrappers may reach the bundle from `kit/` |
| `pnpm test` | The unit tests |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm check:kit` | Kit drift guard: no forked kit files in `src/`, and `dist/kit-manifest.json` matches the current kit |
| `pnpm check:registry` | Library parity with the real host: the same module specifiers and the same pinned library versions |
| `pnpm sync:check` | Checks that the synced files (`kit/`) are untouched |

## License

MIT © TurboForge LLC (see [LICENSE](./LICENSE)). React Portal itself, the ServiceNow application, is a separate
proprietary product. The bundled libraries keep their own licenses (`dist/THIRD_PARTY_NOTICES.txt`). The React Portal
logo in the host kit is a trademark: the license covers the code, not the mark for use in other products.
