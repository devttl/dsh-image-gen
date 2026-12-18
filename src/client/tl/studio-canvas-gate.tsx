import type { FC, ReactNode } from 'react'

export const StudioCanvasGate: FC<{ loading: boolean; loadingLabel: string; children: ReactNode }> = ({ loading, loadingLabel, children }) => loading
  ? <div className="dsh-ig-canvas"><div className="dsh-ig-canvas-empty" role="status">{loadingLabel}</div></div>
  : <>{children}</>
