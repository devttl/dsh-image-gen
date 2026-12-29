export type EntryVisibilityKey = 'showConversationGallery' | 'showConversationStudio' | 'showConversationCanvas' | 'showConversationVideoStudio' | 'showConversationInspiration' | 'showConversationFavorites' | 'showGallerySidebar' | 'showRightSidebarStudio'
export type EntryVisibilitySnapshot = Record<EntryVisibilityKey, boolean>
export interface EntryVisibilitySettings {
  getSnapshot(): EntryVisibilitySnapshot
  subscribe(listener: () => void): () => void
  set(key: EntryVisibilityKey, value: boolean): boolean
}

export const ENTRY_VISIBILITY_STORAGE_KEY = 'dsh-image-gen:entry-visibility:v2'
const LEGACY_ENTRY_VISIBILITY_STORAGE_KEY = 'dsh-image-gen:entry-visibility:v1'
const DEFAULT_ON_MIGRATED_KEYS: readonly EntryVisibilityKey[] = [
  'showConversationCanvas',
  'showGallerySidebar',
  'showRightSidebarStudio',
]
export const DEFAULT_ENTRY_VISIBILITY: EntryVisibilitySnapshot = {
  showConversationGallery: true,
  showConversationStudio: true,
  showConversationCanvas: true,
  showConversationVideoStudio: true,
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
      const target = storageOf()
      const current = target?.getItem(ENTRY_VISIBILITY_STORAGE_KEY)
      if (current) {
        const parsed = JSON.parse(current) as Partial<EntryVisibilitySnapshot>
        return Object.fromEntries(Object.keys(DEFAULT_ENTRY_VISIBILITY).map(key => [key, typeof parsed[key as EntryVisibilityKey] === 'boolean' ? parsed[key as EntryVisibilityKey] : true])) as EntryVisibilitySnapshot
      }
      const raw = target?.getItem(LEGACY_ENTRY_VISIBILITY_STORAGE_KEY)
      if (!raw) return { ...DEFAULT_ENTRY_VISIBILITY }
      const parsed = JSON.parse(raw) as Partial<EntryVisibilitySnapshot>
      const migrated = Object.fromEntries(Object.keys(DEFAULT_ENTRY_VISIBILITY).map(key => [
        key,
        DEFAULT_ON_MIGRATED_KEYS.includes(key as EntryVisibilityKey)
          ? true
          : typeof parsed[key as EntryVisibilityKey] === 'boolean' ? parsed[key as EntryVisibilityKey] : true,
      ])) as EntryVisibilitySnapshot
      // Persist the one-time default change. Other user's entry preferences
      // remain intact, and subsequent changes use only the v2 key.
      target?.setItem(ENTRY_VISIBILITY_STORAGE_KEY, JSON.stringify(migrated))
      return migrated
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
