import { useEffect, useState } from 'react'

const angles = [-18, 8, -9, 16, -12, 12]

export function Garland() {
  const [width, setWidth] = useState(window.innerWidth)
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  const spans = Math.max(1, Math.round(width / 310))
  const span = width / spans
  return (
    <svg className="winter-lights" width={width} height="38" fill="none">
      <defs>
        <linearGradient id="winter-glass" x2=".8" y2="1">
          <stop stopColor="white" stopOpacity=".7" />
          <stop offset=".55" stopColor="white" stopOpacity="0" />
          <stop offset="1" stopColor="#501c2b" stopOpacity=".32" />
        </linearGradient>
        <path id="winter-bulb" d="M-2 2C-6 7 -3.4 12 0 12C3.4 12 6 7 2 2Z" />
      </defs>
      {Array.from({ length: spans }, (_, group) => (
        <g key={group} transform={`translate(${group * span} 7)`}>
          <path d={`M0 0Q${span / 2} 18 ${span} 0`} stroke="#456153" strokeWidth="1.5" />
          <path d={`M0 0Q${span / 2} 18 ${span} 0`} stroke="#c5ac78" strokeWidth=".6" strokeDasharray="3 4" />
          {angles.map((angle, index) => {
            const progress = (index + .5) / angles.length
            const number = group * angles.length + index
            const y = 36 * progress * (1 - progress)
            return (
              <g key={index} transform={`translate(${span * progress} ${y}) rotate(${angle})`}>
                <rect x="-2.6" y="-.5" width="5.2" height="4" rx="1" fill="#957649" />
                <path d="M-2 1H2" stroke="#e3be80" />
                <g className="winter-lamp" style={{ animationDelay: `${-8 + (number % 18) * 8 / 18}s` }}>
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
