/** DSH home resolution shared by plugin persistence paths. */
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export function resolveDshHome(configured?: string): string {
  const fromEnv = process.env.DSH_HOME
  const selected = configured?.trim() || (fromEnv !== undefined && fromEnv.trim().length > 0 ? fromEnv : join(homedir(), '.dsh'))
  if (selected === '~') return homedir()
  return resolve(selected.startsWith('~/') || selected.startsWith('~\\') ? join(homedir(), selected.slice(2)) : selected)
}
