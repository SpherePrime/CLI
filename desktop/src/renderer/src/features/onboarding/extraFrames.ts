import extraApps from './frames/extraApps.webp'
import extraAttachApp from './frames/extraAttachApp.webp'
import extraBrowser from './frames/extraBrowser.webp'
import extraBrowserTyped from './frames/extraBrowserTyped.webp'
import extraProjects from './frames/extraProjects.webp'
import extraNewThread from './frames/extraNewThread.webp'
import extraFiltered from './frames/extraFiltered.webp'
import extraThreadOpened from './frames/extraThreadOpened.webp'
import extraCommandsEmpty from './frames/extraCommandsEmpty.webp'
import extraCommands from './frames/extraCommands.webp'
import extraModelPicker from './frames/extraModelPicker.webp'
import extraMcp from './frames/extraMcp.webp'
import extraToolScopes from './frames/extraToolScopes.webp'
import extraDiagnostics from './frames/extraDiagnostics.webp'
import extraSkillBlank from './frames/extraSkillBlank.webp'
import extraSkills from './frames/extraSkills.webp'
import extraDesigner from './frames/extraDesigner.webp'
import extraDesignDraft from './frames/extraDesignDraft.webp'
import extraHandoff from './frames/extraHandoff.webp'
import extraDesignSent from './frames/extraDesignSent.webp'
import extraTabs from './frames/extraTabs.webp'
import extraLaunch from './frames/extraLaunch.webp'
import extraLaunchDialog from './frames/extraLaunchDialog.webp'
import extraLaunchTyped from './frames/extraLaunchTyped.webp'
import extraFiles from './frames/extraFiles.webp'
import extraEditorBlank from './frames/extraEditorBlank.webp'
import extraEditor from './frames/extraEditor.webp'
import extraEditorSaved from './frames/extraEditorSaved.webp'
import extraHistory from './frames/extraHistory.webp'
import extraGithub from './frames/extraGithub.webp'
import extraIssues from './frames/extraIssues.webp'
import extraPrDialog from './frames/extraPrDialog.webp'
import extraThreadMenu from './frames/extraThreadMenu.webp'
import extraContext from './frames/extraContext.webp'
import extraModes from './frames/extraModes.webp'
import extraGoalBlank from './frames/extraGoalBlank.webp'
import extraGoal from './frames/extraGoal.webp'
import extraPersonal from './frames/extraPersonal.webp'
import extraPickProject from './frames/extraPickProject.webp'
import extraPickedProject from './frames/extraPickedProject.webp'
import extraSettings from './frames/extraSettings.webp'
import extraLanguages from './frames/extraLanguages.webp'
import extraTheme from './frames/extraTheme.webp'
import extraKeys from './frames/extraKeys.webp'
import extraKeyRecord from './frames/extraKeyRecord.webp'
import extraAbout from './frames/extraAbout.webp'
import extraProviders from './frames/extraProviders.webp'
import extraConnection from './frames/extraConnection.webp'
import extraProviderTypes from './frames/extraProviderTypes.webp'
import extraProviderFields from './frames/extraProviderFields.webp'
import extraProviderFormats from './frames/extraProviderFormats.webp'
import extraSsh from './frames/extraSsh.webp'
import extraServer from './frames/extraServer.webp'
import extraServerHost from './frames/extraServerHost.webp'
import extraServerUser from './frames/extraServerUser.webp'
import extraServerPath from './frames/extraServerPath.webp'
import extraServerOptions from './frames/extraServerOptions.webp'
import extraRemoteProject from './frames/extraRemoteProject.webp'
import extraPlugins from './frames/extraPlugins.webp'
import extraPluginActive from './frames/extraPluginActive.webp'
import extraSpeech from './frames/extraSpeech.webp'
import extraVoiceLanguages from './frames/extraVoiceLanguages.webp'
import extraVoiceChoices from './frames/extraVoiceChoices.webp'

