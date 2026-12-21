import { afterEach, describe, expect, it, vi } from 'vitest'
import { createImageThumbnail } from '../src/client/browser-image-utils.js'

afterEach(() => vi.unstubAllGlobals())

describe('browser thumbnail encoding', () => {
  it('uses DOM Canvas when OffscreenCanvas is unavailable', async () => {
    const original = new Blob(['original'], { type: 'image/png' })
    // jsdom's Canvas may not support WebP and is allowed to return PNG instead.
    const thumb = new Blob(['thumbnail'], { type: 'image/png' })
    const close = vi.fn()
    const toBlob = vi.fn((done: (value: Blob) => void) => done(thumb))
    vi.stubGlobal('createImageBitmap', async () => ({ width: 320, height: 180, close }))
    vi.stubGlobal('OffscreenCanvas', undefined)
    vi.stubGlobal('document', { createElement: () => ({
      getContext: () => ({ clearRect: vi.fn(), drawImage: vi.fn() }),
      toBlob,
    }) })
    expect(await createImageThumbnail(original, 320)).toBe(thumb)
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/webp', 0.82)
    expect(close).toHaveBeenCalledOnce()
  })

  it('falls back to the original when decoding is unavailable', async () => {
    const original = new Blob(['original'], { type: 'image/png' })
    vi.stubGlobal('createImageBitmap', undefined)
    expect(await createImageThumbnail(original, 320)).toBe(original)
  })
})
