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
/**
 * Copy for history and persistence snapshots.
 *
 * Shapes, pages and asset records are copied because hydration and editing
 * mutate them in place; the large image source strings themselves are shared
 * by reference (strings are immutable), so a deep undo stack on an image canvas
 * never duplicates a multi-megabyte base64 payload on each edit.
 */
export function snapshotDocument(document: CanvasDocument): CanvasDocument {
  return {
    ...document,
    shapes: document.shapes.map(shape => ({ ...shape, meta: { ...shape.meta }, props: { ...shape.props } })),
    pages: document.pages.map(page => ({ ...page })),
    assets: document.assets.map(asset => ({ ...asset, meta: { ...asset.meta }, props: { ...asset.props } })),
  }
}
/**
 * Cheap change detector for documents that may inline hundreds of megabytes of
 * image sources. Deep-comparing or JSON-stringifying the whole document costs as
 * much as the payload itself, so asset sources are represented by their length
 * and two short probes instead of their full text.
 */
export function documentSignature(document: CanvasDocument): string {
  const probe = (src: string | null): string => {
    if (src === null) return 'null'
    // Blob keys and URLs are tiny and compared in full; only inline data URLs
    // need the prefix/middle/suffix probe.
    if (!src.startsWith('data:')) return `s:${src}`
    const middle = Math.floor(src.length / 2)
    return `${src.length}:${src.slice(0, 24)}:${src.slice(middle - 12, middle + 12)}:${src.slice(-24)}`
  }
  return JSON.stringify([
    document.currentPageId ?? '',
    // Shape props are serialized in full: they are small (geometry, crop, path)
    // and a drawing or crop change must be detected. Only asset sources — the
    // multi-megabyte part — are reduced to a probe.
    document.shapes.map(shape => [shape.id, shape.parentId, shape.x, shape.y, shape.rotation, shape.opacity, shape.isLocked, shape.index, shape.type, shape.props]),
    document.assets.map(asset => [asset.id, asset.props.name, asset.props.w, asset.props.h, asset.props.mimeType, asset.props.isAnimated, asset.props.fileSize, probe(asset.props.src)]),
    document.pages.map(page => [page.id, page.name]),
    document.selectedShapeIds ?? [],
    document.camera ?? null,
  ])
}
export const createShapeId = (id: string = globalThis.crypto.randomUUID()): CanvasShapeId => `shape:${id}`
export const DefaultColorStyle = 'color'
export const DefaultDashStyle = 'dash'
export const DefaultFillStyle = 'fill'
