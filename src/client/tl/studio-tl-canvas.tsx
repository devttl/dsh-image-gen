import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FC } from 'react'
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical, ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, Circle, Copy, Diamond, Download, Eraser, Frame, Hand, Hexagon, ImagePlus, Images, Maximize, Menu, Minus, MoreHorizontal, MousePointer2, Palette, Pentagon, Pencil, Pill, Plus, RectangleHorizontal, Redo2, Scaling, Shapes, Star, StretchHorizontal, StretchVertical, Trash2, Triangle, Type, Undo2, X } from 'lucide-react'
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { blobToDataUrl } from '../browser-image-utils.js'
import { readBooleanPreference, writeBooleanPreference } from '../ui-preferences.js'
import { clearAttachmentCache, fetchAttachmentBlob } from '../image-cache.js'
import { CANVAS_MAX_PROMPT_CHARS } from '../../shared.js'
import { startCanvasSync, type CanvasSyncHandle, type CanvasSyncStatus } from './canvas-sync.js'
import { CanvasContextMenu, type MenuAnchor } from './canvas-context-menu.js'
import { clearTlLandings, getTlLandingGeneration, registerTlLandingConsumer, type TlLandingItem } from './tl-canvas-bridge.js'
import { GALLERY_IMAGE_MIME, readGalleryImageDrop } from './gallery-image-transfer.js'
import { CanvasEraseInFront, CanvasEraseTargetContext, notifyCanvasEraseClear, type CanvasEraseTarget } from './canvas-erase.js'
import { CanvasEditor, CanvasEditorProvider, createShapeId, type CanvasAsset, type CanvasImageShape, type CanvasShape } from './fabric-editor.js'
import { exportSelectedImagesAsPngZip, exportSelectedImagesToPsd } from './psd-export.js'

const MAX_DISPLAY_SIDE = 380
const GRID_GAP = 40
const GRID_COLS = 3
const STYLE_PANEL_COLLAPSED_KEY = 'dsh-ig-canvas-style-panel-collapsed'
const mountedCanvases = new Set<() => void>()
const mountedEditors = new Set<CanvasEditor>()

export function clearStudioTlCanvases(): boolean {
  if (!mountedCanvases.size) return false
  clearTlLandings()
  for (const clear of mountedCanvases) clear()
  clearAttachmentCache()
  return true
}
export function restoreStudioTlCanvasSelections(): boolean {
  if (!mountedEditors.size) return false
  for (const editor of mountedEditors) editor.restorePersistedSelection()
  return true
}
function displaySizeOf(attachment: ImageAttachmentRef): { w: number; h: number } {
  const width = attachment.width > 0 ? attachment.width : 512, height = attachment.height > 0 ? attachment.height : 512
  const scale = MAX_DISPLAY_SIDE / Math.max(width, height)
  return { w: Math.round(width * scale), h: Math.round(height * scale) }
}
function landedIdsOf(editor: CanvasEditor): Set<string> {
  return new Set(editor.store.allRecords().filter(record => record.typeName === 'shape' && record.type === 'image')
    .map(record => (record as CanvasShape).meta.galleryId).filter((id): id is string => typeof id === 'string'))
}
function metaPromptOf(prompt: string | undefined): string | undefined {
  if (typeof prompt !== 'string') return undefined
  const collapsed = prompt.replace(/\s+/g, ' ').trim()
  return collapsed.length ? collapsed.slice(0, CANVAS_MAX_PROMPT_CHARS) : undefined
}
function focusLandedItems(editor: CanvasEditor, items: readonly TlLandingItem[]): boolean {
  const wanted = new Set(items.filter(item => item.focus === true).map(item => item.galleryId))
  if (!wanted.size) return false
  const matches = editor.store.allRecords().filter(record => record.typeName === 'shape' && record.type === 'image') as CanvasImageShape[]
  const targets = matches.filter(shape => wanted.has(String(shape.meta.galleryId)))
  if (!targets.length) return false
  const otherPage = targets.find(shape => shape.parentId !== editor.getCurrentPageId())
  if (targets.every(shape => shape.parentId !== editor.getCurrentPageId()) && otherPage) editor.setCurrentPage(otherPage.parentId)
  editor.select(...targets.filter(shape => shape.parentId === editor.getCurrentPageId()).map(shape => shape.id))
  editor.zoomToSelection({ animation: { duration: 240 } })
  return true
}

