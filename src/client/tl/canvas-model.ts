export type CanvasShapeId = string
export type CanvasAssetId = string
export type CanvasPageId = string
export interface CanvasAsset {
  id: CanvasAssetId
  typeName: 'asset'
  type: 'image'
  meta: Record<string, unknown>
  props: { name: string; src: string | null; w: number; h: number; mimeType: string; isAnimated: boolean; fileSize: number }
}
export interface CanvasShape {
  id: CanvasShapeId
  typeName: 'shape'
  type: string
  x: number
  y: number
  rotation: number
  parentId: CanvasPageId
  index: string
  isLocked: boolean
  opacity: number
  meta: Record<string, unknown>
  props: {
    w: number; h: number; assetId: CanvasAssetId | null; crop: null | { topLeft: { x: number; y: number }; bottomRight: { x: number; y: number } }
    flipX: boolean; flipY: boolean; scale: number; richText?: unknown; geo?: string
    path?: Array<Array<string | number>>; color?: string; fill?: string; strokeWidth?: number
    [key: string]: unknown
  }
}
export type CanvasImageShape = CanvasShape
export type CanvasDrawShape = CanvasShape
export type CanvasCreateShape<T extends CanvasShape = CanvasShape> = Pick<T, 'type'> & Partial<Omit<T, 'type' | 'props'>> & { props?: Partial<T['props']> }
export interface CanvasPage { id: CanvasPageId; name: string }
export interface CanvasDocument {
  version: 1
  shapes: CanvasShape[]
  assets: CanvasAsset[]
  pages: CanvasPage[]
  migrationWarnings?: string[]
  camera?: { x: number; y: number; z: number }
  currentPageId?: CanvasPageId
  /** Selected shapes on currentPageId; omitted by documents saved before selection persistence. */
  selectedShapeIds?: CanvasShapeId[]
}
export interface CanvasBounds {
  x: number; y: number; w: number; h: number; width: number; height: number
  minX: number; minY: number; maxX: number; maxY: number; center: { x: number; y: number }
}
export function canvasBounds(x: number, y: number, w: number, h: number): CanvasBounds {
  return { x, y, w, h, width: w, height: h, minX: x, minY: y, maxX: x + w, maxY: y + h, center: { x: x + w / 2, y: y + h / 2 } }
}
export const createShapeId = (id: string = globalThis.crypto.randomUUID()): CanvasShapeId => `shape:${id}`
export const DefaultColorStyle = 'color'
export const DefaultDashStyle = 'dash'
export const DefaultFillStyle = 'fill'
