import { describe, expect, it, vi } from 'vitest'
import { Rect } from 'fabric'
import { CanvasEditor } from '../src/client/tl/fabric-editor.js'

// Use Fabric's real geometry and event dispatcher without a browser rendering surface.
vi.mock('fabric', async original => {
  const fabric = await original<typeof import('fabric')>()
  class Surface extends fabric.Observable {
    constructor(_element?: HTMLCanvasElement, options: Record<string, unknown> = {}) {
      super()
      Object.assign(this, options)
    }
    getZoom = () => 1
    findTarget = vi.fn(() => undefined)
    requestRenderAll = vi.fn()
    discardActiveObject = vi.fn()
    setActiveObject = vi.fn()
    moveObjectTo = vi.fn()
    remove = vi.fn()
    clear = vi.fn()
    add(object: InstanceType<typeof Rect>) { object.setCoords() }
  }
  return { ...fabric, Canvas: Surface }
})

async function setup() {
  const editor = new CanvasEditor({} as HTMLCanvasElement, error => { throw error })
  editor.createShapes(['a', 'b', 'c'].map((id, i) => ({ id, type: 'geo', x: i * 100, y: 0, props: { w: 40, h: 40, strokeWidth: 0 } })))
  await editor.whenRendered()
  editor.clearHistory()
  return editor
}

describe('canvas interactions', () => {
  it('uses Fabric per-pixel hit testing for the canvas and right-click target lookup', async () => {
    const editor = await setup()
    expect((editor.canvas as any).perPixelTargetFind).toBe(true)
    const target = (editor as any).objects.get('b') as Rect
    ;(editor.canvas.findTarget as ReturnType<typeof vi.fn>).mockReturnValue({ target })
    expect(editor.getShapeIdAtEvent({} as MouseEvent)).toBe('b')
    expect(editor.canvas.findTarget).toHaveBeenCalledOnce()
  })

  it('snaps from current pointer coordinates, holds without oscillation and releases without drift', async () => {
    const editor = await setup()
    const target = (editor as any).objects.get('a') as Rect
    expect(target).toBeInstanceOf(Rect)
    ;(editor.canvas as any).getScenePoint = (event: { clientX: number; clientY: number }) => ({ x: event.clientX, y: event.clientY })
    ;(editor as any).snapDragAnchor = { target, pointer: { x: 0, y: 20 }, left: 20, top: 20 }
    const move = (x: number, altKey = false) => {
      target.set({ left: x + 20 })
      // Fabric dispatches moving before its own setCoords call.
      editor.canvas.fire('object:moving', { target, e: { altKey, clientX: x, clientY: 20 } } as any)
      target.setCoords()
      return target.getBoundingRect().left
    }
    expect([95, 98, 99, 101, 102, 104, 106].map(x => move(x))).toEqual([95, 100, 100, 100, 100, 100, 106])
    expect(move(99, true)).toBe(99)
    expect(move(102)).toBe(100)
    editor.canvas.fire('object:modified', { target, action: 'drag', transform: { original: { left: 20, top: 20 } } } as any)
    expect(editor.getShape('a')?.x).toBe(100)
    expect(editor.canvas.remove).not.toHaveBeenCalled()
    expect((editor as any).objects.get('a')).toBe(target)
    editor.undo()
    expect(editor.getShape('a')?.x).toBe(0)
  })

  it('copies in stacking order and pastes around the requested scene point on another page', async () => {
    const editor = await setup()
    editor.select('b', 'a'); editor.copySelection(); editor.addPage()
    editor.pasteSelection({ x: 10, y: 50 })
    const copies = editor.getSelectedShapes()
    expect(copies.map(s => [s.x, s.y])).toEqual([[-60, 30], [40, 30]])
    expect(copies.every(s => s.parentId === editor.getCurrentPageId() && !['a', 'b'].includes(s.id))).toBe(true)
    editor.undo()
    expect(editor.getCurrentPageShapes()).toHaveLength(0)
  })

  it('moves a selection to a new page in one undo step and restores it on redo', async () => {
    const editor = await setup()
    editor.select('b'); editor.moveSelectionToPage()
    const page = editor.getCurrentPageId()
    expect(editor.getSelectedShapeIds()).toEqual(['b'])
    expect(editor.getShape('b')?.parentId).toBe(page)
    editor.undo()
    expect(editor.getPages()).toHaveLength(1)
    expect(editor.getCurrentPageShapes()).toHaveLength(3)
    editor.redo()
    expect(editor.getCurrentPageId()).toBe(page)
    expect(editor.getCurrentPageShapes().map(s => s.id)).toEqual(['b'])
  })

  it('preserves relative layer order, cuts and duplicates independently of the clipboard', async () => {
    const editor = await setup()
    const order = () => editor.getCurrentPageShapes().map(s => s.id)
    editor.select('a', 'b'); editor.reorderSelection('forward')
    expect(order()).toEqual(['c', 'a', 'b'])
    editor.reorderSelection('back')
    expect(order()).toEqual(['a', 'b', 'c'])
    editor.copySelection(true)
    expect(order()).toEqual(['c'])
    editor.select('c'); editor.duplicateSelection(); editor.pasteSelection()
    expect(editor.getSelectedShapes().map(s => s.x)).toEqual([24, 124])
  })
})
