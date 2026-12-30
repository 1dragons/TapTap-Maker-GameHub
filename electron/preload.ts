import { contextBridge, ipcRenderer, webUtils } from 'electron';
import {
  AiConnectionTestResult,
  AiFeedbackSummarizeResult,
  AiModelsListResult,
  AiProviderConfig,
  AiReasoningEffort,
  AppSettings,
  BuildLogEntry,
  CommitDetailData,
  GitGraphData,
  HubPersistedState,
  ProjectCardData,
  ProjectTelemetry,
  ProjectUserMeta,
  QuickNoteItem,
  RadarBrainstormProgress,
  RadarBrainstormRequest,
  RadarBrainstormResult,
  RadarCacheData,
  RadarFetchProgress,
  RadarFetchResult,
  RadarThemeIdea,
  RadarTopicCheckRequest,
  RadarTopicCheckResult,
  SopBoardSaveResult,
  SopConnectResult,
  SopCreateGameOptions,
  SopCreateGameResult,
  SopDraftSummary,
  SopFontDownloadProgress,
  SopLibraryData,
  SopProjectBoard,
  SopSkillInstallOptions,
  SopSkillInstallResult,
  StageTodoItem,
  StudioPulseData,
  TapTapFeedbackFetchResult,
  TapTapFeedbackProgress,
  TapTapFeedbackSnapshot,
  TapTapStatsBatchProgress,
  TapTapStatsBatchResult,
  TapTapStatsFetchResult,
  UpdateApplyResult,
  UpdateCheckResult,
  UpdateDownloadProgress,
} from './types';

