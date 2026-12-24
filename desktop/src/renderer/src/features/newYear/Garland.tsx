import { useEffect, useState } from 'react'

const colors = ['#ff5149', '#ff9a49', '#ffeb87', '#52eda0', '#54efff', '#6899ff', '#ce94ff', '#ff80ac']
const sag = 14
const angles = [-18, 8, -9, 16, -12, 12]

export function Garland() {
  const [width, setWidth] = useState(window.innerWidth)
  useEffect(() => {
    let frame = 0
    const resize = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        setWidth(window.innerWidth)
      })
    }
    window.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('resize', resize)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [])
  const available = width - 46
  const spans = Math.max(1, Math.round(available / 265))
  const span = available / spans
  return (
    <svg className="winter-lights" width={width} height="38" fill="none">
      <defs>
        <linearGradient id="winter-glass" x2=".8" y2="1">
          <stop stopColor="white" stopOpacity=".7" />
          <stop offset=".55" stopColor="white" stopOpacity="0" />
          <stop offset="1" stopColor="#501c2b" stopOpacity=".32" />
        </linearGradient>
        <radialGradient id="winter-halo">
          <stop stopColor="currentColor" stopOpacity=".42" />
          <stop offset=".55" stopColor="currentColor" stopOpacity=".16" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
        <path id="winter-bulb" d="M-2 2C-6 7 -3.4 12 0 12C3.4 12 6 7 2 2Z" />
      </defs>
      {Array.from({ length: spans }, (_, group) => (
        <g key={group} transform={`translate(${46 + group * span} 0)`}>
          <path d={`M0 0Q${span / 2} ${2 * sag} ${span} 0`} stroke="#456153" strokeWidth="1.5" />
          <path d={`M0 0Q${span / 2} ${2 * sag} ${span} 0`} stroke="#c5ac78" strokeWidth=".6" strokeDasharray="3 4" />
          {angles.map((angle, index) => {
            const progress = (index + .5) / angles.length
            const number = group * angles.length + index
            const y = 4 * sag * progress * (1 - progress)
            return (
              <g key={index} transform={`translate(${span * progress} ${y}) rotate(${angle}) scale(.83)`}>
                <rect x="-2.6" y="-.5" width="5.2" height="4" rx="1" fill="#957649" />
                <path d="M-2 1H2" stroke="#e3be80" />
                <g className="winter-lamp" color={colors[number % colors.length]}>
                  <circle cy="7" r="11" fill="url(#winter-halo)" />
                  <use href="#winter-bulb" fill="currentColor" />
                  <use href="#winter-bulb" fill="url(#winter-glass)" />
                  <path d="M-1.6 6Q-2.1 8 -1 9" stroke="#fffde6" strokeWidth="1.4" strokeLinecap="round" />
                </g>
              </g>
            )
          })}
        </g>
      ))}
    </svg>
  )
}
