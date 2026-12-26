import { StudioView } from './studio-view.js'
import type { LocaleService } from './gallery-view.js'

export function CanvasOnlyView({ locale, credentialEvents, workspace }: { locale?: LocaleService | undefined; credentialEvents?: { listen(callback: () => void): () => void } | undefined; workspace?: { workspaceId?: string; path?: string; title?: string; sessionIds?: readonly string[] } | null | undefined }) {
  return <StudioView locale={locale} credentialEvents={credentialEvents} workspace={workspace} initialCanvasSurface="infinite" canvasOnly showInfiniteCanvasHint={false} />
}
