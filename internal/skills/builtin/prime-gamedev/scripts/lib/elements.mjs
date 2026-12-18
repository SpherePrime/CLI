export function element(page, selector, buttonText = '') {
  const boundingBox = () => page.evaluate(({ selector, buttonText }) => {
    const node = document.querySelector(selector) ?? (buttonText && Array.from(document.querySelectorAll('button')).find(button => new RegExp(buttonText, 'i').test(button.innerText)))
    if (!node || getComputedStyle(node).visibility !== 'visible') return null
    const { x, y, width, height } = node.getBoundingClientRect()
    return width && height ? { x, y, width, height } : null
  }, { selector, buttonText })
  async function waitVisible(timeout) {
    const deadline = Date.now() + timeout
    do {
      const box = await boundingBox()
      if (box) return box
      await page.waitForTimeout(50)
    } while (Date.now() < deadline)
    throw Error(`Element not visible: ${selector}`)
  }
  return { boundingBox, waitVisible }
}
