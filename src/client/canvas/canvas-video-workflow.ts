/**
 * Pure workflow helpers shared by the video studio. The upstream module also
 * carries React Flow graph helpers; this branch keeps only the pure frame
 * draft helper that the video studio needs.
 */
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { VideoStudioInput } from '../../shared.js'

const RATIO_CANDIDATES: ReadonlyArray<{ ratio: string; value: number }> = [
  { ratio: '16:9', value: 16 / 9 },
  { ratio: '4:3', value: 4 / 3 },
  { ratio: '1:1', value: 1 },
  { ratio: '3:4', value: 3 / 4 },
  { ratio: '9:16', value: 9 / 16 },
]

/** Map natural image dimensions to the closest supported video/image aspect ratio. */
export function inferVideoRatio(width: number, height: number): string {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return '16:9'
  }
  const actual = width / height
  let best = RATIO_CANDIDATES[0]!
  let bestDist = Math.abs(Math.log(actual / best.value))
  for (let i = 1; i < RATIO_CANDIDATES.length; i++) {
    const candidate = RATIO_CANDIDATES[i]!
    const dist = Math.abs(Math.log(actual / candidate.value))
    if (dist < bestDist) {
      best = candidate
      bestDist = dist
    }
  }
  return best.ratio
}

export function buildInitialFramesDraft(
  frames: readonly ImageAttachmentRef[],
  workspaceId?: string,
): VideoStudioInput {
  const destination = workspaceId ? { workspaceId } : {}
  const first = frames[0]
  if (first === undefined) {
    return { prompt: '', size: '16:9', ...destination }
  }
  const size = inferVideoRatio(first.width, first.height)
  if (frames.length === 1) {
    return { prompt: '', size, firstFrame: first, ...destination }
  }
  return {
    prompt: '',
    size,
    shots: frames.map((_, index) => `Shot ${index + 1}`),
    shotSeconds: frames.map(() => 5),
    shotFrames: [...frames],
    ...destination,
  }
}
