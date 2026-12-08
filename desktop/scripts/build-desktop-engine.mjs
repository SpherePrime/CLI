import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  existsSync,
  createReadStream,
  writeFileSync,
  readFileSync,
  readdirSync,
  statSync
} from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

function newestGoSourceMtimeMs(repositoryDir) {
  let newest = 0
  for (const name of ['go.mod', 'go.sum']) {
    const file = resolve(repositoryDir, name)
    if (existsSync(file)) {
      const mtime = statSync(file).mtimeMs
      if (mtime > newest) newest = mtime
    }
  }
  const stack = [resolve(repositoryDir, 'cmd', 'desktop-engine'), resolve(repositoryDir, 'internal')]
  while (stack.length > 0) {
    const current = stack.pop()
    if (!current || !existsSync(current)) continue
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const fullPath = join(current, entry.name)
      if (entry.isDirectory()) {
        stack.push(fullPath)
      } else if (entry.isFile() && !entry.name.endsWith('_test.go')) {
        const mtime = statSync(fullPath).mtimeMs
        if (mtime > newest) newest = mtime
      }
    }
  }
  return newest
}

function isEngineFresh(libraryPath, manifestPath, version, targetOS, targetArch, repositoryDir) {
  if (!existsSync(libraryPath) || !existsSync(manifestPath)) return false
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    if (
      manifest.version !== version ||
      manifest.os !== targetOS ||
      manifest.arch !== targetArch
    ) {
      return false
    }
  } catch {
    return false
  }
  return statSync(libraryPath).mtimeMs >= newestGoSourceMtimeMs(repositoryDir)
}

const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repositoryDir = resolve(desktopDir, '..')
const targetOS =
  process.env.GOOS ||
  (process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'darwin' : 'linux')
const targetArch = process.env.GOARCH || { x64: 'amd64', arm64: 'arm64' }[process.arch]
if (!['amd64', 'arm64'].includes(targetArch)) throw new Error('Unsupported native engine architecture')
const extension = targetOS === 'windows' ? '.dll' : targetOS === 'darwin' ? '.dylib' : '.so'
const libraryName = `${targetOS === 'windows' ? '' : 'lib'}prime_desktop_engine${extension}`
const outputDir = resolve(desktopDir, 'src-tauri', 'engine')
const environment = { ...process.env, GOOS: targetOS, CGO_ENABLED: '1' }
if (process.env.PRIME_NATIVE_CC) environment.CC = process.env.PRIME_NATIVE_CC
mkdirSync(outputDir, { recursive: true })
const libraryPath = resolve(outputDir, libraryName)
const manifestPath = resolve(outputDir, 'manifest.json')
const version = JSON.parse(readFileSync(resolve(desktopDir, 'package.json'), 'utf8')).version
const rebuildMode = process.env.PRIME_REBUILD_ENGINE
const shouldBuild =
  !existsSync(libraryPath) ||
  (rebuildMode === 'auto'
    ? !isEngineFresh(libraryPath, manifestPath, version, targetOS, targetArch, repositoryDir)
    : rebuildMode !== '0')

if (shouldBuild) {
  const result = spawnSync(
    'go',
    [
      'build',
      '-buildmode=c-shared',
      '-trimpath',
      '-buildvcs=false',
      `-ldflags=-s -w -X github.com/SpherePrime/CLI/internal/version.Version=${version}`,
      '-o',
      libraryPath,
      './cmd/desktop-engine'
    ],
    { cwd: repositoryDir, env: environment, stdio: 'inherit' }
  )
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status || 1)
} else if (existsSync(manifestPath)) {
  try {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    if (manifest.version === version && manifest.os === targetOS && manifest.arch === targetArch) {
      console.log(libraryPath)
      process.exit(0)
    }
  } catch {}
}

if (!existsSync(libraryPath)) throw new Error('Native engine library was not produced')
const hash = createHash('sha256')
for await (const chunk of createReadStream(libraryPath)) hash.update(chunk)
writeFileSync(
  manifestPath,
  JSON.stringify(
    {
      abi: 1,
      version,
      os: targetOS,
      arch: targetArch,
      library: libraryName,
      sha256: hash.digest('hex')
    },
    null,
    2
  ) + '\n'
)
console.log(libraryPath)
