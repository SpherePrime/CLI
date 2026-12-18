import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch } from './builtin/browser/launch.mjs'

test('isolated browser runs trusted input, captures crops and reports exceptions', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'prime-check-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const browser = await launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ width: 800, height: 600, colorScheme: 'dark' })
  await page.goto('data:text/html,' + encodeURIComponent(`<button onclick="window.clicked=event.isTrusted">Test</button><input><script>window.onkeydown=e=>window.last=e.code</script>`))
  assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight, matchMedia('(prefers-color-scheme: dark)').matches]), [800, 600, true])
  await page.mouse.click(20, 15)
  await page.keyboard.press('Tab')
  await page.keyboard.press('KeyW')
  assert.deepEqual(await page.evaluate(() => [window.clicked, document.activeElement.tagName, window.last, document.activeElement.value]), [true, 'INPUT', 'KeyW', 'w'])
  await assert.rejects(page.evaluate(() => { throw Error('probe') }), /probe/)
  const path = join(dir, 'crop.png')
  await page.screenshot({ path, clip: { x: 0, y: 0, width: 80, height: 40 } })
  const png = await readFile(path)
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [80, 40])
})
