import type { CanvasEditor } from './fabric-editor.js'

/** Fabric renderer draws selection bounds and transparent-image extents in its render hook. */
export function installCanvasSelectionOverlay(editor: CanvasEditor): () => void {
  editor.canvas.requestRenderAll()
  return () => editor.canvas.requestRenderAll()
}
