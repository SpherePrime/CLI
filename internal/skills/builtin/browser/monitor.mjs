import { setTimeout as wait } from 'node:timers/promises'

export function monitor(page) {
  const requests = new Map()
  let activity = Date.now()
  page.on('Network.requestWillBeSent', ({ requestId, request }) => {
    requests.set(requestId, request.url)
    activity = Date.now()
  })
  page.on('Network.responseReceived', ({ type, response }) => {
    page.emit('response', { url: response.url, status: response.status, type })
  })
  page.on('Network.loadingFailed', ({ requestId, type, errorText }) => {
    page.emit('requestfailed', { url: requests.get(requestId), type, errorText })
  })
  for (const event of ['Network.loadingFinished', 'Network.loadingFailed']) {
    page.on(event, ({ requestId }) => {
      requests.delete(requestId)
      activity = Date.now()
    })
  }
  page.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
    const stack = exceptionDetails.exception?.description ?? exceptionDetails.text
    page.emit('pageerror', { message: stack.split('\n')[0], stack })
  })
  page.on('Runtime.consoleAPICalled', ({ type, args }) => {
    const text = args.map(arg => arg.value ?? arg.description ?? arg.type).join(' ')
    page.emit('console', { type, text })
  })
  page.settle = async timeout => {
    const deadline = Date.now() + timeout
    while (Date.now() < deadline && (requests.size || Date.now() - activity < 500)) await wait(50)
  }
}
