import screenAccount from './frames/mode-account.webp'
import screenAgent from './frames/mode-agent.webp'
import screenAlerts from './frames/mode-alerts.webp'
import screenAuto from './frames/mode-auto.webp'
import screenAutomatic from './frames/mode-automatic.webp'
import screenBase from './frames/mode-base.webp'
import screenClosed from './frames/mode-closed.webp'
import screenDeep from './frames/mode-deep.webp'
import screenDock from './frames/mode-dock.webp'
import screenEnabled from './frames/mode-enabled.webp'
import screenExecutor from './frames/mode-executor.webp'
import screenFast from './frames/mode-fast.webp'
import screenFiltered from './frames/mode-filtered.webp'
import screenGamedev from './frames/mode-gamedev.webp'
import screenGoal from './frames/mode-goal.webp'
import screenGoalstart from './frames/mode-goalstart.webp'
import screenGoaltext from './frames/mode-goaltext.webp'
import screenGraph from './frames/mode-graph.webp'
import screenGroup from './frames/mode-group.webp'
import screenHigher from './frames/mode-higher.webp'
import screenJobs from './frames/mode-jobs.webp'
import screenLanguage from './frames/mode-language.webp'
import screenLsp from './frames/mode-lsp.webp'
import screenModels from './frames/mode-models.webp'
import screenModes from './frames/mode-modes.webp'
import screenNew from './frames/mode-new.webp'
import screenNormal from './frames/mode-normal.webp'
import screenOptions from './frames/mode-options.webp'
import screenOrch from './frames/mode-orch.webp'
import screenOrchestration from './frames/mode-orchestration.webp'
import screenPair from './frames/mode-pair.webp'
import screenPlan from './frames/mode-plan.webp'
import screenPlanned from './frames/mode-planned.webp'
import screenPlanner from './frames/mode-planner.webp'
import screenPrefs from './frames/mode-prefs.webp'
import screenPrimary from './frames/mode-primary.webp'
import screenProviders from './frames/mode-providers.webp'
import screenQueue from './frames/mode-queue.webp'
import screenQueueedit from './frames/mode-queueedit.webp'
import screenReasoning from './frames/mode-reasoning.webp'
import screenRetry from './frames/mode-retry.webp'
import screenReview from './frames/mode-review.webp'
import screenScope from './frames/mode-scope.webp'
import screenSelected from './frames/mode-selected.webp'
import screenServer from './frames/mode-server.webp'
import screenServers from './frames/mode-servers.webp'
import screenSmart from './frames/mode-smart.webp'
import screenSmarttools from './frames/mode-smarttools.webp'
import screenSource from './frames/mode-source.webp'
import screenStar from './frames/mode-star.webp'
import screenStopped from './frames/mode-stopped.webp'
import screenStrategyTeam from './frames/mode-strategyTeam.webp'
import screenStrict from './frames/mode-strict.webp'
import screenStrictPlan from './frames/mode-strictPlan.webp'
import screenSubscription from './frames/mode-subscription.webp'
import screenSudo from './frames/mode-sudo.webp'
import screenSummary from './frames/mode-summary.webp'
import screenSwarm from './frames/mode-swarm.webp'
import screenTeams from './frames/mode-teams.webp'
import screenTypes from './frames/mode-types.webp'
import screenWaiting from './frames/mode-waiting.webp'
import screenWindows from './frames/mode-windows.webp'
import screenWindowsearch from './frames/mode-windowsearch.webp'
import screenWork from './frames/mode-work.webp'
import screenWorking from './frames/mode-working.webp'
import { modeRegions } from './modeRegions'

function point(src: string, target: string) {
  const [left, top, width, height] = modeRegions[target]
  return { src, x: (left + width / 2) / 14.4, y: (top + height / 2) / 8.1 }
}