const api = {
  scanAll: (): Promise<ProjectCardData[]> => ipcRenderer.invoke('hub:scanAll'),
  refreshProject: (projectPath: string, groupName?: string): Promise<ProjectCardData> =>
    ipcRenderer.invoke('hub:refreshProject', projectPath, groupName),
  getGitGraph: (projectPath: string, limit?: number): Promise<GitGraphData> =>
    ipcRenderer.invoke('hub:getGitGraph', projectPath, limit),
  getCommitDetail: (projectPath: string, hash: string): Promise<CommitDetailData | null> =>
    ipcRenderer.invoke('hub:getCommitDetail', projectPath, hash),
  getProjectTelemetry: (projectPath: string): Promise<ProjectTelemetry> =>
    ipcRenderer.invoke('hub:getProjectTelemetry', projectPath),
  getStudioPulse: (): Promise<StudioPulseData> => ipcRenderer.invoke('hub:getStudioPulse'),
  getCachedRadar: (): Promise<RadarCacheData> => ipcRenderer.invoke('hub:getCachedRadar'),
  fetchRadar: (options?: { force?: boolean }): Promise<RadarFetchResult> =>
    ipcRenderer.invoke('hub:fetchRadar', options),
  onRadarProgress: (cb: (p: RadarFetchProgress) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, p: RadarFetchProgress) => cb(p);
    ipcRenderer.on('radar:fetch-progress', listener);
    return () => ipcRenderer.removeListener('radar:fetch-progress', listener);
  },
  brainstormRadarIdeas: (req: RadarBrainstormRequest): Promise<RadarBrainstormResult> =>
    ipcRenderer.invoke('hub:brainstormRadarIdeas', req),
  onRadarBrainstormProgress: (cb: (p: RadarBrainstormProgress) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, p: RadarBrainstormProgress) => cb(p);
    ipcRenderer.on('radar:brainstorm-progress', listener);
    return () => ipcRenderer.removeListener('radar:brainstorm-progress', listener);
  },
  checkRadarTopicSaturation: (req: RadarTopicCheckRequest): Promise<RadarTopicCheckResult> =>
    ipcRenderer.invoke('hub:checkRadarTopicSaturation', req),
  saveRadarIdea: (idea: RadarThemeIdea): Promise<RadarThemeIdea[]> =>
    ipcRenderer.invoke('hub:saveRadarIdea', idea),
  deleteRadarIdea: (ideaId: string): Promise<RadarThemeIdea[]> =>
    ipcRenderer.invoke('hub:deleteRadarIdea', ideaId),
  getCachedTapTapFeedback: (projectPath: string): Promise<TapTapFeedbackSnapshot | null> =>
    ipcRenderer.invoke('hub:getCachedTapTapFeedback', projectPath),
  fetchTapTapStats: (
    projectPath: string,
    appId: string | number,
    options?: { force?: boolean }
  ): Promise<TapTapStatsFetchResult> =>
    ipcRenderer.invoke('hub:fetchTapTapStats', projectPath, appId, options),
  syncAllTapTapStats: (options?: { force?: boolean }): Promise<TapTapStatsBatchResult> =>
    ipcRenderer.invoke('hub:syncAllTapTapStats', options),
  onTapTapStatsProgress: (cb: (p: TapTapStatsBatchProgress) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, p: TapTapStatsBatchProgress) => cb(p);
    ipcRenderer.on('taptap:stats-progress', listener);
    return () => ipcRenderer.removeListener('taptap:stats-progress', listener);
  },
  fetchTapTapFeedback: (
    projectPath: string,
    appId: string | number,
    options?: { forceFull?: boolean }
  ): Promise<TapTapFeedbackFetchResult> =>
    ipcRenderer.invoke('hub:fetchTapTapFeedback', projectPath, appId, options),
  onTapTapFeedbackProgress: (cb: (p: TapTapFeedbackProgress) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, p: TapTapFeedbackProgress) => cb(p);
    ipcRenderer.on('taptap:feedback-progress', listener);
    return () => ipcRenderer.removeListener('taptap:feedback-progress', listener);
  },
  summarizeTapTapFeedback: (
    projectPath: string,
    projectName: string,
    version?: string,
    scope?: 'all' | 'new',
    reasoningEffort?: AiReasoningEffort
  ): Promise<AiFeedbackSummarizeResult> =>
    ipcRenderer.invoke(
      'hub:summarizeTapTapFeedback',
      projectPath,
      projectName,
      version,
      scope,
      reasoningEffort
    ),
  testAiConnection: (config: AiProviderConfig): Promise<AiConnectionTestResult> =>
    ipcRenderer.invoke('hub:testAiConnection', config),
  listAiModels: (config: AiProviderConfig): Promise<AiModelsListResult> =>
    ipcRenderer.invoke('hub:listAiModels', config),
  getSopLibrary: (): Promise<SopLibraryData> => ipcRenderer.invoke('hub:getSopLibrary'),
  readSopDoc: (absPath: string): Promise<string> => ipcRenderer.invoke('hub:readSopDoc', absPath),
  openSopFolder: (): Promise<void> => ipcRenderer.invoke('hub:openSopFolder'),
  openSopAsset: (relPath: string): Promise<boolean> => ipcRenderer.invoke('hub:openSopAsset', relPath),
  connectProjectSop: (projectPath: string, mode: 'new' | 'existing'): Promise<SopConnectResult> =>
    ipcRenderer.invoke('hub:connectProjectSop', projectPath, mode),
  getSopProjectBoard: (projectPath: string): Promise<SopProjectBoard> =>
    ipcRenderer.invoke('hub:getSopProjectBoard', projectPath),
  saveSopProjectBoard: (
    projectPath: string,
    board: SopProjectBoard,
    syncMarkdown?: boolean
  ): Promise<SopBoardSaveResult> =>
    ipcRenderer.invoke('hub:saveSopProjectBoard', projectPath, board, syncMarkdown),
  listSopDrafts: (): Promise<SopDraftSummary[]> => ipcRenderer.invoke('hub:listSopDrafts'),
  getSopDraft: (draftId: string): Promise<SopProjectBoard> =>
    ipcRenderer.invoke('hub:getSopDraft', draftId),
  saveSopDraft: (draftId: string, board: SopProjectBoard): Promise<SopBoardSaveResult> =>
    ipcRenderer.invoke('hub:saveSopDraft', draftId, board),
  deleteSopDraft: (draftId: string): Promise<boolean> =>
    ipcRenderer.invoke('hub:deleteSopDraft', draftId),
  createSopGameProject: (options: SopCreateGameOptions): Promise<SopCreateGameResult> =>
    ipcRenderer.invoke('hub:createSopGameProject', options),
  installSopSkill: (options?: SopSkillInstallOptions): Promise<SopSkillInstallResult> =>
    ipcRenderer.invoke('hub:installSopSkill', options),
  downloadSopFonts: (): Promise<{ ok: boolean; installed: number; total: number; error?: string }> =>
    ipcRenderer.invoke('hub:downloadSopFonts'),
  onSopFontProgress: (cb: (p: SopFontDownloadProgress) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, p: SopFontDownloadProgress) => cb(p);
    ipcRenderer.on('sop:font-download-progress', listener);
    return () => ipcRenderer.removeListener('sop:font-download-progress', listener);
  },

  getState: (): Promise<HubPersistedState> => ipcRenderer.invoke('hub:getState'),
  setTheme: (theme: 'dark' | 'light'): Promise<HubPersistedState> =>
    ipcRenderer.invoke('hub:setTheme', theme),
  updateSettings: (patch: Partial<AppSettings>): Promise<HubPersistedState> =>
    ipcRenderer.invoke('hub:updateSettings', patch),
  getLoginStartup: (): Promise<boolean> => ipcRenderer.invoke('hub:getLoginStartup'),
  setLoginStartup: (enabled: boolean): Promise<boolean> =>
    ipcRenderer.invoke('hub:setLoginStartup', enabled),
  getAppVersion: (): Promise<string> => ipcRenderer.invoke('hub:getAppVersion'),
  checkForUpdates: (): Promise<UpdateCheckResult> => ipcRenderer.invoke('hub:checkForUpdates'),
  applyAppUpdate: (info: UpdateCheckResult): Promise<UpdateApplyResult> =>
    ipcRenderer.invoke('hub:applyAppUpdate', info),
  onUpdateProgress: (cb: (p: UpdateDownloadProgress) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, p: UpdateDownloadProgress) => cb(p);
    ipcRenderer.on('hub:update-progress', listener);
    return () => ipcRenderer.removeListener('hub:update-progress', listener);
  },
  getDataPath: (): Promise<string> => ipcRenderer.invoke('hub:getDataPath'),
  exportBackup: (): Promise<string | null> => ipcRenderer.invoke('hub:exportBackup'),
  importBackup: (): Promise<HubPersistedState | null> => ipcRenderer.invoke('hub:importBackup'),
  addRoot: (rootPath: string): Promise<HubPersistedState> =>
    ipcRenderer.invoke('hub:addRoot', rootPath),
  removeRoot: (rootPath: string): Promise<HubPersistedState> =>
    ipcRenderer.invoke('hub:removeRoot', rootPath),
  setGlobalNotes: (notes: QuickNoteItem[]): Promise<HubPersistedState> =>
    ipcRenderer.invoke('hub:setGlobalNotes', notes),

  updateProjectMeta: (projectPath: string, patch: Partial<ProjectUserMeta>): Promise<ProjectUserMeta> =>
    ipcRenderer.invoke('hub:updateProjectMeta', projectPath, patch),
  removeProjectsFromHub: (projectPaths: string[]): Promise<HubPersistedState> =>
    ipcRenderer.invoke('hub:removeProjectsFromHub', projectPaths),
  restoreRemovedProjects: (projectPaths?: string[]): Promise<HubPersistedState> =>
    ipcRenderer.invoke('hub:restoreRemovedProjects', projectPaths),
  setProjectTodos: (projectPath: string, todos: StageTodoItem[]): Promise<ProjectUserMeta> =>
    ipcRenderer.invoke('hub:setProjectTodos', projectPath, todos),
  setProjectNotes: (projectPath: string, notes: QuickNoteItem[]): Promise<ProjectUserMeta> =>
    ipcRenderer.invoke('hub:setProjectNotes', projectPath, notes),
  addBuildLog: (
    projectPath: string,
    entry: Omit<BuildLogEntry, 'id' | 'timestamp' | 'source'>
  ): Promise<ProjectUserMeta> => ipcRenderer.invoke('hub:addBuildLog', projectPath, entry),
  deleteBuildLog: (projectPath: string, logId: string): Promise<ProjectUserMeta> =>
    ipcRenderer.invoke('hub:deleteBuildLog', projectPath, logId),

  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('hub:pickFolder'),
  pickImage: (): Promise<string | null> => ipcRenderer.invoke('hub:pickImage'),
  getFilePath: (file: File): string => webUtils.getPathForFile(file),
  openFolder: (targetPath: string): Promise<void> => ipcRenderer.invoke('hub:openFolder', targetPath),
  openTerminal: (targetPath: string): Promise<void> => ipcRenderer.invoke('hub:openTerminal', targetPath),
  openEditor: (targetPath: string): Promise<boolean> => ipcRenderer.invoke('hub:openEditor', targetPath),
  openExternal: (url: string): Promise<boolean> => ipcRenderer.invoke('hub:openExternal', url),

  winMinimize: (): Promise<void> => ipcRenderer.invoke('win:minimize'),
  winMaximize: (): Promise<boolean> => ipcRenderer.invoke('win:maximize'),
  winClose: (): Promise<void> => ipcRenderer.invoke('win:close'),
  winIsMaximized: (): Promise<boolean> => ipcRenderer.invoke('win:isMaximized'),
  onWindowState: (cb: (maximized: boolean) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, maximized: boolean) => cb(maximized);
    ipcRenderer.on('win:maximized-changed', listener);
    return () => ipcRenderer.removeListener('win:maximized-changed', listener);
  },
};

contextBridge.exposeInMainWorld('gameHub', api);

export type GameHubApi = typeof api;
