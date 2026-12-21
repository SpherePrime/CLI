const branches = [
  'M0 0V-11M-3 -8L0 -5L3 -8',
  'M0 0V-11M-2.5 -10L0 -7L2.5 -10M-2.5 -6L0 -3L2.5 -6',
  'M0 0V-11M-2 -9L0 -7L2 -9M0 -5L4.33 -2.5'
]

export function Snowfall() {
  return Array.from({ length: 32 }, (_, index) => {
    const size = 8 + (index * 7) % 10
    return (
      <svg
        key={index}
        className="winter-flake"
        width={size}
        height={size}
        viewBox="-12 -12 24 24"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth={size < 12 ? 2 : 1.5}
        strokeOpacity={size / 18}
        style={{
          left: `${(index * 37 + 3) % 100}%`,
          animationDelay: `${-index * 3.17}s`,
          animationDuration: `${16 + (index % 9)}s`
        }}
      >
        {Array.from({ length: 6 }, (_, arm) => (
          <path key={arm} transform={`rotate(${arm * 60})`} d={branches[index % 3]} />
        ))}
      </svg>
    )
  })
}
