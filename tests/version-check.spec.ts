import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hasVersionUpdate, IMAGE_GENERATION_VERSION, makeVersionState, versionCheckError } from '../src/client/version-check.js'

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
const versionCheckSource = readFileSync(new URL('../src/client/version-check.ts', import.meta.url), 'utf8')

describe('plugin version check', () => {
  it('gets its version from package.json through the __IMAGE_GEN_VERSION__ define', () => {
    // The version is injected from package.json by tsdown (client build) and
    // vitest; there is no second hand-written literal in the source.
    expect(IMAGE_GENERATION_VERSION).toBe(manifest.version)
    expect(versionCheckSource).toContain('__IMAGE_GEN_VERSION__')
    expect(versionCheckSource).not.toMatch(/IMAGE_GENERATION_VERSION\s*=\s*['"]\d+\.\d+\.\d+/)
  })

  it('shows an update only when the registry version is newer', () => {
    const [major, minor, patch] = manifest.version.split('.').map(Number)
    expect(hasVersionUpdate(makeVersionState(`${major}.${minor}.${patch + 1}`))).toBe(true)
    expect(hasVersionUpdate(makeVersionState(manifest.version))).toBe(false)
    expect(hasVersionUpdate(versionCheckError(new Error('offline')))).toBe(false)
  })
})
