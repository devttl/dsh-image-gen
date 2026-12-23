import { snapshotDocument, type CanvasAsset, type CanvasDocument, type CanvasPage, type CanvasShape } from './canvas-model.js'
import { closeCanvasAssetDatabases, hydrateDocumentAssets, isCanvasAssetKey, pruneCanvasAssetBlobs, storeCanvasAssetSource } from './canvas-asset-store.js'

export const CANVAS_DATABASE_NAME = 'dsh-image-gen-workbench-fabric-v1'
export const LEGACY_CANVAS_DATABASE_NAME = 'TLDRAW_DOCUMENT_v2dsh-image-gen-workbench-v1'
const LEGACY_ASSET_DATABASE_NAME = 'TLDRAW_ASSET_STORE_v1dsh-image-gen-workbench-v1'
const STORE = 'kv'
const DOCUMENT_KEY = 'document'
const CHANNEL = `${CANVAS_DATABASE_NAME}:changes`

type Row = Record<string, unknown>
type Point = { x: number; y: number; z?: number }
export type LegacyCanvasAssets = ReadonlyMap<string, unknown> | Readonly<Record<string, unknown>>
const row = (value: unknown): Row => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}
const finite = (value: unknown, fallback = 0): number => typeof value === 'number' && Number.isFinite(value) ? value : fallback
const text = (value: unknown, fallback = ''): string => typeof value === 'string' ? value : fallback
const compareIndex = (a: Row, b: Row): number => text(a.index) < text(b.index) ? -1 : text(a.index) > text(b.index) ? 1 : 0
const isPoint = (value: unknown): value is Point => typeof row(value).x === 'number' && Number.isFinite(row(value).x) && typeof row(value).y === 'number' && Number.isFinite(row(value).y)

function emptyDocument(): CanvasDocument {
  return { version: 1, shapes: [], assets: [], pages: [{ id: 'page:main', name: 'Page 1' }] }
}

/** Reject unreadable/newer data rather than replacing it with an empty canvas. */
function assertDocument(value: unknown): asserts value is CanvasDocument {
  const doc = row(value)
  if (doc.version !== 1 || !Array.isArray(doc.shapes) || !Array.isArray(doc.assets) || !Array.isArray(doc.pages) || !doc.pages.length) {
    throw new Error('Canvas document is invalid or uses an unsupported version')
  }
  if (doc.selectedShapeIds !== undefined && (!Array.isArray(doc.selectedShapeIds) || doc.selectedShapeIds.some(id => typeof id !== 'string'))) {
    throw new Error('Canvas document contains invalid selected shape IDs')
  }
  const ids = new Set<string>()
  for (const entry of [...doc.pages, ...doc.assets, ...doc.shapes]) {
    const id = row(entry).id
    if (typeof id !== 'string' || !id || ids.has(id)) throw new Error('Canvas document contains missing or duplicate record IDs')
    ids.add(id)
  }
  const pages = new Set(doc.pages.map(p => row(p).id))
  if (doc.pages.some(p => typeof row(p).name !== 'string') || doc.assets.some(a => {
    const asset = row(a), props = row(asset.props)
    return asset.typeName !== 'asset' || asset.type !== 'image' || (typeof props.src !== 'string' && props.src !== null) || !Number.isFinite(props.w) || !Number.isFinite(props.h)
  }) || doc.shapes.some(s => {
    const shape = row(s), props = row(shape.props)
    return shape.typeName !== 'shape' || typeof shape.type !== 'string' || !pages.has(shape.parentId) ||
      ![shape.x, shape.y, shape.rotation, shape.opacity, props.w, props.h].every(n => typeof n === 'number' && Number.isFinite(n))
  })) throw new Error('Canvas document contains invalid pages, assets, or shapes')
}

function halfFloat(bits: number): number {
  const sign = bits & 0x8000 ? -1 : 1
  const exponent = (bits >> 10) & 31, fraction = bits & 1023
  return sign * (exponent === 0 ? fraction * 2 ** -24 : exponent === 31 ? (fraction ? NaN : Infinity) : (1 + fraction / 1024) * 2 ** (exponent - 15))
}

