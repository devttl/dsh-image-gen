import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { StudioCanvasGate } from '../src/client/tl/studio-canvas-gate.js'

function render(loading: boolean): string {
  return renderToStaticMarkup(createElement(
    StudioCanvasGate,
    { loading, loadingLabel: 'Loading canvas…' },
    createElement('span', { id: 'editor' }, 'editor'),
  ))
}

describe('studio canvas loading gate', () => {
  it('keeps the editor unmounted while loading and exposes the loading status', () => {
    const html = render(true)
    expect(html).toContain('Loading canvas…')
    expect(html).toContain('role="status"')
    expect(html).not.toContain('id="editor"')
  })

  it('renders only the editor once ready without requiring license configuration', () => {
    const html = render(false)
    expect(html).toBe('<span id="editor">editor</span>')
    expect(html).not.toContain('Loading canvas…')
  })
})
