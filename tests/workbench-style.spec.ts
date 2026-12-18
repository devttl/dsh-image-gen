/**
 * Layout rules behind #130. They are plain CSS strings, so these tests pin the
 * rule text itself and the Fabric canvas interaction surface.
 */
import { describe, expect, it } from 'vitest'
import { PLUGIN_STYLE } from '../src/client/plugin-style.js'
import { STUDIO_STYLE } from '../src/client/studio-style.js'
import { CANVAS_CSS } from '../src/client/tl/canvas-css.js'

describe('workbench styles (#130)', () => {
  it('keeps canvas pointer behavior out of the reduced-motion override', () => {
    const rule = /@media\(prefers-reduced-motion:reduce\)\{([^{]+)\{/.exec(STUDIO_STYLE)?.[1]
    expect(rule).toBe('.dsh-ig-workbench :not(.dsh-ig-fabric-canvas,.dsh-ig-fabric-canvas *)')
  })

  it('provides a vertical toolbar and visible active tool state', () => {
    expect(CANVAS_CSS).toContain('.dsh-ig-canvas-toolbar{position:absolute')
    expect(CANVAS_CSS).toContain('.dsh-ig-canvas-toolbar button[aria-pressed=true]')
  })

  it('lets the gallery toolbar wrap instead of overlapping', () => {
    expect(PLUGIN_STYLE).toMatch(/\.dsh-ig-studio-toolbar\{[^}]*flex-wrap:wrap/)
    expect(PLUGIN_STYLE).toMatch(/\.dsh-ig-studio-toolbar-left\{[^}]*flex-wrap:wrap/)
  })

  it('lets erase controls wrap and shrink on narrow canvases', () => {
    expect(STUDIO_STYLE).toMatch(/\.dsh-ig-canvas-erase-panel\{[^}]*flex-wrap:wrap/)
    expect(STUDIO_STYLE).toMatch(/\.dsh-ig-canvas-erase-row\{[^}]*flex-wrap:wrap/)
    expect(STUDIO_STYLE).toMatch(/\.dsh-ig-canvas-erase-input\{[^}]*min-width:0/)
  })

  it('stops only the erase spinner under reduced motion', () => {
    expect(STUDIO_STYLE).toContain('@media(prefers-reduced-motion:reduce){.dsh-ig-canvas-erase-spinner{animation:none}}')
  })
})
