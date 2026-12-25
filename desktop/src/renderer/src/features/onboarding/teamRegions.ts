import home from './frames/teamHome.webp'
import inspector from './frames/teamInspector.webp'
import workers from './frames/teamWorkers.webp'
import worker from './frames/teamWorker.webp'
import followup from './frames/teamFollowup.webp'
import settings from './frames/teamSettings.webp'
import limit from './frames/teamLimit.webp'
import start from './frames/teamStart.webp'
import hub from './frames/teamHub.webp'
import canvas from './frames/teamCanvas.webp'
import runs from './frames/teamRuns.webp'
import roster from './frames/teamRoster.webp'
import preset from './frames/teamPreset.webp'
import name from './frames/teamName.webp'
import role from './frames/teamRole.webp'
import choice from './frames/teamChoice.webp'
import agentForm from './frames/teamAgentForm.webp'
import description from './frames/teamDescription.webp'
import instruction from './frames/teamInstruction.webp'
import dock from './frames/teamDock.webp'
import autoDock from './frames/teamAutoDock.webp'
import rules from './frames/teamRules.webp'
import form from './frames/teamForm.webp'
import title from './frames/teamTitle.webp'
import task from './frames/teamTask.webp'
import triggers from './frames/teamTriggers.webp'
import daily from './frames/teamDaily.webp'
import clock from './frames/teamClock.webp'
import saved from './frames/teamSaved.webp'
import rulePaused from './frames/teamRulePaused.webp'
import orchestrator from './frames/teamOrchestrator.webp'
import limited from './frames/teamLimited.webp'
import memory from './frames/teamMemory.webp'
import savedAgent from './frames/teamSavedAgent.webp'
import report from './frames/teamReport.webp'

export const teamRegions: Record<string, [number, number, number, number]> = {
  composer: [358, 669, 958, 57],
  workspace: [1080, 8, 32, 32],
  chatAgents: [1389, 243, 38, 38],
  worker: [1043, 151, 318, 124],
  workerPrompt: [1052, 700, 316, 45],
  workerStop: [1341, 79, 23, 23],
  settings: [13, 753, 38, 38],
  agentSettings: [91, 321, 211, 40],
  parallel: [1087, 450, 40, 24],
  limit: [391, 553, 736, 40],
  agents: [13, 243, 38, 38],
  agentWorkflow: [1213, 263, 102, 31],
  agentCanvas: [528, 64, 123, 30],
  agentRuns: [655, 64, 145, 30],
  agentMemory: [1125, 64, 89, 31],
  agentList: [360, 64, 164, 30],
  newAgent: [267, 154, 92, 31],
  agentManual: [324, 151, 394, 30],
  agentPreset: [724, 199, 396, 74],
  agentName: [320, 387, 396, 37],
  agentRole: [724, 386, 396, 38],
  teamWorkerChoice: [734, 256, 376, 36],
  agentTrigger: [320, 455, 396, 38],
  agentModel: [724, 455, 396, 38],
  agentChain: [320, 524, 800, 38],
  agentDescription: [320, 500, 800, 36],
  agentPrompt: [320, 567, 800, 84],
  agentProject: [324, 666, 13, 13],
  agentCreate: [972, 694, 148, 34],
  tools: [13, 615, 38, 38],
  automations: [541, 531, 135, 30],
  teamExpand: [1314, 534, 23, 23],
  newAutomation: [1190, 110, 171, 30],
  autoName: [365, 298, 972, 33],
  autoPrompt: [365, 361, 972, 95],
  autoTrigger: [365, 488, 481, 32],
  teamDaily: [375, 319, 461, 36],
  autoTime: [856, 487, 481, 37],
  autoEnabled: [369, 580, 13, 13],
  autoSave: [365, 651, 85, 30],
  autoRun: [368, 526, 82, 30],
  autoPause: [456, 526, 110, 30],
  autoReport: [351, 662, 93, 30]
}

