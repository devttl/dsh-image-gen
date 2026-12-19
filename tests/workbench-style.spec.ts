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

  it('provides the Fabric tool rail, top bar, style panel and zoom control without overriding the workbench toolbar', () => {
    expect(CANVAS_CSS).toContain('.dsh-ig-fabric-canvas .dsh-ig-fabric-rail{position:absolute')
    expect(CANVAS_CSS).toContain('.dsh-ig-fabric-canvas .dsh-ig-fabric-rail button[aria-pressed=true]')
    expect(CANVAS_CSS).toContain('.dsh-ig-fabric-canvas .dsh-ig-fabric-topbar{position:absolute')
    expect(CANVAS_CSS).toContain('.dsh-ig-fabric-canvas .dsh-ig-fabric-style-panel{position:absolute')
    expect(CANVAS_CSS).toContain('.dsh-ig-fabric-canvas .dsh-ig-fabric-zoom{position:absolute')
    expect(CANVAS_CSS).not.toContain('.dsh-ig-canvas-toolbar')
  })

  it('lets the gallery toolbar wrap instead of overlapping', () => {
    expect(PLUGIN_STYLE).toMatch(/\.dsh-ig-studio-toolbar\{[^}]*flex-wrap:wrap/)
    expect(PLUGIN_STYLE).toMatch(/\.dsh-ig-studio-toolbar-left\{[^}]*flex-wrap:wrap/)
  })

  it('stacks the canvas context menu above erase and redraw controls', () => {
    const menu = Number(/\.dsh-ig-fabric-context\{[^}]*z-index:(\d+)/.exec(CANVAS_CSS)?.[1])
    for (const layer of ['actions', 'panel', 'running']) {
      const rule = new RegExp(`\\.dsh-ig-canvas-erase-${layer}\\{[^}]*z-index:(\\d+)`)
      expect(menu).toBeGreaterThan(Number(rule.exec(STUDIO_STYLE)?.[1]))
    }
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
