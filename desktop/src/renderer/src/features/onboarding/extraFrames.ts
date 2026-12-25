import extraApps from './frames/extraApps.webp'
import extraAttachApp from './frames/extraAttachApp.webp'
import extraBrowser from './frames/extraBrowser.webp'
import extraProjects from './frames/extraProjects.webp'
import extraFiltered from './frames/extraFiltered.webp'
import extraCommands from './frames/extraCommands.webp'
import extraPersonal from './frames/extraPersonal.webp'
import extraPickProject from './frames/extraPickProject.webp'
import extraMcp from './frames/extraMcp.webp'
import extraSkills from './frames/extraSkills.webp'
import extraProviders from './frames/extraProviders.webp'
import extraConnection from './frames/extraConnection.webp'
import extraDesigner from './frames/extraDesigner.webp'
import extraHandoff from './frames/extraHandoff.webp'
import extraTabs from './frames/extraTabs.webp'
import extraLaunch from './frames/extraLaunch.webp'
import extraFiles from './frames/extraFiles.webp'
import extraEditor from './frames/extraEditor.webp'
import extraThreadMenu from './frames/extraThreadMenu.webp'
import extraContext from './frames/extraContext.webp'
import extraModes from './frames/extraModes.webp'
import extraGoal from './frames/extraGoal.webp'
import extraPlugins from './frames/extraPlugins.webp'
import extraSettings from './frames/extraSettings.webp'
import extraKeys from './frames/extraKeys.webp'
import extraSpeech from './frames/extraSpeech.webp'
import extraAbout from './frames/extraAbout.webp'
import extraSsh from './frames/extraSsh.webp'
import extraServer from './frames/extraServer.webp'
import extraHistory from './frames/extraHistory.webp'
import extraGithub from './frames/extraGithub.webp'