export async function landTlItems(editor: CanvasEditor, items: readonly TlLandingItem[], isActive: () => boolean, onUnreadable?: () => void): Promise<boolean> {
  const landedIds = landedIdsOf(editor), pending = items.filter(item => !landedIds.has(item.galleryId))
  if (!pending.length) { focusLandedItems(editor, items); return true }
  const overlayGroupId = pending.length > 1 && pending.every(item => item.layerGroupId === pending[0]?.layerGroupId && item.layerGroupId !== undefined)
    ? pending[0]!.layerGroupId
    : undefined
  if (overlayGroupId !== undefined) {
    const assets: CanvasAsset[] = [], shapes: any[] = []
    for (const [index, item] of pending.entries()) {
      if (!isActive()) return false
      const assetId = `asset:ig-${item.galleryId.replace(/[^A-Za-z0-9_-]/g, '_')}`
      try {
        const blob = await fetchAttachmentBlob(item.attachment), src = await blobToDataUrl(blob)
        const width = item.layerCanvasWidth ?? item.attachment.width, height = item.layerCanvasHeight ?? item.attachment.height
        assets.push({ id: assetId, typeName: 'asset', type: 'image', meta: {}, props: { name: item.layerName ?? item.attachment.name ?? item.galleryId, src, w: width > 0 ? width : 512, h: height > 0 ? height : 512, mimeType: blob.type || item.attachment.mediaType, isAnimated: item.attachment.mediaType === 'image/gif', fileSize: item.attachment.bytes } })
        shapes.push({ id: createShapeId(`ig-${item.galleryId}`), type: 'image', x: 0, y: 0, props: { assetId, w: width > 0 ? width : 512, h: height > 0 ? height : 512 }, meta: { galleryId: item.galleryId, attachmentId: String(item.attachment.attachmentId), name: item.layerName ?? item.attachment.name ?? item.galleryId, layerGroupId: overlayGroupId, layerOrder: item.layerOrder ?? index, ...(item.prompt ? { prompt: item.prompt } : {}), ...(item.provider ? { provider: item.provider } : {}), ...(item.model ? { model: item.model } : {}) } })
      } catch (error) {
        console.warn('[dsh-image-gen] canvas layer landing skipped:', item.galleryId, error)
        onUnreadable?.()
      }
    }
    if (assets.length) editor.createAssets(assets)
    if (shapes.length) editor.createShapes(shapes.sort((a, b) => Number(a.meta.layerOrder) - Number(b.meta.layerOrder)))
    focusLandedItems(editor, pending)
    return true
  }
  const assets: CanvasAsset[] = []
  const landed: Array<{ galleryId: string; assetId: string; w: number; h: number; attachmentId: string; name: string; fromConversation: boolean; prompt?: string; provider?: string; model?: string }> = []
  for (const item of pending) {
    if (!isActive()) return false
    const assetId = `asset:ig-${item.galleryId.replace(/[^A-Za-z0-9_-]/g, '_')}`
    if (!editor.getAsset(assetId)) {
      try {
        const blob = await fetchAttachmentBlob(item.attachment), src = await blobToDataUrl(blob)
        assets.push({ id: assetId, typeName: 'asset', type: 'image', meta: {}, props: {
          name: item.attachment.name ?? item.galleryId, src,
          w: item.attachment.width > 0 ? item.attachment.width : 512, h: item.attachment.height > 0 ? item.attachment.height : 512,
          mimeType: blob.type || item.attachment.mediaType, isAnimated: item.attachment.mediaType === 'image/gif', fileSize: item.attachment.bytes,
        } })
      } catch (error) {
        console.warn('[dsh-image-gen] canvas landing skipped (attachment unreadable):', item.galleryId, error)
        if (isActive()) onUnreadable?.()
        continue
      }
    }
    const size = displaySizeOf(item.attachment), prompt = metaPromptOf(item.prompt)
    landed.push({ galleryId: item.galleryId, assetId, attachmentId: String(item.attachment.attachmentId), name: item.attachment.name ?? item.galleryId,
      fromConversation: item.fromConversation === true, w: size.w, h: size.h,
      ...(prompt ? { prompt } : {}), ...(item.provider ? { provider: item.provider } : {}), ...(item.model ? { model: item.model } : {}),
    })
  }
  if (!isActive()) return false
  const nowLanded = landedIdsOf(editor), ready = landed.filter(item => !nowLanded.has(item.galleryId))
  if (!ready.length) { focusLandedItems(editor, items); return true }
  if (assets.length) editor.createAssets(assets)
  const rows: typeof ready[] = []
  for (let index = 0; index < ready.length; index += GRID_COLS) rows.push(ready.slice(index, index + GRID_COLS))
  const rowSizes = rows.map(row => ({ width: row.reduce((sum, cell) => sum + cell.w, 0) + GRID_GAP * (row.length - 1), height: Math.max(...row.map(cell => cell.h)) }))
  const blockWidth = Math.max(...rowSizes.map(size => size.width)), blockHeight = rowSizes.reduce((sum, size) => sum + size.height, 0) + GRID_GAP * (rows.length - 1)
  const viewport = editor.getViewportPageBounds(), originX = viewport.center.x - blockWidth / 2
  let originY = viewport.center.y - blockHeight / 2
  const existing = editor.getCurrentPageShapes()
  if (existing.length) {
    const cushion = GRID_GAP / 2, x = originX - cushion, y = originY - cushion, w = blockWidth + cushion * 2, h = blockHeight + cushion * 2
    let occupied = false, bottom = Number.NEGATIVE_INFINITY
    for (const shape of existing) {
      const bounds = editor.getShapePageBounds(shape.id)
      if (!bounds) continue
      bottom = Math.max(bottom, bounds.maxY)
      if (x < bounds.maxX && x + w > bounds.minX && y < bounds.maxY && y + h > bounds.minY) occupied = true
    }
    if (occupied) originY = bottom + GRID_GAP
  }
  let cursorY = originY
  const shapes: any[] = []
  rows.forEach((row, rowIndex) => {
    const size = rowSizes[rowIndex]!
    let cursorX = originX + (blockWidth - size.width) / 2
    for (const cell of row) {
      shapes.push({ id: createShapeId(`ig-${cell.galleryId}`), type: 'image', x: Math.round(cursorX), y: Math.round(cursorY),
        props: { assetId: cell.assetId, w: cell.w, h: cell.h },
        meta: { galleryId: cell.galleryId, attachmentId: cell.attachmentId, name: cell.name, fromConversation: cell.fromConversation,
          ...(cell.prompt ? { prompt: cell.prompt } : {}), ...(cell.provider ? { provider: cell.provider } : {}), ...(cell.model ? { model: cell.model } : {}) },
      })
      cursorX += cell.w + GRID_GAP
    }
    cursorY += size.height + GRID_GAP
  })
  editor.createShapes(shapes)
  const focused = focusLandedItems(editor, items)
  const visible = originX >= viewport.minX && originY >= viewport.minY && originX + blockWidth <= viewport.maxX && originY + blockHeight <= viewport.maxY
  if (!focused && !visible) {
    if (blockWidth <= viewport.w && blockHeight <= viewport.h) editor.centerOnPoint({ x: originX + blockWidth / 2, y: originY + blockHeight / 2 }, { animation: { duration: 240 } })
    else editor.zoomToBounds({ x: originX, y: originY, w: blockWidth, h: blockHeight }, { animation: { duration: 240 }, inset: GRID_GAP })
  }
  return true
}

