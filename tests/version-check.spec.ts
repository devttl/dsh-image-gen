import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hasVersionUpdate, IMAGE_GENERATION_VERSION, makeVersionState, versionCheckError } from '../src/client/version-check.js'

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }

describe('plugin version check', () => {
  it('compares updates against the package version', () => {
    expect(IMAGE_GENERATION_VERSION).toBe(manifest.version)
  })

  it('shows an update only when the registry version is newer', () => {
    const [major, minor, patch] = manifest.version.split('.').map(Number)
    expect(hasVersionUpdate(makeVersionState(`${major}.${minor}.${patch + 1}`))).toBe(true)
    expect(hasVersionUpdate(makeVersionState(manifest.version))).toBe(false)
    expect(hasVersionUpdate(versionCheckError(new Error('offline')))).toBe(false)
  })
})
