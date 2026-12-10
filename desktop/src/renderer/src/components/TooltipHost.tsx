import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './tooltip.css'

type ParsedTooltip = {
  title: string
  status?: { label: string; tone: 'on' | 'off' }
  shortcut?: string
  description?: string
}

type ActiveTip = {
  target: HTMLElement
  raw: string
  rect: DOMRect
}

const SHORTCUT_RE =
  /\s*(?:\(([A-Za-z⌘⌥⇧⌃]+(?:\+[A-Za-z0-9]+)+)\)|·\s*([A-Za-z⌘⌥⇧⌃]+(?:\+[A-Za-z0-9]+)+))\s*$/

const ON_WORDS = new Set(['включена', 'включён', 'включен', 'активен', 'активна', 'enabled', 'on', 'active'])
const OFF_WORDS = new Set(['выключена', 'выключён', 'выключен', 'disabled', 'off'])

function parseTooltip(raw: string): ParsedTooltip {
  let text = raw.trim()
  let shortcut: string | undefined

  const scMatch = text.match(SHORTCUT_RE)
  if (scMatch) {
    shortcut = scMatch[1] || scMatch[2]
    text = text.slice(0, scMatch.index).trim()
  }

  let head = text
  let description: string | undefined
  const dotIdx = text.indexOf(' · ')
  if (dotIdx > 0) {
    head = text.slice(0, dotIdx).trim()
    description = text.slice(dotIdx + 3).trim()
  }

  let title = head
  let status: ParsedTooltip['status']
  const colonIdx = head.indexOf(':')
  const isWindowsDrivePath = colonIdx === 1 && (head[2] === '\\' || head[2] === '/')
  const isUrlScheme = colonIdx > 0 && head.slice(colonIdx + 1, colonIdx + 3) === '//'
  if (colonIdx > 0 && colonIdx < head.length - 1 && !isWindowsDrivePath && !isUrlScheme) {
    const left = head.slice(0, colonIdx).trim()
    const right = head.slice(colonIdx + 1).trim()
    const lower = right.toLowerCase()
    if (ON_WORDS.has(lower)) {
      title = left
      status = { label: right, tone: 'on' }
    } else if (OFF_WORDS.has(lower)) {
      title = left
      status = { label: right, tone: 'off' }
    } else if (!description && right.length > 26) {
      title = left
      description = right
    }
  }

  return { title, status, shortcut, description }
}

function captureTitle(el: HTMLElement): string {
  const native = el.getAttribute('title')
  if (native && native.trim()) {
    el.dataset.primeTooltip = native.trim()
    el.removeAttribute('title')
  }
  return (el.dataset.primeTooltip || '').trim()
}

function findTooltipHost(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) return null
  const match = node.closest<HTMLElement>('[title], [data-prime-tooltip]')
  if (!match) return null
  if (match.tagName === 'IFRAME' || match.tagName === 'WEBVIEW') return null
  return match
}

