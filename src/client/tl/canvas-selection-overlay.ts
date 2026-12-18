import { SelectionForegroundOverlayUtil } from 'tldraw'
import { findAlphaBounds, type NormalizedAlphaBounds } from './image-alpha-bounds.js'

const MAX_ALPHA_SCAN_SIDE = 256
const alphaBoundsBySource = new Map<string, NormalizedAlphaBounds | null>()
const MAX_ALPHA_CACHE_ENTRIES = 100

function cacheAlphaBounds(key: string, bounds: NormalizedAlphaBounds | null): void {
  alphaBoundsBySource.set(key, bounds)
  if (alphaBoundsBySource.size > MAX_ALPHA_CACHE_ENTRIES) {
    const oldest = alphaBoundsBySource.keys().next().value
    if (oldest !== undefined) alphaBoundsBySource.delete(oldest)
  }
}

/** Keep image bounds visible while translating, and mark visible PNG content. */
export class CanvasSelectionForegroundOverlayUtil extends SelectionForegroundOverlayUtil {
  override isActive(): boolean {
    return super.isActive() || this.isTranslatingImages()
  }

  override render(ctx: CanvasRenderingContext2D, overlays: Parameters<SelectionForegroundOverlayUtil['render']>[1]): void {
    super.render(ctx, overlays)
    this.renderSelectedPngContentBounds(ctx)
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

  private renderSelectedPngContentBounds(ctx: CanvasRenderingContext2D): void {
    const selected = this.editor.getSelectedShapes()
    const zoom = this.editor.getZoomLevel()
    ctx.save()
    ctx.strokeStyle = '#737b89'
    ctx.lineWidth = 1 / zoom
    for (const shape of selected) {
      if (shape.type !== 'image') continue
      const asset = shape.props.assetId ? this.editor.getAsset(shape.props.assetId) : null
      if (asset?.type !== 'image' || asset.props.mimeType !== 'image/png') continue
      const image = document.getElementById(shape.id)?.querySelector('img.tl-image')
      if (!(image instanceof HTMLImageElement) || !image.complete || image.naturalWidth === 0 || image.naturalHeight === 0) continue

      const bounds = this.alphaBoundsFor(image)
      if (!bounds || (bounds.left === 0 && bounds.top === 0 && bounds.right === 1 && bounds.bottom === 1)) continue
      const crop = shape.props.crop
      const cropLeft = crop?.topLeft.x ?? 0
      const cropTop = crop?.topLeft.y ?? 0
      const cropRight = crop?.bottomRight.x ?? 1
      const cropBottom = crop?.bottomRight.y ?? 1
      const cropWidth = cropRight - cropLeft
      const cropHeight = cropBottom - cropTop
      if (cropWidth <= 0 || cropHeight <= 0) continue

      let left = (Math.max(bounds.left, cropLeft) - cropLeft) / cropWidth
      let top = (Math.max(bounds.top, cropTop) - cropTop) / cropHeight
      let right = (Math.min(bounds.right, cropRight) - cropLeft) / cropWidth
      let bottom = (Math.min(bounds.bottom, cropBottom) - cropTop) / cropHeight
      if (right <= left || bottom <= top) continue
      if (shape.props.flipX) [left, right] = [1 - right, 1 - left]
      if (shape.props.flipY) [top, bottom] = [1 - bottom, 1 - top]

      const transform = this.editor.getShapePageTransform(shape)
      ctx.save()
      ctx.transform(transform.a, transform.b, transform.c, transform.d, transform.e, transform.f)
      ctx.strokeRect(left * shape.props.w, top * shape.props.h, (right - left) * shape.props.w, (bottom - top) * shape.props.h)
      ctx.restore()
    }
    ctx.restore()
  }

  private alphaBoundsFor(image: HTMLImageElement): NormalizedAlphaBounds | null {
    const key = `${image.currentSrc || image.src}:${image.naturalWidth}x${image.naturalHeight}`
    if (alphaBoundsBySource.has(key)) return alphaBoundsBySource.get(key) ?? null

    const scale = Math.min(1, MAX_ALPHA_SCAN_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
    const width = Math.max(1, Math.round(image.naturalWidth * scale))
    const height = Math.max(1, Math.round(image.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) return null

    try {
      context.drawImage(image, 0, 0, width, height)
      const bounds = findAlphaBounds(context.getImageData(0, 0, width, height).data, width, height)
      cacheAlphaBounds(key, bounds)
      return bounds
    } catch {
      alphaBoundsBySource.set(key, null)
      return null
    }
  }

  private isTranslatingImages(): boolean {
    if (!this.editor.isIn('select.translating')) return false
    const selected = this.editor.getSelectedShapes()
    return selected.length > 0 && selected.every(shape => shape.type === 'image')
  }
}
