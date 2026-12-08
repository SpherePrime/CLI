import { useI18n } from '../i18n'

export type LoaderSize = 'sm' | 'md' | 'lg'

export function PrimeLoader({
  size = 'md',
  label
}: {
  size?: LoaderSize
  label?: string
}) {
  return (
    <span
      className={`prime-loader prime-loader-${size}`}
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <span className="prime-loader-ring" />
      <span className="prime-loader-ring-inner" />
      <span className="prime-loader-core" />
    </span>
  )
}

export function PanelLoadingState({
  variant = 'panel',
  label,
  hint
}: {
  variant?: 'page' | 'panel' | 'inline'
  label?: string
  hint?: string
}) {
  const { t } = useI18n()
  const resolvedLabel = label || t('Загрузка…')
  const size: LoaderSize = variant === 'page' ? 'lg' : variant === 'inline' ? 'sm' : 'md'
  return (
    <div
      className={`panel-loading panel-loading-${variant}`}
      role="status"
      aria-live="polite"
    >
      <div className="panel-loading-card">
        <PrimeLoader size={size} />
        <div className="panel-loading-copy">
          <span className="panel-loading-label">{resolvedLabel}</span>
          {hint && <span className="panel-loading-hint">{hint}</span>}
        </div>
      </div>
    </div>
  )
}

export function ChatSkeleton() {
  const { t } = useI18n()
  return (
    <div className="chat-skeleton" role="status" aria-label={t('Загрузка переписки…')}>
      <div className="chat-skeleton-row is-user">
        <div className="chat-skeleton-bubble prime-skeleton-shimmer" />
      </div>
      <div className="chat-skeleton-row">
        <div className="chat-skeleton-head">
          <span className="chat-skeleton-avatar prime-skeleton-shimmer" />
          <span className="chat-skeleton-name prime-skeleton-shimmer" />
        </div>
        <div className="chat-skeleton-lines">
          <span className="chat-skeleton-line w-92 prime-skeleton-shimmer" />
          <span className="chat-skeleton-line w-78 prime-skeleton-shimmer" />
          <span className="chat-skeleton-line w-48 prime-skeleton-shimmer" />
        </div>
      </div>
      <div className="chat-skeleton-row is-user">
        <div className="chat-skeleton-bubble prime-skeleton-shimmer" style={{ width: '44%' }} />
      </div>
      <div className="chat-skeleton-row">
        <div className="chat-skeleton-head">
          <span className="chat-skeleton-avatar prime-skeleton-shimmer" />
          <span className="chat-skeleton-name prime-skeleton-shimmer" />
        </div>
        <div className="chat-skeleton-lines">
          <span className="chat-skeleton-line w-78 prime-skeleton-shimmer" />
          <span className="chat-skeleton-line w-64 prime-skeleton-shimmer" />
        </div>
      </div>
    </div>
  )
}

export function CardsSkeleton({ count = 4 }: { count?: number }) {
  const { t } = useI18n()
  return (
    <div className="cards-skeleton-grid" role="status" aria-label={t('Загрузка…')}>
      {Array.from({ length: count }, (_, idx) => (
        <div key={idx} className="cards-skeleton-card">
          <div className="cards-skeleton-top">
            <span className="cards-skeleton-ico prime-skeleton-shimmer" />
            <div className="cards-skeleton-meta">
              <span className="cards-skeleton-title prime-skeleton-shimmer" />
              <span className="cards-skeleton-sub prime-skeleton-shimmer" />
            </div>
          </div>
          <div className="cards-skeleton-body">
            <span className="cards-skeleton-bar prime-skeleton-shimmer" />
            <span className="cards-skeleton-bar short prime-skeleton-shimmer" />
          </div>
          <div className="cards-skeleton-tags">
            <span className="cards-skeleton-tag prime-skeleton-shimmer" />
            <span className="cards-skeleton-tag prime-skeleton-shimmer" />
          </div>
        </div>
      ))}
    </div>
  )
}
