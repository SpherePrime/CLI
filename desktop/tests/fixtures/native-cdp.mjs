import { connect } from '../../../internal/skills/builtin/browser/connection.mjs'
import { desktopPage } from './cdp-page.mjs'
import { until } from './cdp-wait.mjs'

export async function connectNative(child, port, evidence = []) {
  const endpoint = `http://127.0.0.1:${port}`
  let failure
  child.on('error', error => { failure = error })
  await until(`WebView2 ${endpoint}`, async () => {
    if (failure) throw failure
    if (child.exitCode !== null) throw new Error(`Native app exited: ${child.exitCode}`)
    try {
      const response = await fetch(`${endpoint}/json/list`, { signal: AbortSignal.timeout(1500), headers: { connection: 'close' } })
      return response.ok && (await response.json()).some(item => item.type === 'page' && !item.url.startsWith('devtools:'))
    } catch (error) {
      if (!['ECONNREFUSED', 'ECONNRESET', 'UND_ERR_SOCKET'].includes(error.cause?.code) && error.name !== 'TimeoutError') throw error
      return false
    }
  }, Boolean, { timeout: 50000 })
  const target = await connect(endpoint)
  const page = desktopPage(target)
  target.on('Runtime.exceptionThrown', ({ exceptionDetails }) => evidence.push({ error: exceptionDetails.exception?.description ?? exceptionDetails.text }))
  target.on('Runtime.consoleAPICalled', ({ type, args }) => {
    if (type === 'error') evidence.push({ console: args.map(arg => arg.value ?? arg.description).join(' ') })
  })
  try {
    await page.waitForFunction(() => location.origin === 'http://127.0.0.1:5173', null, { timeout: 30000 })
    return page
  } catch (error) {
    await page.close()
    throw error
  }
}

export async function quitNative(page, child) {
  await page.waitForFunction(async () => !(await window.__TAURI__.window.getCurrentWindow().isVisible()))
  await page.evaluate(() => window.__TAURI__.core.invoke('desktop_window', { action: 'quit' }))
  const code = await until('Native shutdown', () => child.exitCode, value => value !== null)
  if (code !== 0) throw new Error(`Native app exited with code ${code}`)
}