const TOOL_BUTTONS = [
  ['select', MousePointer2, '选择', 'Select'], ['hand', Hand, '平移', 'Pan'], ['draw', Pencil, '画笔', 'Draw'],
  ['arrow', ArrowRight, '箭头', 'Arrow'], ['text', Type, '文字', 'Text'], ['note', Shapes, '便签', 'Note'],
] as const
const SHAPE_TOOLS = [
  ['rectangle', RectangleHorizontal, '矩形', 'Rectangle'], ['ellipse', Circle, '椭圆', 'Ellipse'],
  ['triangle', Triangle, '三角形', 'Triangle'], ['diamond', Diamond, '菱形', 'Diamond'],
  ['hexagon', Hexagon, '六边形', 'Hexagon'], ['pill', Pill, '胶囊', 'Pill'],
  ['parallelogram', RectangleHorizontal, '平行四边形', 'Parallelogram'], ['star', Star, '星形', 'Star'],
  ['pentagon', Pentagon, '五边形', 'Pentagon'], ['line', Minus, '直线', 'Line'],
] as const
const CANVAS_PALETTE = [
  { name: '黑色', en: 'Black', hex: '#1e293b' }, { name: '灰色', en: 'Grey', hex: '#737b89' },
  { name: '红色', en: 'Red', hex: '#ef4444' }, { name: '粉色', en: 'Pink', hex: '#ec4899' },
  { name: '蓝色', en: 'Blue', hex: '#2563eb' }, { name: '青色', en: 'Cyan', hex: '#06b6d4' },
  { name: '橙色', en: 'Orange', hex: '#f97316' }, { name: '黄色', en: 'Yellow', hex: '#eab308' },
  { name: '绿色', en: 'Green', hex: '#16a34a' }, { name: '黄绿色', en: 'Lime', hex: '#84cc16' },
  { name: '紫色', en: 'Violet', hex: '#8b5cf6' }, { name: '白色', en: 'White', hex: '#ffffff' },
] as const
const FILL_STYLES = [
  ['none', '轮廓', 'Outline'], ['semi', '半透明', 'Translucent'], ['solid', '实心', 'Solid'], ['pattern', '纹理', 'Pattern'],
] as const
const DASH_STYLES = [
  ['solid', '实线', 'Solid'], ['dashed', '虚线', 'Dashed'], ['dotted', '点线', 'Dotted'], ['draw', '手绘', 'Draw'],
] as const
const SIZE_STYLES = [['S', 2], ['M', 4], ['L', 8], ['XL', 14]] as const
const COLOR_ALIASES: Record<string, string> = {
  black: '#1e293b', grey: '#737b89', red: '#ef4444', blue: '#2563eb', green: '#16a34a', yellow: '#eab308', violet: '#8b5cf6', white: '#ffffff',
}
function normalizeColor(value: unknown): string {
  const raw = String(value ?? 'black').trim().toLowerCase()
  return COLOR_ALIASES[raw] ?? raw
}

