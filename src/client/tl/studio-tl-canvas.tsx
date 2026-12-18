import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FC } from 'react'
import { ArrowDownToLine, ArrowRight, Circle, FilePlus2, Hand, MousePointer2, Pencil, Redo2, RectangleHorizontal, Shapes, Trash2, Type, Undo2, ZoomIn, ZoomOut } from 'lucide-react'
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { blobToDataUrl } from '../browser-image-utils.js'
import { clearAttachmentCache, fetchAttachmentBlob } from '../image-cache.js'
import { CANVAS_MAX_PROMPT_CHARS } from '../../shared.js'
import { startCanvasSync, type CanvasSyncStatus } from './canvas-sync.js'
import { clearTlLandings, getTlLandingGeneration, registerTlLandingConsumer, type TlLandingItem } from './tl-canvas-bridge.js'
import { GALLERY_IMAGE_MIME, readGalleryImageDrop } from './gallery-image-transfer.js'
import { CanvasEraseInFront, CanvasEraseTargetContext, notifyCanvasEraseClear, type CanvasEraseTarget } from './canvas-erase.js'
import { CanvasEditor, CanvasEditorProvider, createShapeId, type CanvasAsset, type CanvasImageShape, type CanvasShape } from './fabric-editor.js'

const MAX_DISPLAY_SIDE = 380
const GRID_GAP = 40
const GRID_COLS = 3
const mountedCanvases = new Set<() => void>()
const mountedEditors = new Set<CanvasEditor>()

export function clearStudioTlCanvases(): boolean {
  if (!mountedCanvases.size) return false
  clearTlLandings()
  for (const clear of mountedCanvases) clear()
  clearAttachmentCache()
  return true
}
export function deselectStudioTlCanvases(): boolean {
  if (!mountedEditors.size) return false
  for (const editor of mountedEditors) editor.run(() => editor.selectNone())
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
  ['select', MousePointer2, '选择'], ['hand', Hand, '平移'], ['draw', Pencil, '画笔'],
  ['rectangle', RectangleHorizontal, '矩形'], ['ellipse', Circle, '椭圆'], ['arrow', ArrowRight, '箭头'], ['text', Type, '文字'], ['note', Shapes, '便签'],
] as const