export const courseFrames = {
  modeModel: point(screenBase, 'modeModel'),
  modeEffort: point(screenReasoning, 'modeEffort'),
  modePicker: point(screenReasoning, 'modePicker'),
  modeFast: point(screenModels, 'modeFast'),
  modeOrchestrator: point(screenFast, 'modeOrchestrator'),
  modePlanner: point(screenOrchestration, 'modePlanner'),
  modeExecutor: point(screenOrchestration, 'modeExecutor'),
  modePair: point(screenOrchestration, 'modePair'),
  modeMain: point(screenOrchestration, 'modeMain'),
  modelSearch: point(screenPrimary, 'modelSearch'),
  modelFavorite: point(screenFiltered, 'modelFavorite'),
  modeProvider: point(screenStar, 'modeProvider'),
  modeQueue: point(screenQueue, 'modeQueue'),
  modeQueueEdit: point(screenQueue, 'modeQueueEdit'),
  workMode: point(screenBase, 'workMode'),
  planMode: point(screenPlan, 'planMode'),
  modeReturn: point(screenPlanned, 'modeReturn'),
  modeWork: point(screenWork, 'modeWork'),
  chatModes: point(screenBase, 'chatModes'),
  modeGoal: point(screenModes, 'modeGoal'),
  modeGoalText: point(screenGoal, 'modeGoalText'),
  modeGoalStart: point(screenGoaltext, 'modeGoalStart'),
  strictReview: point(screenModes, 'strictReview'),
  gameDev: point(screenStrict, 'gameDev'),
  dictation: point(screenBase, 'dictation'),
  voiceCall: point(screenBase, 'voiceCall'),
  jobsButton: point(screenBase, 'jobsButton'),
  jobFilters: point(screenJobs, 'jobFilters'),
  jobType: point(screenWaiting, 'jobType'),
  jobOpen: point(screenJobs, 'jobOpen'),
  jobStop: point(screenJobs, 'jobStop'),
  dockButton: point(screenBase, 'dockButton'),
  shellNew: point(screenDock, 'shellNew'),
  shellTransfer: point(screenNew, 'shellTransfer'),
  teamsTab: point(screenDock, 'teamsTab'),
  groupState: point(screenTeams, 'groupState'),
  group: point(screenTeams, 'group'),
  windowsTab: point(screenTeams, 'windowsTab'),
  windowSearch: point(screenWindows, 'windowSearch'),
  windowSelect: point(screenWindowsearch, 'windowSelect'),
  orchestra: point(screenBase, 'orchestra'),
  strategySwitch: point(screenOrch, 'strategySwitch'),
  automatic: point(screenEnabled, 'automatic'),
  swarm: point(screenEnabled, 'swarm'),
  deep: point(screenEnabled, 'deep'),
  strategyTeam: point(screenEnabled, 'strategyTeam'),
  strictPlan: point(screenEnabled, 'strictPlan'),
  reviewAgent: point(screenEnabled, 'reviewAgent'),
  reviewAuto: point(screenAgent, 'reviewAuto'),
  reviewPolicy: point(screenAuto, 'reviewPolicy'),
  graph: point(screenReview, 'graph'),
  profile: point(screenBase, 'profile'),
  limits: point(screenAccount, 'limits'),
  subscription: point(screenAccount, 'subscription'),
  sudoInfo: point(screenAccount, 'sudoInfo'),
  serverTab: point(screenSudo, 'serverTab'),
  serverStatus: point(screenServers, 'serverStatus'),
  serverAdd: point(screenServers, 'serverAdd'),
  options: point(screenServers, 'options'),
  scope: point(screenPrefs, 'scope'),
  smart: point(screenPrefs, 'smart'),
  modeStandard: point(screenSmart, 'modeStandard'),
  modeSmart: point(screenOptions, 'modeSmart'),
  language: point(screenPrefs, 'language'),
  alerts: point(screenPrefs, 'alerts'),
  summary: point(screenPrefs, 'summary'),
  lsp: point(screenSummary, 'lsp'),
  retry: point(screenLsp, 'retry'),
  closeSettings: point(screenRetry, 'closeSettings'),
  reopen: point(screenClosed, 'reopen'),
  outro: point(screenClosed, 'outro'),
  afterModeEffort: point(screenHigher, 'modeEffort'),
  afterModePlanner: point(screenPlanner, 'modePlanner'),
  afterModeExecutor: point(screenExecutor, 'modeExecutor'),
  afterModePair: point(screenPair, 'modePair'),
  afterModeProvider: point(screenProviders, 'modeProvider'),
  afterModeQueueEdit: point(screenQueueedit, 'modeQueueEdit'),
  afterModeWork: point(screenWorking, 'modeWork'),
  afterModeGoalStart: point(screenGoalstart, 'modeGoalStart'),
  afterGameDev: point(screenGamedev, 'gameDev'),
  afterJobType: point(screenTypes, 'jobType'),
  afterJobOpen: point(screenSource, 'jobOpen'),
  afterJobStop: point(screenStopped, 'jobStop'),
  afterGroup: point(screenGroup, 'group'),
  afterWindowSelect: point(screenSelected, 'windowSelect'),
  afterAutomatic: point(screenAutomatic, 'automatic'),
  afterSwarm: point(screenSwarm, 'swarm'),
  afterDeep: point(screenDeep, 'deep'),
  afterStrategyTeam: point(screenStrategyTeam, 'strategyTeam'),
  afterStrictPlan: point(screenStrictPlan, 'strictPlan'),
  afterGraph: point(screenGraph, 'graph'),
  afterSubscription: point(screenSubscription, 'subscription'),
  afterServerAdd: point(screenServer, 'serverAdd'),
  afterScope: point(screenScope, 'scope'),
  afterModeStandard: point(screenNormal, 'modeStandard'),
  afterModeSmart: point(screenSmarttools, 'modeSmart'),
  afterLanguage: point(screenLanguage, 'language'),
  afterAlerts: point(screenAlerts, 'alerts')
}
