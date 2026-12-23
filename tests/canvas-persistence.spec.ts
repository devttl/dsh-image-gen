import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CANVAS_DATABASE_NAME, convertLegacyCanvas, loadCanvasDocument, saveCanvasDocument } from '../src/client/tl/canvas-persistence.js'
import { CANVAS_ASSET_DATABASE_NAME, closeCanvasAssetDatabases, isCanvasAssetKey } from '../src/client/tl/canvas-asset-store.js'

/** In-memory IndexedDB that separates each database's stores by name. */
function installFakeIndexedDB() {
  const databases = new Map<string, Map<string, Map<string, unknown>>>()
  const opened: string[] = []
  const request = (run: () => unknown) => {
    const req: { onsuccess: (() => void) | null; onerror: (() => void) | null; result: unknown } = { onsuccess: null, onerror: null, result: undefined }
    queueMicrotask(() => { req.result = run(); req.onsuccess?.() })
    return req
  }
  vi.stubGlobal('indexedDB', {
    // Legacy migration probes existing databases first; only the test's own
    // databases are "present", so the legacy stores are treated as absent.
    databases: async () => [...databases.keys()].map(name => ({ name })),
    open: (name: string) => {
      const req: { onsuccess: (() => void) | null; onupgradeneeded: (() => void) | null; onerror: (() => void) | null; onblocked: (() => void) | null; result: unknown } = { onsuccess: null, onupgradeneeded: null, onerror: null, onblocked: null, result: undefined }
      queueMicrotask(() => {
        const stores = databases.get(name) ?? new Map<string, Map<string, unknown>>()
        databases.set(name, stores)
        opened.push(name)
        const db = {
          objectStoreNames: { contains: (store: string) => stores.has(store) },
          // Real IndexedDB never re-creates an existing store; keep the map when
          // the fake fires onupgradeneeded again on a later open.
          createObjectStore: (store: string) => { if (!stores.has(store)) stores.set(store, new Map()) },
          close: () => {},
          onversionchange: null as (() => void) | null,
          transaction: (store: string) => {
            let map = stores.get(store)
            if (!map) { map = new Map(); stores.set(store, map) }
            const tx = {
              oncomplete: null as (() => void) | null, onabort: null as (() => void) | null, onerror: null as (() => void) | null,
              objectStore: () => ({
                get: (key: string) => request(() => map!.get(key)),
                put: (value: unknown, key: string) => request(() => { map!.set(key, value); return key }),
                getAllKeys: () => request(() => [...map!.keys()]),
                delete: (key: string) => request(() => { map!.delete(key); return key }),
              }),
            }
            setTimeout(() => tx.oncomplete?.(), 0)
            return tx
          },
        }
        req.result = db
        req.onupgradeneeded?.()
        req.onsuccess?.()
      })
      return req
    },
  })
  return { databases, opened }
}

function float16Bits(value: number): number {
  if (value === 0) return 0
  const exponent = Math.floor(Math.log2(Math.abs(value)))
  const fraction = Math.round((Math.abs(value) / 2 ** exponent - 1) * 1024)
  return (value < 0 ? 0x8000 : 0) | ((exponent + 15) << 10) | fraction
}
function legacyPoints(...points: Array<[number, number, number]>): string {
  const bytes = new Uint8Array(points.length * 6), view = new DataView(bytes.buffer)
  points.forEach(([x, y, z], i) => {
    view.setUint16(i * 6, float16Bits(x), true)
    view.setUint16(i * 6 + 2, float16Bits(y), true)
    view.setUint16(i * 6 + 4, float16Bits(z), true)
  })
  return btoa(String.fromCharCode(...bytes))
}
function deltaPoints(...points: Array<[number, number, number]>): string {
  const bytes = new Uint8Array(points.length ? 12 + (points.length - 1) * 6 : 0), view = new DataView(bytes.buffer)
  if (points.length) {
    points[0]!.forEach((value, i) => view.setFloat32(i * 4, value, true))
    points.slice(1).forEach(([x, y, z], i) => {
      const previous = points[i]!
      const offset = 12 + i * 6
      view.setUint16(offset, float16Bits(x - previous[0]), true)
      view.setUint16(offset + 2, float16Bits(y - previous[1]), true)
      view.setUint16(offset + 4, float16Bits(z - previous[2]), true)
    })
  }
  return btoa(String.fromCharCode(...bytes))
}

const page = (id: string, name: string, index: string) => ({ id, typeName: 'page', name, index })
const shape = (id: string, type: string, parentId: string, x = 0, y = 0, props: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  id, typeName: 'shape', type, parentId, x, y, rotation: 0, index: 'a1', isLocked: false, opacity: 1, props: { w: 40, h: 30, ...props }, meta: {}, ...extra,
})

afterEach(async () => { await closeCanvasAssetDatabases(); vi.unstubAllGlobals() })

