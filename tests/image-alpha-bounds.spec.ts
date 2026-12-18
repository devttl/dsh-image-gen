import { describe, expect, it } from 'vitest'
import { findAlphaBounds } from '../src/client/tl/image-alpha-bounds.js'

function rgba(width: number, height: number, pixels: Array<{ x: number; y: number; alpha: number }>): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4)
  for (const { x, y, alpha } of pixels) data[(y * width + x) * 4 + 3] = alpha
  return data
}

describe('findAlphaBounds', () => {
  it('returns the normalized rectangle enclosing visible pixels and ignores transparent padding', () => {
    expect(findAlphaBounds(rgba(6, 5, [
      { x: 2, y: 1, alpha: 255 },
      { x: 4, y: 3, alpha: 128 },
    ]), 6, 5)).toEqual({ left: 2 / 6, top: 1 / 5, right: 5 / 6, bottom: 4 / 5 })
  })

  it('ignores near-transparent pixels below the threshold', () => {
    expect(findAlphaBounds(rgba(3, 2, [
      { x: 0, y: 0, alpha: 7 },
      { x: 1, y: 0, alpha: 8 },
    ]), 3, 2)).toEqual({ left: 1 / 3, top: 0, right: 2 / 3, bottom: 1 / 2 })
  })

  it('returns null when the image is fully transparent', () => {
    expect(findAlphaBounds(new Uint8ClampedArray(4 * 3 * 2), 3, 2)).toBeNull()
  })

  it('rejects invalid dimensions or incomplete pixel buffers', () => {
    expect(findAlphaBounds([], 0, 2)).toBeNull()
    expect(findAlphaBounds([0, 0, 0], 1, 1)).toBeNull()
  })
})