/** tldraw v5: Float32 first point + Float16 deltas; pre-v5 points: absolute Float16. */
function decodePoints(encoded: string, delta: boolean): Point[] {
  if (!encoded) return []
  const binary = atob(encoded)
  const bytes = Uint8Array.from(binary, c => c.charCodeAt(0))
  const firstBytes = delta ? 12 : 6
  if (bytes.length < firstBytes || (bytes.length - firstBytes) % 6) throw new Error('Invalid encoded drawing segment length')
  const view = new DataView(bytes.buffer)
  const points: Point[] = []
  let x = 0, y = 0, z = 0
  let offset = 0
  if (delta) {
    x = view.getFloat32(0, true); y = view.getFloat32(4, true); z = view.getFloat32(8, true)
    points.push({ x, y, z }); offset = 12
  }
  for (; offset < bytes.length; offset += 6) {
    const px = halfFloat(view.getUint16(offset, true)), py = halfFloat(view.getUint16(offset + 2, true)), pz = halfFloat(view.getUint16(offset + 4, true))
    x = delta ? x + px : px; y = delta ? y + py : py; z = delta ? z + pz : pz
    points.push({ x, y, z })
  }
  if (points.some(p => !isPoint(p) || !Number.isFinite(p.z))) throw new Error('Invalid encoded drawing coordinates')
  return points
}

function richTextPlain(value: unknown): string {
  if (typeof value === 'string') return value
  const node = row(value)
  if (typeof node.text === 'string') return node.text
  if (!Array.isArray(node.content)) return ''
  return node.content.map(child => richTextPlain(child) + (['paragraph', 'heading'].includes(text(row(child).type)) ? '\n' : '')).join('').replace(/\n$/, '')
}