export function TooltipHost() {
  const [tip, setTip] = useState<ActiveTip | null>(null)
  const [pos, setPos] = useState<{
    left: number
    top: number
    placement: 'top' | 'bottom'
    arrowX: number
  } | null>(null)

  const boxRef = useRef<HTMLDivElement>(null)
  const showTimer = useRef<number | null>(null)
  const lastClosedAt = useRef<number>(0)
  const hoveredRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    const clearTimer = () => {
      if (showTimer.current !== null) {
        window.clearTimeout(showTimer.current)
        showTimer.current = null
      }
    }

    const hide = () => {
      clearTimer()
      hoveredRef.current = null
      setTip((cur) => {
        if (cur) lastClosedAt.current = Date.now()
        return null
      })
    }

    const scheduleShow = (el: HTMLElement) => {
      const raw = captureTitle(el)
      if (!raw) {
        hide()
        return
      }
      hoveredRef.current = el
      clearTimer()
      const warm = Date.now() - lastClosedAt.current < 450
      const delay = warm ? 40 : 280
      showTimer.current = window.setTimeout(() => {
        if (hoveredRef.current !== el || !el.isConnected) return
        const latest = captureTitle(el)
        if (!latest) return
        const rect = el.getBoundingClientRect()
        if (rect.width === 0 && rect.height === 0) return
        setTip({ target: el, raw: latest, rect })
      }, delay)
    }

    const onPointerOver = (e: PointerEvent) => {
      const host = findTooltipHost(e.target)
      if (!host) {
        if (hoveredRef.current) hide()
        return
      }
      if (host === hoveredRef.current) return
      scheduleShow(host)
    }

    const onPointerOut = (e: PointerEvent) => {
      if (!hoveredRef.current) return
      const next = findTooltipHost(e.relatedTarget)
      if (next === hoveredRef.current) return
      if (!next) hide()
    }

    const onFocusIn = (e: FocusEvent) => {
      const host = findTooltipHost(e.target)
      if (!host) return
      if (typeof host.matches === 'function' && !host.matches(':focus-visible')) return
      scheduleShow(host)
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide()
    }

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'attributes' && m.attributeName === 'title' && m.target instanceof HTMLElement) {
          const updated = captureTitle(m.target)
          if (hoveredRef.current === m.target) {
            if (!updated) {
              hide()
            } else {
              const rect = m.target.getBoundingClientRect()
              setTip((cur) => (cur && cur.target === m.target ? { target: m.target as HTMLElement, raw: updated, rect } : cur))
            }
          }
        }
      }
    })

    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['title']
    })

    document.addEventListener('pointerover', onPointerOver, true)
    document.addEventListener('pointerout', onPointerOut, true)
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('focusin', onFocusIn, true)
    document.addEventListener('focusout', hide, true)
    document.addEventListener('scroll', hide, true)
    document.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', hide)

    return () => {
      clearTimer()
      observer.disconnect()
      document.removeEventListener('pointerover', onPointerOver, true)
      document.removeEventListener('pointerout', onPointerOut, true)
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('focusin', onFocusIn, true)
      document.removeEventListener('focusout', hide, true)
      document.removeEventListener('scroll', hide, true)
      document.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', hide)
    }
  }, [])

  useLayoutEffect(() => {
    if (!tip || !boxRef.current) {
      setPos(null)
      return
    }
    const box = boxRef.current.getBoundingClientRect()
    const pad = 10
    const gap = 8
    const centerX = tip.rect.left + tip.rect.width / 2

    let placement: 'top' | 'bottom' = 'top'
    let top = tip.rect.top - box.height - gap
    if (top < pad) {
      placement = 'bottom'
      top = tip.rect.bottom + gap
    }
    if (top + box.height > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - pad - box.height)
    }

    let left = centerX - box.width / 2
    left = Math.max(pad, Math.min(left, window.innerWidth - pad - box.width))
    const arrowX = Math.max(14, Math.min(box.width - 14, centerX - left))

    setPos({ left, top, placement, arrowX })
  }, [tip])

  if (!tip) return null

  const parsed = parseTooltip(tip.raw)

  return createPortal(
    <div
      ref={boxRef}
      role="tooltip"
      className={`prime-tooltip ${pos ? 'is-ready' : ''} is-${pos?.placement || 'top'}`}
      style={
        pos
          ? ({
              left: `${pos.left}px`,
              top: `${pos.top}px`,
              '--arrow-x': `${pos.arrowX}px`
            } as React.CSSProperties)
          : { left: '-9999px', top: '-9999px' }
      }
    >
      <div className="prime-tooltip-head">
        <span className="prime-tooltip-title">{parsed.title}</span>
        {parsed.status && (
          <span className={`prime-tooltip-status is-${parsed.status.tone}`}>
            {parsed.status.label}
          </span>
        )}
        {parsed.shortcut && <kbd className="prime-tooltip-kbd">{parsed.shortcut}</kbd>}
      </div>
      {parsed.description && <p className="prime-tooltip-desc">{parsed.description}</p>}
    </div>,
    document.body
  )
}
