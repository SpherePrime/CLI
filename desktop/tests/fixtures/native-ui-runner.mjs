import { connectNative, quitNative } from './native-cdp.mjs'
import { nativeTrace } from './native-trace.mjs'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, appendFile, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { startNativeProvider } from './native-provider.mjs'
import { createProject } from './native-ui-project.mjs'

export async function startUiAudit() {
  const root = await mkdtemp(join(tmpdir(), 'prime-ui-script-'))
  const output = resolve('tests/e2e/.workbench-ui-audit')
  await mkdir(output, { recursive: true })
  const project = await createProject(root)
  await writeFile(join(root, 'preferences.json'), JSON.stringify({ version: 1, preferences: { recent: [project], activeProject: join(root, 'Chats'), theme: 'dark', language: 'ru', drafts: {} } }))
  const provider = await startNativeProvider({ models: ['audit-alpha', 'audit-beta'], reply: input => JSON.stringify(input.messages || []).includes('UI_CHAT_B') ? 'UI_CHAT_B response' : 'UI_CHAT_A response' })
  await mkdir(join(root, 'config'), { recursive: true })
  await writeFile(join(root, 'config', 'prime.json'), JSON.stringify({ options: { disable_default_providers: true, disable_provider_auto_update: true, disable_metrics: true, disable_auto_summarize: true }, providers: { audit: { id: 'audit', name: 'UI Audit', type: 'openai-compat', base_url: provider.url, api_key: 'fixture', discover_models: false, models: ['alpha', 'beta'].map(id => ({ id: `audit-${id}`, name: `Audit ${id}`, can_reason: true, reasoning_levels: ['low','medium','high'], supports_attachments: true, context_window: 128000, default_max_tokens: 8192 })) } }, models: { large: { provider: 'audit', model: 'audit-alpha' }, small: { provider: 'audit', model: 'audit-alpha' } } }))
  let child, page, trace
  const evidence = []
  let cycle = 0
  async function launch() {
    child = spawn(resolve('src-tauri/target/debug/prime-native.exe'), [], { env: { ...process.env, PRIME_NATIVE_TEST_DATA: root, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9241' } })
    child.stdout.on('data', data => appendFile(join(output, 'host.log'), data))
    child.stderr.on('data', data => appendFile(join(output, 'host.log'), data))
    page = await connectNative(child, 9241, evidence)
    trace = nativeTrace(page, output, ++cycle)
    await page.waitForFunction(() => document.querySelector('.model-control') && !document.querySelector('.startup-screen'), null, { timeout: 30000 })
    return page
  }
  async function step(name, action) {
    try {
      await action(page)
      await trace(name)
      evidence.push({ step: name, passed: true })
    } catch (error) {
      evidence.push({ step: name, passed: false, error: error.stack })
      try {
        await trace(`${name}-failed`)
        await copyFile(join(output, `${name}-failed.html`), join(output, 'failure.html'))
      } catch (captureError) {
        evidence.push({ captureError: captureError.message })
      }
      throw error
    } finally {
      await writeFile(join(output, 'results.json'), JSON.stringify({ root, evidence, requests: provider.requests.map(request => ({ model: request.model, method: request.method, stream: request.stream, path: request.fixturePath })) }, null, 2))
    }
  }
  async function close() {
    if (page && child?.exitCode === null) {
      await page.locator('.native-window-close').click()
      await quitNative(page, child)
      await copyFile(join(root, 'preferences.json'), join(output, `preferences-after-close-${cycle}.json`))
    }
    await page?.close()
    page = undefined
  }
  async function dispose(completed) {
    try {
      if (completed) {
        await close()
        const passed = evidence.filter(event => event.passed).length
        console.log(`Native UI audit: ${passed} passed — ${join(output, 'results.json')}`)
      }
    } finally {
      if (child?.exitCode === null) child.kill()
      await page?.close()
      provider.server.close()
    }
  }
  const capture = name => trace(name)
  return { root, output, project, provider, launch, close, step, capture, dispose }
}
