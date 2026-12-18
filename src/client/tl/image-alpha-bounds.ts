export interface NormalizedAlphaBounds {
  left: number
  top: number
  right: number
  bottom: number
}

/** Find the smallest rectangle containing pixels whose alpha is visible. */
export function findAlphaBounds(
  data: ArrayLike<number>,
  width: number,
  height: number,
  threshold = 8,
): NormalizedAlphaBounds | null {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0
    || data.length < width * height * 4) return null

  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) < threshold) continue
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
    }
  }

  if (maxX < minX || maxY < minY) return null
  return {
    left: minX / width,
    top: minY / height,
    right: (maxX + 1) / width,
    bottom: (maxY + 1) / height,
  }
}
