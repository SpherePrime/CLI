import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject
} from 'react'
import { createPortal } from 'react-dom'

type PopoverEntry = {
  id: number
  close: () => void
  contains: (node: Node) => boolean
}
const popoverStack: PopoverEntry[] = []
let nextPopoverId = 1

function effectiveZoom(element: Element | null): number {
  let zoom = 1
  let current: Element | null = element
  while (current && current !== document.documentElement) {
    const raw = Number.parseFloat(getComputedStyle(current).zoom || '1')
    if (Number.isFinite(raw) && raw > 0) zoom *= raw
    current = current.parentElement
  }
  return zoom || 1
}

function isAnchorClipped(anchor: HTMLElement, rect: DOMRect): boolean {
  if (rect.bottom <= 0 || rect.top >= window.innerHeight) return true
  let parent = anchor.parentElement
  while (parent && parent !== document.body) {
    const style = getComputedStyle(parent)
    const overflowY = style.overflowY
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'hidden') {
      const parentRect = parent.getBoundingClientRect()
      if (rect.bottom <= parentRect.top || rect.top >= parentRect.bottom) return true
    }
    parent = parent.parentElement
  }
  return false
}

export function Popover({
  anchor,
  close,
  children,
  width = 360,
  label,
  align = 'start',
  className
}: {
  anchor: RefObject<HTMLElement | null>
  close: () => void
  children: ReactNode
  width?: number
  label?: string
  align?: 'start' | 'end'
  className?: string
}) {
  const panel = useRef<HTMLDivElement>(null)
  const portalTarget = anchor.current?.closest('dialog') || document.body
  const [placement, setPlacement] = useState<'above' | 'below'>('above')
  const [position, setPosition] = useState(() => {
    const rect = anchor.current?.getBoundingClientRect()
    if (!rect) return { left: 0, top: 0, maxHeight: 400, width }
    const scale = effectiveZoom(portalTarget)
    const vw = window.innerWidth / scale
    const vh = window.innerHeight / scale
    const resolvedWidth = Math.min(width, vw - 24)
    const top = rect.top / scale
    const bottom = rect.bottom / scale
    const left = rect.left / scale
    const right = rect.right / scale
    const above = top > vh - bottom
    const preferred = align === 'end' ? right - resolvedWidth : left
    return {
      left: Math.round(Math.max(12, Math.min(preferred, vw - resolvedWidth - 12))),
      top: Math.round(above ? Math.max(12, top - 400 - 8) : bottom + 8),
      maxHeight: Math.round(Math.max(80, above ? top - 20 : vh - bottom - 20)),
      width: Math.round(resolvedWidth)
    }
  })
  const popoverId = useMemo(() => nextPopoverId++, [])
  const closeRef = useRef(close)
  closeRef.current = close

  useEffect(() => {
    const nested = Boolean(anchor.current?.closest('.prime-popover'))
    if (!nested) {
      for (const entry of [...popoverStack]) {
        if (entry.id !== popoverId) entry.close()
      }
    }
    popoverStack.push({
      id: popoverId,
      close: () => closeRef.current(),
      contains: (node: Node) => Boolean(panel.current?.contains(node))
    })
    return () => {
      const index = popoverStack.findIndex((entry) => entry.id === popoverId)
      if (index !== -1) popoverStack.splice(index, 1)
    }
  }, [anchor, popoverId])

  useLayoutEffect(() => {
    let frame = 0
    let pendingScroll = false
    const inFixedChrome = Boolean(anchor.current?.closest('.titlebar'))

    const place = (fromScroll = false) => {
      frame = 0
      const anchorEl = anchor.current
      if (!anchorEl) return
      const rect = anchorEl.getBoundingClientRect()
      if (fromScroll && !inFixedChrome && isAnchorClipped(anchorEl, rect)) {
        closeRef.current()
        return
      }
      const scale = effectiveZoom(portalTarget)
      const vw = window.innerWidth / scale
      const vh = window.innerHeight / scale
      const resolvedWidth = Math.min(width, vw - 24)
      const top = rect.top / scale
      const bottom = rect.bottom / scale
      const left = rect.left / scale
      const right = rect.right / scale
      const above = top > vh - bottom
      const nextPlacement = above ? 'above' : 'below'
      setPlacement((current) => (current === nextPlacement ? current : nextPlacement))
      const available = Math.max(80, above ? top - 20 : vh - bottom - 20)
      const height = Math.min(panel.current?.scrollHeight || 400, available)
      const preferred = align === 'end' ? right - resolvedWidth : left
      const nextLeft = Math.round(Math.max(12, Math.min(preferred, vw - resolvedWidth - 12)))
      const nextTop = Math.round(above ? Math.max(12, top - height - 8) : bottom + 8)
      const nextMaxHeight = Math.round(available)
      const nextWidth = Math.round(resolvedWidth)
      setPosition((current) =>
        current.left === nextLeft &&
        current.top === nextTop &&
        current.maxHeight === nextMaxHeight &&
        current.width === nextWidth
          ? current
          : { left: nextLeft, top: nextTop, maxHeight: nextMaxHeight, width: nextWidth }
      )
    }

    const schedule = (fromScroll: boolean) => {
      if (fromScroll) pendingScroll = true
      if (frame) return
      frame = requestAnimationFrame(() => {
        const wasScroll = pendingScroll
        pendingScroll = false
        place(wasScroll)
      })
    }

    place(false)
    const observer = new ResizeObserver(() => schedule(false))
    if (panel.current) observer.observe(panel.current)
    const onScroll = (event: Event) => {
      if (inFixedChrome) return
      const target = event.target as Node | null
      if (!target || panel.current?.contains(target)) return
      if (anchor.current && target instanceof Node && !target.contains(anchor.current)) return
      schedule(true)
    }
    const onResize = () => schedule(false)
    window.addEventListener('resize', onResize)
    if (!inFixedChrome) {
      window.addEventListener('scroll', onScroll, true)
    }
    return () => {
      if (frame) cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', onResize)
      if (!inFixedChrome) {
        window.removeEventListener('scroll', onScroll, true)
      }
    }
  }, [anchor, width, align, portalTarget])

  useEffect(() => {
    const pointer = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (panel.current?.contains(target)) return
      if (anchor.current?.contains(target)) return
      const wrappingLabel = anchor.current?.closest('label')
      if (wrappingLabel && wrappingLabel.contains(target)) return
      const ownIndex = popoverStack.findIndex((entry) => entry.id === popoverId)
      if (ownIndex !== -1) {
        for (let i = ownIndex + 1; i < popoverStack.length; i++) {
          if (popoverStack[i].contains(target)) return
        }
      }
      closeRef.current()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        const top = popoverStack[popoverStack.length - 1]
        if (top && top.id !== popoverId) return
        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation()
        closeRef.current()
        anchor.current?.focus()
      }
    }
    document.addEventListener('pointerdown', pointer)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', pointer)
      document.removeEventListener('keydown', key, true)
    }
  }, [anchor, popoverId])

  return createPortal(
    <div
      ref={panel}
      className={className ? `prime-popover ${className}` : 'prime-popover'}
      data-placement={placement}
      onMouseDown={(event) => event.stopPropagation()}
      aria-label={label}
      style={position}
    >
      {children}
    </div>,
    portalTarget
  )
}
