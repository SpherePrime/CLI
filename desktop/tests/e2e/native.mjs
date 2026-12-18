import { access } from 'node:fs/promises'
import { createServer } from 'vite'

if (process.platform !== 'win32') throw new Error('Native tests require Windows and WebView2')
await access('src-tauri/target/debug/prime-native.exe')
const server = await createServer({
  configFile: 'vite.native.config.ts',
  logLevel: 'error',
  plugins: [{
    name: 'native-test-account',
    enforce: 'pre',
    transform(source, id) {
      if (!id.endsWith('/host/installNativeHost.ts')) return
      return source.replace('window.prime = bridge.api', `
        window.prime = {
          ...bridge.api,
          async account(action) {
            if (action === 'limits' || action === 'refreshLimits') return { available: false }
            return { signedIn: true, email: 'fixture@localhost', offline: true }
          }
        }`)
    }
  }]
})
try {
  await server.listen()
  const suites = { smoke: '../fixtures/native-smoke.mjs', audit: '../fixtures/native-ui-audit.mjs' }
  const selected = process.argv.slice(2)
  for (const name of selected.length ? selected : Object.keys(suites)) {
    if (!Object.hasOwn(suites, name)) throw new Error(`Unknown native suite: ${name}`)
    await import(suites[name])
  }
} finally {
  await server.close()
}
