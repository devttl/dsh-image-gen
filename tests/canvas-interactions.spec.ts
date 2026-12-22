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
      this.wrapperEl = { parentElement: { parentElement: { focus: vi.fn(), style: {} } } }
    }
    wrapperEl: any
    viewportTransform = [1, 0, 0, 1, 0, 0]
    getZoom = () => 1
    getActiveObject = () => undefined
    findTarget = vi.fn(() => undefined)
    requestRenderAll = vi.fn()
    discardActiveObject = vi.fn()
    setActiveObject = vi.fn()
    moveObjectTo = vi.fn()
    remove = vi.fn()
    clear = vi.fn()
    setViewportTransform = vi.fn((transform: number[]) => { this.viewportTransform = transform })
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
  function keyEvent(overrides: Partial<KeyboardEvent>): KeyboardEvent {
    return {
      key: '', code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false,
      target: null, preventDefault: vi.fn(), ...overrides,
    } as unknown as KeyboardEvent
  }

  it('uses Fabric per-pixel hit testing for the canvas and right-click target lookup', async () => {
    const editor = await setup()
    expect((editor.canvas as any).perPixelTargetFind).toBe(true)
    const target = (editor as any).objects.get('b') as Rect
    ;(editor.canvas.findTarget as ReturnType<typeof vi.fn>).mockReturnValue({ target })
    expect(editor.getShapeIdAtEvent({} as MouseEvent)).toBe('b')
    expect(editor.canvas.findTarget).toHaveBeenCalledOnce()
  })

  it('coalesces hand-pan notifications to one per frame and flushes on release', async () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
    vi.stubGlobal('cancelAnimationFrame', () => { frames.length = 0 })
    try {
      const editor = await setup()
      const listener = vi.fn()
      editor.subscribe(listener)
      editor.setCurrentTool('hand')
      listener.mockClear()
      const events = (editor.canvas as any)
      events.fire('mouse:down', { e: { button: 0 }, viewportPoint: { x: 10, y: 10 } })
      for (let step = 1; step <= 5; step++) events.fire('mouse:move', { viewportPoint: { x: 10 + step, y: 10 + step } })
      // Five pointer samples inside one frame must not re-render five times.
      expect(listener).not.toHaveBeenCalled()
      expect(frames).toHaveLength(1)
      frames.shift()!(0)
      expect(listener).toHaveBeenCalledOnce()
      events.fire('mouse:up', { viewportPoint: { x: 15, y: 15 } })
      expect(listener).toHaveBeenCalledTimes(2)
      expect((editor as any).document.camera).toMatchObject({ x: 5, y: 5 })
    } finally {
      vi.unstubAllGlobals()
    }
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

  it('fits the selected image bounds when a selection exists', async () => {
    const editor = await setup()
    editor.select('b')
    const zoomToBounds = vi.spyOn(editor, 'zoomToBounds').mockImplementation(() => {})
    editor.zoomToFit()
    expect(zoomToBounds).toHaveBeenCalledOnce()
    expect(zoomToBounds).toHaveBeenCalledWith(editor.getSelectionPageBounds())
  })

  it('fits all current-page content when there is no selection', async () => {
    const editor = await setup()
    const zoomToBounds = vi.spyOn(editor, 'zoomToBounds').mockImplementation(() => {})
    editor.zoomToFit()
    expect(zoomToBounds).toHaveBeenCalledOnce()
    const bounds = zoomToBounds.mock.calls[0]?.[0]
    expect(bounds).toMatchObject({ minX: 0, maxX: 240, minY: 0, maxY: 40, w: 240, h: 40 })
  })

  it('auto-aligns selected layers by position without changing displayed sizes', async () => {
    const editor = await setup()
    editor.updateShape({ id: 'a', x: 0, y: 0, props: { w: 40, h: 40, scale: 1 } })
    editor.updateShape({ id: 'b', x: 160, y: 100, props: { w: 20, h: 30, scale: 1 } })
    editor.select('a', 'b')
    const before = editor.getSelectedShapes().map(shape => ({ id: shape.id, w: shape.props.w, h: shape.props.h, rotation: shape.rotation }))
    editor.autoAlignSelection()
    const after = editor.getSelectedShapes().map(shape => ({ id: shape.id, w: shape.props.w, h: shape.props.h, rotation: shape.rotation }))
    expect(after).toEqual(before)
    expect(editor.getShape('b')).toMatchObject({ x: 10, y: 5 })
    expect(editor.getShape('a')).toMatchObject({ x: 0, y: 0 })
  })

  it.each([{ key: '0', method: 'fit' }, { key: '1', method: 'actual' }] as const)(
    'handles Ctrl/Cmd+$key canvas zoom shortcut', async ({ key, method }) => {
      const editor = await setup()
      const zoomToFit = vi.spyOn(editor, 'zoomToFit').mockImplementation(() => {})
      const setZoom = vi.spyOn(editor, 'setZoom').mockImplementation(() => {})
      const event = keyEvent({ key, ctrlKey: true })
      editor.handleKeyDown(event)
      expect(event.preventDefault).toHaveBeenCalledOnce()
      if (method === 'fit') expect(zoomToFit).toHaveBeenCalledOnce()
      else expect(setZoom).toHaveBeenCalledWith(1)
    },
  )

  it.each([
    { key: '+', code: 'Equal', factor: 1.25 },
    { key: '=', code: 'Equal', factor: 1.25 },
    { key: '+', code: 'NumpadAdd', factor: 1.25 },
    { key: '-', code: 'Minus', factor: 0.8 },
    { key: '-', code: 'NumpadSubtract', factor: 0.8 },
  ])('zooms by the expected step for Ctrl/Cmd $key ($code)', async ({ key, code, factor }) => {
    const editor = await setup()
    const zoomBy = vi.spyOn(editor, 'zoomBy').mockImplementation(() => {})
    const event = keyEvent({ key, code, ctrlKey: true })
    editor.handleKeyDown(event)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(zoomBy).toHaveBeenCalledWith(factor)
  })

  it('does not handle zoom shortcuts while an input is being edited', async () => {
    const editor = await setup()
    const zoomToFit = vi.spyOn(editor, 'zoomToFit').mockImplementation(() => {})
    const target = { closest: vi.fn(() => ({})) }
    const event = keyEvent({ key: '0', ctrlKey: true, target: target as unknown as EventTarget })
    editor.handleKeyDown(event)
    expect(zoomToFit).not.toHaveBeenCalled()
    expect(event.preventDefault).not.toHaveBeenCalled()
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
