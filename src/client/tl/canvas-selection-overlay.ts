import { SelectionForegroundOverlayUtil } from 'tldraw'

/** Keep image bounds visible while the selection is being translated. */
export class CanvasSelectionForegroundOverlayUtil extends SelectionForegroundOverlayUtil {
  override isActive(): boolean {
    return super.isActive() || this.isTranslatingImages()
  }

  override render(ctx: CanvasRenderingContext2D, overlays: Parameters<SelectionForegroundOverlayUtil['render']>[1]): void {
    super.render(ctx, overlays)
    if (!this.isTranslatingImages()) return

    const bounds = this.editor.getSelectionRotatedPageBounds()
    if (!bounds) return

    const zoom = this.editor.getZoomLevel()
    const rotation = this.editor.getSelectionRotation()
    const theme = this.editor.getCurrentTheme().colors[this.editor.getColorMode()]
    ctx.save()
    ctx.translate(bounds.x, bounds.y)
    ctx.rotate(rotation)
    ctx.strokeStyle = theme.selectionStroke
    ctx.lineWidth = 1.5 / zoom
    ctx.strokeRect(0, 0, bounds.width, bounds.height)
    ctx.restore()
  }

  private isTranslatingImages(): boolean {
    if (!this.editor.isIn('select.translating')) return false
    const selected = this.editor.getSelectedShapes()
    return selected.length > 0 && selected.every(shape => shape.type === 'image')
  }
}
