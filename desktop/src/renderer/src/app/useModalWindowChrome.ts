import { useEffect } from 'react'

function isOverlayNode(node: Node): boolean {
  if (!(node instanceof Element)) return false
  if (node.tagName === 'DIALOG' || node.classList.contains('prime-billing-overlay')) return true
  return Boolean(node.querySelector('dialog, .prime-billing-overlay'))
}

export function useModalWindowChrome() {
  useEffect(() => {
    let dimmed = false
    let frame = 0
    const sync = () => {
      frame = 0
      const next = Boolean(
        document.querySelector(
          'dialog.modal[open], dialog.prime-guide[open], dialog.image-lightbox[open], dialog.video-lightbox[open], .prime-billing-overlay'
        )
      )
      if (next === dimmed) return
      dimmed = next
      void window.prime.windowDimmed?.(next).catch(() => {})
    }
    const observer = new MutationObserver((mutations) => {
      let relevant = false
      for (const mutation of mutations) {
        if (mutation.type === 'attributes') {
          if (mutation.target instanceof Element && mutation.target.tagName === 'DIALOG') {
            relevant = true
            break
          }
          continue
        }
        for (const node of mutation.addedNodes) {
          if (isOverlayNode(node)) {
            relevant = true
            break
          }
        }
        if (relevant) break
        for (const node of mutation.removedNodes) {
          if (isOverlayNode(node)) {
            relevant = true
            break
          }
        }
        if (relevant) break
      }
      if (!relevant) return
      frame ||= requestAnimationFrame(sync)
    })
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['open']
    })
    sync()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      if (dimmed) void window.prime.windowDimmed?.(false).catch(() => {})
    }
  }, [])
}
