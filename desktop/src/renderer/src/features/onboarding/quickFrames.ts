import shotwide from './frames/quick-wide.webp'
import shotcreate from './frames/quick-create.webp'
import shotempty from './frames/quick-empty.webp'
import shotprompt from './frames/quick-prompt.webp'
import shotreason from './frames/quick-reason.webp'
import shotmodels from './frames/quick-models.webp'
import shotchosen from './frames/quick-chosen.webp'
import shotmenu from './frames/quick-menu.webp'
import shotfull from './frames/quick-full.webp'
import shotfullMenu from './frames/quick-fullMenu.webp'
import shotsafe from './frames/quick-safe.webp'
import shotsent from './frames/quick-sent.webp'
import shotfiles from './frames/quick-files.webp'
import shotchanges from './frames/quick-changes.webp'
import shotdiffFinal from './frames/quick-diffFinal.webp'
import shotrequest from './frames/quick-request.webp'
import shotdetails from './frames/quick-details.webp'
import shotallowed from './frames/quick-allowed.webp'
import shotterm from './frames/quick-term.webp'
import shotauto from './frames/quick-auto.webp'
export const quickFrames = {
  intro: { src: shotwide, x: 50.0, y: 49.382716 },
  openFolder: { src: shotwide, x: 16.631944, y: 9.691358 },
  addProject: { src: shotwide, x: 18.715278, y: 9.691358 },
  projectName: { src: shotcreate, x: 50.0, y: 48.703704 },
  closeProject: { src: shotcreate, x: 67.083333, y: 25.555556 },
  project: { src: shotwide, x: 12.916667, y: 21.481481 },
  newChat: { src: shotwide, x: 20.381944, y: 26.604938 },
  draft: { src: shotempty, x: 58.125, y: 86.111111 },
  attach: { src: shotprompt, x: 26.736111, y: 92.469136 },
  model: { src: shotprompt, x: 80.277778, y: 92.530864 },
  modelMenu: { src: shotreason, x: 72.777778, y: 80.679012 },
  modelChoice: { src: shotmodels, x: 65.486111, y: 46.666667 },
  permissions: { src: shotchosen, x: 38.819444, y: 92.469136 },
  askInfo: { src: shotmenu, x: 49.236111, y: 73.765432 },
  fullAccess: { src: shotmenu, x: 49.236111, y: 83.518519 },
  fullShield: { src: shotfull, x: 38.819444, y: 92.469136 },
  confirmAccess: { src: shotfullMenu, x: 49.236111, y: 73.765432 },
  send: { src: shotsafe, x: 89.375, y: 92.469136 },
  quickWorkspace: { src: shotsent, x: 76.111111, y: 2.962963 },
  files: { src: shotfiles, x: 97.777778, y: 9.62963 },
  git: { src: shotfiles, x: 97.777778, y: 15.308642 },
  gitFile: { src: shotchanges, x: 83.472222, y: 29.012346 },
  comparison: { src: shotdiffFinal, x: 84.027778, y: 19.753086 },
  approvalCard: { src: shotrequest, x: 47.083333, y: 60.493827 },
  approvalDetails: { src: shotrequest, x: 31.180556, y: 62.901235 },
  approvalCommand: { src: shotdetails, x: 37.326389, y: 59.753086 },
  denyOnce: { src: shotdetails, x: 50.069444, y: 68.271605 },
  allowSession: { src: shotdetails, x: 57.1875, y: 68.271605 },
  allowOnce: { src: shotdetails, x: 64.375, y: 68.271605 },
  approved: { src: shotallowed, x: 47.083333, y: 60.493827 },
  quickTerminal: { src: shotchanges, x: 73.75, y: 2.962963 },
  terminalOutput: { src: shotterm, x: 47.083333, y: 80.432099 },
  quickAuto: { src: shotterm, x: 35.486111, y: 67.407407 },
  quickRules: { src: shotauto, x: 47.013889, y: 84.012346 }
}
export const quickRegions: Record<string, [number, number, number, number]> = {
  intro: [700, 380, 40, 40],
  openFolder: [228, 67, 23, 23],
  addProject: [258, 67, 23, 23],
  projectName: [465, 372, 510, 45],
  closeProject: [951, 192, 30, 30],
  project: [80, 153, 212, 42],
  newChat: [282, 204, 23, 23],
  draft: [358, 669, 958, 57],
  attach: [370, 734, 30, 30],
  model: [1114, 735, 84, 29],
  modelMenu: [1013, 644, 70, 19],
  modelChoice: [753, 351, 380, 54],
  permissions: [544, 734, 30, 30],
  askInfo: [558, 561, 302, 73],
  fullAccess: [558, 640, 302, 73],
  fullShield: [544, 734, 30, 30],
  confirmAccess: [558, 561, 302, 73],
  send: [1270, 732, 34, 34],
  quickWorkspace: [1080, 8, 32, 32],
  files: [1389, 59, 38, 38],
  git: [1389, 105, 38, 38],
  gitFile: [1041, 222, 322, 26],
  comparison: [1060, 70, 300, 180],
  approvalCard: [357, 396, 642, 188],
  approvalDetails: [374, 498, 150, 23],
  approvalCommand: [375, 454, 325, 60],
  denyOnce: [669, 537, 104, 32],
  allowSession: [781, 537, 85, 32],
  allowOnce: [873, 537, 108, 32],
  approved: [357, 396, 642, 188],
  quickTerminal: [1046, 8, 32, 32],
  terminalOutput: [346, 612, 664, 79],
  quickAuto: [493, 531, 36, 30],
  quickRules: [347, 576, 660, 209]
}
export const quickResponses: Record<string, string> = {
  intro: 'hover',
  openFolder: 'hover',
  addProject: 'projectName',
  projectName: 'hover',
  closeProject: 'project',
  project: 'hover',
  newChat: 'draft',
  draft: 'attach',
  attach: 'hover',
  model: 'modelMenu',
  modelMenu: 'modelChoice',
  modelChoice: 'permissions',
  permissions: 'askInfo',
  askInfo: 'hover',
  fullAccess: 'fullShield',
  fullShield: 'confirmAccess',
  confirmAccess: 'send',
  send: 'quickWorkspace',
  quickWorkspace: 'files',
  files: 'hover',
  git: 'gitFile',
  gitFile: 'comparison',
  comparison: 'hover',
  approvalCard: 'hover',
  approvalDetails: 'approvalCommand',
  approvalCommand: 'hover',
  denyOnce: 'hover',
  allowSession: 'hover',
  allowOnce: 'approved',
  approved: 'hover',
  quickTerminal: 'terminalOutput',
  terminalOutput: 'hover',
  quickAuto: 'quickRules',
  quickRules: 'hover'
}
