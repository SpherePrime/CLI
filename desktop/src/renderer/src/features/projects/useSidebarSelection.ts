import { useEffect, useState, type MouseEvent } from 'react'
import { handleContextMenuKeyDown } from './contextMenuEscape'
import { isSelected, toggleSelection, type SidebarItem } from './sidebarSelection'

export function useSidebarSelection() {
  const [items, setItems] = useState<SidebarItem[]>([])
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    if (!items.length || confirming) return
    const clear = () => {
      setItems([])
      setMenu(null)
    }
    const pointer = (event: PointerEvent) => {
      if ((event.target as Element).closest?.('.sidebar-delete-menu')) return
      setMenu(null)
      if (event.button === 0 && !event.ctrlKey && !event.metaKey) clear()
    }
    const key = (event: KeyboardEvent) => {
      if (!document.querySelector('dialog[open]')) handleContextMenuKeyDown(event, clear)
    }
    const scroll = () => setMenu(null)
    document.addEventListener('pointerdown', pointer, true)
    document.addEventListener('keydown', key, true)
    window.addEventListener('scroll', scroll, true)
    return () => {
      document.removeEventListener('pointerdown', pointer, true)
      document.removeEventListener('keydown', key, true)
      window.removeEventListener('scroll', scroll, true)
    }
  }, [items.length, confirming])

  function rowProps(item: SidebarItem) {
    const selected = isSelected(items, item)
    return {
      'data-multiselected': selected || undefined,
      onClickCapture(event: MouseEvent) {
        if (!event.ctrlKey && !event.metaKey) {
          if (items.length) setItems([])
          return
        }
        if ((event.target as Element).closest('input')) return
        event.preventDefault()
        event.stopPropagation()
        setItems((current) => toggleSelection(current, item))
      },
      onContextMenuCapture(event: MouseEvent) {
        if (!selected) {
          if (items.length) setItems([])
          return
        }
        event.preventDefault()
        event.stopPropagation()
        setMenu({ x: event.clientX, y: event.clientY })
      }
    }
  }
  return { items, setItems, menu, setMenu, confirming, setConfirming, rowProps }
}
