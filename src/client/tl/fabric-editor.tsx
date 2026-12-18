import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import { ActiveSelection, Canvas, Ellipse, FabricImage, FabricObject, IText, Line, Path, PencilBrush, Point, Polygon, Rect, StaticCanvas, util } from 'fabric'
import { canvasBounds, createShapeId, type CanvasAsset, type CanvasAssetId, type CanvasBounds, type CanvasCreateShape, type CanvasDocument, type CanvasPage, type CanvasShape, type CanvasShapeId } from './canvas-model.js'
import { loadCanvasDocument, saveCanvasDocument, subscribeCanvasDocument } from './canvas-persistence.js'
import { findAlphaBounds, type NormalizedAlphaBounds } from './image-alpha-bounds.js'
export * from './canvas-model.js'
export type Editor = CanvasEditor
export type TLAssetId = CanvasAssetId
export type TLShapeId = CanvasShapeId
export type TLImageShape = CanvasShape
export type TLDrawShape = CanvasShape
export type TLImageAsset = CanvasAsset
export type TLCreateShapePartial<T extends CanvasShape = CanvasShape> = CanvasCreateShape<T>

type ChangeRecord = CanvasShape | CanvasAsset | (CanvasPage & { typeName: 'page' })
type StoreEvent = { changes: { added: Record<string, ChangeRecord>; removed: Record<string, ChangeRecord>; updated: Record<string, [ChangeRecord, ChangeRecord]> } }
type Handler = (...args: any[]) => any
type HistoryState = 'recording' | 'recordingPreserveRedoStack' | 'paused'
const colors: Record<string, string> = { red: '#ef4444', blue: '#2563eb', black: '#1e293b', green: '#16a34a', yellow: '#eab308', violet: '#8b5cf6', grey: '#737b89', white: '#ffffff' }
const emptyDocument = (): CanvasDocument => ({ version: 1, shapes: [], assets: [], pages: [{ id: 'page:main', name: 'Page 1' }] })
const copy = <T,>(value: T): T => structuredClone(value)
const shapeColor = (shape: CanvasShape): string => colors[shape.props.color ?? 'black'] ?? shape.props.color ?? '#1e293b'
function plainText(value: unknown): string {
  if (typeof value === 'string') return value
  if (!value || typeof value !== 'object') return ''
  const node = value as { text?: string; content?: unknown[] }
  return node.text ?? node.content?.map(plainText).join('') ?? ''
}
function union(bounds: CanvasBounds[]): CanvasBounds | undefined {
  if (!bounds.length) return undefined
  const x = Math.min(...bounds.map(b => b.minX)), y = Math.min(...bounds.map(b => b.minY))
  return canvasBounds(x, y, Math.max(...bounds.map(b => b.maxX)) - x, Math.max(...bounds.map(b => b.maxY)) - y)
}

