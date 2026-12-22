export const CANVAS_CSS = String.raw`
/* Fabric canvas surface: chrome intentionally mirrors the original tldraw workbench. */
.dsh-ig-fabric-canvas{position:relative;flex:1 1 0;width:100%;height:0;min-height:0;overflow:hidden;background-color:var(--ig-canvas-bg,#f8fafc);background-image:radial-gradient(var(--ig-canvas-dot,#cbd5e1) .7px,transparent .7px);background-size:24px 24px;background-position:0 0;outline:none;touch-action:none;isolation:isolate}
.dsh-ig-fabric-canvas canvas{display:block}
.dsh-ig-fabric-canvas .canvas-editor-host{position:absolute;inset:0;overflow:hidden}
.dsh-ig-fabric-canvas .canvas-editor-host .canvas-container{position:absolute!important;inset:0;margin:0!important}
.dsh-ig-fabric-canvas .upper-canvas{touch-action:none}
.dsh-ig-fabric-canvas.is-dark,body[data-ds-dark-theme] .dsh-ig-fabric-canvas{--ig-canvas-bg:#111827;--ig-canvas-dot:#334155}

.dsh-ig-fabric-canvas .dsh-ig-fabric-context{position:absolute;z-index:530;box-sizing:border-box;width:198px;max-width:calc(100% - 8px);max-height:calc(100% - 8px);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:5px;border:1px solid var(--ig-line);border-radius:12px;background:var(--ig-bg);color:var(--ig-fg);box-shadow:0 4px 18px color-mix(in srgb,var(--ig-fg) 14%,transparent)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-context button{display:flex;align-items:center;justify-content:space-between;gap:8px;box-sizing:border-box;width:100%;min-height:36px;padding:0 10px;border:0;border-radius:7px;font:inherit;font-size:13px;color:inherit;background:transparent;cursor:pointer;text-align:left}
.dsh-ig-fabric-canvas .dsh-ig-fabric-context button:enabled:is(:hover,:focus-visible){background:var(--ig-hover,var(--ig-soft))}
.dsh-ig-fabric-canvas .dsh-ig-fabric-context button:focus-visible{outline:2px solid var(--ig-blue);outline-offset:-2px}
.dsh-ig-fabric-canvas .dsh-ig-fabric-context button:disabled{opacity:.42;cursor:default}
.dsh-ig-fabric-canvas .dsh-ig-fabric-context button span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-ig-fabric-canvas .dsh-ig-fabric-context button kbd{font:inherit;font-size:12px;white-space:nowrap;opacity:.76}
 .dsh-ig-fabric-canvas .dsh-ig-fabric-context [role=separator]{height:1px;background:var(--ig-line);margin:5px -5px}
.dsh-ig-fabric-canvas .dsh-ig-fabric-pixel-size{position:absolute;z-index:40;display:inline-flex;align-items:center;height:1.9em;padding:0 .65em;border:1px solid var(--ig-blue-line,#93b4ff);border-radius:.55em;background:var(--ig-bg,#fff);color:var(--ig-blue,#2563eb);box-shadow:0 3px 12px rgba(15,23,42,.16);font-size:11px;font-weight:650;line-height:1;cursor:pointer;white-space:nowrap;transform:translateY(-100%);transform-origin:100% 100%}
.dsh-ig-fabric-canvas .dsh-ig-fabric-pixel-size:hover{background:#eff6ff}
.dsh-ig-fabric-canvas .dsh-ig-fabric-pixel-list{position:absolute;z-index:38;top:50%;right:68px;display:flex;flex-direction:column;gap:5px;width:210px;max-height:48%;overflow:auto;padding:10px;border:1px solid var(--ig-line,#e2e8f0);border-radius:10px;background:var(--ig-bg,#fff);color:var(--ig-fg,#1e293b);box-shadow:0 4px 18px rgba(15,23,42,.12)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-pixel-list strong{font-size:11px;color:var(--ig-fg-2,#64748b)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-pixel-list button{display:flex;flex-direction:column;gap:2px;width:100%;padding:6px 7px;border:0;border-radius:6px;background:transparent;color:inherit;text-align:left;cursor:pointer}
.dsh-ig-fabric-canvas .dsh-ig-fabric-pixel-list button:hover:not(:disabled){background:var(--ig-hover,#f1f5f9)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-pixel-list button:disabled{opacity:.55;cursor:default}
.dsh-ig-fabric-canvas .dsh-ig-fabric-pixel-list span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px}
.dsh-ig-fabric-canvas .dsh-ig-fabric-pixel-list em{font-style:normal;color:var(--ig-fg-3,#64748b);font-size:10px}
.dsh-ig-fabric-canvas .dsh-ig-fabric-notice{position:absolute;z-index:101;bottom:60px;left:50%;transform:translateX(-50%);width:max-content;max-width:85%;padding:8px 12px;background:var(--ig-bg);color:var(--ig-fg);border:1px solid var(--ig-line);border-radius:10px;font-size:13px;pointer-events:none}

/* Left tool rail */
.dsh-ig-fabric-canvas .dsh-ig-fabric-rail{position:absolute;z-index:25;left:14px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;align-items:center;gap:2px;width:48px;height:auto;min-height:0;max-height:calc(100% - 170px);overflow:visible;padding:5px 6px;border:1px solid var(--ig-line,#e2e8f0);border-radius:12px;background:var(--ig-bg,#fff);color:var(--ig-fg,#1e293b);box-shadow:0 2px 10px rgba(15,23,42,.08);scrollbar-width:none}
.dsh-ig-fabric-canvas .dsh-ig-fabric-rail::-webkit-scrollbar{display:none}
.dsh-ig-fabric-canvas .dsh-ig-fabric-rail button{display:inline-flex;align-items:center;justify-content:center;flex:none;width:34px;height:34px;padding:0;border:0;border-radius:8px;background:transparent;color:inherit;cursor:pointer;transition:background .12s,color .12s}
.dsh-ig-fabric-canvas .dsh-ig-fabric-rail button:hover{background:var(--ig-hover,#f1f5f9)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-rail button[aria-pressed=true]{background:#dbeafe;color:#1d4ed8}
.dsh-ig-fabric-canvas .dsh-ig-fabric-rail button:disabled{opacity:.38;cursor:default}
.dsh-ig-fabric-canvas .dsh-ig-fabric-shape-wrap{position:relative;display:flex;align-items:center;justify-content:center}
.dsh-ig-fabric-canvas .dsh-ig-fabric-shape-popover{position:absolute;z-index:70;left:calc(100% + 14px);bottom:0;top:auto;display:grid;grid-template-columns:repeat(4,34px);gap:4px;padding:8px;border:1px solid var(--ig-line,#e2e8f0);border-radius:12px;background:var(--ig-bg,#fff);color:var(--ig-fg,#1e293b);box-shadow:0 10px 30px rgba(15,23,42,.16)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-shape-popover button{display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;padding:0;border:0;border-radius:8px;background:transparent;color:inherit;cursor:pointer}
.dsh-ig-fabric-canvas .dsh-ig-fabric-shape-popover button:hover{background:var(--ig-hover,#f1f5f9)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-shape-popover button[aria-checked=true]{background:#dbeafe;color:#1d4ed8}

/* Top-left page and history toolbar */
.dsh-ig-fabric-canvas .dsh-ig-fabric-topbar{position:absolute;z-index:30;top:14px;left:14px;display:flex;flex-wrap:wrap;align-items:center;gap:2px;width:max-content;max-width:calc(100% - 28px);min-height:44px;height:auto;overflow:visible;padding:5px 6px;border:1px solid var(--ig-line,#e2e8f0);border-radius:12px;background:var(--ig-bg,#fff);color:var(--ig-fg,#1e293b);box-shadow:0 2px 10px rgba(15,23,42,.08)}
.dsh-ig-fabric-canvas.dsh-ig-fabric-toolbar-host{position:relative;display:flex;flex:0 1 auto;align-items:center;width:auto;height:auto;min-width:0;min-height:40px;max-width:100%;overflow:visible;background:transparent;background-image:none;outline:none;touch-action:auto;isolation:auto}
.dsh-ig-fabric-canvas .dsh-ig-fabric-topbar.is-docked{position:relative;z-index:auto;top:auto;left:auto;flex-wrap:nowrap;width:max-content;max-width:100%;min-height:40px;height:40px;overflow:visible;padding:0 2px;border:0;border-radius:0;background:transparent;color:inherit;box-shadow:none}
.dsh-ig-fabric-canvas .dsh-ig-fabric-icon-btn{display:inline-flex;align-items:center;justify-content:center;flex:none;width:32px;height:32px;padding:0;border:0;border-radius:8px;background:transparent;color:inherit;cursor:pointer;transition:background .12s,color .12s}
.dsh-ig-fabric-canvas .dsh-ig-fabric-icon-btn:hover{background:var(--ig-hover,#f1f5f9)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-icon-btn:disabled{opacity:.35;cursor:default}
.dsh-ig-fabric-canvas .dsh-ig-fabric-icon-btn.dsh-ig-fabric-auto-align{color:#2563eb}
.dsh-ig-fabric-canvas .dsh-ig-fabric-icon-btn.dsh-ig-fabric-auto-align:disabled{color:inherit}
.dsh-ig-fabric-canvas .dsh-ig-fabric-icon-btn[aria-pressed=true],.dsh-ig-fabric-canvas .dsh-ig-fabric-icon-btn[aria-expanded=true]{background:#dbeafe;color:#1d4ed8}
.dsh-ig-fabric-canvas .dsh-ig-fabric-page-btn{display:inline-flex;align-items:center;gap:4px;max-width:150px;height:32px;padding:0 8px;border:0;border-radius:8px;background:transparent;color:inherit;font-size:13px;font-weight:500;cursor:pointer;white-space:nowrap}
.dsh-ig-fabric-canvas .dsh-ig-fabric-page-btn:hover{background:var(--ig-hover,#f1f5f9)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-page-btn>span{overflow:hidden;text-overflow:ellipsis}
.dsh-ig-fabric-canvas .dsh-ig-fabric-divider{width:1px;height:22px;margin:0 4px;background:var(--ig-line,#e2e8f0);flex:none}
.dsh-ig-fabric-canvas .dsh-ig-fabric-menu-wrap{position:relative;display:inline-flex;align-items:center}
.dsh-ig-fabric-canvas .dsh-ig-fabric-popover{position:absolute;z-index:60;display:flex;flex-direction:column;gap:2px;min-width:168px;padding:6px;border:1px solid var(--ig-line,#e2e8f0);border-radius:10px;background:var(--ig-bg,#fff);color:var(--ig-fg,#1e293b);box-shadow:0 10px 30px rgba(15,23,42,.16)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-page-menu{top:calc(100% + 8px);left:0}
.dsh-ig-fabric-canvas .dsh-ig-fabric-more-menu{top:calc(100% + 8px);right:0;left:auto}
.dsh-ig-fabric-canvas .dsh-ig-fabric-popover button{display:flex;align-items:center;gap:8px;width:100%;height:32px;padding:0 9px;border:0;border-radius:7px;background:transparent;color:inherit;font-size:12.5px;text-align:left;cursor:pointer;white-space:nowrap}
.dsh-ig-fabric-canvas .dsh-ig-fabric-popover button:hover{background:var(--ig-hover,#f1f5f9)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-rename-row{display:flex;align-items:center;gap:3px;padding:3px}.dsh-ig-fabric-canvas .dsh-ig-fabric-rename-row input{min-width:0;width:118px;height:28px;padding:0 7px;border:1px solid var(--ig-line,#e2e8f0);border-radius:6px;background:var(--ig-bg,#fff);color:inherit;font-size:12px;outline:none}.dsh-ig-fabric-canvas .dsh-ig-fabric-rename-row input:focus{border-color:#2563eb;box-shadow:0 0 0 2px rgba(37,99,235,.14)}.dsh-ig-fabric-canvas .dsh-ig-fabric-rename-row button{width:28px;height:28px;padding:0;justify-content:center}
.dsh-ig-fabric-canvas .dsh-ig-fabric-popover button.is-active{background:#eff6ff;color:#2563eb;font-weight:600}
.dsh-ig-fabric-canvas .dsh-ig-fabric-popover button:disabled{opacity:.38;cursor:default}
.dsh-ig-fabric-canvas .dsh-ig-fabric-popover-sep{height:1px;margin:4px 2px;background:var(--ig-line,#e2e8f0)}

/* Multi-selection alignment toolbar */
.dsh-ig-fabric-canvas .dsh-ig-fabric-align-bar{position:absolute;z-index:35;top:50%;right:14px;left:auto;transform:translateY(-50%);display:flex;flex-direction:column;align-items:center;gap:2px;width:42px;height:auto;min-height:0;padding:7px 5px;border:1px solid var(--ig-line,#e2e8f0);border-radius:12px;background:var(--ig-bg,#fff);color:var(--ig-fg,#1e293b);box-shadow:0 2px 10px rgba(15,23,42,.08);white-space:nowrap}
.dsh-ig-fabric-canvas .dsh-ig-fabric-align-label{padding:2px 0 4px;color:var(--ig-fg-cap,#64748b);font-size:10px;font-weight:600;line-height:1;writing-mode:vertical-rl;user-select:none}
.dsh-ig-fabric-canvas .dsh-ig-fabric-align-bar button{display:inline-flex;align-items:center;justify-content:center;gap:4px;flex:none;width:30px;height:30px;padding:0;border:0;border-radius:7px;background:transparent;color:inherit;cursor:pointer;transition:background .12s,color .12s}
.dsh-ig-fabric-canvas .dsh-ig-fabric-align-bar button:hover{background:var(--ig-hover,#f1f5f9);color:#2563eb}
.dsh-ig-fabric-canvas .dsh-ig-fabric-align-bar button:active{background:#dbeafe;color:#1d4ed8}
.dsh-ig-fabric-canvas .dsh-ig-fabric-align-bar .dsh-ig-fabric-align-fit{width:auto;padding:0 7px;font-size:11px;font-weight:600}
.dsh-ig-fabric-canvas .dsh-ig-fabric-align-divider{width:20px;height:1px;margin:4px 0;background:var(--ig-line,#e2e8f0);flex:none}

/* Right style panel */
.dsh-ig-fabric-canvas .dsh-ig-fabric-style-panel{position:absolute;z-index:25;top:14px;right:14px;display:flex;flex-direction:column;gap:10px;width:176px;padding:12px;border:1px solid var(--ig-line,#e2e8f0);border-radius:12px;background:var(--ig-bg,#fff);color:var(--ig-fg,#1e293b);box-shadow:0 2px 10px rgba(15,23,42,.08)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-style-header{display:flex;align-items:center;justify-content:space-between;height:24px;margin:-2px 0 -2px 2px;color:var(--ig-fg-2,#64748b);font-size:12px;font-weight:600}
.dsh-ig-fabric-canvas .dsh-ig-fabric-style-collapse{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border:0;border-radius:7px;background:transparent;color:inherit;cursor:pointer;transition:background .12s,color .12s}
.dsh-ig-fabric-canvas .dsh-ig-fabric-style-collapse:hover{background:var(--ig-hover,#f1f5f9);color:var(--ig-fg,#1e293b)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-style-expand{position:absolute;z-index:25;top:14px;right:14px;display:inline-flex;align-items:center;gap:6px;height:38px;padding:0 11px;border:1px solid var(--ig-line,#e2e8f0);border-radius:10px;background:var(--ig-bg,#fff);color:var(--ig-fg,#1e293b);box-shadow:0 2px 10px rgba(15,23,42,.08);font-size:12px;font-weight:600;cursor:pointer;transition:background .12s}
.dsh-ig-fabric-canvas .dsh-ig-fabric-style-expand:hover{background:var(--ig-hover,#f1f5f9)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-style-expand svg:last-child{color:var(--ig-fg-cap,#64748b)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-palette{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;justify-items:center}
.dsh-ig-fabric-canvas .dsh-ig-fabric-color-btn{position:relative;width:24px;height:24px;padding:0;border:2px solid transparent;border-radius:50%;cursor:pointer;box-shadow:inset 0 0 0 1px rgba(15,23,42,.14);transition:transform .12s}
.dsh-ig-fabric-canvas .dsh-ig-fabric-color-btn:hover{transform:scale(1.1)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-color-btn[aria-pressed=true]{border-color:#2563eb;box-shadow:0 0 0 2px #dbeafe,inset 0 0 0 1px rgba(15,23,42,.14)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-slider{-webkit-appearance:none;appearance:none;width:100%;height:22px;margin:0;background:transparent;cursor:pointer}
.dsh-ig-fabric-canvas .dsh-ig-fabric-slider::-webkit-slider-runnable-track{height:3px;border-radius:999px;background:#2563eb}
.dsh-ig-fabric-canvas .dsh-ig-fabric-slider::-webkit-slider-thumb{-webkit-appearance:none;width:16px;height:16px;margin-top:-6.5px;border:2px solid #2563eb;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(15,23,42,.22)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-slider::-moz-range-track{height:3px;border-radius:999px;background:#2563eb}
.dsh-ig-fabric-canvas .dsh-ig-fabric-slider::-moz-range-thumb{width:16px;height:16px;border:2px solid #2563eb;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(15,23,42,.22)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-style-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;justify-items:center}
.dsh-ig-fabric-canvas .dsh-ig-fabric-style-btn{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;padding:0;border:0;border-radius:7px;background:transparent;color:inherit;cursor:pointer;transition:background .12s,color .12s}
.dsh-ig-fabric-canvas .dsh-ig-fabric-style-btn:hover{background:var(--ig-hover,#f1f5f9)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-style-btn[aria-pressed=true]{background:#dbeafe;color:#1d4ed8}
.dsh-ig-fabric-canvas .dsh-ig-fabric-glyph{display:block;width:16px;height:16px;box-sizing:border-box;border:1.5px solid currentColor;border-radius:3px}
.dsh-ig-fabric-canvas .dsh-ig-fabric-glyph.is-fill-none{background:transparent}
.dsh-ig-fabric-canvas .dsh-ig-fabric-glyph.is-fill-semi{background:linear-gradient(135deg,currentColor 0 50%,transparent 50% 100%)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-glyph.is-fill-solid{background:currentColor}
.dsh-ig-fabric-canvas .dsh-ig-fabric-glyph.is-fill-pattern{background:repeating-linear-gradient(45deg,currentColor 0 1.5px,transparent 1.5px 4px)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-glyph.is-dash-solid,.dsh-ig-fabric-canvas .dsh-ig-fabric-glyph.is-dash-draw{width:18px;height:0;border:0;border-top:2px solid currentColor;border-radius:0}
.dsh-ig-fabric-canvas .dsh-ig-fabric-glyph.is-dash-dashed{width:18px;height:0;border:0;border-top:2px dashed currentColor;border-radius:0}
.dsh-ig-fabric-canvas .dsh-ig-fabric-glyph.is-dash-dotted{width:18px;height:0;border:0;border-top:2px dotted currentColor;border-radius:0}
.dsh-ig-fabric-canvas .dsh-ig-fabric-size-row{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.dsh-ig-fabric-canvas .dsh-ig-fabric-size-btn{height:28px;padding:0;border:0;border-radius:7px;background:transparent;color:inherit;font-size:12px;font-weight:600;cursor:pointer;transition:background .12s,color .12s}
.dsh-ig-fabric-canvas .dsh-ig-fabric-size-btn:hover{background:var(--ig-hover,#f1f5f9)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-size-btn[aria-pressed=true]{background:#dbeafe;color:#1d4ed8}

/* Bottom-left zoom control */
.dsh-ig-fabric-canvas .dsh-ig-fabric-zoom{position:absolute;z-index:30;left:14px;bottom:14px}
.dsh-ig-fabric-canvas .dsh-ig-fabric-zoom-btn{display:inline-flex;align-items:center;gap:8px;height:38px;padding:0 12px;border:1px solid var(--ig-line,#e2e8f0);border-radius:10px;background:var(--ig-bg,#fff);color:var(--ig-fg,#1e293b);box-shadow:0 2px 10px rgba(15,23,42,.08);font-size:12px;font-weight:600;cursor:pointer}
.dsh-ig-fabric-canvas .dsh-ig-fabric-zoom-btn:hover{background:var(--ig-hover,#f1f5f9)}
.dsh-ig-fabric-canvas .dsh-ig-fabric-zoom-menu{left:0;bottom:calc(100% + 8px);top:auto;min-width:150px}
.dsh-ig-fabric-canvas .dsh-ig-fabric-zoom-menu button{justify-content:flex-start}

.dsh-ig-fabric-canvas .dsh-ig-canvas-sync-status{position:absolute;z-index:45;bottom:18px;left:110px;right:14px;display:flex;align-items:center;justify-content:center;gap:8px;max-width:560px;margin:auto;padding:7px 12px;border:1px solid var(--ig-line,#e2e8f0);border-radius:10px;background:var(--ig-bg,#fff);color:var(--ig-fg-2,#64748b);box-shadow:0 2px 8px #0001;font-size:12px;pointer-events:none}
.dsh-ig-fabric-canvas .dsh-ig-canvas-sync-status[data-phase='error']{color:var(--ig-danger,#b63737);border-color:rgba(239,68,68,.4)}
.dsh-ig-fabric-canvas .dsh-ig-canvas-sync-status button{pointer-events:auto;flex:none;border:1px solid currentColor;border-radius:6px;padding:3px 9px;background:transparent;color:inherit;cursor:pointer}

.dsh-ig-fabric-canvas.is-dark .dsh-ig-fabric-rail button[aria-pressed=true],.dsh-ig-fabric-canvas.is-dark .dsh-ig-fabric-shape-popover button[aria-checked=true],.dsh-ig-fabric-canvas.is-dark .dsh-ig-fabric-style-btn[aria-pressed=true],.dsh-ig-fabric-canvas.is-dark .dsh-ig-fabric-size-btn[aria-pressed=true],.dsh-ig-fabric-canvas.is-dark .dsh-ig-fabric-icon-btn[aria-pressed=true],.dsh-ig-fabric-canvas.is-dark .dsh-ig-fabric-icon-btn[aria-expanded=true],body[data-ds-dark-theme] .dsh-ig-fabric-canvas .dsh-ig-fabric-rail button[aria-pressed=true],body[data-ds-dark-theme] .dsh-ig-fabric-canvas .dsh-ig-fabric-shape-popover button[aria-checked=true],body[data-ds-dark-theme] .dsh-ig-fabric-canvas .dsh-ig-fabric-style-btn[aria-pressed=true],body[data-ds-dark-theme] .dsh-ig-fabric-canvas .dsh-ig-fabric-size-btn[aria-pressed=true],body[data-ds-dark-theme] .dsh-ig-fabric-canvas .dsh-ig-fabric-icon-btn[aria-pressed=true],body[data-ds-dark-theme] .dsh-ig-fabric-canvas .dsh-ig-fabric-icon-btn[aria-expanded=true]{background:#1e3a5f;color:#bfdbfe}
`
