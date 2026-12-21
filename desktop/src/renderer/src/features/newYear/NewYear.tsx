import { useEffect, useState } from 'react'
import { Snowfall } from './Snowfall'
import { Garland } from './Garland'
import { watchAppearance } from './watchAppearance'
import './newYear.css'
import './winterPanels.css'

export function NewYear() {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => watchAppearance(document, window.prime.appearance, setEnabled), [])
  useEffect(() => {
    if (!enabled) return
    const root = document.documentElement
    const sync = () => {
      root.dataset.newYear = document.hidden ? 'paused' : 'active'
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => {
      document.removeEventListener('visibilitychange', sync)
      delete root.dataset.newYear
    }
  }, [enabled])
  if (!enabled) return null
  return (
    <div className="winter-frame" aria-hidden="true">
      <Garland />
      <Snowfall />
    </div>
  )
}
