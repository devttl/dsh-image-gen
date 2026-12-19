import type { GalleryItem } from './gallery-store.js'

export interface ProjectTitleHint {
  workspaceId?: string | undefined
  path?: string | undefined
  title?: string | undefined
}

export interface ProjectGroup<T extends GalleryItem = GalleryItem> {
  key: string
  label: string
  path?: string | undefined
  items: T[]
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

function basename(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts.at(-1) ?? path
}

function projectKey(item: Pick<GalleryItem, 'workspacePath' | 'workspaceId' | 'sessionId'>): string {
  if (item.workspacePath !== undefined && item.workspacePath.trim() !== '') return `path:${normalizePath(item.workspacePath)}`
  if (item.workspaceId !== undefined && item.workspaceId.trim() !== '') return `workspace:${item.workspaceId}`
  if (item.sessionId !== undefined && item.sessionId.trim() !== '') return `session:${item.sessionId}`
  return 'unassigned'
}

function labelFor(
  item: Pick<GalleryItem, 'workspacePath' | 'workspaceId' | 'sessionId'>,
  hints: readonly ProjectTitleHint[],
  unassignedLabel: string,
): { label: string; path?: string } {
  const path = item.workspacePath?.trim() || undefined
  const hint = hints.find(candidate =>
    (item.workspaceId !== undefined && candidate.workspaceId === item.workspaceId)
    || (path !== undefined && candidate.path !== undefined && normalizePath(candidate.path) === normalizePath(path)),
  )
  if (hint?.title?.trim()) return { label: hint.title.trim(), ...(path === undefined ? {} : { path }) }
  if (path !== undefined) return { label: basename(path), path }
  if (item.workspaceId?.trim()) return { label: item.workspaceId.trim() }
  if (item.sessionId?.trim()) return { label: item.sessionId.trim() }
  return { label: unassignedLabel }
}

/** Keep the incoming order inside each project; callers can sort before grouping. */
export function groupGalleryItems<T extends GalleryItem>(
  items: readonly T[],
  options: { hints?: readonly ProjectTitleHint[]; unassignedLabel: string },
): ProjectGroup<T>[] {
  const groups = new Map<string, ProjectGroup<T>>()
  for (const item of items) {
    const key = projectKey(item)
    let group = groups.get(key)
    if (group === undefined) {
      const info = labelFor(item, options.hints ?? [], options.unassignedLabel)
      group = { key, label: info.label, ...(info.path === undefined ? {} : { path: info.path }), items: [] }
      groups.set(key, group)
    }
    group.items.push(item)
  }
  return [...groups.values()]
}
