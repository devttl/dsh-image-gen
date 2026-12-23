/** Standalone test discovery independent of a containing DSH checkout. */
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'

// Mirror the client build's version define so tests exercise the real injected
// value instead of the dev fallback in version-check.ts.
const packageVersion = (JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }).version

export default defineConfig({
  define: {
    __IMAGE_GEN_VERSION__: JSON.stringify(packageVersion),
  },
  test: {
    include: ['tests/**/*.spec.ts'],
    environment: 'node',
  },
})
