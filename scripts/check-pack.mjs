/** Verify the publish manifest and generated files without mutating the workspace. */
import { access, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const packageJson = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'))
const required = [
  'package.json',
  'lib/index.js',
  'lib/client.js',
  'lib/types/index.d.ts',
  'README.md',
  'README.en.md',
]
for (const file of required) await access(resolve(root, file))
const files = packageJson.files
if (!Array.isArray(files)) throw new Error('pack:check: package.files must be an array')
if (!files.includes('lib/client.js') || !files.includes('lib/types/**/*.d.ts')) {
  throw new Error('pack:check: package.files does not include the required runtime and declaration outputs')
}
for (const file of ['lib/types/client/client-styles.json', 'lib/client.js.map']) {
  if (files.includes(file)) throw new Error(`pack:check: generated internal is listed for publication: ${file}`)
}
console.log(`pack:check ok — ${packageJson.name}@${packageJson.version}; required files present`)
