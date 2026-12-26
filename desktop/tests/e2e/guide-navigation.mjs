import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { launch } from '../../../internal/skills/builtin/browser/launch.mjs'
import { desktopPage } from '../fixtures/cdp-page.mjs'

const server = process.env.GUIDE_PREVIEW_URL
  ? null
  : await createServer({
      configFile: 'vite.preview.config.ts',
      server: { port: 0, strictPort: false },
      logLevel: 'error'
    })
let browser
try {
  await server?.listen()
  browser = await launch({ headless: true })
  const target = await browser.newPage({ width: 1100, height: 680 })
  const errors = []
  target.on('Runtime.exceptionThrown', ({ exceptionDetails }) => errors.push(exceptionDetails.text))
  target.on('Runtime.consoleAPICalled', ({ type, args }) => {
    if (type === 'error') errors.push(args.map((arg) => arg.value ?? arg.description).join(' '))
  })
  target.on('Network.responseReceived', ({ response }) => {
    if (response.status >= 400 && new URL(response.url).pathname !== '/favicon.ico')
      errors.push(response.url)
  })
  const page = desktopPage(target)
  const key = 'prime:onboarding:preview%40sphereprime.ru.course.progress'
  const progress = () => page.evaluate((key) => Number(localStorage.getItem(key)), key)
  const guide = page.locator('.prime-guide[open]')
  const chapters = guide.locator('.guide-list')
  const button = (name) => guide.getByRole('button', { name, exact: true })
  const open = async () => {
    await page.getByRole('button', { name: 'Обучение Prime', exact: true }).click()
    await chapters.waitFor()
  }
  await target.goto(process.env.GUIDE_PREVIEW_URL ?? server.resolvedUrls.local[0])
  await page.waitForFunction(
    () => window.prime && !document.querySelector('.startup-screen'),
    null,
    { timeout: 30000 }
  )
  await page.evaluate((key) => localStorage.setItem(key, '12'), key)
  await open()
  await chapters.locator('button:nth-of-type(3)').click()
  await button('Развернуть').click()
  await button('Пауза').click()
  assert.equal(await progress(), 12)
  await button('Предыдущая глава').click()
  const title = await page.evaluate(
    () => document.querySelector('.guide-heading strong').textContent
  )
  await button('Главы').click()
  await chapters.waitFor()
  assert.equal(
    await page.evaluate(
      () =>
        document.querySelector('.guide-list button:nth-of-type(2) span:nth-child(2)').textContent
    ),
    title
  )
  await chapters.locator('button:nth-of-type(2)').click()
  await button('Развернуть').click()
  await page.keyboard.press('Escape')
  await chapters.waitFor()
  assert.equal(await progress(), 12)
  await guide.locator('.guide-start .guide-cta').click()
  await button('Пауза').click()
  const resumed = await progress()
  assert.ok(resumed >= 12 && resumed < 15)
  await page.keyboard.press('Escape')
  await chapters.locator('button:nth-of-type(3)').click()
  await guide.locator('input[type="range"]').press('End')
  await guide.locator('.guide-finish').waitFor()
  assert.equal(await progress(), resumed)
  await button('К списку глав').click()
  await chapters.locator('button:nth-of-type(2)').click()
  await guide.locator('.guide-close').click()
  assert.equal(await progress(), resumed)
  await open()
  await button('С начала').click()
  await button('Пауза').click()
  assert.ok((await progress()) < 3)
  await page.keyboard.press('Escape')
  await chapters.waitFor()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('.prime-guide'))
  assert.deepEqual(errors, [])
  console.log(
    'PASS guide navigation: chapter isolation, expanded controls, previous, Escape, resume, close and restart'
  )
} finally {
  await Promise.all([browser?.close(), server?.close()])
}
