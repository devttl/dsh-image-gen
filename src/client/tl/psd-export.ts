import type { CanvasEditor } from './fabric-editor.js'
import type { CanvasShape } from './canvas-model.js'
import { createZipBlob, downloadBlobUrl, type ZipFileInput } from '../browser-image-utils.js'

function u16(value: number): Uint8Array { return Uint8Array.of((value >>> 8) & 255, value & 255) }
function u32(value: number): Uint8Array { return Uint8Array.of((value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255) }
function s16(value: number): Uint8Array { return u16(value < 0 ? value + 0x10000 : value) }
function ascii(value: string): Uint8Array { return new TextEncoder().encode(value) }
function concat(parts: Uint8Array[]): Uint8Array { const length = parts.reduce((sum, part) => sum + part.length, 0); const out = new Uint8Array(length); let offset = 0; for (const part of parts) { out.set(part, offset); offset += part.length } return out }
function pad4(value: Uint8Array): Uint8Array { return value.length % 4 === 0 ? value : concat([value, new Uint8Array(4 - value.length % 4)]) }
function pascalName(name: string): Uint8Array { const bytes = ascii(name.slice(0, 255)); const raw = concat([Uint8Array.of(bytes.length), bytes]); return pad4(raw) }
function rgbaChannels(data: Uint8ClampedArray): Uint8Array[] { const channels = [new Uint8Array(data.length / 4), new Uint8Array(data.length / 4), new Uint8Array(data.length / 4), new Uint8Array(data.length / 4)]; for (let i = 0, p = 0; i < data.length; i += 4, p++) { channels[0]![p] = data[i]!; channels[1]![p] = data[i + 1]!; channels[2]![p] = data[i + 2]!; channels[3]![p] = data[i + 3]! } return channels }
function channelRecord(id: number, bytes: number): Uint8Array { return concat([s16(id), u32(bytes + 2)]) }
function layerRecord(layer: { name: string; left: number; top: number; right: number; bottom: number; channels: Uint8Array[]; opacity: number }): Uint8Array {
  const channelTable = concat([channelRecord(0, layer.channels[0]!.length), channelRecord(1, layer.channels[1]!.length), channelRecord(2, layer.channels[2]!.length), channelRecord(-1, layer.channels[3]!.length)])
  const extra = concat([u32(0), u32(0), pascalName(layer.name)])
  return concat([s32(layer.top), s32(layer.left), s32(layer.bottom), s32(layer.right), u16(4), channelTable, ascii('8BIM'), ascii('norm'), Uint8Array.of(Math.max(0, Math.min(255, Math.round(layer.opacity * 255))), 0, 0, 0), u32(extra.length), extra])
}
function s32(value: number): Uint8Array { return u32(value < 0 ? value + 0x100000000 : value) }
function channelData(channels: Uint8Array[]): Uint8Array { return concat(channels.map(channel => concat([u16(0), channel]))) }
function layerName(shape: CanvasShape, index: number): string {
  const prompt = typeof shape.meta.prompt === 'string' ? shape.meta.prompt : ''
  const quoted = /「([^」]+)」/.exec(prompt)?.[1]?.trim()
  if (quoted) return quoted
  const raw = typeof shape.meta.name === 'string' ? shape.meta.name.trim() : ''
  if (raw && raw.toLowerCase() !== 'generated-image') return raw
  return `Image ${index + 1}`
}
function safeFileName(value: string): string {
  return value.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '').slice(0, 120) || 'image'
}

