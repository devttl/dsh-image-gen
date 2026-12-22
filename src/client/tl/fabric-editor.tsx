import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react'
import { ActiveSelection, Canvas, Ellipse, FabricImage, FabricObject, Group, IText, Line, Path, PencilBrush, Point, Polygon, Rect, StaticCanvas, Textbox, util } from 'fabric'
import { canvasBounds, createShapeId, documentSignature, snapshotDocument, type CanvasAsset, type CanvasAssetId, type CanvasBounds, type CanvasCreateShape, type CanvasDocument, type CanvasPage, type CanvasShape, type CanvasShapeId } from './canvas-model.js'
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
type Snap = { target: number; edge: number; other: CanvasBounds }
type SnapCandidate = Snap & { delta: number }
function snapAxis(edges: number[], others: CanvasBounds[], axis: 'x' | 'y', zoom: number, held?: Snap): Snap | undefined {
  // Keep the held guide until the pointer has moved outside the larger release
  // radius. A fresh candidate only engages inside the smaller capture radius.
  if (held && Math.abs(held.target - edges[held.edge]!) * zoom <= 5) return held
  let best: Snap | undefined, distance = 4 / zoom
  for (const other of others) {
    const lines = axis === 'x' ? [other.minX, other.center.x, other.maxX] : [other.minY, other.center.y, other.maxY]
    for (const target of lines) for (const [edge, value] of edges.entries()) {
      const delta = Math.abs(target - value)
      if (delta < distance) { distance = delta; best = { target, edge, other } }
    }
  }
  return best
}
const colors: Record<string, string> = { red: '#ef4444', blue: '#2563eb', black: '#1e293b', green: '#16a34a', yellow: '#eab308', violet: '#8b5cf6', grey: '#737b89', white: '#ffffff' }
const emptyDocument = (): CanvasDocument => ({ version: 1, shapes: [], assets: [], pages: [{ id: 'page:main', name: 'Page 1' }] })
const copy = <T,>(value: T): T => structuredClone(value)
const shapeColor = (shape: CanvasShape): string => colors[shape.props.color ?? 'black'] ?? shape.props.color ?? '#1e293b'
function withAlpha(color: string, alpha: number): string {
  if (/^#[0-9a-f]{6}$/i.test(color)) return `${color}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`
  if (/^#[0-9a-f]{3}$/i.test(color)) return `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`
  return color
}
function shapeFill(shape: CanvasShape): string {
  const fill = shape.props.fill
  if (!fill || fill === 'none') return 'transparent'
  if (fill === 'solid') return shapeColor(shape)
  if (fill === 'semi') return withAlpha(shapeColor(shape), 0.35)
  if (fill === 'pattern') return withAlpha(shapeColor(shape), 0.65)
  return String(fill)
}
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
  private transforming = false
  private erasing = false
  private previewObject: FabricObject | null = null
  private previewVersion = 0
  private viewportFrame: number | undefined = undefined
  private snapGuides: Array<{ axis: 'x' | 'y'; position: number; start: number; end: number }> = []
  private activeSnap: { x?: Snap | undefined; y?: Snap | undefined } = {}
  private snapDragAnchor: { target: FabricObject; pointer: Point; left: number; top: number } | null = null
  private clipboard: CanvasShape[] = []
  private alphaCache = new WeakMap<HTMLImageElement, NormalizedAlphaBounds | null>()
  private errorListener: (error: unknown) => void
  private persistenceStatusListener: (error: unknown | null) => void

  constructor(element: HTMLCanvasElement, onError: (error: unknown) => void = console.warn, onPersistenceStatus: (error: unknown | null) => void = error => { if (error !== null) onError(error) }) {
    this.errorListener = onError
    this.persistenceStatusListener = onPersistenceStatus
    this.canvas = new Canvas(element, { preserveObjectStacking: true, selection: true, fireRightClick: false, stopContextMenu: true, enableRetinaScaling: true, perPixelTargetFind: true, targetFindTolerance: 0 })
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
    this.document = snapshotDocument(document)
    this.pageId = document.pages.some(page => page.id === document.currentPageId) ? document.currentPageId! : document.pages[0]?.id ?? 'page:main'
    this.selectedIds = (document.selectedShapeIds ?? []).filter(id => this.getShape(id)?.parentId === this.pageId)
    if (this.selectedIds.length !== (document.selectedShapeIds ?? []).length) this.document.selectedShapeIds = [...this.selectedIds]
    this.reflectAll()
    if (document.camera && Number.isFinite(document.camera.x) && Number.isFinite(document.camera.y) && Number.isFinite(document.camera.z) && document.camera.z > 0) {
      this.canvas.setViewportTransform([document.camera.z, 0, 0, document.camera.z, document.camera.x, document.camera.y])
      this.viewportChanged()
    }
    await this.whenRendered()
    if (this.disposed) return
    this.persistenceReady = true
    this.stopStorage = subscribeCanvasDocument(next => {
      // Signatures, not full serialization: a canvas with inlined originals can
      // be far too large to stringify twice on every cross-tab notification.
      if (this.disposed || documentSignature(next) === documentSignature(this.document)) return
      this.document = snapshotDocument(next)
      if (next.pages.some(page => page.id === next.currentPageId)) this.pageId = next.currentPageId!
      else if (!next.pages.some(page => page.id === this.pageId)) this.pageId = next.pages[0]?.id ?? 'page:main'
      if (next.camera && Number.isFinite(next.camera.x) && Number.isFinite(next.camera.y) && Number.isFinite(next.camera.z) && next.camera.z > 0) {
        this.canvas.setViewportTransform([next.camera.z, 0, 0, next.camera.z, next.camera.x, next.camera.y])
      }
      this.selectedIds = (next.selectedShapeIds ?? []).filter(id => next.shapes.some(shape => shape.id === id && shape.parentId === this.pageId))
      if (this.selectedIds.length !== (next.selectedShapeIds ?? []).length) this.document.selectedShapeIds = [...this.selectedIds]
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
      const snapshot = snapshotDocument(this.document)
      this.saveQueue = this.saveQueue.then(() => saveCanvasDocument(snapshot, this.id)).then(() => {
        this.persistenceStatusListener(null)
      }).catch(error => {
        this.persistenceStatusListener(error)
        this.errorListener(error)
      })
    }, 250)
  }
  private remember(): void {
    if (this.transaction || this.history.state === 'paused' || this.replaying) return
    this.undoStack.push(snapshotDocument(this.document))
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
    to.push(snapshotDocument(this.document)); this.replaying = true
    try {
      this.document = next; this.pageId = next.currentPageId ?? next.pages[0]!.id
      this.selectNone(); this.reflectAll(); this.emit(true); this.persist()
    } finally { this.replaying = false }
  }
  isReplayingHistory(): boolean { return this.replaying }
  clearHistory(): void { this.undoStack = []; this.redoStack = [] }
  canUndo(): boolean { return this.undoStack.length > 0 }
  canRedo(): boolean { return this.redoStack.length > 0 }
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
    if (this.pageId === id) {
      this.pageId = this.document.pages[0]!.id; this.document.currentPageId = this.pageId
      this.selectedIds = []; this.document.selectedShapeIds = []
    }
    this.reflectAll(); this.persist(); this.emit(true)
  }
  setCurrentPage(id: string): void {
    if (!this.document.pages.some(page => page.id === id)) return
    this.pageId = id; this.document.currentPageId = id; this.selectedIds = []; this.document.selectedShapeIds = []
    this.reflectAll(); this.persist(); this.emit(false)
  }
  renamePage(id: string, name: string): void {
    const page = this.document.pages.find(candidate => candidate.id === id)
    if (!page) return
    const nextName = name.trim()
    if (!nextName || page.name === nextName) return
    this.remember()
    page.name = nextName
    this.persist()
    this.emit(true)
  }
  getPageShapeIds(id: string): Set<string> { return new Set(this.document.shapes.filter(shape => shape.parentId === id).map(shape => shape.id)) }
  getCurrentPageShapes(): CanvasShape[] { return this.document.shapes.filter(shape => shape.parentId === this.pageId) }
  getShape(id: string): CanvasShape | undefined { return this.document.shapes.find(shape => shape.id === id) }
  getAsset(id: string): CanvasAsset | undefined { return this.document.assets.find(asset => asset.id === id) }
  getAssets(): CanvasAsset[] { return this.document.assets }
  createAssets(assets: CanvasAsset[]): void {
    this.remember()
    // Assets hold the full inlined image source. A structuredClone here would
    // duplicate every payload (and again for the undo snapshot); copying the
    // mutable records keeps the caller's object from aliasing ours.
    for (const asset of assets) {
      const stored: CanvasAsset = { ...asset, meta: { ...asset.meta }, props: { ...asset.props } }
      const i = this.document.assets.findIndex(a => a.id === asset.id)
      if (i < 0) this.document.assets.push(stored); else this.document.assets[i] = stored
    }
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
        props: { w: 200, h: 120, assetId: null, crop: null, flipX: false, flipY: false, scale: 1, color: String(this.styles.color), fill: String(this.styles.fill), dash: String(this.styles.dash ?? 'solid'), strokeWidth: Number(this.styles.size), ...input.props },
      }
      this.document.shapes.push(shape)
      for (const handler of this.hooks.create) handler(shape, 'user')
      this.reflect(this.getShape(shape.id) ?? shape)
    }
    this.persist(); this.emit(true)
  }
  updateShape(input: Pick<CanvasShape, 'id'> & Partial<Omit<CanvasShape, 'props'>> & { props?: Partial<CanvasShape['props']> }): void {
    this.commitShape(input, false)
  }
  private commitShape(input: Parameters<CanvasEditor['updateShape']>[0], alreadyMoved: boolean): void {
    const previous = this.getShape(input.id)
    if (!previous) return
    const proposed = { ...previous, ...input, props: { ...previous.props, ...input.props } }
    let next: CanvasShape = proposed
    for (const handler of this.hooks.change) next = handler(previous, next, 'user') ?? next
    if (next === previous) { this.reflect(previous); return }
    this.remember()
    this.document.shapes[this.document.shapes.indexOf(previous)] = next
    if (!alreadyMoved || next !== proposed) this.reflect(next)
    this.persist(); this.emit(true, previous)
  }
  deleteShape(id: string): void { this.deleteShapes([id]) }
  deleteShapes(ids: string[]): void {
    const removable = new Set(ids.filter(id => { const shape = this.getShape(id); return shape && ![...this.hooks.delete].some(handler => handler(shape, 'user') === false) }))
    if (!removable.size) return
    this.remember()
    this.document.shapes = this.document.shapes.filter(shape => !removable.has(shape.id))
    this.selectedIds = this.selectedIds.filter(id => !removable.has(id))
    this.document.selectedShapeIds = [...this.selectedIds]
    for (const id of removable) this.removeObject(id)
    this.syncSelection(); this.persist(); this.emit(true)
  }
  select(...ids: string[]): void {
    this.selectedIds = [...new Set(ids.filter(id => this.getShape(id)?.parentId === this.pageId))]
    this.document.selectedShapeIds = [...this.selectedIds]
    this.syncSelection(); this.persist(); this.emit(false)
  }
  selectNone(): void { this.select() }
  /** Clear the live selection while a sidebar is hidden, retaining its saved IDs for return. */
  clearRuntimeSelection(): void { this.selectedIds = []; this.syncSelection(); this.emit(false) }
  /** Restore the current page's last saved selection after a hidden tab becomes visible. */
  restorePersistedSelection(): void { this.select(...(this.document.selectedShapeIds ?? [])) }
  getSelectedShapeIds(): string[] { return [...this.selectedIds] }
  getSelectedShapes(): CanvasShape[] { return this.selectedIds.map(id => this.getShape(id)).filter((shape): shape is CanvasShape => !!shape) }
  getShapeIdAtEvent(event: MouseEvent): string | undefined {
    const target = this.canvas.findTarget(event)?.target
    if (!target) return undefined
    return this.objectIds.get(target)
  }
  reorderSelection(direction: 'front' | 'back' | 'forward' | 'backward'): void {
    const ids = new Set(this.getSelectedShapes().filter(s => !s.isLocked).map(s => s.id))
    if (!ids.size) return
    const page = this.getCurrentPageShapes(), ordered = [...page]
    const reverse = direction === 'front' || direction === 'forward'
    if (reverse) ordered.reverse()
    if (direction === 'front' || direction === 'back') ordered.sort((a, b) => Number(ids.has(b.id)) - Number(ids.has(a.id)))
    else for (let i = 1; i < ordered.length; i++) {
      const a = ordered[i - 1]!, b = ordered[i]!
      if (!ids.has(a.id) && ids.has(b.id)) { ordered[i - 1] = b; ordered[i] = a }
    }
    if (reverse) ordered.reverse()
    if (ordered.every((shape, i) => page[i] === shape)) return
    this.remember()
    let position = 0
    this.document.shapes = this.document.shapes.map(shape => shape.parentId === this.pageId ? ordered[position++]! : shape)
    ordered.forEach((shape, index) => {
      shape.index = `a${String(index).padStart(10, '0')}`
      const object = this.objects.get(shape.id)
      if (object) this.canvas.moveObjectTo(object, index)
    })
    this.canvas.requestRenderAll(); this.persist(); this.emit(true)
  }
  moveSelectionToPage(pageId?: string): void {
    const selected = this.getSelectedShapes().filter(shape => !shape.isLocked)
    if (!selected.length || pageId === this.pageId || (pageId && !this.document.pages.some(page => page.id === pageId))) return
    this.run(() => {
      if (!pageId) this.addPage()
      const destination = pageId ?? this.pageId
      for (const shape of selected) this.updateShape({ id: shape.id, parentId: destination })
      if (pageId) this.setCurrentPage(pageId)
      this.select(...selected.map(shape => shape.id))
    })
  }
  getCurrentToolId(): string { return this.tool }
  setCurrentTool(tool: string): void {
    if (tool !== this.tool) {
      this.gestureStart = null
      this.clearGesturePreview()
      this.clearSnapGuides()
    }
    this.tool = tool; this.canvas.isDrawingMode = tool === 'draw' || tool === 'highlight'
    this.canvas.selection = tool === 'select'; this.canvas.skipTargetFind = tool !== 'select'
    this.canvas.defaultCursor = tool === 'hand' ? 'grab' : tool === 'select' ? 'default' : 'crosshair'
    if (tool !== 'erase') this.erasing = false
    if (this.canvas.isDrawingMode) {
      const brush = new PencilBrush(this.canvas); brush.color = colors[String(this.styles.color)] ?? String(this.styles.color)
      brush.width = Number(this.styles.size) || 3; this.canvas.freeDrawingBrush = brush
      this.selectNone()
    }
    this.emit(false)
  }
  isIn(state: string): boolean { return state === 'select.idle' ? this.tool === 'select' && !this.dragging : state === 'select.translating' ? this.dragging : this.tool === state }
  isTransforming(): boolean { return this.transforming || this.dragging }
  getInstanceState(): { stylesForNextShape: Record<string, unknown>; opacityForNextShape: number } { return { stylesForNextShape: this.styles, opacityForNextShape: this.nextOpacity } }
  updateInstanceState(state: { stylesForNextShape?: Record<string, unknown>; isGridMode?: boolean }, _options?: unknown): void { if (state.stylesForNextShape) this.styles = state.stylesForNextShape; this.emit(false) }
  setStyleForNextShapes(style: string, value: unknown, _options?: unknown): void { this.styles[style] = value; if (this.canvas.isDrawingMode) this.setCurrentTool(this.tool) }
  setOpacityForNextShapes(value: number, _options?: unknown): void { this.nextOpacity = value }
  setBrushWidth(value: number): void { this.styles.size = value; if (this.canvas.freeDrawingBrush) this.canvas.freeDrawingBrush.width = value; this.emit(false) }
  applyStyle(style: string, value: unknown): void {
    if (style === 'strokeWidth') this.setBrushWidth(Number(value))
    else if (style === 'color' || style === 'fill' || style === 'dash') this.setStyleForNextShapes(style, value)
    else if (style === 'opacity') this.setOpacityForNextShapes(Number(value))
    const selected = this.getSelectedShapes().filter(shape => !shape.isLocked)
    if (!selected.length) return
    this.run(() => {
      for (const shape of selected) {
        if (style === 'opacity') this.updateShape({ id: shape.id, opacity: Number(value) })
        else this.updateShape({ id: shape.id, props: { [style]: value } })
      }
    })
  }
  complete(): void { this.gestureStart = null; this.panStart = null; this.dragging = false; this.clearGesturePreview(); this.clearSnapGuides(); this.setCurrentTool('select') }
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
  alignSelection(mode: 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom'): void {
    const selected = this.getSelectedShapes()
    const movable = selected.filter(shape => !shape.isLocked)
    if (selected.length < 2 || movable.length === 0) return
    const bounds = selected.map(shape => this.getShapePageBounds(shape.id)).filter((value): value is CanvasBounds => !!value)
    if (!bounds.length) return
    const left = Math.min(...bounds.map(value => value.minX)), right = Math.max(...bounds.map(value => value.maxX))
    const top = Math.min(...bounds.map(value => value.minY)), bottom = Math.max(...bounds.map(value => value.maxY))
    const centerX = (left + right) / 2, centerY = (top + bottom) / 2
    this.run(() => {
      for (const shape of movable) {
        const current = this.getShapePageBounds(shape.id)
        if (!current) continue
        let dx = 0, dy = 0
        if (mode === 'left') dx = left - current.minX
        else if (mode === 'centerX') dx = centerX - (current.minX + current.maxX) / 2
        else if (mode === 'right') dx = right - current.maxX
        else if (mode === 'top') dy = top - current.minY
        else if (mode === 'centerY') dy = centerY - (current.minY + current.maxY) / 2
        else if (mode === 'bottom') dy = bottom - current.maxY
        if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6) this.updateShape({ id: shape.id, x: shape.x + dx, y: shape.y + dy })
      }
    })
  }
  matchSelectionSize(mode: 'width' | 'height' | 'both' | 'fit'): void {
    const selected = this.getSelectedShapes()
    if (selected.length < 2) return
    const measured = selected.map(shape => ({ shape, bounds: this.getShapePageBounds(shape.id) })).filter((entry): entry is { shape: CanvasShape; bounds: CanvasBounds } => !!entry.bounds)
    if (measured.length < 2) return
    // UI layers are usually the same canvas size; the largest selected layer is
    // the natural reference (for example the background beneath transparent art).
    const reference = measured.reduce((best, entry) => (entry.bounds.w * entry.bounds.h > best.bounds.w * best.bounds.h ? entry : best), measured[0]!)
    const targetW = reference.bounds.w, targetH = reference.bounds.h
    this.run(() => {
      for (const { shape, bounds } of measured) {
        if (shape.id === reference.shape.id || shape.isLocked) continue
        const props: Partial<CanvasShape['props']> = {}
        let x = shape.x, y = shape.y
        if (mode === 'width' || mode === 'both' || mode === 'fit') { props.w = targetW; x += reference.bounds.minX - bounds.minX }
        if (mode === 'height' || mode === 'both' || mode === 'fit') { props.h = targetH; y += reference.bounds.minY - bounds.minY }
        if (Object.keys(props).length) this.updateShape({ id: shape.id, x, y, props })
      }
    })
  }
  autoAlignSelection(): void {
    const selected = this.getSelectedShapes()
    const movable = selected.filter(shape => !shape.isLocked)
    if (selected.length < 2 || movable.length === 0) return
    const measured = selected.map(shape => ({ shape, bounds: this.getShapePageBounds(shape.id) })).filter((entry): entry is { shape: CanvasShape; bounds: CanvasBounds } => !!entry.bounds)
    if (measured.length < 2) return
    // Auto-align uses the largest layer as the reference, but only moves the
    // other layers to its center. Keep each layer's displayed size, crop and
    // rotation unchanged; resizing remains an explicit Match width/height action.
    const reference = measured.reduce((best, entry) => (entry.bounds.w * entry.bounds.h > best.bounds.w * best.bounds.h ? entry : best), measured[0]!)
    const referenceCenter = reference.bounds.center
    this.run(() => {
      for (const { shape, bounds } of measured) {
        if (shape.id === reference.shape.id || shape.isLocked) continue
        const dx = referenceCenter.x - bounds.center.x, dy = referenceCenter.y - bounds.center.y
        if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6) this.updateShape({ id: shape.id, x: shape.x + dx, y: shape.y + dy })
      }
    })
  }
  getShapeGeometry(shape: CanvasShape): { bounds: CanvasBounds } { return { bounds: canvasBounds(0, 0, 2 * shape.props.scale, 2 * shape.props.scale) } }
  setCamera(camera: { x: number; y: number; z: number }): void { this.document.camera = { ...camera }; this.canvas.setViewportTransform([camera.z, 0, 0, camera.z, camera.x, camera.y]); this.viewportChanged(); this.persist() }
  centerOnPoint(point: { x: number; y: number }, _options?: unknown): void { const z = this.getZoomLevel(); this.setCamera({ x: this.canvas.width / 2 - point.x * z, y: this.canvas.height / 2 - point.y * z, z }) }
  zoomToBounds(bounds: { x: number; y: number; w: number; h: number }, options?: { inset?: number; animation?: unknown }): void {
    const inset = options?.inset ?? 48
    const z = Math.max(0.02, Math.min(4, (this.canvas.width - inset * 2) / Math.max(1, bounds.w), (this.canvas.height - inset * 2) / Math.max(1, bounds.h)))
    this.canvas.setZoom(z); this.centerOnPoint({ x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 })
  }
  zoomToSelection(_options?: unknown): void { const b = this.getSelectionPageBounds(); if (b) this.zoomToBounds(b) }
  zoomToFit(): void {
    // When the user has an active selection, fitting the entire page can make
    // the selected image tiny. Prefer the selection bounds; without a
    // selection, fit all content on the current page as before.
    const bounds = this.getSelectionPageBounds()
      ?? union(this.getCurrentPageShapes().map(shape => this.getShapePageBounds(shape.id)).filter((value): value is CanvasBounds => !!value))
    if (bounds) this.zoomToBounds(bounds)
    else this.setCamera({ x: 0, y: 0, z: 1 })
  }
  zoomBy(factor: number): void { this.canvas.zoomToPoint(new Point(this.canvas.width / 2, this.canvas.height / 2), Math.min(8, Math.max(0.02, this.getZoomLevel() * factor))); this.document.camera = { x: this.canvas.viewportTransform[4]!, y: this.canvas.viewportTransform[5]!, z: this.getZoomLevel() }; this.viewportChanged(); this.persist() }
  setZoom(level: number): void {
    const next = Math.min(8, Math.max(0.02, Number.isFinite(level) ? level : 1))
    this.canvas.zoomToPoint(new Point(this.canvas.width / 2, this.canvas.height / 2), next)
    this.document.camera = { x: this.canvas.viewportTransform[4]!, y: this.canvas.viewportTransform[5]!, z: this.getZoomLevel() }
    this.viewportChanged(); this.persist()
  }
  resize(width: number, height: number): void { this.canvas.setDimensions({ width: Math.max(1, width), height: Math.max(1, height) }); this.viewportChanged() }
  private viewportChanged(notify: 'now' | 'frame' = 'now'): void {
    const container = this.canvas.wrapperEl.parentElement?.parentElement
    if (container) { const z = this.getZoomLevel(), v = this.canvas.viewportTransform; container.style.backgroundSize = `${24 * z}px ${24 * z}px`; container.style.backgroundPosition = `${v[4]}px ${v[5]}px` }
    this.canvas.requestRenderAll()
    if (notify === 'now') { this.flushViewportNotify(); return }
    // Hand/wheel panning fires at pointer frequency, sometimes more than once
    // per display frame. Fabric repaints on its own; the store notification only
    // moves React-rendered overlays and the zoom readout, so coalesce bursts
    // into at most one notification per frame instead of re-rendering the whole
    // toolbar for every pointer sample.
    // Without a display loop (tests, non-browser hosts) fall back to immediate
    // delivery so callers never depend on a frame that will never arrive.
    if (typeof requestAnimationFrame !== 'function') { this.emit(false); return }
    if (this.viewportFrame !== undefined) return
    this.viewportFrame = requestAnimationFrame(() => {
      this.viewportFrame = undefined
      if (!this.disposed) this.emit(false)
    })
  }
  /** Deliver any coalesced viewport notification immediately (e.g. on mouse-up). */
  private flushViewportNotify(): void {
    if (this.viewportFrame !== undefined && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.viewportFrame)
    }
    this.viewportFrame = undefined
    this.emit(false)
  }
  private removeObject(id: string): void { this.renderVersions.set(id, (this.renderVersions.get(id) ?? 0) + 1); const object = this.objects.get(id); if (object) { this.reflecting = true; this.canvas.remove(object); this.reflecting = false; this.objects.delete(id) } }
  private reflectAll(): void {
    this.gestureStart = null
    this.clearGesturePreview()
    this.clearSnapGuides()
    this.reflecting = true; this.canvas.discardActiveObject(); this.canvas.clear(); this.objects.clear(); this.reflecting = false
    for (const shape of this.getCurrentPageShapes()) this.reflect(shape)
  }
  private clearGesturePreview(): void {
    this.previewVersion++
    if (!this.previewObject) return
    this.reflecting = true
    this.canvas.remove(this.previewObject)
    this.previewObject = null
    this.reflecting = false
    this.canvas.requestRenderAll()
  }
  private setGesturePreview(object: FabricObject): void {
    if (this.disposed || !this.gestureStart) return
    if (this.previewObject) {
      this.reflecting = true
      this.canvas.remove(this.previewObject)
      this.reflecting = false
    }
    object.set({ selectable: false, evented: false, hasControls: false, lockMovementX: true, lockMovementY: true })
    this.previewObject = object
    this.reflecting = true
    this.canvas.add(object)
    this.reflecting = false
    this.canvas.requestRenderAll()
  }
  private updateGesturePreview(point: Point): void {
    const start = this.gestureStart
    if (!start || this.disposed) return
    const version = ++this.previewVersion
    const shape = this.gestureShape(start, point, this.tool)
    void this.makeObject(shape).then(object => {
      if (this.disposed || version !== this.previewVersion || !this.gestureStart) return
      this.setGesturePreview(object)
    }).catch(error => this.errorListener(error))
  }
  private gestureShape(start: Point, point: Point, tool: string): CanvasShape {
    const dx = point.x - start.x, dy = point.y - start.y
    const w = Math.max(24, Math.abs(dx)), h = Math.max(24, Math.abs(dy))
    const isText = tool === 'text' || tool === 'note'
    const isLine = tool === 'arrow' || tool === 'line'
    let linePath: Array<Array<string | number>> | undefined
    let lineX = Math.min(start.x, point.x), lineY = Math.min(start.y, point.y)
    let lineW = w, lineH = h
    if (isLine) {
      const rawPath: Array<Array<string | number>> = [['M', start.x, start.y], ['L', point.x, point.y]]
      if (tool === 'arrow') {
        const distance = Math.hypot(dx, dy)
        const angle = Math.atan2(dy, dx)
        const head = Math.min(16, Math.max(6, distance * 0.35))
        rawPath.push(
          ['M', point.x - head * Math.cos(angle - 0.5), point.y - head * Math.sin(angle - 0.5)],
          ['L', point.x, point.y],
          ['L', point.x - head * Math.cos(angle + 0.5), point.y - head * Math.sin(angle + 0.5)],
        )
      }
      const points = rawPath.filter(command => command.length >= 3)
      const xs = points.map(command => Number(command[1])), ys = points.map(command => Number(command[2]))
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
      lineX = minX; lineY = minY; lineW = Math.max(1, maxX - minX); lineH = Math.max(1, maxY - minY)
      linePath = rawPath.map(command => command.length >= 3
        ? [command[0]!, Number(command[1]) - minX, Number(command[2]) - minY]
        : [command[0]!])
    }
    return {
      id: createShapeId(), typeName: 'shape', type: tool === 'frame' ? 'frame' : isText ? tool : isLine ? tool : 'geo',
      x: isLine ? lineX : Math.min(start.x, point.x), y: isLine ? lineY : Math.min(start.y, point.y), rotation: 0, parentId: this.pageId,
      index: `${Date.now()}-${this.document.shapes.length}`, isLocked: false, opacity: this.nextOpacity, meta: {},
      props: {
        w: isLine ? lineW : w, h: isLine ? lineH : h, assetId: null, crop: null, flipX: false, flipY: false, scale: 1,
        color: String(this.styles.color), fill: String(this.styles.fill), dash: String(this.styles.dash ?? 'solid'),
        strokeWidth: Number(this.styles.size), geo: tool === 'frame' ? 'rectangle' : tool,
        ...(isText ? { richText: tool === 'note' ? 'Note' : 'Text' } : {}),
        ...(linePath ? { path: linePath } : {}),
      },
    }
  }
  private reflect(shape: CanvasShape): void {
    if (shape.parentId !== this.pageId || this.disposed) return
    this.removeObject(shape.id)
    const version = this.renderVersions.get(shape.id) ?? 0
    const task = this.makeObject(shape).then(object => {
      if (this.disposed || this.renderVersions.get(shape.id) !== version || this.getShape(shape.id) !== shape || shape.parentId !== this.pageId) return
      this.objects.set(shape.id, object); this.registerObjectIds(object, shape.id)
      this.reflecting = true; this.canvas.add(object)
      const index = this.getCurrentPageShapes().findIndex(s => s.id === shape.id)
      this.canvas.moveObjectTo(object, index); this.reflecting = false
      this.syncSelection(); this.canvas.requestRenderAll()
    }).catch(this.errorListener)
    this.pending.add(task); void task.finally(() => this.pending.delete(task))
  }
  private registerObjectIds(object: FabricObject, id: string): void {
    this.objectIds.set(object, id)
    if (object instanceof Group) for (const child of object.getObjects()) this.objectIds.set(child, id)
  }
  private async makeObject(shape: CanvasShape): Promise<FabricObject> {
    const p = shape.props
    const dashArray = p.dash === 'dashed' ? [8, 6] : p.dash === 'dotted' ? [1, 5] : undefined
    // Fabric includes strokeWidth in origin calculations. Use the geometric center
    // so a stroked path or shape lands exactly on its document top-left bounds.
    const options = { left: shape.x + p.w / 2, top: shape.y + p.h / 2, angle: shape.rotation * 180 / Math.PI, originX: 'center' as const, originY: 'center' as const, opacity: shape.opacity, selectable: !shape.isLocked, evented: !shape.isLocked, lockMovementX: shape.isLocked, lockMovementY: shape.isLocked, flipX: p.flipX, flipY: p.flipY, stroke: shapeColor(shape), strokeWidth: p.strokeWidth ?? 2, fill: shapeFill(shape), ...(dashArray ? { strokeDashArray: dashArray } : {}) }
    let object: FabricObject
    if (shape.type === 'image') {
      const asset = p.assetId ? this.getAsset(p.assetId) : undefined
      if (!asset?.props.src) throw new Error('original-unavailable')
      const image = await FabricImage.fromURL(asset.props.src, { crossOrigin: 'anonymous' })
      const crop = p.crop
      const left = crop?.topLeft.x ?? 0, top = crop?.topLeft.y ?? 0, right = crop?.bottomRight.x ?? 1, bottom = crop?.bottomRight.y ?? 1
      const w = image.width * (right - left), h = image.height * (bottom - top)
      image.set({ ...options, strokeWidth: 0, perPixelTargetFind: true, cropX: image.width * left, cropY: image.height * top, width: w, height: h, scaleX: p.w / Math.max(1, w), scaleY: p.h / Math.max(1, h) })
      return image
    }
    if (shape.type === 'draw' || shape.type === 'highlight') {
      object = new Path((p.path ?? [['M', 0, 0], ['L', 1, 1]]) as any, { ...options, fill: '', strokeLineCap: 'round', strokeLineJoin: 'round', strokeWidth: p.strokeWidth ?? p.scale * 2 })
    } else if (shape.type === 'note') {
      // Keep the note's paper, border, and editable content together while
      // retaining one selectable/movable Fabric object for the editor.
      const padding = 10
      const backgroundFill = p.fill === 'none' || !p.fill ? '#fff7a8' : shapeFill(shape)
      const background = new Rect({ left: 0, top: 0, originX: 'left', originY: 'top', width: p.w, height: p.h, fill: backgroundFill, stroke: shapeColor(shape), strokeWidth: p.strokeWidth ?? 2, ...(dashArray ? { strokeDashArray: dashArray } : {}), rx: 8, ry: 8 })
      const text = new Textbox(plainText(p.richText) || 'Note', { left: padding, top: padding, originX: 'left', originY: 'top', width: Math.max(1, p.w - padding * 2), fill: '#1e293b', strokeWidth: 0, fontSize: Number(p.fontSize) || 24, fontFamily: 'sans-serif', editable: true })
      object = new Group([background, text], { ...options, left: shape.x, top: shape.y, originX: 'left', originY: 'top', stroke: '', strokeWidth: 0, subTargetCheck: true, interactive: true })
    } else if (shape.type === 'text') {
      object = new IText(plainText(p.richText) || 'Text', { ...options, left: shape.x, top: shape.y, originX: 'left', originY: 'top', fill: shapeColor(shape), strokeWidth: 0, fontSize: Number(p.fontSize) || 24, fontFamily: 'sans-serif', width: p.w })
    } else if (shape.type === 'arrow' || shape.type === 'line') {
      object = p.path ? new Path(p.path as any, { ...options, fill: 'transparent' }) : new Line([0, 0, p.w, p.h], { ...options, fill: 'transparent' })
    } else if (shape.type === 'group') {
      object = new Rect({ ...options, width: p.w, height: p.h, visible: false, selectable: false, evented: false })
    } else if (p.geo === 'ellipse' || p.geo === 'oval') {
      object = new Ellipse({ ...options, rx: p.w / 2, ry: p.h / 2 })
    } else if (p.geo === 'triangle') {
      object = new Polygon([{ x: p.w / 2, y: 0 }, { x: p.w, y: p.h }, { x: 0, y: p.h }], options)
    } else if (p.geo === 'diamond') {
      object = new Polygon([{ x: p.w / 2, y: 0 }, { x: p.w, y: p.h / 2 }, { x: p.w / 2, y: p.h }, { x: 0, y: p.h / 2 }], options)
    } else if (p.geo === 'parallelogram') {
      object = new Polygon([{ x: p.w * 0.25, y: 0 }, { x: p.w, y: 0 }, { x: p.w * 0.75, y: p.h }, { x: 0, y: p.h }], options)
    } else if (p.geo === 'star' || p.geo === 'hexagon' || p.geo === 'pentagon') {
      const points = p.geo === 'star' ? 10 : p.geo === 'hexagon' ? 6 : 5
      const vertices = Array.from({ length: points }, (_, index) => {
        const angle = -Math.PI / 2 + index * (Math.PI * 2 / points)
        const radius = p.geo === 'star' ? (index % 2 === 0 ? 0.5 : 0.22) : 0.5
        return { x: p.w / 2 + Math.cos(angle) * p.w * radius, y: p.h / 2 + Math.sin(angle) * p.h * radius }
      })
      object = new Polygon(vertices, options)
    } else if (p.geo === 'pill') {
      const radius = Math.min(p.w, p.h) / 2
      object = new Rect({ ...options, width: p.w, height: p.h, rx: radius, ry: radius })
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
      this.document.selectedShapeIds = [...this.selectedIds]
      this.persist()
      this.emit(false)
    }
    this.canvas.on('selection:created', selected); this.canvas.on('selection:updated', selected); this.canvas.on('selection:cleared', selected)
    this.canvas.on('object:modified', event => {
      if (this.reflecting || !event.target) return
      this.clearSnapGuides()
      const objects = event.target instanceof ActiveSelection ? event.target.getObjects() : [event.target]
      if (event.action === 'drag' && event.transform) {
        // Replacing an already positioned object blanks images while they decode
        // and breaks the transform of an active selection.
        const dx = event.target.left - event.transform.original.left, dy = event.target.top - event.transform.original.top
        if (dx || dy) this.run(() => {
          for (const object of objects) {
            const id = this.objectIds.get(object), shape = id && this.getShape(id)
            if (shape) this.commitShape({ id: shape.id, x: shape.x + dx, y: shape.y + dy }, true)
          }
        })
        this.dragging = false
        this.transforming = false
        return
      }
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
      this.transforming = false
    })
    this.canvas.on('object:moving', event => {
      const started = !this.dragging
      this.dragging = true
      this.transforming = true
      this.snapMovingTarget(event.target, event.e)
      if (started) this.emit(false)
    })
    this.canvas.on('object:scaling', () => { if (!this.transforming) { this.transforming = true; this.emit(false) } })
    this.canvas.on('object:rotating', () => { if (!this.transforming) { this.transforming = true; this.emit(false) } })
    this.canvas.on('text:editing:exited', event => {
      const id = this.objectIds.get(event.target)
      if (id) this.updateShape({ id, props: { richText: event.target.text } })
    })
    this.canvas.on('mouse:dblclick', event => {
      const subTargets = (event as unknown as { subTargets?: FabricObject[] }).subTargets
      const target = subTargets?.find(object => object instanceof IText) ?? event.target
      if (!(target instanceof IText) || !target.editable) return
      target.enterEditing()
      target.selectAll()
      this.canvas.requestRenderAll()
    })
    this.canvas.on('path:created', event => {
      const path = event.path
      const width = path.width * Math.abs(path.scaleX), height = path.height * Math.abs(path.scaleY)
      const x = path.left - width / 2, y = path.top - height / 2
      this.reflecting = true; this.canvas.remove(path); this.reflecting = false
      this.createShape({ type: this.tool === 'highlight' ? 'highlight' : 'draw', x, y, opacity: this.nextOpacity,
        props: { w: width, h: height, path: (path as Path).path as Array<Array<string | number>>, scale: 1, strokeWidth: path.strokeWidth, color: String(this.styles.color) } })
    })
    this.canvas.on('mouse:wheel', event => {
      const e = event.e; e.preventDefault(); e.stopPropagation()
      const zooming = e.ctrlKey || e.metaKey
      if (zooming) this.canvas.zoomToPoint(event.viewportPoint, Math.max(0.02, Math.min(8, this.getZoomLevel() * Math.pow(0.998, e.deltaY))))
      else this.canvas.relativePan(new Point(-e.deltaX, -e.deltaY))
      this.document.camera = { x: this.canvas.viewportTransform[4]!, y: this.canvas.viewportTransform[5]!, z: this.getZoomLevel() }
      // Zooming needs an immediate repaint of the zoom readout; panning only
      // moves the canvas, so coalesce its subscriber notifications instead of
      // re-rendering the toolbar once per wheel tick.
      this.viewportChanged(zooming ? 'now' : 'frame')
      this.persist()
    })
    this.canvas.on('mouse:down', event => {
      const e = event.e as MouseEvent
      if (e.button === 2) return
      this.canvas.wrapperEl.parentElement?.parentElement?.focus({ preventScroll: true })
      if (this.tool === 'hand' || this.spaceDown || e.button === 1) {
        this.panStart = { point: event.viewportPoint, transform: [...this.canvas.viewportTransform] }
        this.canvas.selection = false; this.canvas.skipTargetFind = true; return
      }
      if (this.tool === 'select' && e.button === 0 && event.target) {
        this.snapDragAnchor = { target: event.target, pointer: event.scenePoint, left: event.target.left, top: event.target.top }
        this.activeSnap = {}
      } else if (this.tool === 'select' && e.button === 0) {
        this.snapDragAnchor = null
        this.clearSnapGuides()
      }
      if (this.tool === 'erase') { this.erasing = true; this.eraseAt(event.scenePoint); return }
      if (!['select', 'draw', 'highlight'].includes(this.tool)) {
        this.gestureStart = event.scenePoint
        this.updateGesturePreview(event.scenePoint)
      }
    })
    this.canvas.on('mouse:move', event => {
      if (this.erasing) { this.eraseAt(event.scenePoint); return }
      if (this.panStart) {
        const { point, transform } = this.panStart
        this.canvas.setViewportTransform([transform[0]!, 0, 0, transform[3]!, transform[4]! + event.viewportPoint.x - point.x, transform[5]! + event.viewportPoint.y - point.y]); this.viewportChanged('frame')
        return
      }
      if (this.gestureStart) this.updateGesturePreview(event.scenePoint)
    })
    this.canvas.on('mouse:up', event => {
      this.erasing = false
      this.dragging = false
      this.clearSnapGuides()
      if (this.panStart) {
        this.panStart = null; this.canvas.selection = this.tool === 'select'; this.canvas.skipTargetFind = this.tool !== 'select'
        this.document.camera = { x: this.canvas.viewportTransform[4]!, y: this.canvas.viewportTransform[5]!, z: this.getZoomLevel() }; this.persist(); this.flushViewportNotify(); return
      }
      const start = this.gestureStart; this.gestureStart = null
      if (start) {
        const tool = this.tool
        this.clearGesturePreview()
        const shape = this.gestureShape(start, event.scenePoint, tool)
        this.createShape(shape)
        const id = shape.id
        this.setCurrentTool('select'); this.select(id)
      }
      this.emit(false)
    })
    this.canvas.on('after:render', () => { this.renderImageBounds(); this.renderSnapGuides() })
  }
  handleKeyDown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null
    const active = this.canvas.getActiveObject()
    const editingText = active instanceof IText
      ? active.isEditing
      : active instanceof Group && active.getObjects().some(object => object instanceof IText && object.isEditing)
    if (target?.closest('input,textarea,select,[contenteditable=true],[role=menu]') || editingText) return
    const modifier = event.ctrlKey || event.metaKey
    if (event.code === 'Space') { this.spaceDown = true; this.canvas.skipTargetFind = true; event.preventDefault() }
    if (modifier && event.key === '0') { event.preventDefault(); this.zoomToFit() }
    else if (modifier && event.key === '1') { event.preventDefault(); this.setZoom(1) }
    else if (modifier && (event.key === '+' || event.key === '=' || event.code === 'NumpadAdd')) { event.preventDefault(); this.zoomBy(1.25) }
    else if (modifier && (event.key === '-' || event.code === 'NumpadSubtract')) { event.preventDefault(); this.zoomBy(0.8) }
    else if (modifier && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? this.redo() : this.undo() }
    else if (modifier && event.key.toLowerCase() === 'y') { event.preventDefault(); this.redo() }
    else if (modifier && event.key.toLowerCase() === 'a') { event.preventDefault(); this.select(...this.getCurrentPageShapes().filter(s => !s.isLocked).map(s => s.id)) }
    else if (modifier && ['c', 'x'].includes(event.key.toLowerCase()) && this.selectedIds.length) { event.preventDefault(); this.copySelection(event.key.toLowerCase() === 'x') }
    else if (modifier && event.key.toLowerCase() === 'v' && this.canPaste()) { event.preventDefault(); this.pasteSelection() }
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
  private eraseAt(point: Point): void {
    const ids: string[] = []
    for (const [id, object] of this.objects) {
      const shape = this.getShape(id)
      if (!shape || shape.isLocked) continue
      if (object.containsPoint(point)) ids.push(id)
    }
    if (ids.length) this.deleteShapes(ids)
  }
  getOrderedSelection(): CanvasShape[] {
    const ids = new Set(this.selectedIds)
    return this.getCurrentPageShapes().filter(s => ids.has(s.id))
  }
  copySelection(cut = false): void {
    const shapes = this.getOrderedSelection().filter(shape => !cut || !shape.isLocked)
    if (!shapes.length) return
    this.clipboard = copy(shapes)
    if (cut) this.deleteShapes(shapes.map(s => s.id))
  }
  canPaste(): boolean { return !!this.clipboard.length && this.clipboard.every(s => !s.props.assetId || this.getAsset(s.props.assetId)) }
  pasteSelection(point?: { x: number; y: number }): void {
    if (this.canPaste()) this.insertCopies(this.clipboard, point)
  }
  duplicateSelection(): void { this.insertCopies(this.getOrderedSelection()) }
  private insertCopies(shapes: CanvasShape[], point?: { x: number; y: number }): void {
    const bounds = union(shapes.map(s => canvasBounds(s.x, s.y, s.props.w, s.props.h)))
    if (!bounds) return
    const dx = point ? point.x - bounds.center.x : 24, dy = point ? point.y - bounds.center.y : 24
    const copies = shapes.map(shape => ({ ...copy(shape), id: createShapeId(), parentId: this.pageId, isLocked: false,
      x: shape.x + dx, y: shape.y + dy, meta: { ...shape.meta, galleryId: undefined } }))
    this.createShapes(copies); this.select(...copies.map(s => s.id))
  }
  private clearSnapGuides(): void {
    if (!this.snapGuides.length && !this.activeSnap.x && !this.activeSnap.y && !this.snapDragAnchor) return
    this.snapGuides = []
    this.activeSnap = {}
    this.snapDragAnchor = null
    if (!this.disposed) this.canvas.requestRenderAll()
  }
  private snapMovingTarget(target: FabricObject, event?: { altKey?: boolean }): void {
    if (event?.altKey) {
      this.snapGuides = []
      this.activeSnap = {}
      this.canvas.requestRenderAll()
      return
    }
    // Derive the raw position from the original mouse anchor each frame. This
    // keeps the snap correction out of the next frame's input coordinate and
    // prevents correction accumulation/jitter.
    const pointer = event && typeof this.canvas.getScenePoint === 'function' && typeof event === 'object' && 'clientX' in event && 'clientY' in event
      ? this.canvas.getScenePoint(event as MouseEvent)
      : undefined
    const anchor = this.snapDragAnchor?.target === target ? this.snapDragAnchor : undefined
    if (pointer && anchor) {
      target.set({ left: anchor.left + pointer.x - anchor.pointer.x, top: anchor.top + pointer.y - anchor.pointer.y })
      target.setCoords()
    }
    const rect = target.getBoundingRect()
    if (!rect || !Number.isFinite(rect.left) || !Number.isFinite(rect.top)) return
    const movingIds = new Set<string>()
    const movingObjects = target instanceof ActiveSelection ? target.getObjects() : [target]
    for (const object of movingObjects) { const id = this.objectIds.get(object); if (id) movingIds.add(id) }
    const movingX = [rect.left, rect.left + rect.width / 2, rect.left + rect.width]
    const movingY = [rect.top, rect.top + rect.height / 2, rect.top + rect.height]
    const others: CanvasBounds[] = []
    for (const [id, object] of this.objects) {
      if (!object.visible || movingIds.has(id)) continue
      const bounds = this.getShapePageBounds(id)
      if (bounds) others.push(bounds)
    }
    const zoom = this.getZoomLevel()
    const bestX = snapAxis(movingX, others, 'x', zoom, this.activeSnap.x)
    const bestY = snapAxis(movingY, others, 'y', zoom, this.activeSnap.y)
    this.activeSnap = { x: bestX, y: bestY }
    const dx = bestX ? bestX.target - movingX[bestX.edge]! : 0, dy = bestY ? bestY.target - movingY[bestY.edge]! : 0
    // Compute the final position from the unsnapped drag origin every frame.
    // Never add correction to Fabric's already corrected position.
    if (dx !== 0 || dy !== 0) {
      target.set({ left: target.left + dx, top: target.top + dy })
      target.setCoords()
    }
    const snappedLeft = movingX[0]! + dx, snappedRight = movingX[2]! + dx, snappedTop = movingY[0]! + dy, snappedBottom = movingY[2]! + dy
    const guides: Array<{ axis: 'x' | 'y'; position: number; start: number; end: number }> = []
    if (bestX) guides.push({ axis: 'x', position: bestX.target, start: Math.min(snappedTop, bestX.other.minY) - 16, end: Math.max(snappedBottom, bestX.other.maxY) + 16 })
    if (bestY) guides.push({ axis: 'y', position: bestY.target, start: Math.min(snappedLeft, bestY.other.minX) - 16, end: Math.max(snappedRight, bestY.other.maxX) + 16 })
    this.snapGuides = guides
  }
  private renderSnapGuides(): void {
    if (!this.snapGuides.length) return
    const ctx = this.canvas.contextContainer, zoom = this.getZoomLevel()
    ctx.save()
    ctx.transform(...this.canvas.viewportTransform)
    ctx.strokeStyle = '#ec4899'
    ctx.lineWidth = 1 / Math.max(0.02, zoom)
    ctx.setLineDash([4 / Math.max(0.02, zoom), 3 / Math.max(0.02, zoom)])
    for (const guide of this.snapGuides) {
      ctx.beginPath()
      if (guide.axis === 'x') { ctx.moveTo(guide.position, guide.start); ctx.lineTo(guide.position, guide.end) }
      else { ctx.moveTo(guide.start, guide.position); ctx.lineTo(guide.end, guide.position) }
      ctx.stroke()
    }
    ctx.restore()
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
        const snapshot = snapshotDocument(this.document)
        this.saveQueue = this.saveQueue.then(() => saveCanvasDocument(snapshot, this.id)).then(() => {
          this.persistenceStatusListener(null)
        }).catch(error => {
          this.persistenceStatusListener(error)
          this.errorListener(error)
        })
      }
    }
    this.clearGesturePreview()
    this.disposed = true; this.stopStorage(); this.listeners.clear(); this.observers.clear(); this.renderVersions.clear()
    await this.saveQueue; await this.canvas.dispose()
  }
}
const EditorContext = createContext<CanvasEditor | null>(null)
export function CanvasEditorProvider({ editor, children }: { editor: CanvasEditor; children: ReactNode }) { return <EditorContext.Provider value={editor}>{children}</EditorContext.Provider> }
export function useEditor(): CanvasEditor { const editor = useContext(EditorContext); if (!editor) throw new Error('Canvas editor unavailable'); return editor }
export function useValue<T>(_name: string, read: () => T, _dependencies: unknown[]): T { const editor = useEditor(); useSyncExternalStore(editor.subscribe, editor.getVersion, editor.getVersion); return read() }
