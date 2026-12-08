import type { MissionMemberStatus } from '../../../../shared/customAgents'

export type SwarmAvatarTheme = {
  body: string
  stripe: string
  wing: string
  glow: string
  badgeBg: string
}

export function avatarThemeFor(slug: string, role?: string): SwarmAvatarTheme {
  const key = `${slug} ${role || ''}`.toLowerCase()
  if (key.includes('coord') || key.includes('orchestrator') || key.includes('lead')) {
    return {
      body: '#f5b762',
      stripe: '#23160c',
      wing: '#ffe6bd',
      glow: 'rgba(245, 183, 98, 0.42)',
      badgeBg: 'rgba(245, 183, 98, 0.16)'
    }
  }
  if (key.includes('verif') || key.includes('audit') || key.includes('review')) {
    return {
      body: '#6cb2ff',
      stripe: '#10203a',
      wing: '#d8ecff',
      glow: 'rgba(108, 178, 255, 0.42)',
      badgeBg: 'rgba(108, 178, 255, 0.16)'
    }
  }
  if (key.includes('ui') || key.includes('front') || key.includes('design') || key.includes('build')) {
    return {
      body: '#c084fc',
      stripe: '#241238',
      wing: '#f0dcff',
      glow: 'rgba(192, 132, 252, 0.4)',
      badgeBg: 'rgba(192, 132, 252, 0.16)'
    }
  }
  if (key.includes('test') || key.includes('qa') || key.includes('check')) {
    return {
      body: '#76d49b',
      stripe: '#0e281a',
      wing: '#d8f9e4',
      glow: 'rgba(118, 212, 155, 0.4)',
      badgeBg: 'rgba(118, 212, 155, 0.16)'
    }
  }
  if (key.includes('critic') || key.includes('image') || key.includes('asset') || key.includes('error')) {
    return {
      body: '#f48678',
      stripe: '#2e1210',
      wing: '#ffdcd6',
      glow: 'rgba(244, 134, 120, 0.4)',
      badgeBg: 'rgba(244, 134, 120, 0.16)'
    }
  }
  return {
    body: '#ffad85',
    stripe: '#28150c',
    wing: '#ffe4d4',
    glow: 'rgba(255, 173, 133, 0.4)',
    badgeBg: 'rgba(255, 173, 133, 0.16)'
  }
}

export function SwarmBotAvatarSvg({
  slug,
  role,
  cx,
  cy,
  scale = 1,
  status,
  crown = false
}: {
  slug: string
  role?: string
  cx: number
  cy: number
  scale?: number
  status?: MissionMemberStatus | string
  crown?: boolean
}) {
  const theme = avatarThemeFor(slug, role)
  const isCrown = crown || slug === 'coordinator' || role === 'coordinator'
  const statusColor =
    status === 'active' || status === 'verifying'
      ? '#4ade80'
      : status === 'done'
        ? '#86efac'
        : status === 'error'
          ? '#f87171'
          : 'none'
  const statusStroke = status === 'parked' ? '#7b7b84' : '#0f1014'

  return (
    <g transform={`translate(${cx}, ${cy}) scale(${scale})`}>
      <ellipse cx={-6} cy={-9} rx={5.5} ry={3.4} fill={theme.wing} opacity={0.85} transform="rotate(-24 -6 -9)" />
      <ellipse cx={6} cy={-9} rx={5.5} ry={3.4} fill={theme.wing} opacity={0.85} transform="rotate(24 6 -9)" />
      {isCrown && (
        <path
          d="M -6 -11 L -4.5 -16 L -1.5 -13 L 0 -17 L 1.5 -13 L 4.5 -16 L 6 -11 Z"
          fill="#fbbf24"
          stroke="#451a03"
          strokeWidth={0.8}
        />
      )}
      <rect x={-11} y={-7} width={22} height={15} rx={7} fill={theme.body} stroke={theme.stripe} strokeWidth={1.3} />
      <rect x={-5} y={-6.4} width={3.2} height={13.8} fill={theme.stripe} opacity={0.85} />
      <rect x={1.8} y={-6.4} width={3.2} height={13.8} fill={theme.stripe} opacity={0.85} />
      <circle cx={-6.6} cy={-0.6} r={1.8} fill="#ffffff" />
      <circle cx={-6.2} cy={-0.6} r={0.95} fill="#0e0e11" />
      <circle cx={7.2} cy={-0.6} r={1.8} fill="#ffffff" />
      <circle cx={6.8} cy={-0.6} r={0.95} fill="#0e0e11" />
      {status && (
        <circle
          cx={11}
          cy={-8}
          r={3.2}
          fill={statusColor}
          stroke={statusStroke}
          strokeWidth={1.4}
        />
      )}
    </g>
  )
}

export function SwarmBotBadge({
  slug,
  role,
  status,
  size = 20
}: {
  slug: string
  role?: string
  status?: MissionMemberStatus | string
  size?: number
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-16 -18 32 32"
      aria-hidden="true"
      style={{ display: 'inline-block', flexShrink: 0, overflow: 'visible' }}
    >
      <SwarmBotAvatarSvg slug={slug} role={role} cx={0} cy={1} scale={0.92} status={status} />
    </svg>
  )
}
