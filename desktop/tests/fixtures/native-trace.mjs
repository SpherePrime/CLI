import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export function nativeTrace(page, output, cycle) {
  const steps = []
  return async function capture(name) {
    const screenshot = `${name}.png`
    const snapshot = `${name}.html`
    const time = new Date().toISOString()
    await Promise.all([
      page.screenshot({ path: join(output, screenshot) }),
      page.content().then(html => writeFile(join(output, snapshot), html))
    ])
    steps.push({ name, time, screenshot, snapshot })
    await writeFile(join(output, `trace-${cycle}.json`), JSON.stringify(steps, null, 2))
  }
}