export const StudioTlCanvas: FC<{ lang?: 'zh' | 'en'; editTarget?: CanvasEraseTarget | undefined }> = memo(function StudioTlCanvas({ lang = 'zh', editTarget }) {
  const hostRef = useRef<HTMLDivElement | null>(null), elementRef = useRef<HTMLCanvasElement | null>(null)
  const editorRef = useRef<CanvasEditor | null>(null), syncRef = useRef<(() => void) | null>(null), retrySync = useRef<() => void>(() => {})
  const [editor, setEditor] = useState<CanvasEditor | null>(null), [syncStatus, setSyncStatus] = useState<CanvasSyncStatus>({ phase: 'idle', count: 0 })
  const [landingError, setLandingError] = useState(false), [initializing, setInitializing] = useState(true), [canvasError, setCanvasError] = useState(''), [warnings, setWarnings] = useState<string[]>([])
  const [eraseSessionActive, setEraseSessionActive] = useState(false)
  const editTargetRef = useRef<CanvasEraseTarget | undefined>(editTarget)
  useEffect(() => { editTargetRef.current = editTarget }, [editTarget])
  const eraseContextValue = useMemo(() => ({ lang, editTarget, editTargetRef, sessionActive: eraseSessionActive, setSessionActive: setEraseSessionActive }), [lang, editTarget, eraseSessionActive])
  const version = useSyncExternalStore(editor?.subscribe ?? (() => () => {}), editor?.getVersion ?? (() => 0), editor?.getVersion ?? (() => 0))
  const selected = editor?.getSelectedShapeIds().length ?? 0
  const onError = useCallback((error: unknown) => { console.error('[dsh-image-gen] Fabric canvas error:', error); setCanvasError(lang === 'en' ? 'Canvas failed to load. Your saved canvas data was left untouched; retry by reopening this view.' : '画布加载失败，已保留原有数据；请重新打开此视图重试。') }, [lang])

  useEffect(() => {
    const element = elementRef.current, host = hostRef.current
    if (!element || !host) return
    const instance = new CanvasEditor(element, onError)
    let active = true, stopLanding = () => {}, stopSync = () => {}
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
      stopSync = startCanvasSync(instance, setSyncStatus); syncRef.current = stopSync; retrySync.current = () => stopSync()
      const clear = (): void => {
        setLandingError(false); notifyCanvasEraseClear(instance); stopSync()
        instance.complete(); instance.run(() => {
          instance.selectNone(); instance.deleteShapes(instance.store.allRecords().filter(r => r.typeName === 'shape').map(r => r.id))
          for (const page of instance.getPages().slice(1)) instance.deletePage(page.id)
          instance.deleteAssets(instance.getAssets()); instance.setCamera({ x: 0, y: 0, z: 1 })
        }, { history: 'ignore', ignoreShapeLock: true })
        instance.clearHistory(); stopSync = startCanvasSync(instance, setSyncStatus); syncRef.current = stopSync
        retrySync.current = () => stopSync()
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
  const setTool = (tool: string) => editor?.setCurrentTool(tool)
  const text = (zh: string, en: string) => lang === 'en' ? en : zh
  const setColor = (color: string) => {
    if (!editor) return
    editor.setStyleForNextShapes('color', color)
    editor.run(() => { for (const shape of editor.getSelectedShapes().filter(shape => !shape.isLocked)) editor.updateShape({ id: shape.id, props: { color } }) })
  }
  const toolbar = editor && <div className="dsh-ig-canvas-toolbar" aria-label={text('画布工具', 'Canvas tools')}>
    {TOOL_BUTTONS.map(([tool, Icon, title]) => <button key={tool} type="button" title={lang === 'en' ? ({ select: 'Select', hand: 'Pan', draw: 'Draw', rectangle: 'Rectangle', ellipse: 'Ellipse', arrow: 'Arrow', text: 'Text', note: 'Note' } as Record<string, string>)[tool] : title} aria-label={title} aria-pressed={editor.getCurrentToolId() === tool} onClick={() => setTool(tool)}><Icon size={16}/></button>)}
    <select aria-label={text('画笔粗细', 'Brush size')} title={text('画笔粗细', 'Brush size')} defaultValue="3" onChange={event => editor.setBrushWidth(Number(event.target.value))}><option value="2">S</option><option value="4">M</option><option value="8">L</option><option value="14">XL</option></select>
    <select aria-label={text('颜色', 'Color')} title={text('颜色', 'Color')} defaultValue="black" onChange={event => setColor(event.target.value)}><option value="black">●</option><option value="red">●</option><option value="blue">●</option><option value="green">●</option><option value="yellow">●</option><option value="violet">●</option></select>
    <div role="separator"/>
    <select aria-label={text('画布页面', 'Canvas page')} title={text('画布页面', 'Canvas page')} value={editor.getCurrentPageId()} onChange={event => editor.setCurrentPage(event.target.value)}>
      {editor.getPages().map((page, index) => <option key={page.id} value={page.id}>{page.name || String(index + 1)}</option>)}
    </select>
    <button type="button" title={text('新建页面', 'Add page')} aria-label={text('新建页面', 'Add page')} onClick={() => editor.addPage()}><FilePlus2 size={16}/></button>
    <div role="separator"/>
    <button type="button" title={text('撤销', 'Undo')} aria-label={text('撤销', 'Undo')} onClick={() => editor.undo()}><Undo2 size={16}/></button>
    <button type="button" title={text('重做', 'Redo')} aria-label={text('重做', 'Redo')} onClick={() => editor.redo()}><Redo2 size={16}/></button>
    <button type="button" title={text('缩小', 'Zoom out')} aria-label={text('缩小', 'Zoom out')} onClick={() => editor.zoomBy(0.8)}><ZoomOut size={16}/></button>
    <button type="button" title={text('放大', 'Zoom in')} aria-label={text('放大', 'Zoom in')} onClick={() => editor.zoomBy(1.25)}><ZoomIn size={16}/></button>
    <button type="button" title={text('适合内容', 'Fit content')} aria-label={text('适合内容', 'Fit content')} onClick={() => editor.zoomToFit()}><ArrowDownToLine size={16}/></button>
    <button type="button" title={text('删除选中项', 'Delete selection')} aria-label={text('删除选中项', 'Delete selection')} disabled={!selected || eraseSessionActive} onClick={() => editor.deleteShapes(editor.getSelectedShapes().filter(shape => !shape.isLocked).map(shape => shape.id))}><Trash2 size={16}/></button>
  </div>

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
    <div className="canvas-editor-host"><canvas ref={elementRef}/></div>
    {toolbar}
    {initializing && <div className="dsh-ig-canvas-empty" role="status">{text('正在载入画布…', 'Loading canvas…')}</div>}
    {(landingError || syncStatus.phase !== 'idle' || canvasError) && <div className="dsh-ig-canvas-sync-status" data-phase={canvasError || landingError ? 'error' : syncStatus.phase} role="status" aria-live="polite">
      <span>{canvasError || (landingError ? text('无法读取原图，请重新加载图片后重试。', 'Could not read the original image. Reload it and try again.') : <>{statusText}{syncStatus.phase === 'error' ? `: ${syncError(syncStatus.error, lang)}` : ''}</>)}</span>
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