async function blobDataUrl(blob: Blob): Promise<string> {
  // No transient object URLs: the new document remains usable after reload.
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const parts: string[] = []
  for (let start = 0; start < bytes.length; start += 0x6000) {
    parts.push(String.fromCharCode(...bytes.subarray(start, start + 0x6000)))
  }
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(parts.join(''))}`
}

/**
 * A dependency-free, non-mutating conversion. Original records/props are retained
 * in meta.legacyTldraw, including unsupported geometry and binding information.
 * Rendering approximations are explicit migrationWarnings, never silent drops.
 */
export async function convertLegacyCanvas(
  records: readonly unknown[] | Readonly<Record<string, unknown>>,
  indexedAssets: LegacyCanvasAssets = new Map(),
): Promise<CanvasDocument> {
  const values = Array.isArray(records) ? records : Object.values(records)
  const warnings: string[] = []
  const warn = (message: string): void => { if (!warnings.includes(message)) warnings.push(message) }
  const source: Row[] = []
  const seen = new Set<string>()
  for (const value of values) {
    const record = row(value)
    const id = text(record.id)
    if (!id) { warn('Legacy record without an ID could not be converted; the original database is unchanged.'); continue }
    if (seen.has(id)) { warn(`${id}: duplicate record ID; the last occurrence is retained.`); source.splice(source.findIndex(r => r.id === id), 1) }
    seen.add(id); source.push(record)
  }
  const pages: CanvasPage[] = source.filter(r => r.typeName === 'page').sort(compareIndex).map(r => ({ ...r, id: text(r.id), name: text(r.name, 'Untitled page') }))
  if (!pages.length) {
    pages.push(...emptyDocument().pages)
    if (source.length) warn('Legacy document has no pages; records were attached to a recovery page.')
  }
  const pageIds = new Set(pages.map(p => p.id))
  const blobs = indexedAssets instanceof Map ? indexedAssets : new Map(Object.entries(indexedAssets))
  const usedBlobs = new Set<string>()
  const assets: CanvasAsset[] = []
  for (const record of source.filter(r => r.typeName === 'asset')) {
    const id = text(record.id), props = row(record.props)
    if (record.type !== 'image') { warn(`${id}: unsupported asset type ${text(record.type, '(missing)')}; original asset remains in the legacy database.`); continue }
    let src = typeof props.src === 'string' ? props.src : null
    const key = src?.startsWith('asset:') ? src : id
    const stored = blobs.get(key) ?? blobs.get(id)
    if (stored !== undefined) usedBlobs.add(blobs.has(key) ? key : id)
    if ((!src || src.startsWith('asset:') || src.startsWith('blob:')) && stored !== undefined) {
      if (typeof Blob !== 'undefined' && stored instanceof Blob) src = await blobDataUrl(stored)
      else if (typeof stored === 'string' && !stored.startsWith('asset:') && !stored.startsWith('blob:')) src = stored
      else warn(`${id}: indexed asset is not a Blob or durable URL; original bytes are unchanged.`)
    }
    if (!src || src.startsWith('asset:') || src.startsWith('blob:')) warn(`${id}: image bytes are missing or the source URL is transient; restore from the untouched legacy database.`)
    assets.push({
      id, typeName: 'asset', type: 'image', meta: { ...row(record.meta), legacyTldraw: structuredClone(record) },
      props: { ...props, name: text(props.name, id), src, w: finite(props.w, 1), h: finite(props.h, 1), mimeType: text(props.mimeType, typeof Blob !== 'undefined' && stored instanceof Blob ? stored.type : 'image/png'), isAnimated: props.isAnimated === true, fileSize: finite(props.fileSize, typeof Blob !== 'undefined' && stored instanceof Blob ? stored.size : 0) },
    })
  }
  for (const id of blobs.keys()) if (!usedBlobs.has(id)) warn(`${id}: unreferenced indexed asset retained only in the untouched legacy database.`)
  const assetIds = new Set(assets.map(a => a.id))
  const originals = source.filter(r => r.typeName === 'shape')
  const shapeById = new Map(originals.map(s => [text(s.id), s]))
  type Transform = { x: number; y: number; rotation: number; pageId: string; opacity: number; locked: boolean }
  const transforms = new Map<string, Transform>()
  const visiting = new Set<string>()
  const transform = (shape: Row): Transform => {
    const id = text(shape.id)
    const cached = transforms.get(id)
    if (cached) return cached
    const result: Transform = { x: finite(shape.x), y: finite(shape.y), rotation: finite(shape.rotation), pageId: pages[0]!.id, opacity: finite(shape.opacity, 1), locked: shape.isLocked === true }
    const parentId = text(shape.parentId)
    if (visiting.has(id)) { warn(`${id}: cyclic parent hierarchy; recovered on ${result.pageId} with original transform in metadata.`); return result }
    visiting.add(id)
    const parent = shapeById.get(parentId)
    if (parent) {
      const p = transform(parent), cos = Math.cos(p.rotation), sin = Math.sin(p.rotation)
      const x = result.x, y = result.y
      result.x = p.x + cos * x - sin * y; result.y = p.y + sin * x + cos * y
      result.rotation += p.rotation; result.pageId = p.pageId; result.opacity *= p.opacity; result.locked ||= p.locked
      if (parent.type === 'frame') warn(`${id}: frame transform is preserved, but frame clipping is not reproduced; the original parent is in metadata.`)
    } else if (pageIds.has(parentId)) result.pageId = parentId
    else {
      if (parentId.startsWith('page:')) { pages.push({ id: parentId, name: 'Recovered page' }); pageIds.add(parentId); result.pageId = parentId }
      warn(`${id}: missing parent ${parentId || '(missing)'}; recovered on ${result.pageId}.`)
    }
    visiting.delete(id); transforms.set(id, result)
    return result
  }
  const bindings = source.filter(r => r.typeName === 'binding')
  const shapes: CanvasShape[] = []
  const supported = new Set(['image', 'text', 'note', 'geo', 'draw', 'line', 'arrow', 'frame', 'group'])
  for (const original of originals) {
    const id = text(original.id), type = text(original.type, 'unknown'), props = structuredClone(row(original.props))
    const t = transform(original)
    const legacy = structuredClone(original)
    const relatedBindings = bindings.filter(b => b.fromId === id || b.toId === id)
    const shape: CanvasShape = {
      id, typeName: 'shape', type, x: t.x, y: t.y, rotation: t.rotation, parentId: t.pageId, index: text(original.index, 'a1'), isLocked: t.locked, opacity: t.opacity,
      meta: { ...row(original.meta), legacyTldraw: legacy, ...(relatedBindings.length ? { legacyTldrawBindings: structuredClone(relatedBindings) } : {}) },
      props: { ...props, w: finite(props.w, type === 'note' ? 200 : 1), h: finite(props.h, type === 'note' ? 200 : 1), assetId: typeof props.assetId === 'string' ? props.assetId : null, crop: (props.crop ?? null) as CanvasShape['props']['crop'], flipX: props.flipX === true, flipY: props.flipY === true, scale: finite(props.scale, 1) },
    }
    const converted = shape.props
    if (![original.x, original.y, original.rotation].every(v => typeof v === 'number' && Number.isFinite(v))) warn(`${id}: incomplete position/rotation was recovered with defaults; original values are in metadata.`)
    if (!supported.has(type)) warn(`${id}: unsupported shape type ${type}; raw shape and props retained for recovery, rendering may be incomplete.`)
    if (type === 'image' && (!converted.assetId || !assetIds.has(converted.assetId))) warn(`${id}: referenced image asset ${converted.assetId ?? '(missing)'} is unavailable.`)
    if (type === 'text' || type === 'note' || type === 'geo') {
      converted.text = typeof props.text === 'string' ? props.text : richTextPlain(props.richText)
      if (type === 'text' && typeof props.h !== 'number') converted.h = Math.max(1, text(converted.text).split('\n').length) * 32 * Math.abs(converted.scale)
      warn(`${id}: ${type} typography/fill is approximated; original rich text and styles are preserved in props and metadata.`)
    }
    if (type === 'geo') converted.h += finite(props.growY)
    if (type === 'group') { converted.isLegacyContainer = true; warn(`${id}: group hierarchy flattened to page coordinates; group record and original child parents retained in metadata.`) }
    if (['draw', 'line', 'arrow'].includes(type)) {
      const path: Array<Array<string | number>> = []
      const points: Point[] = []
      const append = (pts: Point[], move: boolean): void => {
        pts.forEach((p, i) => { path.push([move && i === 0 || !path.length ? 'M' : 'L', p.x, p.y]); points.push(p) })
      }
      if (type === 'draw') {
        if (!Array.isArray(props.segments)) warn(`${id}: drawing has no segment array; original props retained.`)
        for (const value of Array.isArray(props.segments) ? props.segments : []) {
          const segment = row(value)
          try {
            const pts = typeof segment.path === 'string' ? decodePoints(segment.path, true) : typeof segment.points === 'string' ? decodePoints(segment.points, false) : Array.isArray(segment.points) ? segment.points.map(p => {
              if (!isPoint(p)) throw new Error('Invalid drawing point')
              return p
            }) : []
            append(pts.map(p => ({ ...p, x: p.x * finite(props.scaleX, 1), y: p.y * finite(props.scaleY, 1) })), true)
          } catch (error) { warn(`${id}: drawing segment could not be decoded (${error instanceof Error ? error.message : String(error)}); original segment retained.`) }
        }
        if (props.isClosed && path.length) path.push(['Z'])
        warn(`${id}: freehand pressure/smoothing, dash and fill rendering are approximated by a vector path; original segments retained.`)
      } else if (type === 'line') {
        const entries = Array.isArray(props.points) ? props.points : Object.values(row(props.points ?? props.handles)).sort((a, b) => compareIndex(row(a), row(b)))
        append(entries.filter(isPoint), true)
        if (entries.some(p => !isPoint(p))) warn(`${id}: invalid line points retained only in original props.`)
        if (props.spline === 'cubic') warn(`${id}: cubic line approximated by a polyline; control points retained.`)
      } else {
        if (isPoint(props.start) && isPoint(props.end)) append([props.start, props.end], true)
        else warn(`${id}: arrow endpoints require unsupported legacy bindings; original props and bindings retained.`)
        warn(`${id}: arrow rendered as a line; arrowheads, bindings, bends/elbows and labels may need manual adjustment; all original props/bindings retained.`)
      }
      converted.path = path
      const widths: Record<string, number> = { s: 2, m: 3.5, l: 5, xl: 10 }
      converted.strokeWidth = finite(props.strokeWidth, (widths[text(props.size)] ?? 3.5) * Math.abs(converted.scale))
      if (points.length) {
        const xs = points.map(p => p.x), ys = points.map(p => p.y)
        // Path coordinates remain relative to the original shape origin (including negative values).
        const minX = xs.reduce((a, b) => Math.min(a, b)), maxX = xs.reduce((a, b) => Math.max(a, b))
        const minY = ys.reduce((a, b) => Math.min(a, b)), maxY = ys.reduce((a, b) => Math.max(a, b))
        const cos = Math.cos(shape.rotation), sin = Math.sin(shape.rotation)
        shape.x += cos * minX - sin * minY; shape.y += sin * minX + cos * minY
        for (const command of path) if (command.length >= 3) { command[1] = finite(command[1]) - minX; command[2] = finite(command[2]) - minY }
        converted.w = Math.max(maxX - minX, converted.strokeWidth); converted.h = Math.max(maxY - minY, converted.strokeWidth)
        converted.pathOffset = { x: 0, y: 0 }
      } else warn(`${id}: no drawable path could be recovered; raw geometry remains in metadata.`)
    }
    shapes.push(shape)
  }
  // A group's fractional index orders the entire subtree, not each child globally.
  // Traverse siblings in legacy order, then assign flat stable ordering per page.
  const emitted = new Set<string>()
  const ordered: CanvasShape[] = []
  const convertedById = new Map(shapes.map(s => [s.id, s]))
  const children = new Map<string, Row[]>()
  for (const original of originals) {
    const parentId = text(original.parentId)
    const siblings = children.get(parentId) ?? []; siblings.push(original); children.set(parentId, siblings)
  }
  const emit = (original: Row): void => {
    const id = text(original.id)
    if (emitted.has(id)) return
    emitted.add(id)
    const shape = convertedById.get(id)
    if (shape) ordered.push(shape)
    for (const child of (children.get(id) ?? []).sort(compareIndex)) emit(child)
  }
  for (const page of pages) for (const original of (children.get(page.id) ?? []).sort(compareIndex)) emit(original)
  for (const original of [...originals].sort(compareIndex)) emit(original)
  const pageIndex = new Map<string, number>()
  for (const shape of ordered) {
    const index = pageIndex.get(shape.parentId) ?? 0
    shape.index = `a${String(index).padStart(10, '0')}`; pageIndex.set(shape.parentId, index + 1)
  }
  for (const record of source) {
    if (record.typeName === 'binding') warn(`${text(record.id)}: live binding is not migrated; related shape metadata retains the binding and the legacy database is untouched.`)
    else if (!['shape', 'asset', 'page', 'document', 'camera', 'instance', 'instance_page_state', 'instance_presence', 'pointer'].includes(text(record.typeName))) warn(`${text(record.id)}: unsupported record type ${text(record.typeName)} remains in the untouched legacy database.`)
  }
  const document: CanvasDocument = { version: 1, shapes: ordered, assets, pages, ...(warnings.length ? { migrationWarnings: warnings } : {}) }
  assertDocument(document)
  return document
}

function databaseFactory(): IDBFactory {
  if (!globalThis.indexedDB) throw new Error('IndexedDB is unavailable; canvas data has not been overwritten')
  return globalThis.indexedDB
}

/** Open legacy databases without upgrades, writes, deletion, or even creating an empty DB. */
async function openDatabase(name: string, legacy = false): Promise<IDBDatabase | null> {
  const factory = databaseFactory()
  if (legacy && typeof factory.databases === 'function' && !(await factory.databases()).some(db => db.name === name)) return null
  return new Promise((resolve, reject) => {
    const request = legacy ? factory.open(name) : factory.open(name, 1)
    let absent = false, settled = false
    request.onupgradeneeded = () => {
      if (legacy) { absent = true; request.transaction!.abort(); return }
      request.result.createObjectStore(STORE)
    }
    request.onblocked = () => { settled = true; reject(new Error(`Canvas database is blocked: ${name}; close other tabs and retry`)) }
    request.onerror = () => {
      if (absent) resolve(null)
      else reject(request.error ?? new Error(`Could not open canvas database ${name}`))
    }
    request.onsuccess = () => {
      const db = request.result
      if (settled) { db.close(); return }
      db.onversionchange = () => db.close()
      resolve(db)
    }
  })
}

function transactionResult<T>(tx: IDBTransaction, result: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(result())
    tx.onabort = () => reject(tx.error ?? new Error('Canvas database transaction was aborted'))
    tx.onerror = () => reject(tx.error ?? new Error('Canvas database transaction failed'))
  })
}

async function readDocument(db: IDBDatabase): Promise<CanvasDocument | undefined> {
  const tx = db.transaction(STORE, 'readonly')
  const request = tx.objectStore(STORE).get(DOCUMENT_KEY)
  const value: unknown = await transactionResult(tx, () => request.result)
  if (value === undefined) return undefined
  assertDocument(value)
  return value
}

async function readLegacyAssets(db: IDBDatabase): Promise<Map<string, unknown>> {
  if (!db.objectStoreNames.contains('assets')) return new Map()
  const tx = db.transaction('assets', 'readonly'), store = tx.objectStore('assets')
  const keys = store.getAllKeys(), values = store.getAll()
  return transactionResult(tx, () => new Map(keys.result.map((key, i) => [String(key), values.result[i]])))
}

async function migrateLegacy(): Promise<CanvasDocument> {
  const db = await openDatabase(LEGACY_CANVAS_DATABASE_NAME, true)
  if (!db) return emptyDocument()
  let records: unknown[], assets: Map<string, unknown>
  try {
    if (!db.objectStoreNames.contains('records')) throw new Error('Legacy canvas records store is missing; original database has not been changed')
    // Issue every request synchronously in one transaction: awaiting records before
    // requesting assets can let native IndexedDB auto-commit the transaction.
    const stores = db.objectStoreNames.contains('assets') ? ['records', 'assets'] : ['records']
    const tx = db.transaction(stores, 'readonly')
    const recordRequest = tx.objectStore('records').getAll()
    const assetStore = stores.includes('assets') ? tx.objectStore('assets') : undefined
    const keys = assetStore?.getAllKeys(), values = assetStore?.getAll()
    const result = await transactionResult(tx, () => ({ records: recordRequest.result as unknown[], assets: new Map((keys?.result ?? []).map((key, i) => [String(key), values!.result[i]])) }))
    records = result.records; assets = result.assets
  } finally { db.close() }
  // Older tldraw versions stored blobs in a separate DB. Read it, never call
  // tldraw's migration helper (which copies and DELETES that source database).
  const oldAssets = await openDatabase(LEGACY_ASSET_DATABASE_NAME, true)
  if (oldAssets) {
    try { for (const [key, value] of await readLegacyAssets(oldAssets)) if (!assets.has(key)) assets.set(key, value) }
    finally { oldAssets.close() }
  }
  return convertLegacyCanvas(records, assets)
}

/** Loads once from tldraw only when the independent Fabric document is absent. */
export async function loadCanvasDocument(): Promise<CanvasDocument> {
  const db = (await openDatabase(CANVAS_DATABASE_NAME))!
  let result: CanvasDocument
  try {
    const existing = await readDocument(db)
    if (existing) result = existing
    else {
      const migrated = await migrateLegacy()
      // Another tab may have saved while assets were being decoded. First writer
      // wins migration; never overwrite a newer independent document with it.
      const tx = db.transaction(STORE, 'readwrite'), store = tx.objectStore(STORE)
      const request = store.get(DOCUMENT_KEY)
      let migratedResult = migrated, invalid: unknown
      request.onsuccess = () => {
        if (request.result === undefined) store.put(migrated, DOCUMENT_KEY)
        else {
          try { assertDocument(request.result); migratedResult = request.result }
          catch (error) { invalid = error; tx.abort() }
        }
      }
      try { result = await transactionResult(tx, () => migratedResult) }
      catch (error) { throw invalid ?? error }
    }
  } finally { db.close() }
  // Stored documents reference asset blobs by key; legacy documents inline their
  // data URLs. Hydrate keys so the editor always works with renderable sources.
  return hydrateDocumentAssets(result)
}

interface Subscription { listener: (document: CanvasDocument) => void; sourceId?: string }
const subscriptions = new Set<Subscription>()
let channel: BroadcastChannel | undefined
let fallbackListening = false
interface ChangeMessage { type: 'canvas-document'; sourceId?: string; nonce: string }
function deliver(document: CanvasDocument, sourceId?: string): void {
  for (const subscription of [...subscriptions]) {
    if (sourceId !== undefined && sourceId === subscription.sourceId) continue
    // Shape/page records are copied so one subscriber cannot mutate another's
    // view, while the inlined image payloads stay shared: a full deep clone here
    // duplicates every multi-megabyte source on each cross-canvas delivery.
    try { subscription.listener(snapshotDocument(document)) }
    catch (error) { console.error('Canvas document subscriber failed', error) }
  }
}
function receive(value: unknown): void {
  const message = row(value)
  if (message.type !== 'canvas-document') return
  const sourceId = typeof message.sourceId === 'string' ? message.sourceId : undefined
  // Broadcast only invalidations; documents can contain large inlined originals.
  void loadCanvasDocument().then(document => deliver(document, sourceId)).catch(error => console.error('Canvas document notification reload failed', error))
}
const onStorage = (event: StorageEvent): void => {
  if (event.key !== CHANNEL || !event.newValue) return
  // Fallback sends only an invalidation, never multi-MB images through localStorage.
  let sourceId: string | undefined
  try {
    const payload: unknown = JSON.parse(event.newValue)
    if (typeof row(payload).sourceId === 'string') sourceId = row(payload).sourceId as string
  } catch { /* Ignore older/unrecognized invalidation values. */ }
  void loadCanvasDocument().then(doc => deliver(doc, sourceId)).catch(error => console.error('Canvas document notification reload failed', error))
}
function startNotifications(): void {
  if (!channel && typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(CHANNEL)
      channel.onmessage = event => receive(event.data)
      return
    } catch { /* Use the storage invalidation fallback where available. */ }
  }
  if (!channel && !fallbackListening && typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage); fallbackListening = true
  }
}

/**
 * Notifications happen only AFTER the transaction commits. Pass an editor ID to
 * both save/subscribe to exclude the writer; without IDs all subscribers receive
 * the change. Consumers must not save again merely because they received it.
 */
export async function saveCanvasDocument(document: CanvasDocument, sourceId?: string): Promise<void> {
  assertDocument(document)
  // Persist image bytes as blobs addressed by key; the document record stays
  // small and autosaves no longer rewrite every image payload.
  const snapshot = snapshotDocument(document)
  for (const asset of snapshot.assets) {
    if (asset.props.src !== null) asset.props.src = await storeCanvasAssetSource(asset.id, asset.props.src)
  }
  // Drop blobs that no longer have an owner (image deleted, erased, replaced).
  void pruneCanvasAssetBlobs(snapshot.assets.flatMap(asset => asset.props.src !== null && isCanvasAssetKey(asset.props.src) ? [asset.props.src] : []))
  // Live subscribers still hold in-memory data URLs; deliver the renderable
  // document rather than the keyed persistence record.
  const live = snapshotDocument(document)
  const db = (await openDatabase(CANVAS_DATABASE_NAME))!
  try {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(snapshot, DOCUMENT_KEY)
    await transactionResult(tx, () => undefined)
  } finally { db.close() }
  deliver(live, sourceId)
  // A writer need not have a subscription. A short-lived sender also avoids
  // keeping the Node/browser event loop alive after the last reader disposes.
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const sender = new BroadcastChannel(CHANNEL)
      try { sender.postMessage({ type: 'canvas-document', nonce: `${Date.now()}:${Math.random()}`, ...(sourceId === undefined ? {} : { sourceId }) } satisfies ChangeMessage) }
      finally { sender.close() }
    } catch (error) { console.error('Canvas saved, but cross-tab notification failed', error) }
  } else if (typeof window !== 'undefined') {
    try { window.localStorage.setItem(CHANNEL, JSON.stringify({ sourceId, nonce: `${Date.now()}:${Math.random()}` })) }
    catch (error) { console.error('Canvas saved, but cross-tab notification failed', error) }
  }
}

export function subscribeCanvasDocument(listener: (document: CanvasDocument) => void, sourceId?: string): () => void {
  const subscription: Subscription = { listener, ...(sourceId === undefined ? {} : { sourceId }) }
  subscriptions.add(subscription)
  startNotifications()
  return () => {
    subscriptions.delete(subscription)
    if (!subscriptions.size) {
      channel?.close(); channel = undefined
      if (fallbackListening) { window.removeEventListener('storage', onStorage); fallbackListening = false }
      void closeCanvasAssetDatabases()
    }
  }
}
