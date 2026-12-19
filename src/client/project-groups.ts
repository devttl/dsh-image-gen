import type { GalleryItem } from './gallery-store.js'

export interface ProjectTitleHint {
  workspaceId?: string | undefined
  path?: string | undefined
  title?: string | undefined
  sessionIds?: readonly string[] | undefined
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

function workspacePathOf(
  item: Pick<GalleryItem, 'workspacePath' | 'workspaceId' | 'sessionId'>,
  hints: readonly ProjectTitleHint[],
): string | undefined {
  const directPath = item.workspacePath?.trim()
  if (directPath) return directPath
  const hint = hints.find(candidate =>
    (item.workspaceId !== undefined && candidate.workspaceId === item.workspaceId)
    || (item.sessionId !== undefined && candidate.sessionIds?.includes(item.sessionId)),
  )
  return hint?.path?.trim() || undefined
}

function labelFor(
  item: Pick<GalleryItem, 'workspacePath' | 'workspaceId' | 'sessionId'>,
  hints: readonly ProjectTitleHint[],
  unassignedLabel: string,
): { label: string; path?: string } {
  const path = workspacePathOf(item, hints)
  if (path !== undefined) return { label: basename(path), path }
  return { label: unassignedLabel }
}

/** Keep the incoming order inside each project; callers can sort before grouping. */
export function groupGalleryItems<T extends GalleryItem>(
  items: readonly T[],
  options: { hints?: readonly ProjectTitleHint[]; unassignedLabel: string },
): ProjectGroup<T>[] {
  const groups = new Map<string, ProjectGroup<T>>()
  for (const item of items) {
    const path = workspacePathOf(item, options.hints ?? [])
    const key = path === undefined ? 'unassigned' : `path:${normalizePath(path)}`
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
