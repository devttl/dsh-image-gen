import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  canvasAssetKey, closeCanvasAssetDatabases, hydrateDocumentAssets, isCanvasAssetKey,
  pruneCanvasAssetBlobs, readCanvasAssetBlob, storeCanvasAssetSource,
} from '../src/client/tl/canvas-asset-store.js'

/** Minimal in-memory IndexedDB covering get/put/getAllKeys/delete and transactions. */
function installFakeIndexedDB() {
  const stores = new Map<string, Map<string, unknown>>()
  const storeFor = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map())
    return stores.get(name)!
  }
  const db = {
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore: (name: string) => { storeFor(name) },
    close: vi.fn(),
    onversionchange: null as (() => void) | null,
    transaction: (name: string) => {
      const map = storeFor(name)
      const tx = {
        oncomplete: null as (() => void) | null, onabort: null as (() => void) | null, onerror: null as (() => void) | null,
        objectStore: () => ({
          get: (key: string) => request(() => map.get(key)),
          put: (value: unknown, key: string) => request(() => { map.set(key, value); return key }),
          getAllKeys: () => request(() => [...map.keys()]),
          delete: (key: string) => request(() => { map.delete(key); return key }),
        }),
      }
      setTimeout(() => tx.oncomplete?.(), 0)
      return tx
    },
  }
  const request = (run: () => unknown) => {
    const req: { onsuccess: (() => void) | null; onerror: (() => void) | null; result: unknown } = { onsuccess: null, onerror: null, result: undefined }
    queueMicrotask(() => { req.result = run(); req.onsuccess?.() })
    return req
  }
  vi.stubGlobal('indexedDB', {
    open: () => {
      const req: { onsuccess: (() => void) | null; onupgradeneeded: (() => void) | null; onerror: (() => void) | null; onblocked: (() => void) | null; result: unknown } = { onsuccess: null, onupgradeneeded: null, onerror: null, onblocked: null, result: db }
      queueMicrotask(() => { req.onupgradeneeded?.(); req.onsuccess?.() })
      return req
    },
  })
  return { stores }
}

const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgo='

beforeEach(async () => {
  await closeCanvasAssetDatabases()
  installFakeIndexedDB()
})
afterEach(async () => {
  await closeCanvasAssetDatabases()
  vi.unstubAllGlobals()
})

describe('canvas asset blob store', () => {
  it('stores an inline image away from the document and reads it back unchanged', async () => {
    const key = await storeCanvasAssetSource('asset:one', PNG_DATA_URL)
    expect(isCanvasAssetKey(key)).toBe(true)
    expect(key.startsWith('blob:canvas-asset:asset:one:')).toBe(true)
    const blob = await readCanvasAssetBlob(key)
    expect(blob).toBeInstanceOf(Blob)
    expect(blob!.type).toBe('image/png')
    // Same content re-uses the same key and does not rewrite the blob.
    expect(await storeCanvasAssetSource('asset:one', PNG_DATA_URL)).toBe(key)
    expect(await readCanvasAssetBlob(key)).toBe(blob)
  })

  it('keeps non-data URLs as-is and never treats them as stored keys', async () => {
    expect(await storeCanvasAssetSource('asset:one', 'https://example.com/a.png')).toBe('https://example.com/a.png')
    expect(isCanvasAssetKey('https://example.com/a.png')).toBe(false)
    expect(isCanvasAssetKey('data:image/png;base64,AAAA')).toBe(false)
    expect(await readCanvasAssetBlob('https://example.com/a.png')).toBeUndefined()
  })

  it('hydrates persisted keys back into renderable data URLs', async () => {
    const key = await storeCanvasAssetSource('asset:one', PNG_DATA_URL)
    const document = { assets: [{ props: { src: key } }, { props: { src: 'data:image/png;base64,AAAA' } }] }
    await hydrateDocumentAssets(document)
    expect(document.assets[0]!.props.src).toBe(PNG_DATA_URL)
    expect(document.assets[1]!.props.src).toBe('data:image/png;base64,AAAA')
  })

  it('reports missing blobs instead of silently dropping an image', async () => {
    const document = { assets: [{ props: { src: canvasAssetKey('asset:gone', PNG_DATA_URL) } }] }
    await expect(hydrateDocumentAssets(document)).rejects.toThrow(/canvas asset .* is missing/)
  })

  it('prunes only blobs that are no longer referenced', async () => {
    const keep = await storeCanvasAssetSource('asset:keep', PNG_DATA_URL)
    const drop = await storeCanvasAssetSource('asset:drop', 'data:image/png;base64,AAAA')
    expect(await pruneCanvasAssetBlobs([keep])).toBe(1)
    expect(await readCanvasAssetBlob(keep)).toBeInstanceOf(Blob)
    expect(await readCanvasAssetBlob(drop)).toBeUndefined()
  })
})
