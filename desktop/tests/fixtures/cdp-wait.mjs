import { setTimeout as delay } from 'node:timers/promises'

export async function until(description, read, accept = Boolean, { timeout = 10000 } = {}) {
  const deadline = Date.now() + timeout
  let last
  do {
    try {
      last = await read()
      if (accept(last)) return last
    } catch (error) {
      if (!/context was destroyed|Cannot find context|Inspected target navigated/i.test(error.message)) throw error
      last = error.message
    }
    await delay(80)
  } while (Date.now() < deadline)
  throw new Error(`${description} timed out (${timeout} ms); last: ${String(JSON.stringify(last)).slice(0, 200)}`)
}
