import type { CanvasEditor } from './fabric-editor.js'

export function applyBrandTheme(editor: CanvasEditor): void {
  editor.canvas.backgroundColor = document.body.hasAttribute('data-ds-dark-theme') ? '#111827' : '#f8fafc'
  editor.canvas.requestRenderAll()
}
export function syncTldrawThemeWithHost(editor: CanvasEditor): () => void {
  const observer = new MutationObserver(() => applyBrandTheme(editor))
  observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
  applyBrandTheme(editor)
  return () => observer.disconnect()
}