export const extraFrames: Record<string, { src: string; x: number; y: number }> = {
  extraAppLink: { src: extraApps, x: 83.472, y: 33.181 },
  extraAppAttach: { src: extraAttachApp, x: 91.136, y: 41.329 },
  extraWebAddress: { src: extraBrowser, x: 85.104, y: 14.815 },
  extraWebSelect: { src: extraBrowser, x: 92.118, y: 14.815 },
  extraProjectThread: { src: extraProjects, x: 20.382, y: 26.605 },
  extraPersonalThread: { src: extraProjects, x: 20.799, y: 66.975 },
  extraProjectSearch: { src: extraProjects, x: 14.291, y: 14.568 },
  extraCommandSearch: { src: extraProjects, x: 47.445, y: 2.963 },
  extraThreadMenu: { src: extraProjects, x: 63.797, y: 2.963 },
  extraMeter: { src: extraProjects, x: 75.142, y: 92.469 },
  extraChatModes: { src: extraProjects, x: 49.073, y: 92.469 },
  extraDesignerOpen: { src: extraProjects, x: 2.222, y: 26.667 },
  extraDeskOpen: { src: extraProjects, x: 77.788, y: 2.963 },
  extraRemoteOpen: { src: extraProjects, x: 20.799, y: 9.691 },
  extraDockOpen: { src: extraProjects, x: 2.222, y: 78.272 },
  extraPreferences: { src: extraProjects, x: 2.222, y: 95.309 },
  extraDictate: { src: extraProjects, x: 86.875, y: 92.469 },
  extraPluginTab: { src: extraProjects, x: 2.222, y: 83.951 },
  extraFilteredThread: { src: extraFiltered, x: 13.438, y: 31.111 },
  extraCommandMatch: { src: extraCommands, x: 49.396, y: 34.765 },
  extraPersonalProject: { src: extraPersonal, x: 33.665, y: 92.469 },
  extraPickProject: { src: extraPickProject, x: 39.618, y: 64.691 },
  extraToolsScope: { src: extraMcp, x: 52.708, y: 35.079 },
  extraToolsInspect: { src: extraMcp, x: 52.708, y: 68.756 },
  extraSkillOpen: { src: extraSkills, x: 38.428, y: 51.101 },
  extraSkillFolder: { src: extraSkills, x: 31.264, y: 83.866 },
  extraProviderAdd: { src: extraProviders, x: 74.543, y: 20.494 },
  extraProviderType: { src: extraConnection, x: 52.708, y: 24.709 },
  extraProviderFormat: { src: extraConnection, x: 52.708, y: 54.709 },
  extraProviderSave: { src: extraConnection, x: 31.846, y: 82.363 },
  extraDesignInput: { src: extraDesigner, x: 58.125, y: 86.105 },
  extraDesignHandoff: { src: extraDesigner, x: 32.682, y: 46.786 },
  extraDesignProject: { src: extraHandoff, x: 50.417, y: 52.799 },
  extraLaunchTab: { src: extraTabs, x: 34.535, y: 67.407 },
  extraSourceTab: { src: extraTabs, x: 56.959, y: 67.407 },
  extraLaunchNew: { src: extraLaunch, x: 89.925, y: 15.37 },
  extraLaunchSaved: { src: extraLaunch, x: 32.396, y: 22.901 },
  extraLaunchPreview: { src: extraLaunch, x: 89.087, y: 27.778 },
  extraReadmeFile: { src: extraFiles, x: 83.472, y: 23.086 },
  extraAppTab: { src: extraFiles, x: 97.778, y: 26.667 },
  extraEditorSave: { src: extraEditor, x: 95.145, y: 13.889 },
  extraExportChat: { src: extraThreadMenu, x: 72.778, y: 14.444 },
  extraCompactChat: { src: extraContext, x: 65.278, y: 86.235 },
  extraGoalMode: { src: extraModes, x: 57.569, y: 63.395 },
  extraGoalText: { src: extraGoal, x: 59.514, y: 67.906 },
  extraGoalSave: { src: extraGoal, x: 62.987, y: 85.666 },
  extraGoalRun: { src: extraGoal, x: 69.352, y: 85.666 },
  extraPluginEnable: { src: extraPlugins, x: 63.859, y: 56.74 },
  extraUiTheme: { src: extraSettings, x: 70.994, y: 55.079 },
  extraUiLanguage: { src: extraSettings, x: 52.708, y: 35.203 },
  extraKeysTab: { src: extraSettings, x: 13.646, y: 30.494 },
  extraProviderTab: { src: extraSettings, x: 13.646, y: 36.296 },
  extraVoiceTab: { src: extraSettings, x: 13.646, y: 47.901 },
  extraToolsTab: { src: extraSettings, x: 13.646, y: 59.506 },
  extraSkillsTab: { src: extraSettings, x: 13.646, y: 71.111 },
  extraAboutTab: { src: extraSettings, x: 13.646, y: 82.716 },
  extraKeyChange: { src: extraKeys, x: 73.472, y: 36.975 },
  extraVoiceLanguage: { src: extraSpeech, x: 52.708, y: 30.347 },
  extraVoiceChoice: { src: extraSpeech, x: 52.708, y: 56.431 },
  extraVoiceListen: { src: extraSpeech, x: 28.575, y: 80.505 },
  extraUpdateCheck: { src: extraAbout, x: 31.113, y: 59.03 },
  extraSshNew: { src: extraSsh, x: 66.528, y: 40.014 },
  extraSshProject: { src: extraSsh, x: 38.423, y: 61.395 },
  extraSshHost: { src: extraServer, x: 47.049, y: 50.239 },
  extraSshPath: { src: extraServer, x: 50, y: 67.029 },
  extraSshMethod: { src: extraServer, x: 50, y: 75.363 },
  extraCommitPick: { src: extraHistory, x: 35.996, y: 37.561 },
  extraSourceHub: { src: extraHistory, x: 36.932, y: 15.309 },
  extraSshUser: { src: extraServer, x: 50, y: 58.64 },
  extraRevert: { src: extraHistory, x: 56.7, y: 44.44 },
  extraRestore: { src: extraHistory, x: 70.1, y: 44.44 },
  extraIssues: { src: extraGithub, x: 38.6, y: 27.41 },
  extraSourcePr: { src: extraGithub, x: 90.773, y: 21.296 }
}
