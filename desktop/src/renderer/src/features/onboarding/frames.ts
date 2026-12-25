import { extraFrames } from './extraFrames'
import { courseFrames } from './courseFrames'
import home from './frames/home.webp'
import prompt from './frames/prompt.webp'
import access from './frames/access.webp'
import reasoning from './frames/reasoning.webp'
import models from './frames/models.webp'
import settings from './frames/settings.webp'
import team from './frames/team.webp'
import agents from './frames/agents.webp'
import roster from './frames/roster.webp'
import template from './frames/template.webp'
import agentFields from './frames/agentFields.webp'
import agentSave from './frames/agentSave.webp'
import inspector from './frames/inspector.webp'
import worker from './frames/worker.webp'
import workerChat from './frames/workerChat.webp'
import changes from './frames/changes.webp'
import dock from './frames/dock.webp'
import rules from './frames/rules.webp'
import rule from './frames/rule.webp'

export const frames: Record<string, { src: string; x: number; y: number }> = {
  ...extraFrames,
  ...courseFrames,
  effort: { src: reasoning, x: 74.44, y: 85.68 },
  modelOrchestrator: { src: models, x: 77.22, y: 29.51 },
  addProject: { src: home, x: 18.715, y: 9.691 },
  openFolder: { src: home, x: 16.632, y: 9.691 },
  project: { src: home, x: 12.917, y: 21.481 },
  newChat: { src: home, x: 20.382, y: 26.605 },
  composer: { src: home, x: 58.125, y: 86.105 },
  settings: { src: home, x: 2.222, y: 95.309 },
  agents: { src: home, x: 2.222, y: 32.346 },
  workspace: { src: home, x: 77.788, y: 2.963 },
  tools: { src: home, x: 2.222, y: 83.951 },
  terminal: { src: home, x: 75.426, y: 2.963 },
  attach: { src: prompt, x: 26.736, y: 92.469 },
  send: { src: prompt, x: 89.375, y: 92.469 },
  model: { src: prompt, x: 80.278, y: 92.469 },
  permissions: { src: prompt, x: 37.82, y: 92.469 },
  draft: { src: prompt, x: 58.125, y: 86.111 },
  mode: { src: prompt, x: 41.885, y: 92.469 },
  confirmAccess: { src: access, x: 48.264, y: 73.787 },
  modelMenu: { src: reasoning, x: 72.778, y: 80.679 },
  faster: { src: reasoning, x: 64.132, y: 78.333 },
  modelChoice: { src: models, x: 65.486, y: 46.637 },
  modelSearch: { src: models, x: 64.526, y: 35.802 },
  modelFast: { src: models, x: 67.361, y: 29.506 },
  modelFavorite: { src: models, x: 79.931, y: 46.636 },
  modelProvider: { src: models, x: 67.361, y: 86.543 },
  agentSettings: { src: settings, x: 13.646, y: 42.099 },
  limit: { src: team, x: 52.708, y: 70.766 },
  parallel: { src: team, x: 76.875, y: 57.014 },
  agentList: { src: agents, x: 30.772, y: 9.753 },
  agentHubSettings: { src: agents, x: 89.34, y: 9.753 },
  newAgent: { src: roster, x: 22.433, y: 20.926 },
  agentParameters: { src: roster, x: 94.932, y: 17.654 },
  agentManual: { src: template, x: 36.181, y: 20.463 },
  agentPreset: { src: template, x: 64.028, y: 29.126 },
  agentCoordinator: { src: template, x: 63.819, y: 20.463 },
  agentName: { src: agentFields, x: 35.972, y: 50.116 },
  agentRole: { src: agentFields, x: 64.028, y: 50.054 },
  agentTrigger: { src: agentFields, x: 35.972, y: 58.573 },
  agentModel: { src: agentFields, x: 64.028, y: 58.573 },
  agentChain: { src: agentFields, x: 50, y: 67.091 },
  agentDescription: { src: agentSave, x: 50, y: 64.005 },
  agentPrompt: { src: agentSave, x: 50, y: 75.239 },
  agentProject: { src: agentSave, x: 22.951, y: 83.079 },
  agentCreate: { src: agentSave, x: 72.652, y: 87.832 },
  chatAgents: { src: inspector, x: 97.778, y: 32.346 },
  git: { src: inspector, x: 97.778, y: 15.309 },
  browser: { src: inspector, x: 97.778, y: 20.988 },
  files: { src: inspector, x: 97.778, y: 9.63 },
  worker: { src: worker, x: 83.472, y: 26.257 },
  workerPrompt: { src: workerChat, x: 84.038, y: 89.074 },
  workerStop: { src: workerChat, x: 93.854, y: 11.184 },
  gitSource: { src: changes, x: 83.472, y: 20.741 },
  gitFile: { src: changes, x: 83.472, y: 29.012 },
  intro: { src: home, x: 50, y: 50 },
  automations: { src: dock, x: 42.304, y: 67.407 },
  expandTools: { src: dock, x: 92.049, y: 67.407 },
  terminalTab: { src: dock, x: 27.917, y: 67.407 },
  autoRun: { src: rules, x: 28.4, y: 44.2 },
  autoPause: { src: rules, x: 35.8, y: 44.2 },
  autoReport: { src: rules, x: 27.5, y: 61.1 },
  agentCanvas: { src: agents, x: 41, y: 9.75 },
  agentRuns: { src: agents, x: 50.8, y: 9.75 },
  agentMemory: { src: agents, x: 81.3, y: 9.75 },
  agentWorkflow: { src: agents, x: 87.78, y: 34.32 },
  newAutomation: { src: rules, x: 88.564, y: 15.37 },
  autoName: { src: rule, x: 59.097, y: 38.777 },
  autoPrompt: { src: rule, x: 59.097, y: 50.49 },
  autoTrigger: { src: rule, x: 42.049, y: 62.505 },
  autoTime: { src: rule, x: 76.146, y: 62.301 },
  autoEnabled: { src: rule, x: 26.076, y: 72.485 },
  autoSave: { src: rule, x: 28.295, y: 82.261 }
}
