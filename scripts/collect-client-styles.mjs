/**
 * Collect the browser stylesheet after `tsc` so `tsdown` can embed it in the
 * DSH client module's `meta.stylesheets`. The stylesheet comes from pure TS
 * modules under `lib/types/client` and is never imported by the component
 * bundle itself.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// Resolve from this script, not the caller's cwd: lib/types is generated output.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const styleModule = resolve(repoRoot, 'lib/types/client/style-sheets.js')
const output = resolve(repoRoot, 'lib/types/client/client-styles.json')

const sheets = await import(pathToFileURL(styleModule).href)
const { CLIENT_STYLE_PATH, CLIENT_STYLE_TEXT } = sheets
if (typeof CLIENT_STYLE_PATH !== 'string' || CLIENT_STYLE_PATH.length === 0) {
  throw new Error('dsh-image-gen: style-sheets did not export a non-empty CLIENT_STYLE_PATH')
}
if (typeof CLIENT_STYLE_TEXT !== 'string' || CLIENT_STYLE_TEXT.trim().length === 0) {
  throw new Error('dsh-image-gen: style-sheets did not export any CLIENT_STYLE_TEXT')
}
// A module-relative path, never an absolute build-machine path.
if (CLIENT_STYLE_PATH.startsWith('/') || /^[A-Za-z]:/.test(CLIENT_STYLE_PATH) || CLIENT_STYLE_PATH.includes('\\')) {
  throw new Error(`dsh-image-gen: CLIENT_STYLE_PATH must be a logical path, got ${CLIENT_STYLE_PATH}`)
}
await writeFile(output, JSON.stringify({ path: CLIENT_STYLE_PATH, text: CLIENT_STYLE_TEXT }) + '\n', 'utf8')
console.log(`collected client stylesheet (${CLIENT_STYLE_TEXT.length} chars) -> ${resolve('lib/types/client/client-styles.json')}`)