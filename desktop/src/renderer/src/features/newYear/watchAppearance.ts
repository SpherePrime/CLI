export function watchWinterMotion(
  page: EventTarget & { readonly hidden: boolean; hasFocus(): boolean },
  view: EventTarget,
  apply: (state: 'paused' | 'active') => void
) {
  const sync = () => apply(page.hidden || !page.hasFocus() ? 'paused' : 'active')
  sync()
  page.addEventListener('visibilitychange', sync)
  view.addEventListener('blur', sync)
  view.addEventListener('focus', sync)
  return () => {
    page.removeEventListener('visibilitychange', sync)
    view.removeEventListener('blur', sync)
    view.removeEventListener('focus', sync)
  }
}

export function watchAppearance(
  page: EventTarget & { readonly hidden: boolean },
  read: () => Promise<{ newYearMode: boolean }>,
  apply: (enabled: boolean) => void
) {
  let stopped = false
  let pending = false
  async function refresh() {
    if (page.hidden || pending) return
    pending = true
    try {
      const settings = await read()
      if (!stopped && typeof settings.newYearMode === 'boolean') apply(settings.newYearMode)
    } catch (error) {
      console.debug('Appearance refresh unavailable', error)
    } finally {
      pending = false
    }
  }
  void refresh()
  const timer = setInterval(refresh, 60_000)
  page.addEventListener('visibilitychange', refresh)
  return () => {
    stopped = true
    clearInterval(timer)
    page.removeEventListener('visibilitychange', refresh)
  }
}