export const StudioTlCanvas: FC<{ lang?: 'zh' | 'en'; editTarget?: CanvasEraseTarget | undefined; active?: boolean }> = memo(function StudioTlCanvas({ lang = 'zh', editTarget, active = true }) {
  const hostRef = useRef<HTMLDivElement | null>(null), elementRef = useRef<HTMLCanvasElement | null>(null)
  const editorRef = useRef<CanvasEditor | null>(null), syncRef = useRef<CanvasSyncHandle | null>(null), retrySync = useRef<() => void>(() => {})
  const activeRef = useRef(active)
  activeRef.current = active
  useEffect(() => { retrySync.current() }, [active])
  const [editor, setEditor] = useState<CanvasEditor | null>(null), [syncStatus, setSyncStatus] = useState<CanvasSyncStatus>({ phase: 'idle', count: 0 })
  const [landingError, setLandingError] = useState(false), [initializing, setInitializing] = useState(true), [canvasError, setCanvasError] = useState(''), [persistenceError, setPersistenceError] = useState(''), [warnings, setWarnings] = useState<string[]>([])
  const [eraseSessionActive, setEraseSessionActive] = useState(false)
  const [mainMenuOpen, setMainMenuOpen] = useState(false), [pageMenuOpen, setPageMenuOpen] = useState(false)
  const [renamingPageId, setRenamingPageId] = useState<string | null>(null), [renameDraft, setRenameDraft] = useState('')
  const [moreMenuOpen, setMoreMenuOpen] = useState(false), [zoomMenuOpen, setZoomMenuOpen] = useState(false), [shapeMenuOpen, setShapeMenuOpen] = useState(false)
  const [stylePanelCollapsed, setStylePanelCollapsed] = useState(() => readBooleanPreference(STYLE_PANEL_COLLAPSED_KEY) ?? false)
  const setStylePanelCollapsedPreference = (collapsed: boolean): void => {
    setStylePanelCollapsed(collapsed)
    writeBooleanPreference(STYLE_PANEL_COLLAPSED_KEY, collapsed)
  }
  const [contextMenu, setContextMenu] = useState<MenuAnchor | null>(null)
  const [psdExporting, setPsdExporting] = useState(false)
  const [imagesExporting, setImagesExporting] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3200)
    return () => clearTimeout(timer)
  }, [notice])
  const imageInputRef = useRef<HTMLInputElement | null>(null)
  const editTargetRef = useRef<CanvasEraseTarget | undefined>(editTarget)
  useEffect(() => { editTargetRef.current = editTarget }, [editTarget])
  const eraseContextValue = useMemo(() => ({ lang, editTarget, editTargetRef, sessionActive: eraseSessionActive, setSessionActive: setEraseSessionActive }), [lang, editTarget, eraseSessionActive])
  const version = useSyncExternalStore(editor?.subscribe ?? (() => () => {}), editor?.getVersion ?? (() => 0), editor?.getVersion ?? (() => 0))
  const selected = editor?.getSelectedShapeIds().length ?? 0
  const selectedShapes = editor?.getSelectedShapes() ?? []
  const primaryShape = selectedShapes[0]
  const instanceStyles = editor?.getInstanceState().stylesForNextShape ?? {}
  const activeColor = normalizeColor(primaryShape?.props.color ?? instanceStyles.color)
  const activeFill = String(primaryShape?.props.fill ?? instanceStyles.fill ?? 'none')
  const activeDash = String(primaryShape?.props.dash ?? instanceStyles.dash ?? 'solid')
  const activeStrokeWidth = Number(primaryShape?.props.strokeWidth ?? instanceStyles.size ?? 3)
  const activeSize = SIZE_STYLES.reduce((best, candidate) => Math.abs(candidate[1] - activeStrokeWidth) < Math.abs(best[1] - activeStrokeWidth) ? candidate : best, SIZE_STYLES[0])[0]
  const currentPage = editor?.getPages().find(page => page.id === editor.getCurrentPageId()) ?? editor?.getPages()[0]
  const zoomPercent = Math.round((editor?.getZoomLevel() ?? 1) * 100)
  const onError = useCallback((error: unknown) => { console.error('[dsh-image-gen] Fabric canvas error:', error); setCanvasError(lang === 'en' ? 'Canvas failed to load. Your saved canvas data was left untouched; retry by reopening this view.' : '画布加载失败，已保留原有数据；请重新打开此视图重试。') }, [lang])
  useEffect(() => {
    if (!mainMenuOpen && !pageMenuOpen && !moreMenuOpen && !zoomMenuOpen && !shapeMenuOpen && !contextMenu) return
    const closeMenus = (event: PointerEvent): void => {
      const target = event.target
      if (target instanceof Element && target.closest('.dsh-ig-fabric-context')) return
      setContextMenu(null)
      if (target instanceof Element && target.closest('.dsh-ig-fabric-menu-wrap, .dsh-ig-fabric-zoom, .dsh-ig-fabric-shape-wrap')) return
      setMainMenuOpen(false); setPageMenuOpen(false); setMoreMenuOpen(false); setZoomMenuOpen(false); setShapeMenuOpen(false)
    }
    window.addEventListener('pointerdown', closeMenus)
    return () => window.removeEventListener('pointerdown', closeMenus)
  }, [mainMenuOpen, pageMenuOpen, moreMenuOpen, zoomMenuOpen, shapeMenuOpen, contextMenu])

  useEffect(() => {
    const element = elementRef.current, host = hostRef.current
    if (!element || !host) return
    const instance = new CanvasEditor(element, onError, error => {
      if (error === null) {
        setPersistenceError('')
        return
      }
      console.error('[dsh-image-gen] Canvas persistence error:', error)
      setPersistenceError(lang === 'en'
        ? 'Canvas changes could not be saved locally. Check browser storage space and try again.'
        : '画布更改无法保存到本地，请检查浏览器存储空间后重试。')
    })
    let active = true, stopLanding = () => {}, stopSync: CanvasSyncHandle = Object.assign(() => {}, { retry: () => {} })
    const onKeyDown = (event: KeyboardEvent) => instance.handleKeyDown(event)
    const onKeyUp = (event: KeyboardEvent) => instance.handleKeyUp(event)
    host.addEventListener('keydown', onKeyDown); host.addEventListener('keyup', onKeyUp); window.addEventListener('keyup', onKeyUp)
    const resize = new ResizeObserver(entries => { const box = entries[0]?.contentRect; if (box) instance.resize(box.width, box.height) })
    resize.observe(host)
    void instance.initialize().then(() => {
      if (!active) return
      editorRef.current = instance
      setWarnings(instance.getMigrationWarnings()); setEditor(instance); setInitializing(false); mountedEditors.add(instance)
      stopLanding = registerTlLandingConsumer(items => {
        const generation = getTlLandingGeneration(); setLandingError(false)
        return landTlItems(instance, items, () => active && generation === getTlLandingGeneration(), () => setLandingError(true))
      })
       stopSync = startCanvasSync(instance, setSyncStatus, () => activeRef.current); syncRef.current = stopSync; retrySync.current = () => stopSync.retry()
      const clear = (): void => {
        setLandingError(false); notifyCanvasEraseClear(instance); stopSync()
        instance.complete(); instance.run(() => {
          instance.selectNone(); instance.deleteShapes(instance.store.allRecords().filter(r => r.typeName === 'shape').map(r => r.id))
          for (const page of instance.getPages().slice(1)) instance.deletePage(page.id)
          instance.deleteAssets(instance.getAssets()); instance.setCamera({ x: 0, y: 0, z: 1 })
        }, { history: 'ignore', ignoreShapeLock: true })
        instance.clearHistory(); stopSync = startCanvasSync(instance, setSyncStatus, () => activeRef.current); syncRef.current = stopSync
        retrySync.current = () => stopSync.retry()
      }
      mountedCanvases.add(clear)
      ;(instance as any).__clear = clear
    }).catch(error => { if (active) { setInitializing(false); onError(error) } })
    return () => {
      active = false; resize.disconnect(); host.removeEventListener('keydown', onKeyDown); host.removeEventListener('keyup', onKeyUp); window.removeEventListener('keyup', onKeyUp)
      mountedEditors.delete(instance); const clear = (instance as any).__clear as (() => void) | undefined
      if (clear) mountedCanvases.delete(clear)
      stopLanding(); stopSync(); syncRef.current = null; retrySync.current = () => {}
      if (editorRef.current === instance) editorRef.current = null
      void instance.dispose()
    }
  }, [onError])

  const statusText = lang === 'en'
    ? syncStatus.phase === 'ready' ? `Selection ready · ${syncStatus.count} objects` : syncStatus.phase === 'preparing' ? `Preparing selection · ${syncStatus.count} objects…` : 'Selection sync failed'
    : syncStatus.phase === 'ready' ? `选区已就绪 · ${syncStatus.count} 个元素` : syncStatus.phase === 'preparing' ? `正在准备选区 · ${syncStatus.count} 个元素…` : '选区同步失败'
  const setTool = (tool: string) => { editor?.setCurrentTool(tool); setShapeMenuOpen(false) }
  const text = (zh: string, en: string) => lang === 'en' ? en : zh
  const beginRenamePage = (): void => {
    if (!currentPage) return
    setRenamingPageId(currentPage.id)
    setRenameDraft(currentPage.name)
  }
  const commitRenamePage = (): void => {
    if (editor && renamingPageId !== null) editor.renamePage(renamingPageId, renameDraft)
    setRenamingPageId(null)
    setRenameDraft('')
    setPageMenuOpen(false)
    setMainMenuOpen(false)
  }
  const renameCurrentPage = (): void => {
    beginRenamePage()
  }
  const applyStyle = (style: string, value: unknown): void => { editor?.applyStyle(style, value) }
  const exportPsd = async (): Promise<void> => {
    if (!editor || psdExporting) return
    const selectedImages = editor.getSelectedShapes().filter(shape => shape.type === 'image')
    if (selectedImages.length === 0) {
      setNotice(text('请先选择图片图层', 'Select at least one image layer'))
      return
    }
    setPsdExporting(true)
    try {
      await exportSelectedImagesToPsd(editor, selectedImages, `dsh-canvas-${Date.now()}.psd`)
      setNotice(text(`已导出 ${selectedImages.length} 个 PSD 图层`, `Exported ${selectedImages.length} PSD layers`))
    } catch (error) {
      setNotice(error instanceof Error ? error.message : text('PSD 导出失败', 'PSD export failed'))
    } finally {
      setPsdExporting(false)
    }
  }
  const exportImagesZip = async (): Promise<void> => {
    if (!editor || imagesExporting) return
    const selectedImages = editor.getSelectedShapes().filter(shape => shape.type === 'image')
    if (selectedImages.length === 0) {
      setNotice(text('请先选择图片图层', 'Select at least one image layer'))
      return
    }
    setImagesExporting(true)
    try {
      await exportSelectedImagesAsPngZip(editor, selectedImages, `dsh-canvas-images-${Date.now()}.zip`)
      setNotice(text(`已导出 ${selectedImages.length} 张独立 PNG`, `Exported ${selectedImages.length} individual PNGs`))
    } catch (error) {
      setNotice(error instanceof Error ? error.message : text('图片导出失败', 'Image export failed'))
    } finally {
      setImagesExporting(false)
    }
  }
  const handleImageFiles = async (files: File[]): Promise<void> => {
    const current = editorRef.current ?? editor
    const imageFiles = files.filter(file => file.type.startsWith('image/'))
    if (!current || !imageFiles.length) return
    try {
      const assets: CanvasAsset[] = []
      const shapes: any[] = []
      const viewport = current.getViewportPageBounds()
      const startX = viewport.center.x - 180, startY = viewport.center.y - 120
      for (const [index, file] of imageFiles.entries()) {
        const src = await blobToDataUrl(file)
        const element = await new Promise<HTMLImageElement>((resolve, reject) => {
          const image = new Image()
          image.onload = () => resolve(image)
          image.onerror = () => reject(new Error('image-load-failed'))
          image.src = src
        })
        const naturalW = element.naturalWidth || 512, naturalH = element.naturalHeight || 512
        const scale = Math.min(1, 360 / Math.max(naturalW, naturalH))
        const w = Math.max(1, Math.round(naturalW * scale)), h = Math.max(1, Math.round(naturalH * scale))
        const assetId = `asset:upload-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 8)}`
        const name = file.name || `image-${index + 1}`
        assets.push({ id: assetId, typeName: 'asset', type: 'image', meta: {}, props: { name, src, w: naturalW, h: naturalH, mimeType: file.type || 'image/png', isAnimated: file.type === 'image/gif', fileSize: file.size } })
        shapes.push({ type: 'image', x: startX + index * 24, y: startY + index * 24, props: { assetId, w, h }, meta: { name } })
      }
      current.createAssets(assets)
      current.createShapes(shapes)
      current.setCurrentTool('select')
    } catch (error) {
      console.warn('[dsh-image-gen] image upload failed:', error)
    }
  }
  const toolbar = editor && <>
    <div className="dsh-ig-fabric-topbar" role="toolbar" aria-label={text('画布工具栏', 'Canvas toolbar')}>
      <div className="dsh-ig-fabric-menu-wrap">
        <button type="button" className="dsh-ig-fabric-icon-btn" title={text('画布菜单', 'Canvas menu')} aria-label={text('画布菜单', 'Canvas menu')} aria-expanded={mainMenuOpen} onClick={() => { setMainMenuOpen(value => !value); setPageMenuOpen(false); setMoreMenuOpen(false); setZoomMenuOpen(false); setShapeMenuOpen(false) }}><Menu size={18}/></button>
        {mainMenuOpen && <div className="dsh-ig-fabric-popover dsh-ig-fabric-page-menu">
          <button type="button" onClick={() => { editor.addPage(); setMainMenuOpen(false) }}><Plus size={14}/>{text('新建页面', 'New page')}</button>
          {renamingPageId === currentPage?.id ? <div className="dsh-ig-fabric-rename-row"><input autoFocus value={renameDraft} onChange={event => setRenameDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') commitRenamePage(); if (event.key === 'Escape') { setRenamingPageId(null); setMainMenuOpen(false) } }} aria-label={text('页面名称', 'Page name')} /><button type="button" onClick={commitRenamePage} title={text('确认', 'Confirm')}><Check size={14}/></button><button type="button" onClick={() => { setRenamingPageId(null); setMainMenuOpen(false) }} title={text('取消', 'Cancel')}><X size={14}/></button></div> : <button type="button" onClick={renameCurrentPage}><Pencil size={14}/>{text('重命名当前页面', 'Rename current page')}</button>}
          <button type="button" disabled={editor.getPages().length < 2} onClick={() => { editor.deletePage(editor.getCurrentPageId()); setMainMenuOpen(false) }}><Trash2 size={14}/>{text('删除当前页面', 'Delete current page')}</button>
          <div className="dsh-ig-fabric-popover-sep"/>
          <button type="button" onClick={() => { editor.zoomToFit(); setMainMenuOpen(false) }}><Maximize size={14}/>{text('适合内容', 'Fit content')}</button>
          <button type="button" onClick={() => { editor.setZoom(1); setMainMenuOpen(false) }}><span style={{ width: 14, textAlign: 'center', fontSize: 10, fontWeight: 700 }}>1:1</span>{text('重置缩放', 'Reset zoom')}</button>
          <button type="button" onClick={() => { editor.select(...editor.getCurrentPageShapes().filter(shape => !shape.isLocked).map(shape => shape.id)); setMainMenuOpen(false) }}><MousePointer2 size={14}/>{text('全选', 'Select all')}</button>
          <button type="button" onClick={() => { editor.selectNone(); setMainMenuOpen(false) }}>{text('取消选择', 'Deselect')}</button>
        </div>}
      </div>
      <div className="dsh-ig-fabric-menu-wrap">
        <button type="button" className="dsh-ig-fabric-page-btn" title={text('画布页面', 'Canvas page')} aria-label={text('选择页面', 'Select page')} aria-expanded={pageMenuOpen} onClick={() => { setPageMenuOpen(value => !value); setMainMenuOpen(false); setMoreMenuOpen(false); setZoomMenuOpen(false); setShapeMenuOpen(false) }}>
          <span>{currentPage?.name || `${text('页面', 'Page')} 1`}</span><ChevronDown size={14}/>
        </button>
        {pageMenuOpen && <div className="dsh-ig-fabric-popover dsh-ig-fabric-page-menu">
          {editor.getPages().map((page, index) => <button key={page.id} type="button" className={page.id === editor.getCurrentPageId() ? 'is-active' : ''} onClick={() => { editor.setCurrentPage(page.id); setPageMenuOpen(false) }}>{page.name || `${text('页面', 'Page')} ${index + 1}`}</button>)}
          <div className="dsh-ig-fabric-popover-sep"/>
          {renamingPageId === currentPage?.id ? <div className="dsh-ig-fabric-rename-row"><input autoFocus value={renameDraft} onChange={event => setRenameDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') commitRenamePage(); if (event.key === 'Escape') { setRenamingPageId(null); setPageMenuOpen(false) } }} aria-label={text('页面名称', 'Page name')} /><button type="button" onClick={commitRenamePage} title={text('确认', 'Confirm')}><Check size={14}/></button><button type="button" onClick={() => { setRenamingPageId(null); setPageMenuOpen(false) }} title={text('取消', 'Cancel')}><X size={14}/></button></div> : <button type="button" onClick={renameCurrentPage}><Pencil size={14}/>{text('重命名当前页面', 'Rename current page')}</button>}
          <button type="button" onClick={() => { editor.addPage(); setPageMenuOpen(false) }}><Plus size={14}/>{text('新建页面', 'New page')}</button>
          <button type="button" disabled={editor.getPages().length < 2} onClick={() => { editor.deletePage(editor.getCurrentPageId()); setPageMenuOpen(false) }}><Trash2 size={14}/>{text('删除当前页面', 'Delete current page')}</button>
        </div>}
      </div>
      <div className="dsh-ig-fabric-divider"/>
      <button type="button" className="dsh-ig-fabric-icon-btn" title={text('撤销', 'Undo')} aria-label={text('撤销', 'Undo')} disabled={!editor.canUndo()} onClick={() => editor.undo()}><Undo2 size={16}/></button>
      <button type="button" className="dsh-ig-fabric-icon-btn" title={text('重做', 'Redo')} aria-label={text('重做', 'Redo')} disabled={!editor.canRedo()} onClick={() => editor.redo()}><Redo2 size={16}/></button>
      <button type="button" className="dsh-ig-fabric-icon-btn" title={text('删除选中项', 'Delete selection')} aria-label={text('删除选中项', 'Delete selection')} disabled={!selected || eraseSessionActive} onClick={() => editor.deleteShapes(editor.getSelectedShapes().filter(shape => !shape.isLocked).map(shape => shape.id))}><Trash2 size={16}/></button>
      <button type="button" className="dsh-ig-fabric-icon-btn" title={text('复制选中项', 'Duplicate selection')} aria-label={text('复制选中项', 'Duplicate selection')} disabled={!selected} onClick={() => editor.duplicateSelection()}><Copy size={16}/></button>
      <button type="button" className="dsh-ig-fabric-icon-btn" title={text('导出选中图片为 PSD', 'Export selected images as PSD')} aria-label={text('导出选中图片为 PSD', 'Export selected images as PSD')} disabled={!selected || psdExporting} onClick={() => void exportPsd()}><Download size={16}/></button>
      <button type="button" className="dsh-ig-fabric-icon-btn" title={text('导出选中图片为独立 PNG', 'Export selected images as individual PNGs')} aria-label={text('导出选中图片为独立 PNG', 'Export selected images as individual PNGs')} disabled={!selected || imagesExporting} onClick={() => void exportImagesZip()}><Images size={16}/></button>
      <button type="button" className="dsh-ig-fabric-icon-btn dsh-ig-fabric-auto-align" title={text('自动对齐（以最大图层为参考）', 'Auto align to largest layer')} aria-label={text('自动对齐', 'Auto align')} disabled={selectedShapes.length < 2} onClick={() => editor.autoAlignSelection()}><Scaling size={16}/></button>
      <div className="dsh-ig-fabric-menu-wrap">
        <button type="button" className="dsh-ig-fabric-icon-btn" title={text('更多', 'More')} aria-label={text('更多', 'More')} aria-expanded={moreMenuOpen} onClick={() => { setMoreMenuOpen(value => !value); setMainMenuOpen(false); setPageMenuOpen(false); setZoomMenuOpen(false); setShapeMenuOpen(false) }}><MoreHorizontal size={17}/></button>
        {moreMenuOpen && <div className="dsh-ig-fabric-popover dsh-ig-fabric-more-menu">
          <button type="button" disabled={!selected} onClick={() => { editor.duplicateSelection(); setMoreMenuOpen(false) }}><Copy size={14}/>{text('复制选中项', 'Duplicate selection')}</button>
           <button type="button" disabled={!selected || eraseSessionActive} onClick={() => { editor.deleteShapes(editor.getSelectedShapes().filter(shape => !shape.isLocked).map(shape => shape.id)); setMoreMenuOpen(false) }}><Trash2 size={14}/>{text('删除选中项', 'Delete selection')}</button>
           <button type="button" disabled={!selected || psdExporting} onClick={() => { setMoreMenuOpen(false); void exportPsd() }}><Download size={14}/>{psdExporting ? text('正在导出 PSD…', 'Exporting PSD…') : text('导出选中图片为 PSD', 'Export selected images as PSD')}</button>
           <button type="button" disabled={!selected || imagesExporting} onClick={() => { setMoreMenuOpen(false); void exportImagesZip() }}><Images size={14}/>{imagesExporting ? text('正在导出图片…', 'Exporting images…') : text('导出选中图片为独立 PNG', 'Export selected images as individual PNGs')}</button>
          <div className="dsh-ig-fabric-popover-sep"/>
          <button type="button" onClick={() => { editor.select(...editor.getCurrentPageShapes().filter(shape => !shape.isLocked).map(shape => shape.id)); setMoreMenuOpen(false) }}><MousePointer2 size={14}/>{text('全选', 'Select all')}</button>
          <button type="button" onClick={() => { editor.selectNone(); setMoreMenuOpen(false) }}>{text('取消选择', 'Deselect')}</button>
        </div>}
      </div>
    </div>
    {stylePanelCollapsed ? (
      <button type="button" className="dsh-ig-fabric-style-expand" title={text('展开样式面板', 'Expand style panel')} aria-label={text('展开样式面板', 'Expand style panel')} aria-expanded={false} onClick={() => setStylePanelCollapsedPreference(false)}>
        <Palette size={16}/><span>{text('样式', 'Style')}</span><ChevronLeft size={14}/>
      </button>
    ) : (
      <aside className="dsh-ig-fabric-style-panel" aria-label={text('样式', 'Style')}>
        <div className="dsh-ig-fabric-style-header">
          <span>{text('样式', 'Style')}</span>
          <button type="button" className="dsh-ig-fabric-style-collapse" title={text('折叠样式面板', 'Collapse style panel')} aria-label={text('折叠样式面板', 'Collapse style panel')} aria-expanded={true} onClick={() => setStylePanelCollapsedPreference(true)}><ChevronLeft size={15}/></button>
        </div>
        <div className="dsh-ig-fabric-palette" role="group" aria-label={text('颜色', 'Color')}>
          {CANVAS_PALETTE.map(color => <button key={color.hex} type="button" className="dsh-ig-fabric-color-btn" style={{ backgroundColor: color.hex }} title={lang === 'en' ? color.en : color.name} aria-label={lang === 'en' ? color.en : color.name} aria-pressed={activeColor === color.hex} onClick={() => applyStyle('color', color.hex)} />)}
        </div>
        <input className="dsh-ig-fabric-slider" type="range" min={1} max={20} step={1} value={Math.min(20, Math.max(1, activeStrokeWidth))} aria-label={text('描边粗细', 'Stroke width')} title={text('描边粗细', 'Stroke width')} onChange={event => applyStyle('strokeWidth', Number(event.target.value))} />
        <div className="dsh-ig-fabric-divider"/>
        <div className="dsh-ig-fabric-style-grid" role="group" aria-label={text('填充样式', 'Fill style')}>
          {FILL_STYLES.map(([value, zh, en]) => <button key={value} type="button" className="dsh-ig-fabric-style-btn" title={lang === 'en' ? en : zh} aria-label={lang === 'en' ? en : zh} aria-pressed={activeFill === value} onClick={() => applyStyle('fill', value)}><span className={`dsh-ig-fabric-glyph is-fill-${value}`}/></button>)}
        </div>
        <div className="dsh-ig-fabric-style-grid" role="group" aria-label={text('描边样式', 'Stroke style')}>
          {DASH_STYLES.map(([value, zh, en]) => <button key={value} type="button" className="dsh-ig-fabric-style-btn" title={lang === 'en' ? en : zh} aria-label={lang === 'en' ? en : zh} aria-pressed={activeDash === value} onClick={() => applyStyle('dash', value)}><span className={`dsh-ig-fabric-glyph is-dash-${value}`}/></button>)}
        </div>
        <div className="dsh-ig-fabric-size-row" role="group" aria-label={text('粗细', 'Size')}>
          {SIZE_STYLES.map(([label, value]) => <button key={label} type="button" className="dsh-ig-fabric-size-btn" title={`${label} · ${value}px`} aria-label={`${label} · ${value}px`} aria-pressed={activeSize === label} onClick={() => applyStyle('strokeWidth', value)}>{label}</button>)}
        </div>
      </aside>
    )}
    {selectedShapes.length >= 2 && (
      <div className="dsh-ig-fabric-align-bar" role="toolbar" aria-label={text('对齐工具', 'Alignment tools')}>
        <span className="dsh-ig-fabric-align-label">{text('对齐', 'Align')}</span>
        <button type="button" title={text('左对齐', 'Align left')} aria-label={text('左对齐', 'Align left')} onClick={() => editor.alignSelection('left')}><AlignStartVertical size={16}/></button>
        <button type="button" title={text('水平居中', 'Align horizontal center')} aria-label={text('水平居中', 'Align horizontal center')} onClick={() => editor.alignSelection('centerX')}><AlignCenterVertical size={16}/></button>
        <button type="button" title={text('右对齐', 'Align right')} aria-label={text('右对齐', 'Align right')} onClick={() => editor.alignSelection('right')}><AlignEndVertical size={16}/></button>
        <div className="dsh-ig-fabric-align-divider"/>
        <button type="button" title={text('顶对齐', 'Align top')} aria-label={text('顶对齐', 'Align top')} onClick={() => editor.alignSelection('top')}><AlignStartHorizontal size={16}/></button>
        <button type="button" title={text('垂直居中', 'Align vertical center')} aria-label={text('垂直居中', 'Align vertical center')} onClick={() => editor.alignSelection('centerY')}><AlignCenterHorizontal size={16}/></button>
        <button type="button" title={text('底对齐', 'Align bottom')} aria-label={text('底对齐', 'Align bottom')} onClick={() => editor.alignSelection('bottom')}><AlignEndHorizontal size={16}/></button>
        <div className="dsh-ig-fabric-align-divider"/>
        <button type="button" title={text('同宽（对齐参考层）', 'Match width')} aria-label={text('同宽', 'Match width')} onClick={() => editor.matchSelectionSize('width')}><StretchHorizontal size={16}/></button>
        <button type="button" title={text('同高（对齐参考层）', 'Match height')} aria-label={text('同高', 'Match height')} onClick={() => editor.matchSelectionSize('height')}><StretchVertical size={16}/></button>
        <button type="button" className="dsh-ig-fabric-align-fit" title={text('自动对齐（以最大图层为参考）', 'Auto align to largest layer')} aria-label={text('自动对齐', 'Auto align')} onClick={() => editor.autoAlignSelection()}><Scaling size={16}/></button>
      </div>
    )}
    <div className="dsh-ig-fabric-rail" role="toolbar" aria-label={text('画布工具', 'Canvas tools')}>
      {TOOL_BUTTONS.slice(0, 3).map(([tool, Icon, title, enTitle]) => <button key={tool} type="button" title={tool === 'select' ? text('选择 · 右键打开菜单，按住 Alt 拖动可暂停吸附', 'Select · Right-click for menu, hold Alt to drag without snapping') : text(title, enTitle)} aria-label={text(title, enTitle)} aria-pressed={editor.getCurrentToolId() === tool} onClick={() => setTool(tool)}><Icon size={18}/></button>)}
      <button type="button" title={text('橡皮擦', 'Eraser')} aria-label={text('橡皮擦', 'Eraser')} aria-pressed={editor.getCurrentToolId() === 'erase'} onClick={() => setTool('erase')}><Eraser size={18}/></button>
      {TOOL_BUTTONS.slice(3).map(([tool, Icon, title, enTitle]) => <button key={tool} type="button" title={lang === 'en' ? enTitle : title} aria-label={lang === 'en' ? enTitle : title} aria-pressed={editor.getCurrentToolId() === tool} onClick={() => setTool(tool)}><Icon size={18}/></button>)}
      <button type="button" title={text('添加图片', 'Add image')} aria-label={text('添加图片', 'Add image')} onClick={() => { setShapeMenuOpen(false); imageInputRef.current?.click() }}><ImagePlus size={18}/></button>
      <button type="button" title={text('画框', 'Frame')} aria-label={text('画框', 'Frame')} aria-pressed={editor.getCurrentToolId() === 'frame'} onClick={() => setTool('frame')}><Frame size={18}/></button>
      <div className="dsh-ig-fabric-shape-wrap">
        <button type="button" title={text('更多工具', 'More tools')} aria-label={text('更多工具', 'More tools')} aria-expanded={shapeMenuOpen} onClick={() => { setShapeMenuOpen(value => !value); setMainMenuOpen(false); setPageMenuOpen(false); setMoreMenuOpen(false); setZoomMenuOpen(false) }}><ChevronRight size={18}/></button>
        {shapeMenuOpen && <div className="dsh-ig-fabric-shape-popover" role="menu" aria-label={text('更多形状', 'More shapes')}>
          {SHAPE_TOOLS.map(([tool, Icon, zh, en]) => <button key={tool} type="button" role="menuitemradio" aria-checked={editor.getCurrentToolId() === tool} title={lang === 'en' ? en : zh} aria-label={lang === 'en' ? en : zh} onClick={() => setTool(tool)}><Icon size={19}/></button>)}
        </div>}
      </div>
    </div>
    <div className="dsh-ig-fabric-zoom">
      <button type="button" className="dsh-ig-fabric-zoom-btn" title={text('缩放', 'Zoom')} aria-label={text('缩放', 'Zoom')} aria-expanded={zoomMenuOpen} onClick={() => { setZoomMenuOpen(value => !value); setMainMenuOpen(false); setPageMenuOpen(false); setMoreMenuOpen(false); setShapeMenuOpen(false) }}><span>{zoomPercent}%</span><ChevronRight size={14}/></button>
      {zoomMenuOpen && <div className="dsh-ig-fabric-popover dsh-ig-fabric-zoom-menu">
        <button type="button" onClick={() => { editor.zoomBy(1.25); setZoomMenuOpen(false) }}><Plus size={14}/>{text('放大', 'Zoom in')}</button>
        <button type="button" onClick={() => { editor.zoomBy(0.8); setZoomMenuOpen(false) }}><Minus size={14}/>{text('缩小', 'Zoom out')}</button>
        <button type="button" onClick={() => { editor.zoomToFit(); setZoomMenuOpen(false) }}><Maximize size={14}/>{text('适合内容', 'Fit content')}</button>
        <button type="button" onClick={() => { editor.setZoom(1); setZoomMenuOpen(false) }}><span style={{ width: 14, textAlign: 'center', fontSize: 10, fontWeight: 700 }}>100</span>{text('重置缩放', 'Reset zoom')}</button>
      </div>}
    </div>
  </>

  return <div ref={hostRef} tabIndex={0} className={`dsh-ig-fabric-canvas${typeof document !== 'undefined' && document.documentElement.classList.contains('dark') ? ' is-dark' : ''}`} onDragOverCapture={event => {
    if (!editorRef.current || !event.dataTransfer.types.includes(GALLERY_IMAGE_MIME)) return
    event.preventDefault(); event.stopPropagation(); event.dataTransfer.dropEffect = 'copy'
  }} onDropCapture={event => {
    if (event.dataTransfer.types.includes('Files')) window.dispatchEvent(new DragEvent('dragend'))
    const item = readGalleryImageDrop(event.dataTransfer), current = editorRef.current
    if (!item || !current) return
    event.preventDefault(); event.stopPropagation(); setLandingError(false)
    const generation = getTlLandingGeneration()
    void landTlItems(current, [item], () => editorRef.current === current && generation === getTlLandingGeneration(), () => setLandingError(true)).catch(error => { setLandingError(true); console.warn('[dsh-image-gen] history image drop failed:', error) })
  }}>
    <div className="canvas-editor-host" onContextMenuCapture={event => {
      if (!editor || eraseSessionActive) return
      event.preventDefault(); event.stopPropagation()
      const rect = event.currentTarget.getBoundingClientRect()
      const hit = editor.getShapeIdAtEvent(event.nativeEvent)
      const scene = editor.canvas.getScenePoint(event.nativeEvent)
      if (editor.getCurrentToolId() !== 'select') editor.complete()
      if (hit && !editor.getSelectedShapeIds().includes(hit)) editor.select(hit)
      else if (!hit) editor.selectNone()
      setMainMenuOpen(false); setPageMenuOpen(false); setMoreMenuOpen(false); setZoomMenuOpen(false); setShapeMenuOpen(false)
      setContextMenu({ x: event.clientX - rect.left, y: event.clientY - rect.top, scene: { x: scene.x, y: scene.y } })
    }}><canvas ref={elementRef}/></div>
    <input ref={imageInputRef} type="file" accept="image/*" multiple hidden onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ''; void handleImageFiles(files) }} />
    {toolbar}
    {editor && contextMenu && !eraseSessionActive && <CanvasContextMenu editor={editor} anchor={contextMenu} lang={lang}
      close={() => { setContextMenu(null); hostRef.current?.focus({ preventScroll: true }) }} notify={setNotice}/>}
    {notice && <div className="dsh-ig-fabric-notice" role="status">{notice}</div>}
    {initializing && <div className="dsh-ig-canvas-empty" role="status">{text('正在载入画布…', 'Loading canvas…')}</div>}
    {(landingError || syncStatus.phase !== 'idle' || canvasError || persistenceError) && <div className="dsh-ig-canvas-sync-status" data-phase={canvasError || landingError || persistenceError ? 'error' : syncStatus.phase} role="status" aria-live="polite">
      <span>{canvasError || persistenceError || (landingError ? text('无法读取原图，请重新加载图片后重试。', 'Could not read the original image. Reload it and try again.') : <>{statusText}{syncStatus.phase === 'error' ? `: ${syncError(syncStatus.error, lang)}` : ''}</>)}</span>
      {!landingError && !canvasError && syncStatus.phase === 'error' && <button type="button" onClick={() => retrySync.current()}>{text('重试', 'Retry')}</button>}
    </div>}
    {warnings.length > 0 && <div className="dsh-ig-canvas-warning" role="status">{text(`旧画布已迁移；${warnings.length} 项不支持的内容已保留在旧数据中。`, `${warnings.length} unsupported legacy items were retained in the old canvas data.`)}</div>}
    {editor && <CanvasEditorProvider editor={editor}><CanvasEraseTargetContext.Provider value={eraseContextValue}><CanvasEraseInFront/></CanvasEraseTargetContext.Provider></CanvasEditorProvider>}
    <span hidden data-canvas-version={version}/>
  </div>
})
function syncError(error: string | undefined, lang: 'zh' | 'en'): string {
  const en = lang === 'en'
  if (error?.includes('too-many-selected')) return en ? 'Select at most 16 objects to edit with originals.' : '使用原图编辑时，请一次选择不超过 16 个元素。'
  if (error?.includes('too-large')) return en ? 'An image exceeds the size limit. Reduce its size and retry.' : '图片超出大小限制，请缩小后重试。'
  if (error?.includes('unsupported')) return en ? 'Use PNG, JPEG, WebP or GIF images.' : '请使用 PNG、JPEG、WebP 或 GIF 图片。'
  if (error?.includes('host-unavailable')) return en ? 'Restart DSH to load the updated plugin, then retry.' : '请重启 DSH 加载新版插件后重试。'
  return en ? 'Check the connection or re-import an unavailable image, then retry.' : '请检查连接；若原图已失效，请重新导入后重试。'
}
