export type EntryVisibilityKey = 'showConversationGallery' | 'showConversationStudio' | 'showConversationInspiration' | 'showConversationFavorites' | 'showGallerySidebar' | 'showRightSidebarStudio'
export type EntryVisibilitySnapshot = Record<EntryVisibilityKey, boolean>
export interface EntryVisibilitySettings {
  getSnapshot(): EntryVisibilitySnapshot
  subscribe(listener: () => void): () => void
  set(key: EntryVisibilityKey, value: boolean): boolean
}

export const ENTRY_VISIBILITY_STORAGE_KEY = 'dsh-image-gen:entry-visibility:v1'
export const DEFAULT_ENTRY_VISIBILITY: EntryVisibilitySnapshot = {
  showConversationGallery: true,
  showConversationStudio: true,
  showConversationInspiration: true,
  showConversationFavorites: true,
  showGallerySidebar: true,
  showRightSidebarStudio: true,
}

interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function createEntryVisibilityStore(storage?: StorageLike): EntryVisibilitySettings {
  const storageOf = (): StorageLike | undefined => storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage)
  const read = (): EntryVisibilitySnapshot => {
    try {
      const raw = storageOf()?.getItem(ENTRY_VISIBILITY_STORAGE_KEY)
      if (!raw) return { ...DEFAULT_ENTRY_VISIBILITY }
      const parsed = JSON.parse(raw) as Partial<EntryVisibilitySnapshot>
      return Object.fromEntries(Object.keys(DEFAULT_ENTRY_VISIBILITY).map(key => [key, typeof parsed[key as EntryVisibilityKey] === 'boolean' ? parsed[key as EntryVisibilityKey] : true])) as EntryVisibilitySnapshot
    } catch { return { ...DEFAULT_ENTRY_VISIBILITY } }
  }
  let snapshot = read()
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } },
    set(key, value) {
      const next = { ...snapshot, [key]: value }
      try {
        const target = storageOf()
        if (!target) return false
        target.setItem(ENTRY_VISIBILITY_STORAGE_KEY, JSON.stringify(next))
      } catch { return false }
      snapshot = next
      for (const listener of listeners) listener()
      return true
    },
  }
}

export const entryVisibility = createEntryVisibilityStore()
