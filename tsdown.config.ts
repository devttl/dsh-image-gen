/** Standalone host and browser bundle outputs. */
import type { UserConfig } from 'tsdown'
import { readFileSync } from 'node:fs'

/** Single source of truth for the release version is package.json. */
export const PACKAGE_VERSION: string = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version

/**
 * Specifiers the host module table provides. DSH 0.4.0 seeds `react`,
 * `react/jsx-runtime`, `react-dom`, and `react-dom/client` from its React 19
 * runtime. Leaving `react-dom` bundled pulls in react-dom 18, which reads React
 * 18's `__SECRET_INTERNALS_DO_NOT_USE_OR_YOU_WILL_BE_FIRED` and crashes on a
 * React 19 host (#176).
 */
export const CLIENT_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-ui-slots',
]

const host: UserConfig = {
  name: '@devttl/dsh-image-gen',
  entry: ['lib/types/index.js'],
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  dts: false,
  clean: false,
}

/** Stylesheet payload collected from the pure style modules after `tsc`. */
export interface ClientStylesheet {
  /** Logical module-relative path reported in `meta.stylesheets`. */
  path: string
  /** Collected stylesheet text. */
  text: string
}

/**
 * Wrap the browser bundle as a DSH client module. DSH 0.4 reads `meta()` from
 * the loader record and mounts each `meta.stylesheets[path].text()` as a
 * `<style data-plugin="<owner package>" data-path="<path>">` owned by the app
 * root. Older hosts only call `factory`, so the same record keeps the legacy
 * factory shape. The stylesheet is embedded as a string, never injected by the
 * component bundle itself.
 */
export function clientModuleFooters(sheet: ClientStylesheet): { footer: string } {
  if (typeof sheet?.path !== 'string' || sheet.path.length === 0 || typeof sheet.text !== 'string' || sheet.text.trim().length === 0) {
    throw new Error('dsh-image-gen: collected client stylesheet is missing or empty')
  }
  const path = JSON.stringify(sheet.path)
  const text = JSON.stringify(sheet.text)
  return {
    footer: `return module.exports; }, meta: () => ({ stylesheets: { ${path}: { text: () => ${text} } } }) });`,
  }
}

/** Read the stylesheet written by `scripts/collect-client-styles.mjs`. */
export function readClientStylesheet(): ClientStylesheet {
  const file = new URL('./lib/types/client/client-styles.json', import.meta.url)
  let raw: string
  try {
    raw = readFileSync(file, 'utf8')
  } catch (error) {
    throw new Error(`dsh-image-gen: run scripts/collect-client-styles.mjs (via pnpm run build) before bundling: cannot read ${file.pathname}`, { cause: error })
  }
  const parsed = JSON.parse(raw) as Partial<ClientStylesheet>
  if (typeof parsed.path !== 'string' || typeof parsed.text !== 'string') {
    throw new Error('dsh-image-gen: collected client stylesheet JSON has an unexpected shape')
  }
  return { path: parsed.path, text: parsed.text }
}

const client: UserConfig = {
  name: '@devttl/dsh-image-gen/client',
  entry: { client: 'lib/types/client/index.js' },
  outDir: 'lib',
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  dts: false,
  sourcemap: true,
  clean: false,
  external: CLIENT_EXTERNALS,
  noExternal: (id: string) => CLIENT_EXTERNALS.includes(id) ? undefined : true,
  // The host webview has no `process` global; CJS deps (e.g. zustand via the
  // client runtime) read NODE_ENV at runtime, so bake it in at build time.
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    // Baked at build time; the canvas logs it so stale host caches are provable.
    __CANVAS_BUILD_TS__: JSON.stringify(new Date().toISOString()),
    // Baked from package.json so the client never carries a second literal version.
    __IMAGE_GEN_VERSION__: JSON.stringify(PACKAGE_VERSION),
  },
  alias: {
    'lucide-react': 'lucide-react/dist/esm/lucide-react.mjs',
  },
  outputOptions: {
    entryFileNames: 'client.js',
    banner: 'window.__ModuleLoader__.load({ id: "@devttl/dsh-image-gen", factory: (require) => {',
    intro: 'var module = { exports: {} }; var exports = module.exports;',
  },
}

// A config function keeps this module importable by unit tests before `lib/`
// exists: the collected stylesheet is only read when tsdown actually builds.
export default async (): Promise<UserConfig[]> => {
  const clientBuild: UserConfig = {
    ...client,
    outputOptions: {
      ...client.outputOptions,
      ...clientModuleFooters(readClientStylesheet()),
    },
  }
  return [host, clientBuild]
}
