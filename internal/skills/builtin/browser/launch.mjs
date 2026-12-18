import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { connect } from './connection.mjs'

function executable() {
  const candidates = [process.env.PRIME_BROWSER_PATH]
  if (process.platform === 'win32') {
    for (const root of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]) {
      if (root) candidates.push(join(root, 'Google/Chrome/Application/chrome.exe'), join(root, 'Microsoft/Edge/Application/msedge.exe'))
    }
  } else {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge')
    for (const dir of process.env.PATH.split(delimiter)) {
      for (const name of ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge']) candidates.push(join(dir, name))
    }
  }
  const path = candidates.find(file => file && existsSync(file))
  if (!path) throw Error('Install Chrome, Edge or Chromium, or set PRIME_BROWSER_PATH')
  return path
}

async function configure(page, options) {
  const { width, height, deviceScaleFactor = 1, isMobile = false, hasTouch = false, colorScheme, reducedMotion } = options
  await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: isMobile })
  if (hasTouch) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true })
  const features = []
  if (colorScheme) features.push({ name: 'prefers-color-scheme', value: colorScheme })
  if (reducedMotion) features.push({ name: 'prefers-reduced-motion', value: reducedMotion })
  if (features.length) await page.send('Emulation.setEmulatedMedia', { features })
}

export async function launch({ headless = true, game = false } = {}) {
  const binary = executable()
  const sessions = new Set()
  async function newPage(options) {
    const profile = await mkdtemp(join(tmpdir(), 'prime-browser-'))
    const child = spawn(binary, [
      `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
      '--disable-background-networking', '--disable-extensions', '--disable-sync',
      ...(headless ? ['--headless=new'] : []),
      ...(game ? ['--enable-webgl', '--autoplay-policy=no-user-gesture-required'] : []), 'about:blank'
    ], { stdio: 'ignore', windowsHide: headless })
    let failure, page, stopped = false
    child.on('error', error => { failure = error })
    const exited = new Promise(resolve => child.once('close', () => {
      stopped = true
      resolve()
    }))
    async function dispose() {
      if (!sessions.delete(dispose)) return
      if (!stopped) {
        if (page) {
          await page.send('Browser.close', {}, 1500).catch(() => child.kill())
          page.close()
        } else child.kill()
        const timer = setTimeout(() => child.kill(), 2000)
        await exited
        clearTimeout(timer)
      }
      await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
    }
    sessions.add(dispose)
    try {
      const portFile = join(profile, 'DevToolsActivePort')
      const deadline = Date.now() + 15000
      while (!existsSync(portFile) && !stopped && Date.now() < deadline) await wait(50)
      if (failure) throw failure
      if (!existsSync(portFile)) throw Error('Browser did not start its debugging endpoint')
      const [port] = (await readFile(portFile, 'utf8')).split(/\r?\n/)
      page = await connect(`http://127.0.0.1:${port}`)
      await configure(page, options)
      page.dispose = dispose
      return page
    } catch (error) {
      await dispose()
      throw error
    }
  }
  return { newPage, close: () => Promise.all(Array.from(sessions, dispose => dispose())) }
}
