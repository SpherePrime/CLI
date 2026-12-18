import { queryDesktop } from './cdp-dom.mjs'
import { until } from './cdp-wait.mjs'

function locator(page, steps = []) {
  const add = (kind, options = {}) => {
    const step = { kind, ...options }
    if (step.name instanceof RegExp) step.name = { source: step.name.source, flags: step.name.flags }
    return locator(page, [...steps, step])
  }
  const description = JSON.stringify(steps)
  const read = (action, attribute) => page.evaluate(queryDesktop, { steps, action, attribute })
  const wait = (action, attribute) => until(`${action} ${description}`, () => read(action, attribute))
  async function click() {
    let previous
    const { x, y } = await until(`click ${description}`, () => read('click'), point => {
      const stable = point && point.x === previous?.x && point.y === previous?.y
      previous = point
      return stable
    })
    await page.mouse.click(x, y)
  }
  async function toggle(checked) {
    if (await read('checked') !== checked) await click()
    await until(`checked=${checked} ${description}`, () => read('checked'), value => value === checked)
  }
  return {
    description, read, click,
    locator: selector => add('css', { selector }),
    getByRole: (role, options) => add('role', { role, ...options }),
    getByLabel: (name, options) => add('label', { name, ...options }),
    getByText: (name, options) => add('text', { name, ...options }),
    filter: ({ hasText }) => add('filter', { name: hasText }),
    first: () => add('index', { index: 0 }),
    last: () => add('index', { index: -1 }),
    count: () => read('count'),
    isVisible: async () => Boolean(await read('visible')),
    waitFor: () => wait('visible'),
    boundingBox: () => wait('box'),
    getAttribute: async name => (await wait('attribute', name)).value,
    focus: () => wait('focus'),
    async fill(text) {
      await wait('select')
      if (text) await page.send('Input.insertText', { text })
      else await press(page, 'Backspace')
    },
    check: () => toggle(true),
    uncheck: () => toggle(false),
    async press(key) {
      await wait('focus')
      await press(page, key)
    },
    async pressSequentially(value) {
      await wait('focus')
      for (const text of value) {
        const code = text === ' ' ? 'Space' : 'Key' + text.toUpperCase()
        const key = { code, key: text, windowsVirtualKeyCode: text.toUpperCase().charCodeAt(0) }
        await page.send('Input.dispatchKeyEvent', { ...key, type: 'keyDown', text })
        await page.send('Input.dispatchKeyEvent', { ...key, type: 'keyUp' })
        await page.waitForTimeout(35)
      }
    }
  }
}

async function press(page, key) {
  if (key === 'Control+A') {
    for (const type of ['rawKeyDown', 'keyUp']) {
      await page.send('Input.dispatchKeyEvent', { type, key: 'a', code: 'KeyA', modifiers: 2, windowsVirtualKeyCode: 65 })
    }
  } else {
    await page.keyboard.down(key)
    await page.keyboard.up(key)
  }
}

export function desktopPage(page) {
  return {
    ...locator(page),
    keyboard: { press: key => press(page, key) },
    evaluate: (fn, arg) => page.evaluate(fn, arg),
    screenshot: options => page.screenshot(options),
    close: () => page.close(),
    content: () => page.evaluate(() => document.documentElement.outerHTML),
    waitForFunction: (fn, arg, options) => until(String(fn), () => page.evaluate(fn, arg), Boolean, options),
    async reload() {
      const previous = await page.evaluate(() => performance.timeOrigin)
      await page.send('Page.reload')
      await until('reload', () => page.evaluate(start => performance.timeOrigin !== start && document.readyState === 'complete', previous), Boolean, { timeout: 30000 })
    }
  }
}