export const extraFrames: Record<string, { src: string; x: number; y: number }> = {
  extraAppLink: { src: extraApps, x: 83.472, y: 33.181 },
  extraAppAttach: { src: extraAttachApp, x: 91.136, y: 41.329 },
  extraWebAddress: { src: extraBrowser, x: 84.41, y: 14.815 },
  extraWebTyped: { src: extraBrowserTyped, x: 84.41, y: 14.815 },
  extraWebSelect: { src: extraBrowserTyped, x: 92.118, y: 14.815 },
  extraProjectThread: { src: extraProjects, x: 20.382, y: 26.605 },
  extraPersonalThread: { src: extraProjects, x: 20.799, y: 66.975 },
  extraProjectSearch: { src: extraProjects, x: 13.611, y: 14.568 },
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
  extraNewThread: { src: extraNewThread, x: 58.125, y: 86.105 },
  extraFilteredThread: { src: extraFiltered, x: 13.438, y: 31.111 },
  extraThreadOpened: { src: extraThreadOpened, x: 13.438, y: 31.111 },
  extraCommandInput: { src: extraCommandsEmpty, x: 50, y: 27.234 },
  extraCommandMatch: { src: extraCommands, x: 50, y: 34.765 },
  extraModelPicker: { src: extraModelPicker, x: 65.486, y: 46.637 },
  extraToolsScope: { src: extraMcp, x: 52.708, y: 35.079 },
  extraToolsInspect: { src: extraMcp, x: 52.708, y: 68.756 },
  extraScopeOptions: { src: extraToolScopes, x: 52.708, y: 41.975 },
  extraToolsOpened: { src: extraDiagnostics, x: 52.708, y: 68.756 },
  extraSkillOpen: { src: extraSkillBlank, x: 38.428, y: 51.101 },
  extraSkillPath: { src: extraSkillBlank, x: 52.708, y: 79.051 },
  extraSkillFolder: { src: extraSkills, x: 31.264, y: 83.866 },
  extraDesignInput: { src: extraDesigner, x: 58.125, y: 86.105 },
  extraDesignHandoff: { src: extraDesigner, x: 32.682, y: 46.786 },
  extraDesignDraft: { src: extraDesignDraft, x: 58.125, y: 86.111 },
  extraDesignProject: { src: extraHandoff, x: 49.931, y: 53.787 },
  extraDesignSent: { src: extraDesignSent, x: 58.125, y: 86.105 },
  extraLaunchTab: { src: extraTabs, x: 34.535, y: 67.407 },
  extraSourceTab: { src: extraTabs, x: 56.959, y: 67.407 },
  extraLaunchNew: { src: extraLaunch, x: 89.925, y: 15.37 },
  extraLaunchSaved: { src: extraLaunch, x: 32.396, y: 22.901 },
  extraLaunchPreview: { src: extraLaunch, x: 89.087, y: 27.778 },
  extraLaunchDialog: { src: extraLaunchDialog, x: 50, y: 53.603 },
  extraLaunchTyped: { src: extraLaunchTyped, x: 50, y: 53.603 },
  extraReadmeFile: { src: extraFiles, x: 83.472, y: 23.086 },
  extraAppTab: { src: extraFiles, x: 97.778, y: 26.667 },
  extraEditorInput: { src: extraEditorBlank, x: 86.616, y: 55.988 },
  extraEditorSave: { src: extraEditor, x: 95.145, y: 13.889 },
  extraEditorSaved: { src: extraEditorSaved, x: 77.874, y: 8.827 },
  extraCommitPick: { src: extraHistory, x: 35.996, y: 37.561 },
  extraRevert: { src: extraHistory, x: 56.686, y: 44.406 },
  extraRestore: { src: extraHistory, x: 70.153, y: 44.406 },
  extraSourceHub: { src: extraHistory, x: 36.932, y: 15.309 },
  extraIssues: { src: extraGithub, x: 38.767, y: 27.407 },
  extraSourcePr: { src: extraGithub, x: 90.773, y: 21.296 },
  extraIssuesList: { src: extraIssues, x: 38.767, y: 27.407 },
  extraPrDialog: { src: extraPrDialog, x: 57.882, y: 34.815 },
  extraExportChat: { src: extraThreadMenu, x: 72.778, y: 14.444 },
  extraCompactChat: { src: extraContext, x: 65.278, y: 86.235 },
  extraGoalMode: { src: extraModes, x: 57.569, y: 63.395 },
  extraGoalText: { src: extraGoalBlank, x: 59.514, y: 67.906 },
  extraGoalSave: { src: extraGoal, x: 62.987, y: 85.666 },
  extraGoalRun: { src: extraGoal, x: 69.352, y: 85.666 },
  extraPersonalProject: { src: extraPersonal, x: 33.665, y: 92.469 },
  extraPickProject: { src: extraPickProject, x: 38.819, y: 64.691 },
  extraPickedProject: { src: extraPickedProject, x: 33.665, y: 92.469 },
  extraUiTheme: { src: extraSettings, x: 70.994, y: 55.079 },
  extraUiLanguage: { src: extraSettings, x: 52.708, y: 35.203 },
  extraKeysTab: { src: extraSettings, x: 13.646, y: 30.494 },
  extraProviderTab: { src: extraSettings, x: 13.646, y: 36.296 },
  extraVoiceTab: { src: extraSettings, x: 13.646, y: 47.901 },
  extraToolsTab: { src: extraSettings, x: 13.646, y: 59.506 },
  extraSkillsTab: { src: extraSettings, x: 13.646, y: 71.111 },
  extraAboutTab: { src: extraSettings, x: 13.646, y: 82.716 },
  extraUiOptions: { src: extraLanguages, x: 52.708, y: 42.099 },
  extraThemeChanged: { src: extraTheme, x: 70.994, y: 55.079 },
  extraKeyChange: { src: extraKeys, x: 73.472, y: 36.975 },
  extraKeyRecord: { src: extraKeyRecord, x: 68.874, y: 36.975 },
  extraUpdateCheck: { src: extraAbout, x: 31.113, y: 59.03 },
  extraProviderAdd: { src: extraProviders, x: 74.543, y: 20.494 },
  extraProviderType: { src: extraConnection, x: 52.708, y: 24.709 },
  extraProviderAddress: { src: extraConnection, x: 52.708, y: 44.709 },
  extraProviderTypes: { src: extraProviderTypes, x: 52.708, y: 31.605 },
  extraProviderFormat: { src: extraProviderFields, x: 52.708, y: 54.709 },
  extraProviderSave: { src: extraProviderFields, x: 31.846, y: 82.363 },
  extraProviderFormats: { src: extraProviderFormats, x: 52.708, y: 33.58 },
  extraSshNew: { src: extraSsh, x: 66.528, y: 40.014 },
  extraSshProject: { src: extraSsh, x: 38.423, y: 61.395 },
  extraSshHost: { src: extraServer, x: 47.049, y: 50.239 },
  extraSshUser: { src: extraServerHost, x: 50, y: 58.634 },
  extraSshPath: { src: extraServerUser, x: 50, y: 67.029 },
  extraSshMethod: { src: extraServerPath, x: 50, y: 75.363 },
  extraSshOptions: { src: extraServerOptions, x: 50, y: 59.383 },
  extraRemoteProject: { src: extraRemoteProject, x: 58.125, y: 86.105 },
  extraPluginEnable: { src: extraPlugins, x: 63.859, y: 56.74 },
  extraPluginActive: { src: extraPluginActive, x: 63.628, y: 56.74 },
  extraVoiceLanguage: { src: extraSpeech, x: 52.708, y: 30.299 },
  extraVoiceChoice: { src: extraSpeech, x: 52.708, y: 56.383 },
  extraVoiceListen: { src: extraSpeech, x: 28.575, y: 80.457 },
  extraVoiceLanguages: { src: extraVoiceLanguages, x: 52.708, y: 46.173 },
  extraVoiceChoices: { src: extraVoiceChoices, x: 52.708, y: 58.642 }
}
