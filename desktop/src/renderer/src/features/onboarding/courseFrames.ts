import languageServers from './frames/course-lsp.webp'
import base from './frames/course-base.webp'
import plan from './frames/course-plan.webp'
import modes from './frames/course-modes.webp'
import orchestration from './frames/course-orchestration.webp'
import jobs from './frames/course-jobs.webp'
import dock from './frames/course-dock.webp'
import teams from './frames/course-teams.webp'
import windows from './frames/course-windows.webp'
import account from './frames/course-account.webp'
import preferences from './frames/course-preferences.webp'

function point(src: string, x: number, y: number) {
  return { src, x: x / 14.4, y: y / 8.1 }
}

export const courseFrames = {
  workMode: point(base, 506, 749),
  planMode: point(plan, 581, 700),
  chatModes: point(base, 562, 749),
  strictReview: point(modes, 826, 594),
  gameDev: point(modes, 826, 675),
  dictation: point(base, 935, 749),
  voiceCall: point(base, 902, 749),
  orchestra: point(windows, 984, 24),
  strategySwitch: point(orchestration, 1274, 83),
  automatic: point(orchestration, 1103, 160),
  swarm: point(orchestration, 1021, 245),
  deep: point(orchestration, 1191, 245),
  strategyTeam: point(orchestration, 1020, 345),
  strictPlan: point(orchestration, 1191, 345),
  reviewPolicy: point(orchestration, 1005, 480),
  graph: point(orchestration, 1055, 572),
  jobsButton: point(base, 32, 588),
  jobFilters: point(jobs, 477, 266),
  jobType: point(jobs, 1040, 266),
  jobOpen: point(jobs, 1071, 457),
  jobStop: point(jobs, 1095, 457),
  dockButton: point(base, 32, 634),
  shellNew: point(dock, 939, 546),
  shellTransfer: point(dock, 945, 591),
  teamsTab: point(dock, 549, 546),
  group: point(teams, 946, 597),
  groupState: point(teams, 520, 735),
  windowsTab: point(teams, 621, 546),
  windowSearch: point(windows, 433, 660),
  windowSelect: point(windows, 433, 719),
  profile: point(base, 1338, 24),
  limits: point(account, 695, 478),
  subscription: point(account, 738, 632),
  sudoInfo: point(account, 179, 435),
  serverTab: point(account, 183, 529),
  serverAdd: point(languageServers, 629, 322),
  serverStatus: point(languageServers, 415, 453),
  options: point(languageServers, 198, 623),
  scope: point(preferences, 1149, 266),
  smart: point(preferences, 1127, 349),
  language: point(preferences, 1127, 462),
  alerts: point(preferences, 1127, 543),
  summary: point(preferences, 1127, 588),
  lsp: point(preferences, 1127, 641),
  retry: point(preferences, 1127, 694),
  closeSettings: point(preferences, 1328, 85),
  reopen: point(base, 32, 726),
  outro: point(base, 720, 405)
}
