import { describe, expect, it, vi } from 'vitest'
import { createEntryVisibilityStore, DEFAULT_ENTRY_VISIBILITY, ENTRY_VISIBILITY_STORAGE_KEY } from '../src/client/entry-visibility.js'

function memoryStorage(initial?: string) {
  let value = initial ?? null
  return {
    getItem: vi.fn(() => value),
    setItem: vi.fn((_key: string, next: string) => { value = next }),
  }
}

describe('entry visibility preferences', () => {
  it('defaults every navigation entry to visible', () => {
    const store = createEntryVisibilityStore(memoryStorage())
    expect(store.getSnapshot()).toEqual(DEFAULT_ENTRY_VISIBILITY)
  })

  it('persists an individual checkbox and notifies mounted slot registrations', () => {
    const storage = memoryStorage(), store = createEntryVisibilityStore(storage), listener = vi.fn()
    const unsubscribe = store.subscribe(listener)
    expect(store.set('showConversationInspiration', false)).toBe(true)
    expect(JSON.parse(String(storage.setItem.mock.calls[0]?.[1]))).toMatchObject({ showConversationInspiration: false })
    expect(listener).toHaveBeenCalledOnce()
    expect(createEntryVisibilityStore(storage).getSnapshot().showConversationInspiration).toBe(false)
    unsubscribe()
    expect(storage.setItem).toHaveBeenCalledWith(ENTRY_VISIBILITY_STORAGE_KEY, expect.any(String))
  })

  it('recovers from malformed stored preferences', () => {
    const store = createEntryVisibilityStore(memoryStorage('{bad json'))
    expect(store.getSnapshot()).toEqual(DEFAULT_ENTRY_VISIBILITY)
  })

  it('enables the requested default entries once while preserving other legacy preferences', () => {
    const legacy = JSON.stringify({
      showConversationCanvas: false,
      showGallerySidebar: false,
      showRightSidebarStudio: false,
      showConversationInspiration: false,
    })
    const storage = {
      getItem: vi.fn((key: string) => key === 'dsh-image-gen:entry-visibility:v1' ? legacy : null),
      setItem: vi.fn(),
    }
    const store = createEntryVisibilityStore(storage)
    expect(store.getSnapshot()).toMatchObject({
      showConversationCanvas: true,
      showGallerySidebar: true,
      showRightSidebarStudio: true,
      showConversationInspiration: false,
    })
    expect(storage.setItem).toHaveBeenCalledWith(ENTRY_VISIBILITY_STORAGE_KEY, expect.any(String))
  })

  it('keeps defaults and reports failure when storage rejects writes', () => {
    const storage = memoryStorage()
    storage.setItem.mockImplementation(() => { throw new Error('quota') })
    const store = createEntryVisibilityStore(storage)
    expect(store.set('showGallerySidebar', false)).toBe(false)
    expect(store.getSnapshot()).toEqual(DEFAULT_ENTRY_VISIBILITY)
  })
})
