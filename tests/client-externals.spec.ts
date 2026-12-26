import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CLIENT_EXTERNALS } from '../tsdown.config.ts'

/**
 * The browser bundle must take React and react-dom from the host module
 * table. DSH 0.4.0-alpha.1 seeds `react`, `react/jsx-runtime`, `react-dom` and
 * `react-dom/client` from its React 19 runtime. Bundling react-dom next to the
 * host's React throws while reading React internals (#176).
 */
describe('client bundle externals', () => {
  it('leaves react and react-dom for the host to provide', () => {
    expect(CLIENT_EXTERNALS).toEqual(expect.arrayContaining([
      'react',
      'react/jsx-runtime',
      'react-dom',
      'react-dom/client',
    ]))
  })

  it('targets DSH 0.4 and its React 19 runtime without requiring React at install time', () => {
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      engines?: Record<string, string>
      dsh?: { client?: { inject?: string[] } }
      devDependencies: Record<string, string>
      peerDependencies: Record<string, string>
      peerDependenciesMeta: Record<string, { optional?: boolean }>
    }
    expect(manifest.engines?.dsh).toBe('^0.4.0-alpha.1')
    expect(manifest.devDependencies.react).toBe('^19.3.1')
    expect(manifest.devDependencies['react-dom']).toBe('^19.3.1')
    expect(manifest.peerDependencies.react).toBe('^19.3.1')
    expect(manifest.peerDependencies['react-dom']).toBe('^19.3.1')
    expect(manifest.peerDependencies.react).not.toContain('<19')
    expect(manifest.peerDependenciesMeta.react?.optional).toBe(true)
    expect(manifest.peerDependenciesMeta['react-dom']?.optional).toBe(true)
    // DSH 0.4 no longer ships the 0.1 settings tab row package. The client
    // entry must not ask the host for it, and the old slot type package is
    // gone from the dependency set.
    expect(manifest.dsh?.client?.inject ?? []).not.toContain('@deepseek-ai/dsh-client-ui-settings-plugins')
    expect(Object.keys(manifest.devDependencies)).not.toContain('@deepseek-ai/dsh-client-ui-settings-plugins')
    expect(manifest.devDependencies['@deepseek-ai/dsh-client-ui-plugin-manager']).toBe('0.4.0-alpha.1')
  })
})
