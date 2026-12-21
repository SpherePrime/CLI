import { useEffect, useState } from 'react'

const span = 240
const sockets = [14, 44, 75, 105, 135, 165, 196, 226]

export function Garland() {
  const [width, setWidth] = useState(window.innerWidth)
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])
  return (
    <svg className="winter-lights" width={width} height="24" fill="none">
      <defs>
        <radialGradient id="winter-halo">
          <stop stopColor="currentColor" stopOpacity=".52" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="winter-glass" x2="0.85" y2="1">
          <stop stopColor="white" stopOpacity=".85" />
          <stop offset=".55" stopColor="white" stopOpacity="0" />
          <stop offset="1" stopColor="#421933" stopOpacity=".35" />
        </linearGradient>
        <path id="winter-bulb" d="M-1.6 1C-5 5 -3 8 0 8C3 8 5 5 1.6 1Z" />
      </defs>
      {Array.from({ length: Math.ceil(width / span) }, (_, group) => (
        <g key={group} transform={`translate(${group * span + 45} 0)`}>
          <path d="M0 0Q120 9 240 0" stroke="#324a42" strokeWidth="1.6" />
          <path d="M0 0Q120 9 240 0" stroke="#d5b684" strokeWidth=".6" />
          {sockets.map((x, index) => {
            const progress = x / span
            const number = group * sockets.length + index
            return (
              <g key={x} transform={`translate(${x} ${18 * progress * (1 - progress)}) rotate(${index % 2 ? 19 : -19})`}>
                <rect x="-2" y="-.7" width="4" height="2.6" rx=".8" fill="#b88f54" />
                <g className="winter-lamp" style={{ animationDelay: `${-8 + (number % 24) / 3}s` }}>
                  <circle cy="5" r="12" fill="url(#winter-halo)" />
                  {number % 4 === 1 ? (
                    <path fill="currentColor" d="M0 1L1.5 4L5 4.5L2.4 6.8L3 10L0 8.3L-3 10L-2.4 6.8L-5 4.5L-1.5 4Z" />
                  ) : (
                    <>
                      <use href="#winter-bulb" fill="currentColor" />
                      <use href="#winter-bulb" fill="url(#winter-glass)" />
                    </>
                  )}
                  <circle cy="5" r="1.15" fill="#fffbe8" />
                </g>
              </g>
            )
          })}
        </g>
      ))}
    </svg>
  )
}
