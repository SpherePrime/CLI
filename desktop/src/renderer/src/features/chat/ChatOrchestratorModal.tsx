import { useEffect, useMemo, useState } from 'react'
import type { Workspace } from '../../app/useWorkspace'
import type { MissionDetail } from '../../../../shared/customAgents'
import { SwarmFullscreenModal } from '../orchestrator/SwarmFullscreenModal'
import { buildChatMissionDetail } from './chatOrchestratorBridge'
import { projectName } from '../projects/projectName'
import '../orchestrator/orchestratorCenter.css'

export function ChatOrchestratorModal({
  workspace: w,
  onClose
}: {
  workspace: Workspace
  onClose: () => void
}) {
  const [projectMission, setProjectMission] = useState<MissionDetail | null>(null)
  const [source, setSource] = useState<'chat' | 'mission'>('chat')

  useEffect(() => {
    let active = true
    const wsPath = w.project?.path
    if (!wsPath) return
    void window.prime
      .customAgents({ action: 'listMissions', workspacePath: wsPath })
      .then(async (res: { missions?: { id: string }[] }) => {
        const first = res?.missions?.[0]
        if (!first || !active) return
        const detail = (await window.prime.customAgents({
          action: 'getMission',
          missionId: first.id
        })) as MissionDetail
        if (active && detail?.mission) {
          setProjectMission(detail)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [w.project?.path])

  const chatDetail = useMemo(
    () =>
      buildChatMissionDetail({
        sessionId: w.session?.id || 'current',
        sessionTitle:
          w.session?.title ||
          `${w.project ? projectName(w.project) : 'Проект'} · Оркестратор`,
        workspacePath: w.project?.path || '',
        messages: w.messages || [],
        config: w.config,
        busy: w.busy,
        orchestratorActive: Boolean(w.orchestratorEnabled)
      }),
    [w.session?.id, w.session?.title, w.project, w.messages, w.config, w.busy, w.orchestratorEnabled]
  )

  const hasRealChatSubagents =
    (chatDetail.mission.members || []).length > 3 || chatDetail.blackboard.length > 0
  const activeDetail =
    source === 'mission' && projectMission
      ? projectMission
      : !hasRealChatSubagents && projectMission
        ? projectMission
        : chatDetail

  const sourceSwitcher = projectMission ? (
    <div className="orch-chat-source-inline">
      <button
        type="button"
        className={activeDetail === chatDetail ? 'active' : ''}
        onClick={() => setSource('chat')}
      >
        Чат
      </button>
      <button
        type="button"
        className={activeDetail === projectMission ? 'active' : ''}
        onClick={() => setSource('mission')}
      >
        Миссия ({projectMission.mission.mode})
      </button>
    </div>
  ) : null

  return (
    <SwarmFullscreenModal
      detail={activeDetail}
      initialTab="graph"
      busy={w.busy}
      headerExtra={sourceSwitcher}
      onClose={onClose}
        onSendMessage={async (body, targetSlug) => {
          if (activeDetail === projectMission && projectMission) {
            await window.prime.customAgents({
              action: 'sendMissionMessage',
              missionId: projectMission.mission.id,
              input: { body, target_member: targetSlug }
            })
            const refreshed = (await window.prime.customAgents({
              action: 'getMission',
              missionId: projectMission.mission.id
            })) as MissionDetail
            if (refreshed?.mission) setProjectMission(refreshed)
            return
          }
          const prompt = targetSlug ? `@${targetSlug} ${body}` : body
          await w.send(prompt, [])
        }}
        onAddComment={async (artifactId, sectionId, body) => {
          if (activeDetail !== projectMission || !projectMission) return
          await window.prime.customAgents({
            action: 'addMissionComment',
            missionId: projectMission.mission.id,
            input: { artifact_id: artifactId, section_id: sectionId, body }
          })
          const refreshed = (await window.prime.customAgents({
            action: 'getMission',
            missionId: projectMission.mission.id
          })) as MissionDetail
          if (refreshed?.mission) setProjectMission(refreshed)
        }}
        onRequestChanges={async (feedback) => {
          if (activeDetail !== projectMission || !projectMission) return
          await window.prime.customAgents({
            action: 'requestMissionChanges',
            missionId: projectMission.mission.id,
            feedback
          })
        }}
        onApprove={async () => {
          if (activeDetail !== projectMission || !projectMission) return
          await window.prime.customAgents({
            action: 'approveMission',
            missionId: projectMission.mission.id
          })
        }}
      />
  )
}