export class CanvasEditor {
  readonly id = globalThis.crypto.randomUUID()
  readonly canvas: Canvas
  readonly history: { state: HistoryState; flushPendingDiff(): void } = { state: 'recording', flushPendingDiff: () => {} }
  readonly store = {
    allRecords: (): ChangeRecord[] => [...this.document.shapes, ...this.document.assets],
    listen: (listener: (event: StoreEvent) => void, _options?: unknown): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } },
  }
  readonly sideEffects = {
    registerAfterCreateHandler: (_type: string, handler: Handler) => this.register('create', handler),
    registerBeforeDeleteHandler: (_type: string, handler: Handler) => this.register('delete', handler),
    registerBeforeChangeHandler: (_type: string, handler: Handler) => this.register('change', handler),
  }
  private document = emptyDocument()
  private pageId = 'page:main'
  private selectedIds: string[] = []
  private tool = 'select'
  private styles: Record<string, unknown> = { color: 'black', fill: 'none', dash: 'solid', size: 3 }
  private nextOpacity = 1
  private listeners = new Set<(event: StoreEvent) => void>()
  private observers = new Set<() => void>()
  private hooks = { create: new Set<Handler>(), delete: new Set<Handler>(), change: new Set<Handler>() }
  private objects = new Map<string, FabricObject>()
  private objectIds = new WeakMap<FabricObject, string>()
  private renderVersions = new Map<string, number>()
  private pending = new Set<Promise<void>>()
  private undoStack: CanvasDocument[] = []
  private redoStack: CanvasDocument[] = []
  private transaction = 0
  private replaying = false
  private reflecting = false
  private disposed = false
  private persistenceReady = false
  private saveQueue: Promise<void> = Promise.resolve()
  private persistTimer: ReturnType<typeof setTimeout> | undefined
  private stopStorage = () => {}
  private revision = 0
  private gestureStart: Point | null = null
  private panStart: { point: Point; transform: number[] } | null = null
  private spaceDown = false
  private dragging = false
  private alphaCache = new WeakMap<HTMLImageElement, NormalizedAlphaBounds | null>()
  private errorListener: (error: unknown) => void

  constructor(element: HTMLCanvasElement, onError: (error: unknown) => void = console.warn) {
    this.errorListener = onError
    this.canvas = new Canvas(element, { preserveObjectStacking: true, selection: true, fireRightClick: false, stopContextMenu: true, enableRetinaScaling: true })
    FabricObject.ownDefaults.borderColor = '#2563eb'
    FabricObject.ownDefaults.cornerColor = '#ffffff'
    FabricObject.ownDefaults.cornerStrokeColor = '#2563eb'
    FabricObject.ownDefaults.transparentCorners = false
    FabricObject.ownDefaults.cornerSize = 9
    this.bindEvents()
  }
  async initialize(): Promise<void> {
    const document = await loadCanvasDocument()
    if (this.disposed) return
    this.document = copy(document)
    this.pageId = document.pages.some(page => page.id === document.currentPageId) ? document.currentPageId! : document.pages[0]?.id ?? 'page:main'
    this.reflectAll()
    if (document.camera && Number.isFinite(document.camera.x) && Number.isFinite(document.camera.y) && Number.isFinite(document.camera.z) && document.camera.z > 0) {
      this.canvas.setViewportTransform([document.camera.z, 0, 0, document.camera.z, document.camera.x, document.camera.y])
      this.viewportChanged()
    }
    await this.whenRendered()
    if (this.disposed) return
    this.persistenceReady = true
    this.stopStorage = subscribeCanvasDocument(next => {
      if (this.disposed || JSON.stringify(next) === JSON.stringify(this.document)) return
      this.document = copy(next)
      if (next.pages.some(page => page.id === next.currentPageId)) this.pageId = next.currentPageId!
      else if (!next.pages.some(page => page.id === this.pageId)) this.pageId = next.pages[0]?.id ?? 'page:main'
      if (next.camera && Number.isFinite(next.camera.x) && Number.isFinite(next.camera.y) && Number.isFinite(next.camera.z) && next.camera.z > 0) {
        this.canvas.setViewportTransform([next.camera.z, 0, 0, next.camera.z, next.camera.x, next.camera.y])
      }
      this.selectedIds = this.selectedIds.filter(id => next.shapes.some(shape => shape.id === id))
      this.undoStack = []; this.redoStack = []
      this.reflectAll()
      this.emit(true)
    }, this.id)
    this.emit(false)
  }
  getMigrationWarnings(): string[] { return this.document.migrationWarnings ?? [] }
  subscribe = (listener: () => void): (() => void) => { this.observers.add(listener); return () => { this.observers.delete(listener) } }
  getVersion = (): number => this.revision
  private register(kind: keyof typeof this.hooks, handler: Handler): () => void { this.hooks[kind].add(handler); return () => { this.hooks[kind].delete(handler) } }
  private emit(documentChanged: boolean, old?: CanvasShape): void {
    if (this.disposed) return
    this.revision++
    const record = this.document.shapes[0] ?? { id: this.pageId, name: '', typeName: 'page' as const }
    const event: StoreEvent = { changes: { added: {}, removed: {}, updated: documentChanged ? { [record.id]: [old ?? record, record] } : {} } }
    for (const listener of this.listeners) listener(event)
    for (const observer of this.observers) observer()
  }
  private persist(): void {
    if (!this.persistenceReady || this.disposed) return
    if (this.persistTimer !== undefined) clearTimeout(this.persistTimer)
    this.persistTimer = setTimeout(() => {
      this.persistTimer = undefined
      const snapshot = copy(this.document)
      this.saveQueue = this.saveQueue.then(() => saveCanvasDocument(snapshot, this.id)).catch(this.errorListener)
    }, 250)
  }
  private remember(): void {
    if (this.transaction || this.history.state === 'paused' || this.replaying) return
    this.undoStack.push(copy(this.document))
    if (this.undoStack.length > 60) this.undoStack.shift()
    this.redoStack = []
  }
  run<T>(fn: () => T, options?: { history?: string; ignoreShapeLock?: boolean }): T {
    const previous = this.history.state
    if (options?.history === 'ignore') this.history.state = 'paused'
    this.remember()
    this.transaction++
    try { return fn() } finally { this.transaction--; this.history.state = previous; if (!this.transaction) this.persist() }
  }
  undo(): void { this.restoreHistory(this.undoStack, this.redoStack) }
  redo(): void { this.restoreHistory(this.redoStack, this.undoStack) }
  private restoreHistory(from: CanvasDocument[], to: CanvasDocument[]): void {
    if (this.history.state === 'paused') return
    const next = from.pop()
    if (!next) return
    to.push(copy(this.document)); this.replaying = true
    try { this.document = next; this.selectNone(); this.reflectAll(); this.emit(true); this.persist() } finally { this.replaying = false }
  }
  isReplayingHistory(): boolean { return this.replaying }
  clearHistory(): void { this.undoStack = []; this.redoStack = [] }
  getCurrentPageId(): string { return this.pageId }
  getPages(): CanvasPage[] { return this.document.pages }
  addPage(): void {
    this.remember()
    const page = { id: `page:${crypto.randomUUID()}`, name: `Page ${this.document.pages.length + 1}` }
    this.document.pages.push(page); this.setCurrentPage(page.id); this.persist(); this.emit(true)
  }
  deletePage(id: string): void {
    if (this.document.pages.length < 2) return
    this.remember(); this.document.pages = this.document.pages.filter(page => page.id !== id)
    this.document.shapes = this.document.shapes.filter(shape => shape.parentId !== id)
    if (this.pageId === id) this.pageId = this.document.pages[0]!.id
    this.reflectAll(); this.persist(); this.emit(true)
  }
  setCurrentPage(id: string): void { if (!this.document.pages.some(page => page.id === id)) return; this.pageId = id; this.document.currentPageId = id; this.selectedIds = []; this.reflectAll(); this.persist(); this.emit(false) }
  getPageShapeIds(id: string): Set<string> { return new Set(this.document.shapes.filter(shape => shape.parentId === id).map(shape => shape.id)) }
  getCurrentPageShapes(): CanvasShape[] { return this.document.shapes.filter(shape => shape.parentId === this.pageId) }
  getShape(id: string): CanvasShape | undefined { return this.document.shapes.find(shape => shape.id === id) }
  getAsset(id: string): CanvasAsset | undefined { return this.document.assets.find(asset => asset.id === id) }
  getAssets(): CanvasAsset[] { return this.document.assets }
  createAssets(assets: CanvasAsset[]): void {
    this.remember()
    for (const asset of assets) { const i = this.document.assets.findIndex(a => a.id === asset.id); if (i < 0) this.document.assets.push(copy(asset)); else this.document.assets[i] = copy(asset) }
    this.persist(); this.emit(true)
  }
  deleteAssets(assets: CanvasAsset[]): void { this.document.assets = this.document.assets.filter(asset => !assets.some(a => a.id === asset.id)); this.persist(); this.emit(true) }
  async resolveAssetUrl(id: string, _options?: unknown): Promise<string | null> { return this.getAsset(id)?.props.src ?? null }
  createShape(input: CanvasCreateShape): void { this.createShapes([input]) }
  createShapes(inputs: CanvasCreateShape[]): void {
    this.remember()
    for (const input of inputs) {
      if (input.id && this.getShape(input.id)) continue
      const shape: CanvasShape = {
        id: input.id ?? createShapeId(), typeName: 'shape', type: input.type, x: input.x ?? 0, y: input.y ?? 0,
        rotation: input.rotation ?? 0, parentId: input.parentId ?? this.pageId, index: input.index ?? `${Date.now()}-${this.document.shapes.length}`,
        isLocked: input.isLocked ?? false, opacity: input.opacity ?? this.nextOpacity, meta: copy(input.meta ?? {}),
        props: { w: 200, h: 120, assetId: null, crop: null, flipX: false, flipY: false, scale: 1, color: String(this.styles.color), fill: String(this.styles.fill), strokeWidth: Number(this.styles.size), ...input.props },
      }
      this.document.shapes.push(shape)
      for (const handler of this.hooks.create) handler(shape, 'user')
      this.reflect(this.getShape(shape.id) ?? shape)
    }
    this.persist(); this.emit(true)
  }
  updateShape(input: Pick<CanvasShape, 'id'> & Partial<Omit<CanvasShape, 'props'>> & { props?: Partial<CanvasShape['props']> }): void {
    const previous = this.getShape(input.id)
    if (!previous) return
    let next: CanvasShape = { ...previous, ...input, props: { ...previous.props, ...input.props } }
    for (const handler of this.hooks.change) next = handler(previous, next, 'user') ?? next
    if (next === previous) { this.reflect(previous); return }
    this.remember()
    this.document.shapes[this.document.shapes.indexOf(previous)] = next
    this.reflect(next); this.persist(); this.emit(true, previous)
  }
  deleteShape(id: string): void { this.deleteShapes([id]) }
  deleteShapes(ids: string[]): void {
    const removable = new Set(ids.filter(id => { const shape = this.getShape(id); return shape && ![...this.hooks.delete].some(handler => handler(shape, 'user') === false) }))
    if (!removable.size) return
    this.remember()
    this.document.shapes = this.document.shapes.filter(shape => !removable.has(shape.id))
    this.selectedIds = this.selectedIds.filter(id => !removable.has(id))
    for (const id of removable) this.removeObject(id)
    this.syncSelection(); this.persist(); this.emit(true)
  }
  select(...ids: string[]): void { this.selectedIds = ids.filter(id => this.getShape(id)?.parentId === this.pageId); this.syncSelection(); this.emit(false) }
  selectNone(): void { this.select() }
  getSelectedShapeIds(): string[] { return [...this.selectedIds] }
  getSelectedShapes(): CanvasShape[] { return this.selectedIds.map(id => this.getShape(id)).filter((shape): shape is CanvasShape => !!shape) }
  getCurrentToolId(): string { return this.tool }
  setCurrentTool(tool: string): void {
    this.tool = tool; this.canvas.isDrawingMode = tool === 'draw' || tool === 'highlight'
    this.canvas.selection = tool === 'select'; this.canvas.skipTargetFind = tool !== 'select'
    this.canvas.defaultCursor = tool === 'hand' ? 'grab' : tool === 'select' ? 'default' : 'crosshair'
    if (this.canvas.isDrawingMode) {
      const brush = new PencilBrush(this.canvas); brush.color = colors[String(this.styles.color)] ?? String(this.styles.color)
      brush.width = Number(this.styles.size) || 3; this.canvas.freeDrawingBrush = brush
      this.selectNone()
    }
    this.emit(false)
  }
  isIn(state: string): boolean { return state === 'select.idle' ? this.tool === 'select' && !this.dragging : state === 'select.translating' ? this.dragging : this.tool === state }
  getInstanceState(): { stylesForNextShape: Record<string, unknown>; opacityForNextShape: number } { return { stylesForNextShape: this.styles, opacityForNextShape: this.nextOpacity } }
  updateInstanceState(state: { stylesForNextShape?: Record<string, unknown>; isGridMode?: boolean }, _options?: unknown): void { if (state.stylesForNextShape) this.styles = state.stylesForNextShape; this.emit(false) }
  setStyleForNextShapes(style: string, value: unknown, _options?: unknown): void { this.styles[style] = value; if (this.canvas.isDrawingMode) this.setCurrentTool(this.tool) }
  setOpacityForNextShapes(value: number, _options?: unknown): void { this.nextOpacity = value }
  setBrushWidth(value: number): void { this.styles.size = value; if (this.canvas.freeDrawingBrush) this.canvas.freeDrawingBrush.width = value }
  complete(): void { this.gestureStart = null; this.panStart = null; this.dragging = false; this.setCurrentTool('select') }
  getZoomLevel(): number { return this.canvas.getZoom() }
  getViewportScreenBounds(): CanvasBounds { return canvasBounds(0, 0, this.canvas.width, this.canvas.height) }
  getViewportPageBounds(): CanvasBounds {
    const v = this.canvas.viewportTransform, z = this.getZoomLevel()
    return canvasBounds(-v[4] / z, -v[5] / z, this.canvas.width / z, this.canvas.height / z)
  }
  pageToViewport(point: { x: number; y: number }): { x: number; y: number } { return util.transformPoint(new Point(point.x, point.y), this.canvas.viewportTransform) }
  getShapePageBounds(id: string): CanvasBounds | undefined {
    const object = this.objects.get(id)
    if (object) { const r = object.getBoundingRect(); return canvasBounds(r.left, r.top, r.width, r.height) }
    const shape = this.getShape(id); return shape ? canvasBounds(shape.x, shape.y, shape.props.w, shape.props.h) : undefined
  }
  getSelectionPageBounds(): CanvasBounds | undefined { return union(this.selectedIds.map(id => this.getShapePageBounds(id)).filter((b): b is CanvasBounds => !!b)) }
  getShapeGeometry(shape: CanvasShape): { bounds: CanvasBounds } { return { bounds: canvasBounds(0, 0, 2 * shape.props.scale, 2 * shape.props.scale) } }
  setCamera(camera: { x: number; y: number; z: number }): void { this.document.camera = { ...camera }; this.canvas.setViewportTransform([camera.z, 0, 0, camera.z, camera.x, camera.y]); this.viewportChanged(); this.persist() }
  centerOnPoint(point: { x: number; y: number }, _options?: unknown): void { const z = this.getZoomLevel(); this.setCamera({ x: this.canvas.width / 2 - point.x * z, y: this.canvas.height / 2 - point.y * z, z }) }
  zoomToBounds(bounds: { x: number; y: number; w: number; h: number }, options?: { inset?: number; animation?: unknown }): void {
    const inset = options?.inset ?? 48
    const z = Math.max(0.02, Math.min(4, (this.canvas.width - inset * 2) / Math.max(1, bounds.w), (this.canvas.height - inset * 2) / Math.max(1, bounds.h)))
    this.canvas.setZoom(z); this.centerOnPoint({ x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 })
  }
  zoomToSelection(_options?: unknown): void { const b = this.getSelectionPageBounds(); if (b) this.zoomToBounds(b) }
  zoomToFit(): void { const b = union(this.getCurrentPageShapes().map(s => this.getShapePageBounds(s.id)).filter((v): v is CanvasBounds => !!v)); if (b) this.zoomToBounds(b); else this.setCamera({ x: 0, y: 0, z: 1 }) }
  zoomBy(factor: number): void { this.canvas.zoomToPoint(new Point(this.canvas.width / 2, this.canvas.height / 2), Math.min(8, Math.max(0.02, this.getZoomLevel() * factor))); this.document.camera = { x: this.canvas.viewportTransform[4]!, y: this.canvas.viewportTransform[5]!, z: this.getZoomLevel() }; this.viewportChanged(); this.persist() }
  resize(width: number, height: number): void { this.canvas.setDimensions({ width: Math.max(1, width), height: Math.max(1, height) }); this.viewportChanged() }
  private viewportChanged(): void {
    const container = this.canvas.wrapperEl.parentElement?.parentElement
    if (container) { const z = this.getZoomLevel(), v = this.canvas.viewportTransform; container.style.backgroundSize = `${24 * z}px ${24 * z}px`; container.style.backgroundPosition = `${v[4]}px ${v[5]}px` }
    this.canvas.requestRenderAll(); this.emit(false)
  }
  private removeObject(id: string): void { this.renderVersions.set(id, (this.renderVersions.get(id) ?? 0) + 1); const object = this.objects.get(id); if (object) { this.reflecting = true; this.canvas.remove(object); this.reflecting = false; this.objects.delete(id) } }
  private reflectAll(): void {
    this.reflecting = true; this.canvas.discardActiveObject(); this.canvas.clear(); this.objects.clear(); this.reflecting = false
    for (const shape of this.getCurrentPageShapes()) this.reflect(shape)
  }
  private reflect(shape: CanvasShape): void {
    if (shape.parentId !== this.pageId || this.disposed) return
    this.removeObject(shape.id)
    const version = this.renderVersions.get(shape.id) ?? 0
    const task = this.makeObject(shape).then(object => {
      if (this.disposed || this.renderVersions.get(shape.id) !== version || this.getShape(shape.id) !== shape || shape.parentId !== this.pageId) return
      this.objects.set(shape.id, object); this.objectIds.set(object, shape.id)
      this.reflecting = true; this.canvas.add(object)
      const index = this.getCurrentPageShapes().findIndex(s => s.id === shape.id)
      this.canvas.moveObjectTo(object, index); this.reflecting = false
      this.syncSelection(); this.canvas.requestRenderAll()
    }).catch(this.errorListener)
    this.pending.add(task); void task.finally(() => this.pending.delete(task))
  }
  private async makeObject(shape: CanvasShape): Promise<FabricObject> {
    const p = shape.props
    const options = { left: shape.x, top: shape.y, angle: shape.rotation * 180 / Math.PI, originX: 'left' as const, originY: 'top' as const, opacity: shape.opacity, selectable: !shape.isLocked, evented: !shape.isLocked, lockMovementX: shape.isLocked, lockMovementY: shape.isLocked, flipX: p.flipX, flipY: p.flipY, stroke: shapeColor(shape), strokeWidth: p.strokeWidth ?? 2, fill: p.fill === 'none' || !p.fill ? 'transparent' : p.fill === 'solid' ? shapeColor(shape) : p.fill }
    let object: FabricObject
    if (shape.type === 'image') {
      const asset = p.assetId ? this.getAsset(p.assetId) : undefined
      if (!asset?.props.src) throw new Error('original-unavailable')
      const image = await FabricImage.fromURL(asset.props.src)
      const crop = p.crop
      const left = crop?.topLeft.x ?? 0, top = crop?.topLeft.y ?? 0, right = crop?.bottomRight.x ?? 1, bottom = crop?.bottomRight.y ?? 1
      const w = image.width * (right - left), h = image.height * (bottom - top)
      image.set({ ...options, strokeWidth: 0, cropX: image.width * left, cropY: image.height * top, width: w, height: h, scaleX: p.w / Math.max(1, w), scaleY: p.h / Math.max(1, h) })
      return image
    }
    if (shape.type === 'draw' || shape.type === 'highlight') {
      object = new Path((p.path ?? [['M', 0, 0], ['L', 1, 1]]) as any, { ...options, fill: '', strokeLineCap: 'round', strokeLineJoin: 'round', strokeWidth: p.strokeWidth ?? p.scale * 2 })
    } else if (shape.type === 'text' || shape.type === 'note') {
      object = new IText(plainText(p.richText) || 'Text', { ...options, fill: shapeColor(shape), strokeWidth: 0, fontSize: Number(p.fontSize) || 24, fontFamily: 'sans-serif', width: p.w })
    } else if (shape.type === 'arrow' || shape.type === 'line') {
      object = p.path ? new Path(p.path as any, options) : new Line([0, 0, p.w, p.h], options)
    } else if (shape.type === 'group') {
      object = new Rect({ ...options, width: p.w, height: p.h, visible: false, selectable: false, evented: false })
    } else if (p.geo === 'ellipse' || p.geo === 'oval') {
      object = new Ellipse({ ...options, rx: p.w / 2, ry: p.h / 2 })
    } else if (p.geo === 'triangle') {
      object = new Polygon([{ x: p.w / 2, y: 0 }, { x: p.w, y: p.h }, { x: 0, y: p.h }], options)
    } else {
      object = new Rect({ ...options, width: p.w, height: p.h, rx: shape.type === 'note' ? 8 : 0 })
    }
    if ((shape.type === 'draw' || shape.type === 'line' || shape.type === 'arrow') && object.width > 0 && object.height > 0) object.set({ scaleX: p.w / object.width, scaleY: p.h / object.height })
    return object
  }
  private syncSelection(): void {
    this.reflecting = true; this.canvas.discardActiveObject()
    const objects = this.selectedIds.map(id => this.objects.get(id)).filter((o): o is FabricObject => !!o)
    if (objects.length === 1) this.canvas.setActiveObject(objects[0]!)
    else if (objects.length > 1) this.canvas.setActiveObject(new ActiveSelection(objects, { canvas: this.canvas }))
    this.reflecting = false; this.canvas.requestRenderAll()
  }
  private bindEvents(): void {
    const selected = (): void => {
      if (this.reflecting) return
      this.selectedIds = this.canvas.getActiveObjects().map(o => this.objectIds.get(o)).filter((id): id is string => !!id)
      this.emit(false)
    }
    this.canvas.on('selection:created', selected); this.canvas.on('selection:updated', selected); this.canvas.on('selection:cleared', selected)
    this.canvas.on('object:modified', event => {
      if (this.reflecting || !event.target) return
      const objects = event.target instanceof ActiveSelection ? event.target.getObjects() : [event.target]
      const updates = objects.map(object => {
        const id = this.objectIds.get(object), shape = id ? this.getShape(id) : undefined
        if (!shape) return null
        const matrix = object.calcTransformMatrix(), transform = util.qrDecompose(matrix)
        const width = Math.abs(object.width * transform.scaleX), height = Math.abs(object.height * transform.scaleY)
        const radians = transform.angle * Math.PI / 180
        return { id: shape.id, x: transform.translateX - Math.cos(radians) * width / 2 + Math.sin(radians) * height / 2, y: transform.translateY - Math.sin(radians) * width / 2 - Math.cos(radians) * height / 2, rotation: radians, props: { w: width, h: height, flipX: object.flipX, flipY: object.flipY, ...(object instanceof IText ? { richText: object.text } : {}) } }
      }).filter((v): v is NonNullable<typeof v> => !!v)
      this.run(() => { for (const update of updates) this.updateShape(update) })
      this.dragging = false
    })
    this.canvas.on('object:moving', () => { this.dragging = true; this.canvas.requestRenderAll(); this.emit(false) })
    this.canvas.on('text:editing:exited', event => {
      const id = this.objectIds.get(event.target)
      if (id) this.updateShape({ id, props: { richText: event.target.text } })
    })
    this.canvas.on('path:created', event => {
      const path = event.path
      this.reflecting = true; this.canvas.remove(path); this.reflecting = false
      this.createShape({ type: this.tool === 'highlight' ? 'highlight' : 'draw', x: path.left, y: path.top, opacity: this.nextOpacity,
        props: { w: path.width, h: path.height, path: (path as Path).path as Array<Array<string | number>>, scale: 1, strokeWidth: path.strokeWidth, color: String(this.styles.color) } })
    })
    this.canvas.on('mouse:wheel', event => {
      const e = event.e; e.preventDefault(); e.stopPropagation()
      if (e.ctrlKey || e.metaKey) this.canvas.zoomToPoint(event.viewportPoint, Math.max(0.02, Math.min(8, this.getZoomLevel() * Math.pow(0.998, e.deltaY))))
      else this.canvas.relativePan(new Point(-e.deltaX, -e.deltaY))
      this.document.camera = { x: this.canvas.viewportTransform[4]!, y: this.canvas.viewportTransform[5]!, z: this.getZoomLevel() }
      this.viewportChanged(); this.persist()
    })
    this.canvas.on('mouse:down', event => {
      const e = event.e as MouseEvent
      this.canvas.wrapperEl.parentElement?.focus({ preventScroll: true })
      if (this.tool === 'hand' || this.spaceDown || e.button === 1) {
        this.panStart = { point: event.viewportPoint, transform: [...this.canvas.viewportTransform] }
        this.canvas.selection = false; this.canvas.skipTargetFind = true; return
      }
      if (!['select', 'draw', 'highlight'].includes(this.tool)) this.gestureStart = event.scenePoint
    })
    this.canvas.on('mouse:move', event => {
      if (!this.panStart) return
      const { point, transform } = this.panStart
      this.canvas.setViewportTransform([transform[0]!, 0, 0, transform[3]!, transform[4]! + event.viewportPoint.x - point.x, transform[5]! + event.viewportPoint.y - point.y]); this.viewportChanged()
    })
    this.canvas.on('mouse:up', event => {
      this.dragging = false
      if (this.panStart) {
        this.panStart = null; this.canvas.selection = this.tool === 'select'; this.canvas.skipTargetFind = this.tool !== 'select'
        this.document.camera = { x: this.canvas.viewportTransform[4]!, y: this.canvas.viewportTransform[5]!, z: this.getZoomLevel() }; this.persist(); return
      }
      const start = this.gestureStart; this.gestureStart = null
      if (start) {
        const point = event.scenePoint, tool = this.tool, dx = point.x - start.x, dy = point.y - start.y
        const id = createShapeId(), w = Math.max(24, Math.abs(dx)), h = Math.max(24, Math.abs(dy))
        const arrowPath: Array<Array<string | number>> = [['M', dx < 0 ? w : 0, dy < 0 ? h : 0], ['L', dx < 0 ? 0 : w, dy < 0 ? 0 : h]]
        if (tool === 'arrow') {
          const x = dx < 0 ? 0 : w, y = dy < 0 ? 0 : h, angle = Math.atan2(dy, dx)
          arrowPath.push(['M', x - 16 * Math.cos(angle - 0.5), y - 16 * Math.sin(angle - 0.5)], ['L', x, y], ['L', x - 16 * Math.cos(angle + 0.5), y - 16 * Math.sin(angle + 0.5)])
        }
        this.createShape({ id, type: tool === 'text' || tool === 'note' ? tool : tool === 'arrow' || tool === 'line' ? tool : 'geo', x: Math.min(start.x, point.x), y: Math.min(start.y, point.y), props: { w, h, geo: tool, ...(tool === 'text' || tool === 'note' ? { richText: tool === 'note' ? 'Note' : 'Text' } : {}), ...(tool === 'arrow' || tool === 'line' ? { path: arrowPath } : {}) } })
        this.setCurrentTool('select'); this.select(id)
      }
      this.emit(false)
    })
    this.canvas.on('after:render', () => this.renderImageBounds())
  }
  handleKeyDown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null
    if (target?.closest('input,textarea,select,[contenteditable=true]') || (this.canvas.getActiveObject() instanceof IText && (this.canvas.getActiveObject() as IText).isEditing)) return
    const modifier = event.ctrlKey || event.metaKey
    if (event.code === 'Space') { this.spaceDown = true; this.canvas.skipTargetFind = true; event.preventDefault() }
    if (modifier && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? this.redo() : this.undo() }
    else if (modifier && event.key.toLowerCase() === 'y') { event.preventDefault(); this.redo() }
    else if (modifier && event.key.toLowerCase() === 'a') { event.preventDefault(); this.select(...this.getCurrentPageShapes().filter(s => !s.isLocked).map(s => s.id)) }
    else if (modifier && event.key.toLowerCase() === 'd') { event.preventDefault(); this.duplicateSelection() }
    else if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); this.deleteShapes(this.getSelectedShapes().filter(s => !s.isLocked).map(s => s.id)) }
    else if (event.key === 'Escape') { this.complete(); this.selectNone() }
    else if (!modifier && !event.altKey) {
      const tools: Record<string, string> = { v: 'select', h: 'hand', p: 'draw', t: 'text', r: 'rectangle', o: 'ellipse', a: 'arrow' }
      if (tools[event.key.toLowerCase()]) this.setCurrentTool(tools[event.key.toLowerCase()]!)
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault(); const amount = event.shiftKey ? 10 : 1
        this.run(() => { for (const shape of this.getSelectedShapes().filter(s => !s.isLocked)) this.updateShape({ id: shape.id, x: shape.x + (event.key === 'ArrowLeft' ? -amount : event.key === 'ArrowRight' ? amount : 0), y: shape.y + (event.key === 'ArrowUp' ? -amount : event.key === 'ArrowDown' ? amount : 0) }) })
      }
    }
  }
  handleKeyUp(event: KeyboardEvent): void { if (event.code === 'Space') { this.spaceDown = false; this.canvas.skipTargetFind = this.tool !== 'select' } }
  duplicateSelection(): void {
    const ids: string[] = []
    this.run(() => { for (const shape of this.getSelectedShapes()) { const id = createShapeId(); ids.push(id); this.createShape({ ...copy(shape), id, x: shape.x + 24, y: shape.y + 24, meta: { ...shape.meta, galleryId: undefined } }) } })
    this.select(...ids)
  }
  private renderImageBounds(): void {
    const ctx = this.canvas.contextContainer, z = this.getZoomLevel()
    ctx.save(); const v = this.canvas.viewportTransform; ctx.transform(...v)
    for (const shape of this.getSelectedShapes()) {
      const object = this.objects.get(shape.id)
      if (!(object instanceof FabricImage)) continue
      ctx.save(); ctx.transform(...object.calcTransformMatrix())
      const scale = Math.max(0.0001, Math.abs(object.scaleX)), line = 1 / z / scale
      ctx.strokeStyle = '#2563eb'; ctx.lineWidth = line * 1.5; ctx.strokeRect(-object.width / 2, -object.height / 2, object.width, object.height)
      const asset = shape.props.assetId ? this.getAsset(shape.props.assetId) : undefined
      const image = object.getElement()
      if (asset?.props.mimeType === 'image/png' && image instanceof HTMLImageElement && image.complete) {
        const bounds = this.alphaBounds(image)
        if (bounds) {
          const crop = shape.props.crop, l = crop?.topLeft.x ?? 0, t = crop?.topLeft.y ?? 0, r = crop?.bottomRight.x ?? 1, b = crop?.bottomRight.y ?? 1
          const cropWidth = r - l, cropHeight = b - t
          let left = (Math.max(l, bounds.left) - l) / cropWidth, top = (Math.max(t, bounds.top) - t) / cropHeight
          let right = (Math.min(r, bounds.right) - l) / cropWidth, bottom = (Math.min(b, bounds.bottom) - t) / cropHeight
          if (shape.props.flipX) [left, right] = [1 - right, 1 - left]
          if (shape.props.flipY) [top, bottom] = [1 - bottom, 1 - top]
          if (cropWidth > 0 && cropHeight > 0 && right > left && bottom > top && (left > 0 || top > 0 || right < 1 || bottom < 1)) { ctx.strokeStyle = '#737b89'; ctx.lineWidth = line; ctx.strokeRect((left - 0.5) * object.width, (top - 0.5) * object.height, (right - left) * object.width, (bottom - top) * object.height) }
        }
      }
      ctx.restore()
    }
    ctx.restore()
  }
  private alphaBounds(image: HTMLImageElement): NormalizedAlphaBounds | null {
    if (this.alphaCache.has(image)) return this.alphaCache.get(image) ?? null
    const scale = Math.min(1, 256 / Math.max(image.naturalWidth, image.naturalHeight)), element = document.createElement('canvas')
    element.width = Math.max(1, Math.round(image.naturalWidth * scale)); element.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const ctx = element.getContext('2d', { willReadFrequently: true }); if (!ctx) return null
    let bounds = null
    try { ctx.drawImage(image, 0, 0, element.width, element.height); bounds = findAlphaBounds(ctx.getImageData(0, 0, element.width, element.height).data, element.width, element.height) } catch { /* Cross-origin legacy images cannot expose pixels. */ }
    this.alphaCache.set(image, bounds); return bounds
  }
  async whenRendered(): Promise<void> { while (this.pending.size) await Promise.all([...this.pending]) }
  async toImageDataUrl(shapes: Array<CanvasShape | string>, options: { format?: 'png' | 'jpeg'; scale?: number; quality?: number; background?: boolean; padding?: number; pixelRatio?: number; bounds?: { x: number; y: number; w: number; h: number } }): Promise<{ url: string }> {
    await this.whenRendered()
    const records = shapes.map(shape => typeof shape === 'string' ? this.getShape(shape) : shape).filter((s): s is CanvasShape => !!s)
    const bounds = options.bounds ?? union(records.map(s => this.getShapePageBounds(s.id)).filter((b): b is CanvasBounds => !!b))
    if (!bounds) throw new Error('preview-export-failed')
    const padding = options.padding ?? 0, scale = options.scale ?? 1
    const width = Math.max(1, Math.ceil((bounds.w + padding * 2) * scale)), height = Math.max(1, Math.ceil((bounds.h + padding * 2) * scale))
    if (width > 16384 || height > 16384 || width * height > 67_108_864) throw new Error('preview-too-large')
    const surface = new StaticCanvas(document.createElement('canvas'), { width, height, enableRetinaScaling: false, backgroundColor: options.background ? '#ffffff' : '' })
    try {
      for (const shape of records) surface.add(await this.makeObject(shape))
      surface.setViewportTransform([scale, 0, 0, scale, (-bounds.x + padding) * scale, (-bounds.y + padding) * scale]); surface.renderAll()
      return { url: surface.toDataURL({ format: options.format ?? 'png', quality: options.quality ?? 1, multiplier: 1 }) }
    } finally { await surface.dispose() }
  }
  async toImage(shapes: Array<CanvasShape | string>, options: Parameters<CanvasEditor['toImageDataUrl']>[1]): Promise<{ blob: Blob }> {
    const { url } = await this.toImageDataUrl(shapes, options); return { blob: await (await fetch(url)).blob() }
  }
  async dispose(): Promise<void> {
    if (this.persistTimer !== undefined) {
      clearTimeout(this.persistTimer); this.persistTimer = undefined
      if (this.persistenceReady) {
        const snapshot = copy(this.document)
        this.saveQueue = this.saveQueue.then(() => saveCanvasDocument(snapshot, this.id)).catch(this.errorListener)
      }
    }
    this.disposed = true; this.stopStorage(); this.listeners.clear(); this.observers.clear(); this.renderVersions.clear()
    await this.saveQueue; await this.canvas.dispose()
  }
}
const EditorContext = createContext<CanvasEditor | null>(null)
export function CanvasEditorProvider({ editor, children }: { editor: CanvasEditor; children: ReactNode }) { return <EditorContext.Provider value={editor}>{children}</EditorContext.Provider> }
export function useEditor(): CanvasEditor { const editor = useContext(EditorContext); if (!editor) throw new Error('Canvas editor unavailable'); return editor }
export function useValue<T>(_name: string, read: () => T, _dependencies: unknown[]): T { const editor = useEditor(); useSyncExternalStore(editor.subscribe, editor.getVersion, editor.getVersion); return read() }
