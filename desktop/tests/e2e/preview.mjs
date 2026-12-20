import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { launch } from '../../../internal/skills/builtin/browser/launch.mjs'
import { desktopPage } from '../fixtures/cdp-page.mjs'
import { expect } from '../fixtures/cdp-expect.mjs'

const server = await createServer({ configFile: 'vite.preview.config.ts', server: { port: 0, strictPort: false }, logLevel: 'error' })
let browser
try {
  await server.listen()
  browser = await launch({ headless: true })
  const target = await browser.newPage({ width: 1440, height: 900 })
  const errors = []
  target.on('Runtime.exceptionThrown', ({ exceptionDetails }) => errors.push(exceptionDetails.exception?.description || exceptionDetails.text))
  target.on('Runtime.consoleAPICalled', ({ type, args }) => {
    if (type === 'error') errors.push(args.map(arg => arg.value ?? arg.description).join(' '))
  })
  target.on('Network.responseReceived', ({ response }) => {
    if (response.status >= 400 && new URL(response.url).pathname !== '/favicon.ico') errors.push(`${response.status} ${response.url}`)
  })
  const page = desktopPage(target)
  await target.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.prime && !document.querySelector('.startup-screen'), null, { timeout: 30000 })
  const composer = page.getByRole('textbox', { name: 'Сообщение Prime', exact: true })
  await composer.fill('Draft with several words that wrap when the conversation panel narrows.')
  const resize = await page.evaluate(async () => {
    const field = document.querySelector('.composer textarea[aria-label]')
    const errors = []
    const onError = event => errors.push(event.message)
    window.addEventListener('error', onError)
    const layout = async () => {
      for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame)
    }
    await layout()
    const initial = field.clientHeight
    field.style.width = '240px'
    await layout()
    const narrow = field.clientHeight
    field.style.removeProperty('width')
    await layout()
    window.removeEventListener('error', onError)
    return { initial, narrow, restored: field.clientHeight, errors }
  })
  assert.deepEqual(resize.errors, [])
  assert.ok(resize.narrow > resize.initial)
  assert.equal(resize.restored, resize.initial)
  await composer.fill('CDP preview')
  await expect(composer).toHaveValue('CDP preview')
  const settings = page.getByRole('button', { name: 'Настройки', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Настройки', exact: true })
  await settings.click()
  await dialog.getByRole('button', { name: 'Интерфейс', exact: true }).click()
  const light = dialog.getByRole('button', { name: 'Светлая', exact: true })
  await light.click()
  await expect(light).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(composer).toHaveValue('CDP preview')
  assert.deepEqual(errors, [])
  console.log('PASS desktop preview: composer resize, draft, settings, theme, Escape')
} finally {
  await Promise.all([browser?.close(), server.close()])
}
