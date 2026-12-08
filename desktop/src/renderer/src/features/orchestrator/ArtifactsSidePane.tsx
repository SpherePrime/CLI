import { useMemo, useState } from 'react'
import {
  Check,
  CheckCircle2,
  FileCode2,
  FileText,
  ListChecks,
  MessageSquarePlus,
  Send,
  Sparkles
} from 'lucide-react'
import type { MissionArtifact, MissionDetail } from '../../../../shared/customAgents'

export type ArtifactSubTab = 'plan' | 'tasks' | 'diff' | 'walkthrough'

export function ArtifactsSidePane({
  detail,
  activeTab,
  busy,
  onTabChange,
  onAddComment,
  onRequestChanges,
  onApproveMission
}: {
  detail: MissionDetail
  activeTab: ArtifactSubTab
  busy: boolean
  onTabChange: (tab: ArtifactSubTab) => void
  onAddComment: (artifactId: string, sectionId: string, body: string) => Promise<void>
  onRequestChanges: () => Promise<void>
  onApproveMission: () => Promise<void>
}) {
  const [openComposerFor, setOpenComposerFor] = useState('')
  const [commentDraft, setCommentDraft] = useState('')
  const [savingComment, setSavingComment] = useState(false)

  const { mission, artifacts, comments } = detail

  const artifactByKind = useMemo(() => {
    const map: Record<string, MissionArtifact> = {}
    for (const a of artifacts) {
      map[a.kind] = a
    }
    return map
  }, [artifacts])

  const openCommentsCount = comments.filter((c) => c.status === 'open').length
  const planArtifact = artifactByKind.plan
  const tasksArtifact = artifactByKind.tasks
  const diffArtifact = artifactByKind.diff
  const walkthroughArtifact = artifactByKind.walkthrough || artifactByKind.verification

  async function handleSaveComment(artifactId: string, sectionId: string) {
    const body = commentDraft.trim()
    if (!body || savingComment) return
    setSavingComment(true)
    try {
      await onAddComment(artifactId, sectionId, body)
      setCommentDraft('')
      setOpenComposerFor('')
    } finally {
      setSavingComment(false)
    }
  }

  return (
    <div className="orch-side-body">
      <div className="orch-subtabs">
        <button
          type="button"
          className={activeTab === 'plan' ? 'active' : ''}
          onClick={() => onTabChange('plan')}
        >
          <FileText size={12} />
          <span>План</span>
        </button>
        <button
          type="button"
          className={activeTab === 'tasks' ? 'active' : ''}
          onClick={() => onTabChange('tasks')}
        >
          <ListChecks size={12} />
          <span>Задачи</span>
        </button>
        <button
          type="button"
          className={activeTab === 'diff' ? 'active' : ''}
          onClick={() => onTabChange('diff')}
        >
          <FileCode2 size={12} />
          <span>Дифф</span>
        </button>
        <button
          type="button"
          className={activeTab === 'walkthrough' ? 'active' : ''}
          onClick={() => onTabChange('walkthrough')}
        >
          <Sparkles size={12} />
          <span>Итог</span>
        </button>
      </div>

      <div className="orch-pane-scroll">
        {activeTab === 'plan' && (
          <>
            {!planArtifact ? (
              <div className="orch-side-empty">
                Планировщик формирует Implementation Plan...
              </div>
            ) : (
              <>
                <div className="orch-artifact-hint">
                  Нажмите <strong>+ Комментарий</strong> у любого пункта плана — как в Google Docs,
                  оркестратор учтёт все правки при перепланировании.
                </div>

                {(planArtifact.sections?.length
                  ? planArtifact.sections
                  : [
                      {
                        id: 'sec-main',
                        title: planArtifact.title,
                        body: planArtifact.content,
                        owner: '@coordinator'
                      }
                    ]
                ).map((sec) => {
                  const secComments = comments.filter(
                    (c) => c.artifact_id === planArtifact.id && c.section_id === sec.id
                  )
                  const isComposing = openComposerFor === sec.id
                  return (
                    <div key={sec.id} className="orch-artifact-section">
                      <div className="orch-artifact-sec-head">
                        <div className="orch-artifact-sec-title">
                          <strong>{sec.title}</strong>
                          {sec.owner && <span className="orch-owner-tag">{sec.owner}</span>}
                        </div>
                        <button
                          type="button"
                          className="orch-comment-trigger"
                          onClick={() =>
                            setOpenComposerFor((prev) => (prev === sec.id ? '' : sec.id))
                          }
                        >
                          <MessageSquarePlus size={12} />
                          <span>Комментарий</span>
                        </button>
                      </div>

                      <p className="orch-artifact-sec-body">{sec.body}</p>

                      {secComments.map((cmt) => (
                        <div
                          key={cmt.id}
                          className={`orch-inline-comment ${cmt.status === 'addressed' ? 'is-addressed' : ''}`}
                        >
                          <div className="orch-inline-comment-meta">
                            <span>{cmt.author === 'user' ? 'Ваш комментарий' : cmt.author}</span>
                            <span>
                              {cmt.status === 'addressed' ? 'учтён планировщиком' : 'ожидает отправки'}
                            </span>
                          </div>
                          <div>{cmt.body}</div>
                        </div>
                      ))}

                      {isComposing && (
                        <div className="orch-inline-form">
                          <input
                            type="text"
                            autoFocus
                            value={commentDraft}
                            placeholder="Напишите правку к этому пункту..."
                            onChange={(e) => setCommentDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                void handleSaveComment(planArtifact.id, sec.id)
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="orch-primary-icon-btn"
                            disabled={!commentDraft.trim() || savingComment}
                            onClick={() => void handleSaveComment(planArtifact.id, sec.id)}
                          >
                            <Send size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </>
            )}
          </>
        )}

        {activeTab === 'tasks' && (
          <>
            {!tasksArtifact ? (
              <div className="orch-side-empty">Список задач появится после формирования плана.</div>
            ) : (
              <div className="orch-tasks-list">
                {(tasksArtifact.sections || []).map((task) => {
                  const done = mission.status === 'completed' || task.status === 'done'
                  return (
                    <div key={task.id} className="orch-task-row">
                      <span className={`orch-task-check ${done ? 'done' : ''}`}>
                        {done && <Check size={11} />}
                      </span>
                      <div className="orch-task-body">
                        <strong>{task.title}</strong>
                        <span>{task.body}</span>
                      </div>
                      {task.owner && <span className="orch-owner-tag">{task.owner}</span>}
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}

        {activeTab === 'diff' && (
          <div className="orch-diff-pane">
            {diffArtifact ? (
              <pre className="orch-diff-pre">{diffArtifact.content}</pre>
            ) : (
              <div className="orch-side-empty">
                Дифф изменений появится после фазы исполнения. Полный дифф по файлам всегда
                доступен в панели изменений воркспейса.
              </div>
            )}
          </div>
        )}

        {activeTab === 'walkthrough' && (
          <div className="orch-walkthrough-pane">
            {walkthroughArtifact ? (
              <>
                <div className="orch-walk-banner">
                  <CheckCircle2 size={16} />
                  <div>
                    <strong>{walkthroughArtifact.title}</strong>
                    <span>Статус миссии: {mission.status}</span>
                  </div>
                </div>
                <pre className="orch-walk-content">{walkthroughArtifact.content}</pre>
              </>
            ) : (
              <div className="orch-side-empty">
                Итоговый Walkthrough и отчёт верификации будут сгенерированы после завершения
                выполнения.
              </div>
            )}
          </div>
        )}
      </div>

      <div className="orch-artifact-footer">
        <button
          type="button"
          className="orch-soft-btn"
          disabled={busy || (openCommentsCount === 0 && mission.status !== 'awaiting_review')}
          onClick={() => void onRequestChanges()}
        >
          Отправить правки {openCommentsCount > 0 ? `(${openCommentsCount})` : ''}
        </button>
        <button
          type="button"
          className="orch-approve-btn"
          disabled={busy || mission.status === 'completed'}
          onClick={() => void onApproveMission()}
        >
          <Check size={14} />
          <span>
            {mission.status === 'awaiting_review' ? 'Одобрить и запустить' : 'Одобрено'}
          </span>
        </button>
      </div>
    </div>
  )
}
