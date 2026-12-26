import { useMemo } from 'react'
import { StudioTlCanvas } from './tl/studio-tl-canvas.js'
import type { LocaleService } from './gallery-view.js'

export function CanvasOnlyView({ locale, active = true }: { locale?: LocaleService | undefined; active?: boolean }) {
  const lang = useMemo<'zh' | 'en'>(() => locale?.getSnapshot?.().active?.startsWith('en') ? 'en' : 'zh', [locale])
  return (
    <section className="dsh-ig-canvas-only" aria-label={lang === 'en' ? 'Infinite canvas' : '无限画布'}>
      <StudioTlCanvas lang={lang} active={active} />
    </section>
  )
}
