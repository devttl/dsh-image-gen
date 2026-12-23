import { describe, expect, it } from 'vitest'
import { documentSignature, snapshotDocument, type CanvasAsset, type CanvasDocument, type CanvasShape } from '../src/client/tl/canvas-model.js'

function asset(id: string, src: string): CanvasAsset {
  return { id, typeName: 'asset', type: 'image', meta: {}, props: { name: id, src, w: 10, h: 20, mimeType: 'image/png', isAnimated: false, fileSize: src.length } }
}
function shape(id: string, assetId: string | null, extra: Partial<CanvasShape> = {}): CanvasShape {
  return {
    id, typeName: 'shape', type: 'image', x: 0, y: 0, rotation: 0, parentId: 'page:main', index: 'a1', isLocked: false, opacity: 1, meta: {},
    props: { w: 10, h: 20, assetId, crop: null, flipX: false, flipY: false, scale: 1 }, ...extra,
  }
}
const document = (): CanvasDocument => ({
  version: 1,
  pages: [{ id: 'page:main', name: 'Page 1' }],
  assets: [asset('asset:a', 'data:image/png;base64,AAAA')],
  shapes: [shape('shape:a', 'asset:a', { meta: { galleryId: 'g1' } })],
})

describe('canvas snapshot copies', () => {
  it('shares image payloads with the live document instead of duplicating them', () => {
    const live = document()
    const snapshot = snapshotDocument(live)
    expect(snapshot.assets).not.toBe(live.assets)
    expect(snapshot.assets[0]).not.toBe(live.assets[0])
    // The asset record is copied so in-place hydration cannot alias another
    // snapshot; the multi-megabyte source string itself is shared (immutable).
    expect(snapshot.assets[0]!.props.src).toBe(live.assets[0]!.props.src)
  })

  it('copies the mutable shape and page records so later edits cannot rewrite history', () => {
    const live = document()
    const snapshot = snapshotDocument(live)
    expect(snapshot.shapes[0]).not.toBe(live.shapes[0])
    expect(snapshot.shapes[0]!.props).not.toBe(live.shapes[0]!.props)
    expect(snapshot.shapes[0]!.meta).not.toBe(live.shapes[0]!.meta)
    expect(snapshot.pages[0]).not.toBe(live.pages[0])
    live.shapes[0]!.x = 500
    live.shapes[0]!.props.w = 900
    live.shapes[0]!.meta.galleryId = 'changed'
    live.pages[0]!.name = 'Renamed'
    expect(snapshot.shapes[0]).toMatchObject({ x: 0, props: { w: 10 }, meta: { galleryId: 'g1' } })
    expect(snapshot.pages[0]!.name).toBe('Page 1')
  })

  it('keeps the camera and page selection so a reopened canvas restores the view', () => {
    const live = { ...document(), camera: { x: 10, y: 20, z: 2 }, currentPageId: 'page:main', selectedShapeIds: ['shape:a'] }
    expect(snapshotDocument(live)).toMatchObject({ camera: { x: 10, y: 20, z: 2 }, currentPageId: 'page:main', selectedShapeIds: ['shape:a'] })
  })
})

describe('canvas document signature', () => {
  it('matches equal documents and detects every user-visible edit', () => {
    const base = document()
    expect(documentSignature(snapshotDocument(base))).toBe(documentSignature(base))
    expect(documentSignature({ ...base, shapes: [{ ...base.shapes[0]!, x: 1 }] })).not.toBe(documentSignature(base))
    expect(documentSignature({ ...base, shapes: [{ ...base.shapes[0]!, props: { ...base.shapes[0]!.props, crop: { topLeft: { x: 0, y: 0 }, bottomRight: { x: 0.5, y: 0.5 } } } }] }))
      .not.toBe(documentSignature(base))
    expect(documentSignature({ ...base, pages: [{ id: 'page:main', name: 'Renamed' }] })).not.toBe(documentSignature(base))
    expect(documentSignature({ ...base, currentPageId: 'page:main' })).not.toBe(documentSignature(base))
    expect(documentSignature({ ...base, selectedShapeIds: ['shape:a'] })).not.toBe(documentSignature(base))
    expect(documentSignature({ ...base, camera: { x: 1, y: 0, z: 1 } })).not.toBe(documentSignature(base))
  })

  it('does not spend time serializing the inlined image payload', () => {
    const huge = 'data:image/png;base64,' + 'A'.repeat(4_000_000)
    const base = { ...document(), assets: [asset('asset:a', huge)] }
    const started = Date.now()
    const signature = documentSignature(base)
    expect(Date.now() - started).toBeLessThan(250)
    // The signature stays small even though the payload does not.
    expect(signature.length).toBeLessThan(2_000)
    expect(documentSignature({ ...base, assets: [asset('asset:a', huge.replace(/A$/, 'B'))] })).not.toBe(signature)
  })
})
