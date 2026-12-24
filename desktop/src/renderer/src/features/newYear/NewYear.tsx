import { memo, useEffect, useState } from 'react'
import { Snowfall } from './Snowfall'
import { Garland } from './Garland'
import { watchAppearance, watchWinterMotion } from './watchAppearance'
import './newYear.css'
import './winterPanels.css'

export const NewYear = memo(function NewYear() {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => watchAppearance(document, window.prime.appearance, setEnabled), [])
  useEffect(() => {
    if (!enabled) return
    const root = document.documentElement
    const stop = watchWinterMotion(document, window, (state) => {
      root.dataset.newYear = state
    })
    return () => {
      stop()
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
})
