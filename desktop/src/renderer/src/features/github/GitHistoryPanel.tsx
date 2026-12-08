import { useCallback, useEffect, useRef, useState } from 'react'
import { GitCommitHorizontal, RefreshCw, RotateCcw, Undo2 } from 'lucide-react'
import type { GitCommitDetail, GitHistory, GitRestoreResult } from '../../../../shared/gitHistory'
import { Modal } from '../../components/Modal'
import { PanelLoadingState } from '../../components/LoadingState'
import { GitDiffView } from './GitDiffView'
import { useI18n } from '../../i18n'
import '../../styles/git-history.css'

export function GitHistoryPanel({ workspaceId }: { workspaceId: string }) {
  const { t, locale } = useI18n()
  const [history, setHistory] = useState<GitHistory>()
  const [selected, setSelected] = useState<GitCommitDetail>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState<'revert' | 'restore'>()
  const mountedRef = useRef(true)
  const seqRef = useRef(0)
  const refresh = useCallback(async () => {
    const seq = ++seqRef.current
    setBusy(true)
    setError('')
    try {
      const next: GitHistory = await window.prime.github(workspaceId, { action: 'history' })
      if (!mountedRef.current || seq !== seqRef.current) return
      setHistory(next)
      setSelected(undefined)
      if (next.commits[0]) {
        const detail = await window.prime.github(workspaceId, {
          action: 'showCommit',
          sha: next.commits[0].sha
        })
        if (!mountedRef.current || seq !== seqRef.current) return
        setSelected(detail)
      }
    } catch (failure) {
      if (!mountedRef.current || seq !== seqRef.current) return
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      if (mountedRef.current && seq === seqRef.current) setBusy(false)
    }
  }, [workspaceId])
  useEffect(() => {
    mountedRef.current = true
    setHistory(undefined)
    setSelected(undefined)
    setError('')
    setNotice('')
    setConfirm(undefined)
    void refresh()
    return () => {
      mountedRef.current = false
      seqRef.current++
    }
  }, [refresh])
  const open = async (sha: string) => {
    const seq = ++seqRef.current
    setBusy(true)
    setError('')
    setSelected(undefined)
    try {
      const detail = await window.prime.github(workspaceId, { action: 'showCommit', sha })
      if (!mountedRef.current || seq !== seqRef.current) return
      setSelected(detail)
    } catch (failure) {
      if (!mountedRef.current || seq !== seqRef.current) return
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      if (mountedRef.current && seq === seqRef.current) setBusy(false)
    }
  }
  const restore = async () => {
    if (!selected || !confirm) return
    const seq = ++seqRef.current
    const reverting = confirm === 'revert'
    setBusy(true)
    setError('')
    try {
      const result: GitRestoreResult = await window.prime.github(workspaceId, {
        action: reverting ? 'revertCommit' : 'restoreCommit',
        sha: selected.commit.sha,
        expectedHead: selected.currentHead
      })
      if (!mountedRef.current || seq !== seqRef.current) return
      setConfirm(undefined)
      setNotice(
        t(
          reverting
            ? result.changed
              ? 'Изменения коммита отменены новым локальным коммитом. Для публикации выполните push.'
              : 'Изменения этого коммита уже отсутствуют.'
            : result.changed
              ? 'Состояние восстановлено новым локальным коммитом. Для публикации выполните push.'
              : 'Проект уже соответствует этому состоянию.'
        )
      )
      if (result.backupStash)
        setNotice(
          (value) =>
            `${value} ${t('Локальные изменения сохранены в stash {value0}. Вернуть их: git stash apply --index {value0}', { value0: result.backupStash! })}`
        )
      await refresh()
    } catch (failure) {
      if (!mountedRef.current || seq !== seqRef.current) return
      setConfirm(undefined)
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      if (mountedRef.current && seq === seqRef.current) setBusy(false)
    }
  }
  return (
    <div className="automation-panel github-panel git-history-panel">
      <header className="automation-header">
        <div>
          <GitCommitHorizontal size={17} />
          <h2>{t('История коммитов')}</h2>
          {history && <span className="automation-count">{history.branch}</span>}
        </div>
        <button aria-label={t('Обновить')} onClick={() => void refresh()} disabled={busy}>
          <RefreshCw size={14} className={busy ? 'spin' : ''} />
        </button>
      </header>
      {error && (
        <p className="git-history-message" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="git-history-message" role="status">
          {notice}
        </p>
      )}
      {history && !history.clean && (
        <p className="git-history-message">
          {t('Локальные изменения будут сохранены в резервную копию stash перед восстановлением.')}
        </p>
      )}
      <div className="git-history-layout">
        <aside className="git-history-list" aria-label={t('История коммитов')}>
          {!history?.commits.length &&
            (busy ? (
              <PanelLoadingState variant="panel" label={t('Загрузка…')} />
            ) : (
              <p className="launch-placeholder">{t('Коммитов нет')}</p>
            ))}
          {history?.commits.map((commit) => (
            <button
              key={commit.sha}
              className={`git-history-item ${selected?.commit.sha === commit.sha ? 'selected' : ''}`}
              aria-pressed={selected?.commit.sha === commit.sha}
              onClick={() => void open(commit.sha)}
              disabled={busy}
            >
              <span className="git-history-item-top">
                <code>{commit.sha.slice(0, 8)}</code>
                {commit.sha === history.currentHead && (
                  <span className="git-history-head">HEAD</span>
                )}
                <time dateTime={commit.date}>
                  {new Date(commit.date).toLocaleDateString(locale)}
                </time>
              </span>
              <span className="git-history-title">{commit.title}</span>
              <span className="git-history-author">{commit.author}</span>
              {commit.refs && <span className="git-history-refs">{commit.refs}</span>}
            </button>
          ))}
        </aside>
        <section className="git-history-detail">
          {!selected && (
            <p className="launch-placeholder">{t('Выберите коммит для просмотра изменений')}</p>
          )}
          {selected && (
            <article className="git-history-card">
              <h3>{selected.commit.title}</h3>
              <p className="git-history-sha">{selected.commit.sha}</p>
              <p className="git-history-meta">
                {selected.commit.author} · {new Date(selected.commit.date).toLocaleString(locale)}
              </p>
              <div className="automation-actions git-history-actions">
                <button
                  className="git-history-revert"
                  onClick={() => setConfirm('revert')}
                  disabled={busy}
                  title={t('Отменяет только изменения выбранного коммита, сохраняя последующие.')}
                >
                  <Undo2 size={14} />
                  {t('Отменить этот коммит')}
                </button>
                <button
                  className="automation-primary"
                  onClick={() => setConfirm('restore')}
                  disabled={
                    busy ||
                    (Boolean(history?.clean) && selected.commit.sha === selected.currentHead)
                  }
                  title={
                    selected.commit.sha === selected.currentHead && history?.clean
                      ? t('Проект уже соответствует этому состоянию.')
                      : undefined
                  }
                >
                  <RotateCcw size={14} />
                  {t('Восстановить весь проект')}
                </button>
              </div>
              <p className="git-history-meta">
                {t(
                  'Отмена коммита сохраняет последующие изменения. Восстановление проекта возвращает все файлы к выбранному состоянию.'
                )}
              </p>
              <GitDiffView diff={selected.diff} />
              {selected.truncated && (
                <p className="git-history-meta">
                  {t('Показана часть изменений: diff слишком большой.')}
                </p>
              )}
            </article>
          )}
        </section>
      </div>
      {confirm && selected && (
        <Modal
          title={t(confirm === 'revert' ? 'Отменить этот коммит' : 'Восстановить весь проект')}
          close={() => {
            if (!busy) setConfirm(undefined)
          }}
        >
          {confirm === 'revert' && selected.commit.parents.length > 1 && (
            <p>
              {t('Для коммита слияния будут отменены изменения относительно первого родителя.')}
            </p>
          )}
          <p>
            {t(
              confirm === 'revert'
                ? 'Будут отменены только изменения коммита {value0}. Последующие изменения сохранятся. Локальные правки будут сохранены в stash. Будет создан новый локальный коммит без автоматической отправки на GitHub.'
                : 'Все файлы проекта вернутся к состоянию коммита {value0}. Более поздние изменения файлов будут отменены. Локальные правки и новые файлы сохранятся в stash. Операция создаст новый коммит без удаления истории и автоматической отправки на GitHub.',
              { value0: selected.commit.sha.slice(0, 12) }
            )}
          </p>
          <div className="automation-actions">
            <button onClick={() => setConfirm(undefined)} disabled={busy}>
              {t('Отмена')}
            </button>
            <button className="automation-primary" onClick={() => void restore()} disabled={busy}>
              {t(
                busy
                  ? 'Восстановление…'
                  : confirm === 'revert'
                    ? 'Подтвердить отмену коммита'
                    : 'Подтвердить восстановление'
              )}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
