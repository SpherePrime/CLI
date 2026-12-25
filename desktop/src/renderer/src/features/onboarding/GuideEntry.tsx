import { useEffect, useState } from 'react'
import type { UpdateStatus } from '../../../../shared/updates'
import { useI18n } from '../../i18n'
import { Guide } from './Guide'
import { canOfferGuide, hasSeenGuide, markGuideSeen } from './guideEntryState'

export function useGuideUpdate() {
  const [update, setUpdate] = useState<UpdateStatus['state']>('idle')
  useEffect(
    () =>
      window.prime.onEvent((event) => {
        if ('type' in event && event.type === 'update') {
          setUpdate((event.payload as UpdateStatus).state)
        }
      }),
    []
  )
  return update
}

export function GuideEntry({
  storageKey,
  ready,
  needsInput,
  offline,
  update,
  open,
  onOpen,
  onClose
}: {
  storageKey: string
  ready: boolean
  needsInput: boolean
  offline: boolean
  update: UpdateStatus['state']
  open: boolean
  onOpen: () => void
  onClose: () => void
}) {
  const { language } = useI18n()
  const eligible = canOfferGuide({
    ready,
    needsInput,
    offline,
    update,
    native: import.meta.env.VITE_NATIVE_HOST === 'true',
    previewFlag: new URLSearchParams(location.search).get('onboarding')
  })
  useEffect(() => {
    if (open) {
      markGuideSeen(storageKey)
      return
    }
    if (!eligible || hasSeenGuide(storageKey)) return
    const offer = () => {
      if (document.querySelector('dialog[open], .update-notice, .update-screen')) return
      observer.disconnect()
      if (!hasSeenGuide(storageKey)) onOpen()
    }
    const observer = new MutationObserver(offer)
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['open'] })
    offer()
    return () => observer.disconnect()
  }, [eligible, open, storageKey, onOpen])
  return open ? (
    <Guide storageKey={storageKey} english={language === 'en'} onClose={onClose} />
  ) : null
}
