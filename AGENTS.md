# AGENTS.md

Guidance for coding agents working in this repository.

## Project

`@devttl/dsh-image-gen` is a DeepSeek Harness (DSH) **Bundle** that adds multi-provider image
generation: chat tools (`generate_image`, `generate_images`, `edit_image`,
`decompose_image_layers`, `view_canvas`), a gallery, an image workbench, a Fabric.js infinite
canvas, GIF support, and subscription-based providers.

- Host face: Node ESM, runs inside the DSH host process.
- Client face: React browser bundle registered into DSH client slots.
- Package manager: **pnpm 11.7.0**. Node `^22.19.0 || >=24`.
- Published to npmjs as `@devttl/dsh-image-gen`; `publishConfig.access` is `public`.

## Setup

```sh
pnpm install
```

## Commands

| Purpose | Command |
|---|---|
| Type check | `pnpm run typecheck` |
| Unit tests | `pnpm test` |
| Build (host + client bundles) | `pnpm run build` |
| Inspect publish file list | `pnpm run pack:check` |
| Install the packed tarball and verify settings | `pnpm run test:package` |

`test:package` needs network access. Before a release run `typecheck`, `test`, `build`, and
`pack:check`; CI additionally runs `test:package` on Windows and Linux
(`.github/workflows/ci.yml`).

## Layout

- `src/index.ts` — Bundle entry: `apply(ctx, config)`, route registration, tool definitions.
- `src/config.ts` — Schemastery `Config` schema and provider migration helpers.
- `src/shared.ts` — Values and route URLs shared by Host and browser faces.
- `src/<provider>*.ts` — Provider adapters (`google.ts`, `openai-compatible.ts`, `dashscope.ts`,
  `seedream.ts`, `comfyui.ts`, `subscription.ts`, …). Keep provider-specific request shaping here.
- `src/*-route.ts` — Same-origin HTTP routes served by the host (`image`, `thumb`, `preview`,
  `import`, `zip`, `studio`, `canvas-state`, …).
- `src/client/` — Browser UI. `index.tsx` registers slots; `gallery-*`, `studio-*`, `gif-*`,
  and `settings-*` own their surfaces.
- `src/client/tl/` — Fabric.js canvas engine (`fabric-editor.tsx`), persistence, sync, export.
- `src/client/plugin-i18n.ts` — UI dictionary (`DICT.zh` / `DICT.en`); every user-visible string
  needs both languages.
- `tests/*.spec.ts` — Vitest suites, one per module area; they read source text for CSS/UI rules.
- `docs/` — Provider and feature documentation. `docs/providers.md` and `docs/providers.en.md`
  must stay in sync.
- `skills/` — Bundled agent skill shipped in the npm package.

## Conventions

- TypeScript is strict with `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and
  `verbatimModuleSyntax`. Use `import type` for types; omit unused optional arguments rather than
  passing empty strings.
- Host code must stay import-only for types from DSH packages that the host provides; the client
  bundle externalizes `react`, `react-dom`, and the DSH client runtime (see `CLIENT_EXTERNALS` in
  `tsdown.config.ts`). Never bundle `react-dom` into `client.js`: on a React 19 host it reads
  React 18 internals and crashes.
- Client UI strings go through `plugin-i18n.ts` in both `zh` and `en`.
- User-facing errors should name the concrete cause and the next action.
- Canvas performance matters: persisted canvas documents keep image bytes in a dedicated blob store
  (`canvas-asset-store.ts`) and only metadata inline; in memory `snapshotDocument` copies records
  but shares the large source strings. Avoid deep-cloning whole documents on hot paths.
- Tests are behavioural: assert the result or the emitted markup, not internals.
- Do not commit `lib/`, `node_modules/`, `*.tgz`, or the local cache directories
  (`.npm-cache-publish*`, `.acl-recovery`).

## Version number (single source of truth)

`package.json` → `version` is the **only** place to edit the release version.

- `tsdown.config.ts` reads it and bakes `__IMAGE_GEN_VERSION__` into the client bundle
  (`define`), and `vitest.config.ts` mirrors the same define for tests.
- `src/client/version-check.ts` derives `IMAGE_GENERATION_VERSION` from that define; it no
  longer contains a hand-written version literal. Direct source imports without the define
  fall back to `0.0.0-dev`.
- `tests/version-check.spec.ts` asserts the injected `IMAGE_GENERATION_VERSION` equals
  `package.json`'s `version`, and that the source contains no second literal.

To bump the version, edit `package.json` only, then run `pnpm run build` and check the
injected value (e.g. `pnpm exec vitest run tests/version-check.spec.ts`). If you ever add a
new place that displays the version, import `IMAGE_GENERATION_VERSION` rather than writing a
literal.

## Releasing

1. Bump `version` in `package.json` only (see "Version number (single source of truth)");
   the client and tests receive it through the build/test define.
2. Run `pnpm run typecheck && pnpm test && pnpm run build && pnpm run pack:check`.
3. Publish with the official registry; confirm `dist-tags.latest` and `dist.shasum` afterwards.
4. Commit release metadata separately, e.g. `chore: release 0.0.7`.

## Package constraints

- `files` in `package.json` is the source of truth for the published tarball. Add any new
  runtime module, locale, or asset there, then verify with `pnpm run pack:check`.
- `engines.dsh` declares the supported runtime line (`^0.4.0-alpha.1`). The client uses
  DSH 0.4's `plugins.bundle.config` seat and module `meta.stylesheets`, while keeping the
  legacy settings slot and main panel registration for older hosts.
- `undici` is a real runtime dependency; everything else is a peer, dev, or bundled dependency.
