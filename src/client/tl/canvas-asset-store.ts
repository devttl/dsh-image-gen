/**
 * Blob storage for canvas image assets.
 *
 * Canvas documents used to inline every image as a base64 data URL. A document
 * with a few dozen 4K images then reached hundreds of megabytes, and every
 * autosave rewrote all of it (metadata plus every image payload) in IndexedDB.
 * Original bytes now live in their own blob store, addressed by a stable
 * content-derived key that is persisted in `asset.props.src`. Saving a
 * document whose images did not change writes only the small metadata record.
 *
 * Legacy documents keep inline `data:` sources (or remote `http(s):` URLs) and
 * keep working unchanged. `hydrateDocumentAssets()` loads stored blobs back
 * into data URLs before the document is handed to the editor.
 */

export const CANVAS_ASSET_DATABASE_NAME = 'dsh-image-gen-workbench-assets-v1'
const ASSET_STORE = 'assets'
const ASSET_KEY_PREFIX = 'blob:canvas-asset:'

/** Is `src` a key into our own blob store (as opposed to a legacy inline/remote URL)? */
export function isCanvasAssetKey(src: string | null | undefined): src is string {
  return typeof src === 'string' && src.startsWith(ASSET_KEY_PREFIX)
}

/** Sample the head, middle and tail of a data URL: cheap and stable across saves. */
function contentSample(src: string): string {
  const middle = Math.floor(src.length / 2)
  return `${src.length}-${src.slice(0, 16)}-${src.slice(middle - 8, middle + 8)}-${src.slice(-16)}`
}

/** Storage key under which an asset's original bytes are kept. */
export function canvasAssetKey(assetId: string, src: string): string {
  return `${ASSET_KEY_PREFIX}${assetId}:${contentSample(src)}`
}

function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = []
  for (let start = 0; start < bytes.length; start += 0x6000) {
    parts.push(String.fromCharCode(...bytes.subarray(start, start + 0x6000)))
  }
  return btoa(parts.join(''))
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return `data:${blob.type || 'application/octet-stream'};base64,${bytesToBase64(bytes)}`
}

async function dataUrlToBlob(src: string): Promise<Blob> {
  const comma = src.indexOf(',')
  if (comma < 0) throw new Error('canvas-asset-invalid-data-url')
  const header = src.slice(0, comma), payload = src.slice(comma + 1)
  const mime = /^data:([^;,]+)/.exec(header)?.[1] ?? 'application/octet-stream'
  if (!/;base64/i.test(header)) return new Blob([decodeURIComponent(payload)], { type: mime })
  const binary = atob(payload)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return new Blob([bytes], { type: mime })
}

const databases = new Map<string, Promise<IDBDatabase>>()
const databaseClosers = new Map<string, () => void>()

function openAssetDatabase(name = CANVAS_ASSET_DATABASE_NAME): Promise<IDBDatabase> {
  const cached = databases.get(name)
  if (cached) return cached
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB is unavailable')); return }
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => { request.result.createObjectStore(ASSET_STORE) }
    request.onerror = () => { databases.delete(name); reject(request.error ?? new Error('canvas-asset-db-open-failed')) }
    request.onblocked = () => { databases.delete(name); reject(new Error('canvas-asset-db-blocked')) }
    request.onsuccess = () => {
      const db = request.result
      const close = () => db.close()
      db.onversionchange = () => { databases.delete(name); databaseClosers.delete(name); close() }
      databaseClosers.set(name, close)
      resolve(db)
    }
  })
  databases.set(name, opening)
  return opening
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('canvas-asset-transaction-aborted'))
    tx.onerror = () => reject(tx.error ?? new Error('canvas-asset-transaction-failed'))
  })
}

function requestResult<T>(request: IDBRequest): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as T)
    request.onerror = () => reject(request.error ?? new Error('canvas-asset-request-failed'))
  })
}

/** Read one stored blob. Returns undefined when the key is absent or invalid. */
export async function readCanvasAssetBlob(key: string, databaseName = CANVAS_ASSET_DATABASE_NAME): Promise<Blob | undefined> {
  if (!isCanvasAssetKey(key)) return undefined
  const db = await openAssetDatabase(databaseName)
  const tx = db.transaction(ASSET_STORE, 'readonly')
  const value = await requestResult<unknown>(tx.objectStore(ASSET_STORE).get(key))
  return value instanceof Blob ? value : undefined
}

/**
 * Store the bytes behind `src` if it is an inline data URL, returning the key to
 * persist in the document. Already-keyed, remote and blob URLs pass through
 * unchanged.
 */
export async function storeCanvasAssetSource(assetId: string, src: string, databaseName = CANVAS_ASSET_DATABASE_NAME): Promise<string> {
  if (!src.startsWith('data:')) return src
  const key = canvasAssetKey(assetId, src)
  const db = await openAssetDatabase(databaseName)
  // Already stored: avoid decoding (and re-writing) the whole image on every autosave.
  const existing = await requestResult<unknown>(db.transaction(ASSET_STORE, 'readonly').objectStore(ASSET_STORE).get(key))
  if (existing instanceof Blob) return key
  // Decode before opening the write transaction: awaiting a non-IDB promise inside
  // an IndexedDB transaction lets it auto-commit.
  const blob = await dataUrlToBlob(src)
  const tx = db.transaction(ASSET_STORE, 'readwrite')
  tx.objectStore(ASSET_STORE).put(blob, key)
  await transactionDone(tx)
  return key
}

/**
 * Replace persisted asset keys with in-memory data URLs in place. Throws when a
 * referenced blob is missing, so callers never mistake a broken canvas for an
 * empty one.
 */
export async function hydrateDocumentAssets<T extends { assets: Array<{ props: { src: string | null } }> }>(document: T, databaseName = CANVAS_ASSET_DATABASE_NAME): Promise<T> {
  for (const asset of document.assets) {
    const src = asset.props.src
    if (!isCanvasAssetKey(src)) continue
    const blob = await readCanvasAssetBlob(src, databaseName)
    if (!blob) throw new Error(`canvas asset ${src} is missing`)
    asset.props.src = await blobToDataUrl(blob)
  }
  return document
}

/** Delete asset blobs that are no longer referenced by any saved asset. */
export async function pruneCanvasAssetBlobs(referencedKeys: Iterable<string>, databaseName = CANVAS_ASSET_DATABASE_NAME): Promise<number> {
  if (typeof indexedDB === 'undefined') return 0
  try {
    const wanted = new Set(referencedKeys)
    const db = await openAssetDatabase(databaseName)
    const tx = db.transaction(ASSET_STORE, 'readwrite')
    const store = tx.objectStore(ASSET_STORE)
    const keys = await requestResult<IDBValidKey[]>(store.getAllKeys())
    let removed = 0
    for (const key of keys) {
      if (typeof key === 'string' && !wanted.has(key)) { store.delete(key); removed++ }
    }
    await transactionDone(tx)
    return removed
  } catch {
    // Cleanup is best-effort; orphaned blobs do not affect correctness.
    return 0
  }
}

/** Close cached connections (plugin unload, tests). */
export async function closeCanvasAssetDatabases(databaseName?: string): Promise<void> {
  const names = databaseName === undefined ? [...databases.keys()] : [databaseName]
  for (const name of names) {
    const opening = databases.get(name)
    databases.delete(name)
    databaseClosers.delete(name)
    if (opening) { try { (await opening).close() } catch { /* opening failed */ } }
  }
}
