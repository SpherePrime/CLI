import { join } from 'node:path'
import { resolveFfmpegBinaries, runFfmpeg } from './ffmpeg.mjs'

export function recordFrames(page, directory, interval, videoDir) {
  const { ffmpegPath } = resolveFfmpegBinaries()
  const started = Date.now()
  let count = 0
  let failure
  let stopped = false
  let timer
  let pending
  async function capture() {
    const name = `capture_${String(count + 1).padStart(5, '0')}.png`
    try {
      await page.screenshot({ path: join(directory, name) })
      count++
    } catch (error) {
      failure = error
      return
    }
    if (!stopped) timer = setTimeout(() => { pending = capture() }, ffmpegPath ? Math.min(interval, 60) : interval)
  }
  pending = capture()
  return async () => {
    stopped = true
    clearTimeout(timer)
    await pending
    if (failure) throw failure
    if (!ffmpegPath) return null
    const video = join(videoDir, 'game.webm')
    const fps = count * 1000 / Math.max(1, Date.now() - started)
    const result = runFfmpeg(ffmpegPath, [
      '-loglevel', 'error', '-y', '-framerate', String(fps), '-start_number', '1',
      '-i', join(directory, 'capture_%05d.png'), '-frames:v', String(count),
      '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '6', video
    ])
    if (result.status !== 0) throw Error(result.error?.message ?? result.stderr)
    return video
  }
}
