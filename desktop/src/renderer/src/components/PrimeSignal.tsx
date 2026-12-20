import { PrimeLogo } from './PrimeLogo'

const contours = Array.from({ length: 19 }, (_, index) => {
  const offset = index - 9
  return `M0 ${62 + offset * 3} C86 ${76 + offset * 2} 94 ${8 - offset} 182 ${51 + offset * 2} S274 ${93 - offset * 2} 360 60 S480 ${-5 + offset * 4} 554 ${48 + offset * 2} S648 ${103 - offset * 4} 720 ${51 - offset * 3}`
})

export function PrimeSignal() {
  return (
    <div className="prime-signal" aria-hidden="true">
      <svg viewBox="0 -12 720 144" preserveAspectRatio="none" className="signal-waves">
        {contours.map((path) => (
          <path key={path} d={path} />
        ))}
      </svg>
      <PrimeLogo />
    </div>
  )
}