describe('convertLegacyCanvas', () => {
  it('keeps every page and shape, retaining original records and metadata', async () => {
    const records = [page('page:one', 'One', 'a1'), page('page:two', 'Two', 'a2'),
      shape('shape:text', 'text', 'page:one', 12, 18, { w: 120, richText: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }] }, font: 'serif' }, { rotation: 0.5, opacity: 0.7, meta: { note: 'retained' } }),
      shape('shape:geo', 'geo', 'page:two', 1, 2, { geo: 'ellipse', w: 80, h: 60, growY: 5 })]
    const original = structuredClone(records)
    const doc = await convertLegacyCanvas(records)
    expect(doc.pages).toMatchObject([{ id: 'page:one', name: 'One' }, { id: 'page:two', name: 'Two' }])
    expect(doc.shapes).toHaveLength(2)
    expect(doc.shapes[0]).toMatchObject({ id: 'shape:text', type: 'text', parentId: 'page:one', x: 12, y: 18, rotation: 0.5, opacity: 0.7, meta: { note: 'retained' }, props: { text: 'Hello', font: 'serif' } })
    expect(doc.shapes[0]!.meta.legacyTldraw).toEqual(records[2])
    expect(doc.shapes[1]!.props).toMatchObject({ geo: 'ellipse', w: 80, h: 65 })
    expect(records).toEqual(original)
    expect(doc.migrationWarnings?.some(w => w.includes('typography/fill is approximated'))).toBe(true)
  })

  it('expands nested groups and rotated ancestors to page coordinates without discarding groups', async () => {
    const records = [page('page:1', 'Main', 'a1'),
      shape('group:outer', 'group', 'page:1', 10, 20, { w: 200, h: 100 }, { rotation: Math.PI / 2, index: 'a1' }),
      shape('group:inner', 'group', 'group:outer', 3, 4, { w: 50, h: 40 }, { index: 'a1' }),
      shape('shape:child', 'image', 'group:inner', 5, 6, { assetId: 'asset:one', w: 20, h: 30 }, { index: 'a1' })]
    const doc = await convertLegacyCanvas(records)
    const outer = doc.shapes.find(s => s.id === 'group:outer')!, inner = doc.shapes.find(s => s.id === 'group:inner')!, child = doc.shapes.find(s => s.id === 'shape:child')!
    expect(outer).toMatchObject({ type: 'group', parentId: 'page:1', x: 10, y: 20, props: { isLegacyContainer: true } })
    expect(inner).toMatchObject({ type: 'group', parentId: 'page:1', x: 6, y: 23 })
    expect(child).toMatchObject({ parentId: 'page:1', x: 0, y: 28 })
    expect(child.meta.legacyTldraw).toMatchObject({ parentId: 'group:inner', x: 5, y: 6 })
    expect(doc.migrationWarnings?.filter(w => w.includes('group hierarchy flattened'))).toHaveLength(2)
  })

  it('restores indexed Blob images to durable data URLs and preserves image properties', async () => {
    const blob = new Blob([new Uint8Array([0, 1, 2, 255])], { type: 'image/png' })
    const records = [page('page:1', 'Main', 'a1'),
      { id: 'asset:image', typeName: 'asset', type: 'image', props: { name: 'sample.png', src: 'asset:image', w: 8, h: 9, mimeType: 'image/png' }, meta: { origin: 'legacy' } },
      shape('shape:image', 'image', 'page:1', 7, 8, { assetId: 'asset:image', w: 12, h: 13, flipX: true, crop: { topLeft: { x: 0.2, y: 0 }, bottomRight: { x: 1, y: 1 } } })]
    const doc = await convertLegacyCanvas(records, new Map([['asset:image', blob]]))
    expect(doc.assets[0]).toMatchObject({ id: 'asset:image', meta: { origin: 'legacy' }, props: { name: 'sample.png', src: 'data:image/png;base64,AAEC/w==', w: 8, h: 9, fileSize: 4 } })
    expect(doc.shapes[0]!.props).toMatchObject({ assetId: 'asset:image', flipX: true, crop: { topLeft: { x: 0.2, y: 0 } } })
    expect(doc.migrationWarnings).toBeUndefined()
  })

  it('decodes both delta-encoded v5 and absolute legacy draw segments to paths', async () => {
    const records = [page('page:1', 'Main', 'a1'),
      shape('shape:v5', 'draw', 'page:1', 15, 25, { size: 'm', scale: 2, scaleX: 1, scaleY: 1, isClosed: false, segments: [{ type: 'free', path: deltaPoints([0, 0, 0.5], [10, 20, 0.5]) }, { type: 'straight', path: deltaPoints([-5, 2, 0.5], [3, 2, 0.5]) }] }),
      shape('shape:old', 'draw', 'page:1', 0, 0, { size: 's', segments: [{ type: 'free', points: legacyPoints([1, 2, 0.5], [4, 8, 0.5]) }] })]
    const doc = await convertLegacyCanvas(records)
    expect(doc.shapes[0]!.props.path).toEqual([['M', 5, 0], ['L', 15, 20], ['M', 0, 2], ['L', 8, 2]])
    expect(doc.shapes[0]).toMatchObject({ x: 10, y: 25, props: { w: 15, h: 20, pathOffset: { x: 0, y: 0 }, strokeWidth: 7 } })
    expect(doc.shapes[1]!.props.path).toEqual([['M', 0, 0], ['L', 3, 6]])
    expect(doc.shapes[1]).toMatchObject({ x: 1, y: 2, props: { w: 3, h: 6, strokeWidth: 2 } })
    expect(doc.migrationWarnings?.filter(w => w.includes('freehand pressure/smoothing'))).toHaveLength(2)
  })

  it('preserves unknown shapes, bindings, missing media and malformed paths with explicit warnings', async () => {
    const records = [page('page:1', 'Main', 'a1'),
      shape('shape:unknown', 'plugin-shape', 'page:1', 1, 2, { opaque: { value: 1 } }),
      shape('shape:missing-image', 'image', 'page:1', 0, 0, { assetId: 'asset:gone' }),
      shape('shape:bad-draw', 'draw', 'page:1', 0, 0, { segments: [{ type: 'free', path: 'invalid!' }] }),
      { id: 'binding:1', typeName: 'binding', type: 'arrow', fromId: 'shape:unknown', toId: 'shape:missing-image', props: { terminal: 'end' } },
      { id: 'other:1', typeName: 'custom-record', data: true }]
    const doc = await convertLegacyCanvas(records)
    expect(doc.shapes[0]!.props.opaque).toEqual({ value: 1 })
    expect(doc.shapes[0]!.meta.legacyTldrawBindings).toEqual([records[4]])
    expect(doc.shapes[2]!.meta.legacyTldraw).toEqual(records[3])
    expect(doc.migrationWarnings).toEqual(expect.arrayContaining([
      expect.stringContaining('unsupported shape type plugin-shape'), expect.stringContaining('referenced image asset asset:gone'),
      expect.stringContaining('drawing segment could not be decoded'), expect.stringContaining('live binding is not migrated'),
      expect.stringContaining('unsupported record type custom-record'),
    ]))
  })

  it('turns malformed indexed blobs into warnings while retaining the legacy reference', async () => {
    const records = [page('page:1', 'Main', 'a1'), { id: 'asset:1', typeName: 'asset', type: 'image', props: { name: 'x', src: 'asset:1', w: 1, h: 2 }, meta: {} }]
    const doc = await convertLegacyCanvas(records, new Map([['asset:1', { not: 'a Blob' }]]))
    expect(doc.assets[0]!.props.src).toBe('asset:1')
    expect(doc.migrationWarnings?.some(w => w.includes('indexed asset is not a Blob'))).toBe(true)
  })

  it('rejects storage reads when IndexedDB is unavailable instead of returning a blank document', async () => {
    vi.stubGlobal('indexedDB', undefined)
    await expect(loadCanvasDocument()).rejects.toThrow(/IndexedDB is unavailable/)
  })

  it('keeps image payloads out of the saved document and restores them on load', async () => {
    const fake = installFakeIndexedDB()
    const png = 'data:image/png;base64,iVBORw0KGgo='
    const document = {
      version: 1 as const,
      pages: [{ id: 'page:main', name: 'Page 1' }],
      currentPageId: 'page:main',
      shapes: [shape('shape:img', 'image', 'page:main', 0, 0, { w: 32, h: 24, assetId: 'asset:img' })],
      assets: [{ id: 'asset:img', typeName: 'asset' as const, type: 'image' as const, meta: {}, props: { name: 'a.png', src: png, w: 32, h: 24, mimeType: 'image/png', isAnimated: false, fileSize: 8 } }],
    }
    await saveCanvasDocument(document)
    const savedDocument = fake.databases.get(CANVAS_DATABASE_NAME)?.get('kv')?.get('document') as { assets: Array<{ props: { src: string } }> }
    // The persisted record no longer carries the base64 payload: only a small key.
    expect(savedDocument).toBeDefined()
    expect(isCanvasAssetKey(savedDocument.assets[0]!.props.src)).toBe(true)
    expect(savedDocument.assets[0]!.props.src.length).toBeLessThan(200)
    // The blob store keeps the original bytes and reload hydrates a renderable URL.
    const assets = fake.databases.get(CANVAS_ASSET_DATABASE_NAME)?.get('assets')
    expect(assets?.size).toBe(1)
    const loaded = await loadCanvasDocument()
    expect(loaded.assets[0]!.props.src).toBe(png)
  })

  it('still loads legacy documents whose image sources are inline data URLs', async () => {
    const fake = installFakeIndexedDB()
    const png = 'data:image/png;base64,AAECAw=='
    const legacy = {
      version: 1 as const,
      pages: [{ id: 'page:main', name: 'Page 1' }],
      shapes: [],
      assets: [{ id: 'asset:old', typeName: 'asset' as const, type: 'image' as const, meta: {}, props: { name: 'old.png', src: png, w: 8, h: 8, mimeType: 'image/png', isAnimated: false, fileSize: 4 } }],
    }
    const stores = fake.databases.get(CANVAS_DATABASE_NAME) ?? new Map()
    stores.set('kv', new Map([['document', legacy]]))
    fake.databases.set(CANVAS_DATABASE_NAME, stores)
    const loaded = await loadCanvasDocument()
    expect(loaded.assets[0]!.props.src).toBe(png)
  })
})
