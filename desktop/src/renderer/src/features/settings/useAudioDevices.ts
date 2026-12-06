import { useCallback, useEffect, useState } from 'react'

export type AudioDevice = {
  id: string
  label: string
}

const defaultPrefix = /^(default|communications)\s*-\s*/i

const plainLabel = (device: MediaDeviceInfo) => device.label.replace(defaultPrefix, '').trim()

export function isPermissionDeniedError(error: unknown): boolean {
  if (!error) return false
  const name = typeof error === 'object' && 'name' in error ? String((error as { name?: unknown }).name || '') : ''
  const message =
    typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message || '')
      : String(error)
  return (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    /permission denied|not allowed/i.test(message)
  )
}

export function extractNamedAudioDevices(
  devices: MediaDeviceInfo[],
  kind: 'audioinput' | 'audiooutput'
): AudioDevice[] {
  const seen = new Set<string>()
  const result: AudioDevice[] = []
  for (const device of devices) {
    if (device.kind !== kind) continue
    const id = (device.deviceId || '').trim()
    if (!id || id === 'default' || id === 'communications' || seen.has(id)) continue
    seen.add(id)
    result.push({
      id,
      label: device.label.trim() || `#${result.length + 1}`
    })
  }
  return result
}

export function useAudioDevices() {
  const [inputs, setInputs] = useState<AudioDevice[]>([])
  const [outputs, setOutputs] = useState<AudioDevice[]>([])
  const [defaultInput, setDefaultInput] = useState('')
  const [defaultOutput, setDefaultOutput] = useState('')
  const [permissionDenied, setPermissionDenied] = useState(false)
  const [attempt, setAttempt] = useState(0)

  const retry = useCallback(() => {
    setAttempt((current) => current + 1)
  }, [])

  useEffect(() => {
    const mediaDevices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
    if (!mediaDevices) return
    let cancelled = false
    const enumerate = async () => {
      let denied = false
      if (typeof mediaDevices.getUserMedia === 'function') {
        try {
          const stream = await mediaDevices.getUserMedia({ audio: true })
          stream.getTracks().forEach((track) => track.stop())
        } catch (error) {
          denied = isPermissionDeniedError(error)
        }
      }
      const devices =
        typeof mediaDevices.enumerateDevices === 'function'
          ? await mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[])
          : []
      if (cancelled) return
      setPermissionDenied(denied)
      setInputs(extractNamedAudioDevices(devices, 'audioinput'))
      setOutputs(extractNamedAudioDevices(devices, 'audiooutput'))
      setDefaultInput(
        plainLabel(
          devices.find((device) => device.kind === 'audioinput' && device.deviceId === 'default') ??
            ({ label: '' } as MediaDeviceInfo)
        )
      )
      setDefaultOutput(
        plainLabel(
          devices.find(
            (device) => device.kind === 'audiooutput' && device.deviceId === 'default'
          ) ?? ({ label: '' } as MediaDeviceInfo)
        )
      )
    }
    void enumerate()
    const handler = () => void enumerate()
    mediaDevices.addEventListener?.('devicechange', handler)
    return () => {
      cancelled = true
      mediaDevices.removeEventListener?.('devicechange', handler)
    }
  }, [attempt])

  return { inputs, outputs, defaultInput, defaultOutput, permissionDenied, retry }
}