export const teamResponses: Record<string, string> = {
  composer: 'hover',
  workspace: 'chatAgents',
  chatAgents: 'worker',
  worker: 'workerPrompt',
  workerPrompt: 'workerStop',
  workerStop: 'hover',
  settings: 'agentSettings',
  agentSettings: 'teamOrchestrator',
  parallel: 'hover',
  limit: 'teamLimited',
  agents: 'agentWorkflow',
  agentWorkflow: 'hover',
  agentCanvas: 'agentRuns',
  agentRuns: 'agentMemory',
  agentMemory: 'teamMemory',
  agentList: 'newAgent',
  newAgent: 'agentManual',
  agentManual: 'hover',
  agentPreset: 'hover',
  agentName: 'agentRole',
  agentRole: 'teamWorkerChoice',
  teamWorkerChoice: 'agentTrigger',
  agentTrigger: 'hover',
  agentModel: 'hover',
  agentChain: 'hover',
  agentDescription: 'agentPrompt',
  agentPrompt: 'agentProject',
  agentProject: 'hover',
  agentCreate: 'teamSavedAgent',
  tools: 'automations',
  automations: 'teamExpand',
  teamExpand: 'newAutomation',
  newAutomation: 'autoName',
  autoName: 'autoPrompt',
  autoPrompt: 'autoTrigger',
  autoTrigger: 'teamDaily',
  teamDaily: 'autoTime',
  autoTime: 'autoEnabled',
  autoEnabled: 'hover',
  autoSave: 'autoRun',
  autoRun: 'hover',
  autoPause: 'autoReport',
  autoReport: 'teamReport'
}

function target(src: string, key: string) {
  const [x, y, width, height] = teamRegions[key]
  return { src, x: (x + width / 2) / 14.4, y: (y + height / 2) / 8.1 }
}

export const teamFrames: Record<string, { src: string; x: number; y: number }> = {
  composer: target(home, 'composer'),
  workspace: target(home, 'workspace'),
  chatAgents: target(inspector, 'chatAgents'),
  worker: target(workers, 'worker'),
  workerPrompt: target(worker, 'workerPrompt'),
  workerStop: target(followup, 'workerStop'),
  settings: target(followup, 'settings'),
  agentSettings: target(settings, 'agentSettings'),
  parallel: target(limit, 'parallel'),
  limit: target(limit, 'limit'),
  agents: target(start, 'agents'),
  agentWorkflow: target(hub, 'agentWorkflow'),
  agentCanvas: target(hub, 'agentCanvas'),
  agentRuns: target(canvas, 'agentRuns'),
  agentMemory: target(runs, 'agentMemory'),
  agentList: target(runs, 'agentList'),
  newAgent: target(roster, 'newAgent'),
  agentManual: target(preset, 'agentManual'),
  agentPreset: target(preset, 'agentPreset'),
  agentName: target(preset, 'agentName'),
  agentRole: target(name, 'agentRole'),
  teamWorkerChoice: target(role, 'teamWorkerChoice'),
  agentTrigger: target(choice, 'agentTrigger'),
  agentModel: target(choice, 'agentModel'),
  agentChain: target(choice, 'agentChain'),
  agentDescription: target(agentForm, 'agentDescription'),
  agentPrompt: target(description, 'agentPrompt'),
  agentProject: target(instruction, 'agentProject'),
  agentCreate: target(instruction, 'agentCreate'),
  tools: target(start, 'tools'),
  automations: target(dock, 'automations'),
  teamExpand: target(autoDock, 'teamExpand'),
  newAutomation: target(rules, 'newAutomation'),
  autoName: target(form, 'autoName'),
  autoPrompt: target(title, 'autoPrompt'),
  autoTrigger: target(task, 'autoTrigger'),
  teamDaily: target(triggers, 'teamDaily'),
  autoTime: target(daily, 'autoTime'),
  autoEnabled: target(clock, 'autoEnabled'),
  autoSave: target(clock, 'autoSave'),
  autoRun: target(saved, 'autoRun'),
  autoPause: target(saved, 'autoPause'),
  autoReport: target(rulePaused, 'autoReport'),
  teamOrchestrator: { src: orchestrator, x: 197 / 14.4, y: 341 / 8.1 },
  teamLimited: { src: limited, x: 759 / 14.4, y: 573 / 8.1 },
  teamMemory: { src: memory, x: 720 / 14.4, y: 405 / 8.1 },
  teamSavedAgent: { src: savedAgent, x: 219 / 14.4, y: 453 / 8.1 },
  teamReport: { src: report, x: 837 / 14.4, y: 405 / 8.1 }
}
