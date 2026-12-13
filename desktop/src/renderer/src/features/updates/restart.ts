export type Readiness = { busy: boolean; dirty: boolean; terminals: number }
export type RestartState = {
  phase: 'checking' | 'saving' | 'waiting' | 'countdown' | 'installing'
  seconds?: number
  terminals?: number
  error?: string
}

export function scheduleRestart(
  inspect: () => Promise<Readiness>,
  install: (force: boolean) => Promise<void>,
  show: (state: RestartState) => void
) {
  let stopped = false
  let running = false
  let requested = false
  let deadline = 0
  let timer: ReturnType<typeof setTimeout>
  async function poll() {
    if (running || stopped) return
    running = true
    clearTimeout(timer)
    let delay = 1000
    try {
      const { dirty, busy, terminals } = await inspect()
      if (stopped) return
      const force = requested && busy
      requested = false
      if (dirty || (busy && !force)) {
        deadline = 0
        show({ phase: dirty ? 'saving' : 'waiting', terminals })
      } else {
        deadline ||= Date.now() + 5000
        const seconds = Math.ceil((deadline - Date.now()) / 1000)
        if (seconds > 0 && !force) {
          show({ phase: 'countdown', seconds, terminals })
        } else {
          show({ phase: 'installing' })
          await install(force)
          stopped = true
        }
      }
    } catch (error) {
      deadline = 0
      requested = false
      delay = 3000
      if (!stopped)
        show({ phase: 'checking', error: error instanceof Error ? error.message : String(error) })
    } finally {
      running = false
      if (!stopped) timer = setTimeout(poll, delay)
    }
  }
  void poll()
  return {
    force() {
      requested = true
      void poll()
    },
    stop() {
      stopped = true
      clearTimeout(timer)
    }
  }
}
