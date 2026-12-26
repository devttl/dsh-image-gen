/**
 * Layout rules behind #130. They are plain CSS strings, so these tests pin the
 * rule text itself and the Fabric canvas interaction surface.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { PLUGIN_STYLE } from '../src/client/plugin-style.js'
import { STUDIO_STYLE } from '../src/client/studio-style.js'
import { CANVAS_CSS } from '../src/client/tl/canvas-css.js'
import { pixelLabelFontSize, pixelLabelLayout } from '../src/client/tl/studio-tl-canvas.js'

const canvasSource = readFileSync(new URL('../src/client/tl/studio-tl-canvas.tsx', import.meta.url), 'utf8')
const clientEntrySource = readFileSync(new URL('../src/client/index.tsx', import.meta.url), 'utf8')
const studioCanvasSource = readFileSync(new URL('../src/client/tl/studio-tl-canvas.tsx', import.meta.url), 'utf8')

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

  it('keeps auto-align in the right alignment bar without showing the migration notice', () => {
    expect(canvasSource).toContain("onClick={() => editor.autoAlignSelection()}><Scaling size={16}/></button>")
    expect(canvasSource).not.toContain('旧画布已迁移')
    expect(canvasSource).not.toContain('dsh-ig-canvas-warning')
  })

  it('removes plugin version cards from settings and bundle details', () => {
    expect(clientEntrySource).not.toContain('dsh-ig-version-card')
    expect(clientEntrySource).not.toContain('plugins.detail.section')
    expect(PLUGIN_STYLE).not.toContain('.dsh-ig-version-card')
    expect(PLUGIN_STYLE).toContain('.dsh-ig-update-dot')
  })

  it('shows the update pill only on this bundle detail page', () => {
    expect(clientEntrySource).toContain("key: IMAGE_GENERATION_PACKAGE")
    expect(clientEntrySource).toContain("if (view !== 'page' || !hasVersionUpdate(state)) return null")
    expect(clientEntrySource).toContain('新版本 · v${state.latest}')
    expect(PLUGIN_STYLE).toContain('.dsh-ig-version-update-pill')
  })

  it('lets the DSH plugin detail page own settings scrolling', () => {
    expect(PLUGIN_STYLE).toContain('.dsh-ig-settings-card{box-sizing:border-box;width:min(100%,1180px);max-width:100%;margin:0 auto')
    expect(PLUGIN_STYLE).not.toContain('max-height:calc(100vh - 24px);overflow-y:auto')
    expect(clientEntrySource).toContain('<div className="dsh-ig-card dsh-ig-settings-card">')
    expect(clientEntrySource).toContain('</div>')
  })

  it('hides the duplicate settings hero on the DSH plugin detail page', () => {
    expect(clientEntrySource).toContain('{props.view === undefined ? <div className="dsh-ig-settings-hero">')
    expect(clientEntrySource).toContain('className="dsh-ig-title">{t(\'title\')}</span>')
  })

  it('provides independent controls for the image plugin navigation entries', () => {
    for (const key of ['showConversationGallery', 'showConversationStudio', 'showConversationInspiration', 'showConversationFavorites', 'showGallerySidebar', 'showRightSidebarStudio']) {
      expect(clientEntrySource).toContain(key)
    }
    expect(clientEntrySource).toContain("value => value.showGallerySidebar")
    expect(clientEntrySource).toContain("value => value[view.visibility]")
    expect(clientEntrySource).toContain('sidebarTabs.register')
    expect(clientEntrySource).toContain('type="checkbox" checked={showConversationGallery}')
    expect(clientEntrySource).toContain('type="checkbox" checked={showConversationStudio}')
    expect(clientEntrySource).toContain('type="checkbox" checked={showConversationInspiration}')
    expect(clientEntrySource).toContain('type="checkbox" checked={showConversationFavorites}')
    expect(clientEntrySource).not.toContain('dsh-ig-visibility-select')
  })

  it('adds a settings back action and section navigation for the redesigned settings page', () => {
    expect(clientEntrySource).toContain('className="dsh-ig-settings-back" onClick={() => props.onBack?.()}')
    expect(clientEntrySource).toContain('className="dsh-ig-settings-nav" role="tablist"')
    expect(clientEntrySource).toContain("hidden={settingsSection !== 'providers'}")
    expect(PLUGIN_STYLE).toContain('.dsh-ig-settings-back:focus-visible')
    expect(PLUGIN_STYLE).toContain('.dsh-ig-settings-nav-btn.is-active')
  })

  it('keeps workspace controls in General and renders Advanced controls immediately', () => {
    expect(clientEntrySource).not.toContain("hidden={settingsSection !== 'workspace'}")
    expect(clientEntrySource).toContain("className=\"dsh-ig-settings-page dsh-ig-settings-page-general\" hidden={settingsSection !== 'general'}")
    expect(clientEntrySource).toContain("className=\"dsh-ig-settings-page\" hidden={settingsSection !== 'advanced'}")
    expect(clientEntrySource).toContain('{renderProxyPanel()}')
    expect(clientEntrySource).not.toContain('advancedExpanded')
  })

  it('removes card borders around the General provider and timeout fields', () => {
    expect(clientEntrySource).toContain('dsh-ig-settings-page-general')
    expect(PLUGIN_STYLE).toContain('.dsh-ig-settings-page-general>.dsh-ig-field{padding:12px 0;border:0;border-radius:0;background:transparent}')
  })

  it('exposes selection pixel-size UI for single and multiple image selections', () => {
    expect(studioCanvasSource).toContain('dsh-ig-fabric-pixel-size')
    expect(studioCanvasSource).toContain('dsh-ig-fabric-pixel-list')
    expect(studioCanvasSource).toContain('editor.isTransforming()')
    expect(CANVAS_CSS).toContain('.dsh-ig-fabric-pixel-size')
    expect(CANVAS_CSS).toContain('.dsh-ig-fabric-pixel-list')
    // The single-image label sits outside the image's top-right corner, aligned to its right edge.
    expect(CANVAS_CSS).toContain('transform:translateY(-100%)')
    expect(CANVAS_CSS).not.toContain('dsh-ig-fabric-pixel-size{position:absolute;z-index:40;display:inline-flex;align-items:center;height:26px;padding:0 9px;border:1px solid var(--ig-blue-line,#93b4ff);border-radius:7px;background:var(--ig-bg,#fff);color:var(--ig-blue,#2563eb);box-shadow:0 3px 12px rgba(15,23,42,.16);font-size:11px;font-weight:650;cursor:pointer;white-space:nowrap;transform:translateX(-50%)}')
    expect(studioCanvasSource).toContain('pixelLabelLayout(zoom')
  })

  it('scales pixel label typography with canvas zoom within readable bounds', () => {
    expect(pixelLabelFontSize(1)).toBe(11)
    expect(pixelLabelFontSize(2)).toBe(22)
    expect(pixelLabelFontSize(0.3)).toBe(9)
    expect(pixelLabelFontSize(5)).toBe(24)
    expect(pixelLabelFontSize(0.01)).toBeGreaterThanOrEqual(9)
  })

  it('anchors pixel label to the image top-right outside the image and aligns right edges', () => {
    const layout = pixelLabelLayout(1, { x: 640, y: 200 }, 1000)
    expect(layout.right).toBe(360)
    expect(layout.top).toBe(194)
    expect(layout.fontSize).toBe(11)
    // The label's right edge matches the image right edge at every zoom/pan.
    expect(pixelLabelLayout(2, { x: 500, y: 300 }, 1000).right).toBe(500)
    expect(pixelLabelLayout(0.5, { x: 900, y: 100 }, 1000).right).toBe(100)
  })

  it('clamps the label to remain visible when the image right edge is near the viewport edge', () => {
    expect(pixelLabelLayout(1, { x: 1200, y: 100 }, 1000).right).toBe(8)
    expect(pixelLabelLayout(1, { x: 1000, y: 100 }, 1000).right).toBe(8)
  })

  it('does not cap newly landed or imported images to a display-side limit', () => {
    expect(canvasSource).not.toContain('MAX_DISPLAY_SIDE')
    expect(canvasSource).not.toContain('360 / Math.max(naturalW, naturalH)')
    expect(canvasSource).toContain('w: naturalW, h: naturalH')
    expect(canvasSource).toContain('w: width, h: height')
  })

  it('supports dropping local image files onto the gallery', () => {
    const gallerySource = readFileSync(new URL('../src/client/gallery-view.tsx', import.meta.url), 'utf8')
    expect(gallerySource).toContain('handleGalleryDragEnter')
    expect(gallerySource).toContain('onDrop={handleGalleryDrop}')
    expect(gallerySource).toContain("event.dataTransfer.types.includes('Files')")
    expect(gallerySource).toContain('dsh-ig-gallery-drop-overlay')
    expect(PLUGIN_STYLE).toContain('.dsh-ig-gallery-drop-overlay')
  })

  it('allows up to 100 images per gallery import batch', () => {
    const gallerySource = readFileSync(new URL('../src/client/gallery-view.tsx', import.meta.url), 'utf8')
    expect(gallerySource).toContain('.slice(0, 100)')
  })

  it('centers the settings title and keeps proxy mode radios beside Save', () => {
    expect(PLUGIN_STYLE).toContain('.dsh-ig-settings-title-row{display:flex;align-items:center;gap:12px;min-width:0;padding-top:1px;margin-left:auto;margin-right:0}')
    expect(clientEntrySource).toContain('className="dsh-ig-proxy-mode-group" role="radiogroup"')
    expect(clientEntrySource).toContain('className="dsh-ig-btn-secondary dsh-ig-proxy-save"')
    expect(PLUGIN_STYLE).toContain('.dsh-ig-proxy-controls{display:flex;flex:0 1 auto;flex-direction:row;align-items:center;justify-content:flex-end;gap:7px;min-width:0;max-width:100%;flex-wrap:nowrap;margin-left:auto}')
    expect(clientEntrySource.indexOf('className="dsh-ig-proxy-url"')).toBeLessThan(clientEntrySource.indexOf('className="dsh-ig-btn-secondary dsh-ig-proxy-save"'))
    expect(PLUGIN_STYLE).toContain('.dsh-ig-proxy-row{display:flex;align-items:center;justify-content:space-between;gap:6px 16px;flex-wrap:wrap')
    expect(PLUGIN_STYLE).toContain('justify-content:flex-end;gap:7px;min-width:0;max-width:100%;flex-wrap:nowrap;margin-left:auto')
  })
})
