/** Cross-session UI preferences. Missing or unavailable storage keeps defaults intact. */
export function readBooleanPreference(key: string): boolean | undefined {
  try {
    const value = globalThis.localStorage?.getItem(key)
    return value === 'true' ? true : value === 'false' ? false : undefined
  } catch {
    return undefined
  }
}

export function writeBooleanPreference(key: string, value: boolean): void {
  try { globalThis.localStorage?.setItem(key, String(value)) } catch { /* best effort */ }
}
