export const IMAGE_GENERATION_PACKAGE = '@devttl/dsh-image-gen'

/**
 * Release version injected from package.json at build time (`tsdown.config.ts`)
 * and in Vitest (`vitest.config.ts`). package.json is the single source of truth;
 * do not add a literal version here. The typeof guard keeps direct source imports
 * (editors, raw TS execution) from throwing when the define is absent.
 */
declare const __IMAGE_GEN_VERSION__: string
function resolveVersion(): string {
  return typeof __IMAGE_GEN_VERSION__ === 'string' && __IMAGE_GEN_VERSION__.length > 0
    ? __IMAGE_GEN_VERSION__
    : '0.0.0-dev'
}
export const IMAGE_GENERATION_VERSION = resolveVersion()
export const IMAGE_GENERATION_NPM_URL = `https://registry.npmjs.org/${encodeURIComponent(IMAGE_GENERATION_PACKAGE)}/latest`

export type VersionCheckState =
  | { status: 'idle' | 'checking'; current: string; latest?: string; checkedAt?: number; error?: string }
  | { status: 'ready'; current: string; latest: string; checkedAt: number; updateAvailable: boolean }
  | { status: 'error'; current: string; checkedAt: number; error: string }

export function compareVersions(a: string, b: string): number {
  const parse = (value: string): number[] => value.replace(/^v/i, '').split(/[+-]/, 1)[0]!.split('.').map(part => Number(part) || 0)
  const left = parse(a), right = parse(b)
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const delta = (left[index] ?? 0) - (right[index] ?? 0)
    if (delta !== 0) return delta > 0 ? 1 : -1
  }
  return 0
}

export async function fetchLatestVersion(signal?: AbortSignal): Promise<string> {
  const response = await fetch(IMAGE_GENERATION_NPM_URL, { cache: 'no-store', ...(signal ? { signal } : {}), headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(`npm registry returned ${response.status}`)
  const data = await response.json() as { version?: unknown }
  if (typeof data.version !== 'string' || !/^\d+\.\d+\.\d+/.test(data.version)) throw new Error('npm registry response has no version')
  return data.version
}

export function makeVersionState(latest: string, checkedAt = Date.now()): VersionCheckState {
  return { status: 'ready', current: IMAGE_GENERATION_VERSION, latest, checkedAt, updateAvailable: compareVersions(latest, IMAGE_GENERATION_VERSION) > 0 }
}

export function versionCheckError(error: unknown, checkedAt = Date.now()): VersionCheckState {
  return { status: 'error', current: IMAGE_GENERATION_VERSION, checkedAt, error: error instanceof Error ? error.message : String(error) }
}

export function hasVersionUpdate(state: VersionCheckState): state is Extract<VersionCheckState, { status: 'ready' }> {
  return state.status === 'ready' && state.updateAvailable
}
