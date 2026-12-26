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
  await page.getByRole('button', { name: 'SSH-серверы' }).click()
  await page.locator('.remote-header button').click()
  const editor = page.locator('.remote-editor')
  await expect(editor.locator('input')).toHaveCount(4)
  await editor.getByLabel('Название').fill('Staging')
  await editor.getByLabel('Хост').fill('staging.example.com')
  await editor.getByLabel('Пользователь').fill('deploy')
  await editor.getByRole('button', { name: 'Сохранить' }).click()
  await expect(editor).toHaveCount(0)
  const saved = await page.evaluate(async () => {
    const { profiles } = await window.prime.remote({ action: 'list' })
    return profiles.find(profile => profile.name === 'Staging')
  })
  assert.equal(saved.root, '/')
  assert.deepEqual(errors, [])
  console.log('PASS desktop preview: draft, settings, theme, Escape, SSH profile')
} finally {
  await Promise.all([browser?.close(), server.close()])
}