/** Export every selected image as its own transparent PNG in one ZIP archive. */
export async function exportSelectedImagesAsPngZip(editor: CanvasEditor, shapes: readonly CanvasShape[], filename = 'canvas-images.zip'): Promise<void> {
  const images = shapes.filter(shape => shape.type === 'image')
  if (images.length === 0) throw new Error('Select at least one image layer')
  const files: ZipFileInput[] = []
  const names = new Map<string, number>()
  for (const [index, shape] of images.entries()) {
    const bounds = editor.getShapePageBounds(shape.id)
    if (!bounds) continue
    const asset = shape.props.assetId ? editor.getAsset(shape.props.assetId) : undefined
    const visualWidth = Math.max(1, shape.props.w), visualHeight = Math.max(1, shape.props.h)
    const scale = Math.min(4, Math.max(1, (asset?.props.w ?? visualWidth) / visualWidth, (asset?.props.h ?? visualHeight) / visualHeight))
    const { url } = await editor.toImageDataUrl([shape], {
      bounds: { x: bounds.minX, y: bounds.minY, w: bounds.w, h: bounds.h },
      format: 'png', scale, background: false,
    })
    const response = await fetch(url)
    if (!response.ok) throw new Error(`Could not encode selected image layer ${index + 1}`)
    const data = new Uint8Array(await response.arrayBuffer())
    const base = safeFileName(layerName(shape, index))
    const occurrence = (names.get(base) ?? 0) + 1
    names.set(base, occurrence)
    const name = occurrence === 1 ? base : `${base}-${occurrence}`
    files.push({ name: `${String(index + 1).padStart(2, '0')}-${name}.png`, data })
  }
  if (files.length === 0) throw new Error('Selected image bounds are unavailable')
  const blob = createZipBlob(files)
  const url = URL.createObjectURL(blob)
  downloadBlobUrl(url, filename)
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export async function exportSelectedImagesToPsd(editor: CanvasEditor, shapes: readonly CanvasShape[], filename = 'canvas-layers.psd'): Promise<void> {
  if (shapes.some(shape => shape.type !== 'image')) throw new Error('PSD export currently supports image layers only')
  const images = shapes.filter(shape => shape.type === 'image')
  if (images.length === 0) throw new Error('Select at least one image layer')
  const bounds = images.map(shape => editor.getShapePageBounds(shape.id)).filter((value) => value !== undefined)
  if (bounds.length === 0) throw new Error('Selected image bounds are unavailable')
  const sourceAssets = editor.getAssets().filter(asset => asset.type === 'image')
  const sourceWidth = Math.max(1, ...sourceAssets.map(asset => Number(asset.props.w) || 0))
  const sourceHeight = Math.max(1, ...sourceAssets.map(asset => Number(asset.props.h) || 0))
  const minX = 0, minY = 0
  const maxX = Math.max(sourceWidth, Math.ceil(Math.max(...bounds.map(value => value.maxX))))
  const maxY = Math.max(sourceHeight, Math.ceil(Math.max(...bounds.map(value => value.maxY))))
  const exportScale = Math.min(4, Math.max(1, ...images.map(shape => {
    const asset = shape.props.assetId ? editor.getAsset(shape.props.assetId) : undefined
    const visualW = Number(shape.props.w) || 1, visualH = Number(shape.props.h) || 1
    return Math.max((asset?.props.w ?? visualW) / visualW, (asset?.props.h ?? visualH) / visualH)
  })))
  const width = Math.max(1, Math.ceil((maxX - minX) * exportScale)), height = Math.max(1, Math.ceil((maxY - minY) * exportScale))
  const layers: Array<{ name: string; left: number; top: number; right: number; bottom: number; channels: Uint8Array[]; opacity: number }> = []
  for (const [index, shape] of images.entries()) {
    const bound = editor.getShapePageBounds(shape.id)
    if (!bound) continue
    const rendered = await editor.toImageDataUrl([shape], { bounds: { x: bound.minX, y: bound.minY, w: bound.w, h: bound.h }, format: 'png', scale: exportScale, background: false })
    const image = new Image()
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('Could not decode layer')); image.src = rendered.url })
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.ceil(bound.w * exportScale)); canvas.height = Math.max(1, Math.ceil(bound.h * exportScale)); const context = canvas.getContext('2d'); if (!context) throw new Error('Canvas 2D unavailable'); context.drawImage(image, 0, 0, canvas.width, canvas.height)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
    layers.push({ name: layerName(shape, index), left: Math.round((bound.minX - minX) * exportScale), top: Math.round((bound.minY - minY) * exportScale), right: Math.round((bound.minX - minX) * exportScale) + canvas.width, bottom: Math.round((bound.minY - minY) * exportScale) + canvas.height, channels: rgbaChannels(pixels), opacity: shape.opacity })
  }
  // Canvas records are already stored in bottom-to-top paint order. PSD layer
  // records use that same order for the layer stack; reversing here makes the
  // Photoshop layer panel disagree with the canvas.
  const recordBytes = layers.map(layer => layerRecord(layer))
  const channelBytes = layers.map(layer => channelData(layer.channels))
  const layerInfo = concat([s16(layers.length), ...recordBytes, ...channelBytes])
  // Layer and mask info: section length, layer info length + data, global mask length.
  const layerMask = concat([u32(4 + layerInfo.length + 4), u32(layerInfo.length), layerInfo, u32(0)])
  const compositePixels = new Uint8ClampedArray(width * height * 4)
  for (const layer of layers) {
    const layerWidth = Math.max(0, layer.right - layer.left), layerHeight = Math.max(0, layer.bottom - layer.top)
    for (let y = 0; y < layerHeight; y++) {
      const targetY = layer.top + y
      if (targetY < 0 || targetY >= height) continue
      for (let x = 0; x < layerWidth; x++) {
        const targetX = layer.left + x
        if (targetX < 0 || targetX >= width) continue
        const source = y * layerWidth + x, target = targetY * width + targetX
        const alpha = layer.channels[3]![source]! * (layer.opacity / 255)
        const oldAlpha = compositePixels[target * 4 + 3]!
        const blend = alpha / 255
        if (blend >= 1 || oldAlpha === 0) {
          compositePixels[target * 4] = layer.channels[0]![source]!
          compositePixels[target * 4 + 1] = layer.channels[1]![source]!
          compositePixels[target * 4 + 2] = layer.channels[2]![source]!
        } else if (blend > 0) {
          const keep = 1 - blend
          compositePixels[target * 4] = Math.round(layer.channels[0]![source]! * blend + compositePixels[target * 4]! * keep)
          compositePixels[target * 4 + 1] = Math.round(layer.channels[1]![source]! * blend + compositePixels[target * 4 + 1]! * keep)
          compositePixels[target * 4 + 2] = Math.round(layer.channels[2]![source]! * blend + compositePixels[target * 4 + 2]! * keep)
        }
        compositePixels[target * 4 + 3] = Math.max(oldAlpha, Math.round(alpha))
      }
    }
  }
  const header = concat([ascii('8BPS'), u16(1), new Uint8Array(6), u16(4), u32(height), u32(width), u16(8), u16(3)])
  const sections = concat([u32(0), u32(0), layerMask])
  const composite = concat([u16(0), ...rgbaChannels(compositePixels)])
  const blob = new Blob([header.buffer as ArrayBuffer, sections.buffer as ArrayBuffer, composite.buffer as ArrayBuffer], { type: 'application/vnd.adobe.photoshop' })
  const url = URL.createObjectURL(blob); downloadBlobUrl(url, filename); setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
