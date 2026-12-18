import { EventEmitter } from 'node:events'
import { writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { input } from './input.mjs'
import { monitor } from './monitor.mjs'

async function target(endpoint) {
  if (endpoint.startsWith('ws:')) return endpoint
  const response = await fetch(new URL('/json/list', endpoint), { signal: AbortSignal.timeout(5000) })
  const pages = await response.json()
  const page = pages.find(item => item.type === 'page' && !item.url.startsWith('devtools:'))
  if (!page) throw Error('No browser page available')
  return page.webSocketDebuggerUrl
}

export async function connect(endpoint) {
  if (typeof WebSocket !== 'function') throw Error('Browser checks require Node.js 22.4+')
  const socket = new WebSocket(await target(endpoint))
  const page = new EventEmitter()
  const pending = new Map()
  let sequence = 0
  const disconnect = () => {
    for (const command of pending.values()) command.reject(Error('Browser disconnected'))
    pending.clear()
  }
  socket.onclose = disconnect
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.close()
      reject(Error('Browser connection timeout'))
    }, 5000)
    socket.onopen = () => {
      clearTimeout(timer)
      socket.onerror = disconnect
      resolve()
    }
    socket.onerror = () => {
      clearTimeout(timer)
      reject(Error('Browser connection failed'))
    }
  })
  socket.onmessage = ({ data }) => {
    const { id, method, params, result, error } = JSON.parse(data)
    if (method) return page.emit(method, params)
    const command = pending.get(id)
    if (!command) return
    if (error) command.reject(Error(`${command.method}: ${error.message}`))
    else command.resolve(result)
  }
  function send(method, params = {}, timeout = 30000) {
    const id = ++sequence
    let timer
    return new Promise((resolve, reject) => {
      if (socket.readyState !== WebSocket.OPEN) return reject(Error('Browser disconnected'))
      pending.set(id, { resolve, reject, method })
      timer = setTimeout(() => reject(Error(`${method} timed out`)), timeout)
      socket.send(JSON.stringify({ id, method, params }))
    }).finally(() => {
      clearTimeout(timer)
      pending.delete(id)
    })
  }
  async function evaluate(fn, arg) {
    const expression = typeof fn === 'string' ? fn : `(${fn})(${JSON.stringify(arg)})`
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true, userGesture: true
    })
    if (exceptionDetails) throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  async function goto(url, { waitUntil = 'load', timeout = 30000 } = {}) {
    const name = waitUntil === 'domcontentloaded' ? 'DOMContentLoaded' : 'load'
    const loaded = new Set()
    const track = event => {
      if (event.name === name) loaded.add(event.loaderId)
    }
    page.on('Page.lifecycleEvent', track)
    const deadline = Date.now() + timeout
    try {
      const { loaderId, errorText } = await send('Page.navigate', { url }, timeout)
      if (errorText) throw Error(errorText)
      while (loaderId && !loaded.has(loaderId)) {
        if (Date.now() >= deadline) throw Error(`Navigation timed out waiting for ${name}`)
        await wait(25)
      }
    } finally {
      page.off('Page.lifecycleEvent', track)
    }
  }
  async function screenshot({ path, clip, fullPage }) {
    if (fullPage) clip = (await send('Page.getLayoutMetrics')).cssContentSize
    const { data } = await send('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: Boolean(clip), clip: clip && { ...clip, scale: 1 }
    })
    await writeFile(path, Buffer.from(data, 'base64'))
  }
  Object.assign(page, input(send), { send, evaluate, goto, screenshot, waitForTimeout: wait, close: () => socket.close() })
  monitor(page)
  try {
    await Promise.all([send('Runtime.enable'), send('Network.enable'), send('Page.enable')])
    await send('Page.setLifecycleEventsEnabled', { enabled: true })
    return page
  } catch (error) {
    socket.close()
    throw error
  }
}
