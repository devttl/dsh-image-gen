export const CANVAS_CSS = String.raw`
.dsh-ig-fabric-canvas{position:absolute;inset:0;overflow:hidden;background-color:var(--ig-canvas-bg,#f8fafc);background-image:radial-gradient(var(--ig-canvas-dot,#cbd5e1) .7px,transparent .7px);background-size:24px 24px;background-position:0 0;outline:none;touch-action:none}
.dsh-ig-fabric-canvas canvas{display:block}
.dsh-ig-fabric-canvas .canvas-editor-host{position:absolute;inset:0;overflow:hidden}
.dsh-ig-fabric-canvas .canvas-editor-host .canvas-container{position:absolute!important;inset:0;margin:0!important}
.dsh-ig-canvas-toolbar{position:absolute;z-index:20;top:12px;left:12px;display:flex;flex-direction:column;gap:4px;max-height:calc(100% - 24px);overflow:auto;padding:6px;border:1px solid var(--ig-line,#dbe2ea);border-radius:12px;background:var(--ig-bg,#fff);color:var(--ig-fg,#1e293b);box-shadow:0 4px 18px #0f172a18}
.dsh-ig-canvas-toolbar button{display:grid;place-items:center;width:34px;height:34px;border:0;border-radius:8px;background:transparent;color:inherit;cursor:pointer}
.dsh-ig-canvas-toolbar button:hover{background:var(--ig-hover,#f1f5f9)}
.dsh-ig-canvas-toolbar button[aria-pressed=true]{background:#dbeafe;color:#1d4ed8}
.dsh-ig-canvas-toolbar button:disabled{opacity:.38;cursor:default}
.dsh-ig-canvas-toolbar [role=separator]{height:1px;margin:3px 2px;background:var(--ig-line,#dbe2ea)}
.dsh-ig-canvas-toolbar select{max-width:112px;width:40px;height:30px;border:0;border-radius:6px;background:transparent;color:inherit;font:inherit;text-align:center}.dsh-ig-canvas-toolbar select:focus-visible{outline:2px solid #2563eb}.dsh-ig-canvas-toolbar select[aria-label='画布页面'],.dsh-ig-canvas-toolbar select[aria-label='Canvas page']{width:100%;max-width:112px;text-align:left}.dsh-ig-fabric-canvas.is-dark .dsh-ig-canvas-toolbar button[aria-pressed=true],body[data-ds-dark-theme] .dsh-ig-fabric-canvas .dsh-ig-canvas-toolbar button[aria-pressed=true]{background:#1e3a5f;color:#bfdbfe}
.dsh-ig-canvas-warning{position:absolute;z-index:30;top:12px;right:12px;max-width:min(480px,calc(100% - 100px));padding:9px 12px;border:1px solid #f59e0b66;border-radius:10px;background:var(--ig-bg,#fff);color:var(--ig-fg,#1e293b);box-shadow:0 2px 8px #0001;font-size:12px}
.dsh-ig-fabric-canvas .upper-canvas{touch-action:none}
.dsh-ig-fabric-canvas.is-dark,body[data-ds-dark-theme] .dsh-ig-fabric-canvas{--ig-canvas-bg:#111827;--ig-canvas-dot:#334155}
.dsh-ig-canvas-sync-status{bottom:16px;left:60px}
`
