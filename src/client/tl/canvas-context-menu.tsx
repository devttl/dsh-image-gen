import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { copyImageBlob, downloadBlobUrl } from '../browser-image-utils.js'
import type { CanvasEditor } from './fabric-editor.js'

export interface MenuAnchor { x: number; y: number; scene: { x: number; y: number } }
interface MenuProps {
  editor: CanvasEditor
  anchor: MenuAnchor
  lang: 'zh' | 'en'
  close: () => void
  notify: (message: string) => void
}
interface Item { label: string; run?: () => void | Promise<void>; items?: Item[]; disabled?: boolean; shortcut?: string }

export function CanvasContextMenu({ editor, anchor, lang, close, notify }: MenuProps) {
  const text = (zh: string, en: string) => lang === 'en' ? en : zh
  const ref = useRef<HTMLDivElement>(null)
  const [section, setSection] = useState<number | null>(null)
  const previous = useRef<number | null>(null)
  const origin = useRef<{ x: number; y: number } | null>(null)
  const selection = editor.getOrderedSelection(), selected = selection.length > 0
  const editable = selection.some(shape => !shape.isLocked)
  const image = selection.length === 1 && selection[0]?.type === 'image' ? selection[0] : null
  const original = image?.props.assetId ? editor.getAsset(image.props.assetId)?.props : null
  const pages = editor.getPages().filter(page => page.id !== editor.getCurrentPageId())
  const cmd = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl + '
  const exportAs = async (format: 'png' | 'jpeg') => {
    const { url } = await editor.toImageDataUrl(selection, { format, background: format === 'jpeg' })
    downloadBlobUrl(url, `selection.${format === 'jpeg' ? 'jpg' : format}`)
  }
  const copyPng = async () => {
    const ok = await copyImageBlob(editor.toImage(selection, { format: 'png' }).then(result => result.blob))
    notify(ok ? text('已复制 PNG 到系统剪贴板', 'PNG copied to clipboard') : text('复制图片失败，请检查剪贴板权限或导出 PNG。', 'Could not copy. Check clipboard access or export a PNG.'))
  }
  const rows: Array<Item | null> = [
    { label: text('编辑', 'Edit'), items: [
      { label: text('撤销', 'Undo'), shortcut: cmd + 'Z', disabled: !editor.canUndo(), run: () => editor.undo() },
      { label: text('重做', 'Redo'), shortcut: cmd + 'Y', disabled: !editor.canRedo(), run: () => editor.redo() },
      { label: text('缩放到选区', 'Zoom to selection'), disabled: !selected, run: () => editor.zoomToSelection() },
      { label: text('适合内容', 'Fit content'), run: () => editor.zoomToFit() },
      { label: text('取消选择', 'Deselect'), disabled: !selected, run: () => editor.selectNone() },
    ] },
    { label: text('排列', 'Arrange'), disabled: !editable || selection.length < 2, items: [
      { label: text('左对齐', 'Align left'), run: () => editor.alignSelection('left') },
      { label: text('水平居中', 'Center horizontally'), run: () => editor.alignSelection('centerX') },
      { label: text('右对齐', 'Align right'), run: () => editor.alignSelection('right') },
      { label: text('顶对齐', 'Align top'), run: () => editor.alignSelection('top') },
      { label: text('垂直居中', 'Center vertically'), run: () => editor.alignSelection('centerY') },
      { label: text('底对齐', 'Align bottom'), run: () => editor.alignSelection('bottom') },
      { label: text('同宽', 'Match width'), run: () => editor.matchSelectionSize('width') },
      { label: text('同高', 'Match height'), run: () => editor.matchSelectionSize('height') },
      { label: text('自动对齐', 'Auto align'), run: () => editor.autoAlignSelection() },
    ] },
    { label: text('重新排序', 'Reorder'), disabled: !editable, items: [
      { label: text('置于顶层', 'Bring to front'), run: () => editor.reorderSelection('front') },
      { label: text('上移一层', 'Bring forward'), run: () => editor.reorderSelection('forward') },
      { label: text('下移一层', 'Send backward'), run: () => editor.reorderSelection('backward') },
      { label: text('置于底层', 'Send to back'), run: () => editor.reorderSelection('back') },
    ] },
    { label: text('移动到页面', 'Move to page'), disabled: !editable, items: [
      ...pages.map(page => ({ label: page.name, run: () => editor.moveSelectionToPage(page.id) })),
      { label: text('新建页面并移动', 'Move to new page'), run: () => editor.moveSelectionToPage() },
    ] },
    null,
    { label: text('剪切', 'Cut'), shortcut: cmd + 'X', disabled: !editable, run: () => editor.copySelection(true) },
    { label: text('复制', 'Copy'), shortcut: cmd + 'C', disabled: !selected, run: () => {
      editor.copySelection(); notify(text('已复制到画布剪贴板', 'Copied to canvas clipboard'))
    } },
    { label: text('粘贴', 'Paste'), shortcut: cmd + 'V', disabled: !editor.canPaste(), run: () => editor.pasteSelection(anchor.scene) },
    { label: text('创建副本', 'Duplicate'), shortcut: cmd + 'D', disabled: !selected, run: () => editor.duplicateSelection() },
    { label: text('删除', 'Delete'), shortcut: '⌫', disabled: !editable, run: () => editor.deleteShapes(selection.filter(s => !s.isLocked).map(s => s.id)) },
    null,
    { label: text('复制为', 'Copy as'), disabled: !selected, items: [
      { label: text('PNG 图片', 'PNG image'), run: copyPng },
      { label: text('图片提示词', 'Image prompt'), disabled: !image?.meta.prompt, run: async () => {
        await navigator.clipboard.writeText(String(image?.meta.prompt)); notify(text('已复制提示词', 'Prompt copied'))
      } },
    ] },
    { label: text('导出为', 'Export as'), disabled: !selected, items: [
      { label: 'PNG', run: () => exportAs('png') }, { label: 'JPEG', run: () => exportAs('jpeg') },
    ] },
    { label: text('下载原图', 'Download original'), disabled: !original?.src, run: async () => {
      if (!original?.src) return
      const response = await fetch(original.src)
      if (!response.ok) throw new Error('original-unavailable')
      const url = URL.createObjectURL(await response.blob())
      try { downloadBlobUrl(url, original.name || 'image') } finally { setTimeout(() => URL.revokeObjectURL(url), 30000) }
    } },
    null,
    { label: text('选中全部', 'Select all'), shortcut: cmd + 'A', run: () => editor.select(...editor.getCurrentPageShapes().filter(s => !s.isLocked).map(s => s.id)) },
  ]
  const group = section === null ? null : rows[section]
  const activate = async (row: Item) => {
    if (row.disabled) return
    if (row.items) { setSection(rows.indexOf(row)); return }
    close()
    try { await row.run?.() } catch (error) {
      console.warn('[dsh-image-gen] canvas menu action failed', error)
      notify(text('操作失败，请检查原图、选区大小或剪贴板权限。', 'Action failed. Check the original, selection size or clipboard access.'))
    }
  }
  // Keep submenus in the same panel so the entire menu works in the narrow sidebar.
  useLayoutEffect(() => {
    const menu = ref.current!, host = menu.parentElement!
    const place = () => {
      const start = section === null ? anchor : origin.current ?? anchor
      const x = Math.max(4, Math.min(start.x, host.clientWidth - menu.offsetWidth - 4))
      const y = Math.max(4, Math.min(start.y, host.clientHeight - menu.offsetHeight - 4))
      if (section === null) origin.current = { x, y }
      menu.style.left = `${x}px`; menu.style.top = `${y}px`
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(host); observer.observe(menu)
    const returning = section === null && previous.current !== null
    const focus = returning ? menu.querySelector<HTMLButtonElement>(`[data-row="${previous.current}"]`) : null
    menu.scrollTop = 0
    ;(focus ?? menu.querySelector<HTMLButtonElement>('button:enabled') ?? menu).focus({ preventScroll: true })
    focus?.scrollIntoView({ block: 'nearest' })
    previous.current = section
    return () => observer.disconnect()
  }, [anchor, section])
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation()
    const shortcut = event.ctrlKey || event.metaKey ? cmd + (event.shiftKey && event.key.toLowerCase() === 'z' ? 'Y' : event.key.toUpperCase())
      : ['Backspace', 'Delete'].includes(event.key) ? '⌫' : null
    if (shortcut) {
      const match = rows.flatMap(row => row?.items ?? [row]).find(row => row?.shortcut === shortcut)
      if (match) { event.preventDefault(); void activate(match); return }
    }
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
    const index = buttons.indexOf(event.target as HTMLButtonElement)
    if (event.key === 'Escape' || event.key === 'ArrowLeft') { if (group) setSection(null); else close() }
    else if (event.key === 'Tab') close()
    else if (event.key === 'ArrowRight') { if (buttons[index]?.hasAttribute('aria-haspopup')) buttons[index]?.click() }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus()
    else if (event.key === 'Home') buttons[0]?.focus()
    else if (event.key === 'End') buttons.at(-1)?.focus()
    else return
    event.preventDefault()
  }
  return <div ref={ref} role="menu" tabIndex={-1} className="dsh-ig-fabric-context" aria-label={group?.label ?? text('画布右键菜单', 'Canvas context menu')}
    onKeyDown={keyDown} onContextMenu={event => event.preventDefault()} onWheel={event => event.stopPropagation()}>
    {group && <button type="button" role="menuitem" onClick={() => setSection(null)}><ChevronLeft size={15}/>{group.label}</button>}
    {(group?.items ?? rows).map((row, index) => row ? <button type="button" key={`${section}-${index}`} role="menuitem" data-row={index}
      disabled={row.disabled} aria-haspopup={row.items ? 'menu' : undefined} onClick={() => void activate(row)}>
      <span>{row.label}</span>{row.items ? <ChevronRight size={15}/> : row.shortcut && <kbd>{row.shortcut}</kbd>}</button>
      : <div key={index} role="separator"/>)}
  </div>
}
