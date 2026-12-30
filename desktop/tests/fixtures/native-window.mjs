import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

export async function checkWindowRestore(page, pid) {
  const handle = execFileSync('powershell', [
    '-NoProfile', '-Command', `(Get-Process -Id ${pid}).MainWindowHandle`
  ], { encoding: 'utf8' }).trim()
  assert.match(handle, /^[1-9]\d*$/)
  const before = await page.evaluate(() => [innerWidth, innerHeight])
  await page.evaluate(() => window.__TAURI__.core.invoke('desktop_window', { action: 'minimize' }))
  await page.waitForFunction(() => window.__TAURI__.window.getCurrentWindow().isMinimized())
  const minimized = await page.evaluate(() => [innerWidth, innerHeight])
  execFileSync('powershell', ['-NoProfile', '-Command', `
    Add-Type -Name Window -Namespace NativeTest -MemberDefinition '[DllImport("user32.dll")]public static extern bool ShowWindowAsync(IntPtr hwnd, int cmd);'
    if (![NativeTest.Window]::ShowWindowAsync([IntPtr]${handle}, 9)) { exit 1 }
  `])
  await page.waitForFunction(async () => !(await window.__TAURI__.window.getCurrentWindow().isMinimized()))
  assert.deepEqual(minimized, before, 'Minimizing must preserve the workspace viewport')
  assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight]), before)
}
