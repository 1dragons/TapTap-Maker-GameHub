import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } from 'electron';
import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { getCommitDetail, getGitGraph } from './gitEngine';
import { scanAllProjects, scanSingleProject } from './scanner';
import {
  connectProjectToSop,
  createSopGameProject,
  deleteSopDraft,
  downloadSopFonts,
  getSopDraft,
  getSopLibrary,
  getSopProjectBoard,
  installSopSkill,
  listSopDrafts,
  readSopDocument,
  resolveSopAssetFile,
  resolveSopRoot,
  saveSopDraft,
  saveSopProjectBoard,
} from './sopEngine';
import { HubStore } from './store';
import { getStudioPulse } from './studioPulse';
import {
  fetchTapTapFeedback,
  listAiModels,
  summarizeFeedbackWithAi,
  testAiConnection,
} from './taptapFeedback';
import {
  RadarAutoRecorder,
  brainstormRadarIdeas,
  checkRadarTopicSaturation,
  deleteRadarIdea,
  fetchTapTapRadar,
  getCachedRadarData,
  saveRadarIdea,
} from './taptapRadar';
import {
  syncAllProjectsTapTapStats,
  syncSingleProjectTapTapStats,
} from './taptapStats';
import { getProjectTelemetry } from './telemetry';
import { applyAppUpdate, checkForUpdates } from './updater';
import {
  AiProviderConfig,
  AiReasoningEffort,
  AppSettings,
  BuildLogEntry,
  ProjectUserMeta,
  QuickNoteItem,
  RadarBrainstormRequest,
  RadarThemeIdea,
  RadarTopicCheckRequest,
  SopSkillInstallOptions,
  StageTodoItem,
  UpdateCheckResult,
} from './types';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'gamehub-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
    },
  },
  {
    scheme: 'gamehub-sop',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
    },
  },
]);

function hasUnsafePathChars(p: string): boolean {
  return !p || /[\0\r\n]/.test(p);
}

function isPathInsideDir(targetPath: string, baseDir: string): boolean {
  if (!targetPath || !baseDir) return false;
  const normTarget = path.resolve(targetPath).toLowerCase();
  const normBase = path.resolve(baseDir).toLowerCase();
  return normTarget === normBase || normTarget.startsWith(normBase + path.sep);
}

function isAllowedMediaFile(filePath: string): boolean {
  if (hasUnsafePathChars(filePath)) return false;
  const resolved = path.resolve(filePath);
  const state = store.getState();

  // 1. Inside any configured workspace root
  for (const root of state.roots || []) {
    if (isPathInsideDir(resolved, root)) return true;
  }

  // 2. Explicitly selected custom cover of any known project
  for (const meta of Object.values(state.projects || {})) {
    if (meta?.customCover && path.resolve(meta.customCover).toLowerCase() === resolved.toLowerCase()) {
      return true;
    }
  }

  // 3. Inside SOP root or local data directory
  const { rootPath: sopRoot } = resolveSopRoot(store);
  if (isPathInsideDir(resolved, sopRoot)) return true;
  if (isPathInsideDir(resolved, path.dirname(store.getDataFilePath()))) return true;

  return false;
}

const SAFE_OPENABLE_FILE_EXTS = new Set([
  '.html',
  '.htm',
  '.md',
  '.txt',
  '.json',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.svg',
  '.pdf',
  '.csv',
  '.lua',
]);

function isSafeOpenablePath(targetPath: string): string | null {
  if (hasUnsafePathChars(targetPath)) return null;
  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) return null;
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    return null;
  }
  if (stat.isDirectory()) return resolved;
  if (stat.isFile()) {
    const ext = path.extname(resolved).toLowerCase();
    if (SAFE_OPENABLE_FILE_EXTS.has(ext)) return resolved;
  }
  return null;
}

function resolveEditorExecutable(cmdName: 'cursor' | 'code' | 'trae'): string | null {
  try {
    const out = execFileSync('where.exe', [cmdName], {
      encoding: 'utf-8',
      timeout: 3000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const lines = out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s && fs.existsSync(s));
    if (lines.length === 0) return null;
    // Prefer direct .exe over .cmd wrapper so we never need cmd.exe shell parsing
    const directExe = lines.find((l) => l.toLowerCase().endsWith('.exe'));
    if (directExe) return directExe;
    // For VS Code / Cursor / Trae bin/*.cmd wrappers, check sibling parent GUI .exe
    const first = lines[0];
    const parentDir = path.resolve(path.dirname(first), '..');
    const exeNameMap: Record<typeof cmdName, string[]> = {
      cursor: ['Cursor.exe'],
      code: ['Code.exe'],
      trae: ['Trae.exe'],
    };
    for (const candidate of exeNameMap[cmdName]) {
      const full = path.join(parentDir, candidate);
      if (fs.existsSync(full)) return full;
    }
    return first;
  } catch {
    return null;
  }
}

function launchEditorSafe(exePath: string, targetDir: string): boolean {
  if (exePath.toLowerCase().endsWith('.exe')) {
    spawn(exePath, [targetDir], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref();
    return true;
  }
  // For .cmd wrappers: pass target path strictly via environment variable so cmd.exe never interprets metacharacters
  spawn('cmd.exe', ['/d', '/c', '"%GAMEHUB_EDITOR_BIN%" "%GAMEHUB_TARGET_DIR%"'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: {
      ...process.env,
      GAMEHUB_EDITOR_BIN: exePath,
      GAMEHUB_TARGET_DIR: targetDir,
    },
  }).unref();
  return true;
}

let mainWindow: BrowserWindow | null = null;
let store: HubStore;
let radarRecorder: RadarAutoRecorder | null = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function getAppIconPath(): string | undefined {
  const candidates = [
    path.join(__dirname, '..', 'build', 'icon.png'),
    path.join(process.resourcesPath || '', 'app.asar', 'build', 'icon.png'),
    path.join(process.resourcesPath || '', 'build', 'icon.png'),
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return undefined;
}

function createWindow(): void {
  const isDark = store.getState().theme === 'dark';

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 700,
    frame: false,
    backgroundColor: isDark ? '#0E1117' : '#F8FAFC',
    icon: getAppIconPath(),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('win:maximized-changed', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('win:maximized-changed', false);
  });

  // Security: prevent unexpected external navigation or popups inside the Electron window
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  const allowedOrigin = devUrl ? new URL(devUrl).origin : null;
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (allowedOrigin && targetUrl.startsWith(allowedOrigin)) return;
    if (targetUrl.startsWith('file://')) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(targetUrl)) {
      shell.openExternal(targetUrl).catch(() => {});
    }
  });

  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    const indexHtml = path.join(__dirname, '..', 'dist', 'index.html');
    mainWindow.loadFile(indexHtml);
  }
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  store = new HubStore();
  radarRecorder = new RadarAutoRecorder(store);
  radarRecorder.syncEnabled(Boolean(store.getState().settings.autoRecordRadarEvery20m));

  // Serve local game cover/icon images safely (strictly scoped to configured roots/covers/SOP)
  protocol.handle('gamehub-media', (request) => {
    try {
      const url = new URL(request.url);
      const filePath = url.searchParams.get('path');
      if (!filePath || !isAllowedMediaFile(filePath) || !fs.existsSync(filePath)) {
        return new Response('Forbidden', { status: 403 });
      }
      const ext = path.extname(filePath).toLowerCase();
      if (!['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.ico'].includes(ext)) {
        return new Response('Forbidden', { status: 403 });
      }
      return net.fetch(pathToFileURL(path.resolve(filePath)).toString());
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
  });

  // Serve local SOP library assets (fonts, study screenshots, licenses) safely
  protocol.handle('gamehub-sop', (request) => {
    try {
      const url = new URL(request.url);
      const rel = url.searchParams.get('rel') || '';
      const filePath = resolveSopAssetFile(store, rel);
      if (!filePath) {
        return new Response('Not Found', { status: 404 });
      }
      const ext = path.extname(filePath).toLowerCase();
      if (
        ![
          '.otf',
          '.ttf',
          '.woff',
          '.woff2',
          '.png',
          '.jpg',
          '.jpeg',
          '.webp',
          '.svg',
          '.json',
          '.md',
          '.txt',
          '.cs',
          '.csv',
        ].includes(ext)
      ) {
        return new Response('Forbidden', { status: 403 });
      }
      return net.fetch(pathToFileURL(filePath).toString());
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
  });

  // Hub IPC
  ipcMain.handle('hub:scanAll', () => scanAllProjects(store));
  ipcMain.handle('hub:refreshProject', (_e, projectPath: string, groupName?: string) =>
    scanSingleProject(
      { path: projectPath, folderName: path.basename(projectPath), groupName },
      store
    )
  );
  ipcMain.handle('hub:getGitGraph', (_e, projectPath: string, limit?: number) =>
    getGitGraph(projectPath, limit ?? 100)
  );
  ipcMain.handle('hub:getCommitDetail', (_e, projectPath: string, hash: string) =>
    getCommitDetail(projectPath, hash)
  );
  ipcMain.handle('hub:getProjectTelemetry', (_e, projectPath: string) =>
    getProjectTelemetry(projectPath)
  );
  ipcMain.handle('hub:getStudioPulse', () => getStudioPulse(store));
  ipcMain.handle('hub:getCachedRadar', () => getCachedRadarData(store));
  ipcMain.handle('hub:fetchRadar', (_e, options?: { force?: boolean }) =>
    fetchTapTapRadar(store, options || {}, (progress) => {
      mainWindow?.webContents.send('radar:fetch-progress', progress);
    })
  );
  ipcMain.handle('hub:brainstormRadarIdeas', (_e, req: RadarBrainstormRequest) =>
    brainstormRadarIdeas(store, req, (progress) => {
      mainWindow?.webContents.send('radar:brainstorm-progress', progress);
    })
  );
  ipcMain.handle('hub:checkRadarTopicSaturation', (_e, req: RadarTopicCheckRequest) =>
    checkRadarTopicSaturation(store, req)
  );
  ipcMain.handle('hub:saveRadarIdea', (_e, idea: RadarThemeIdea) => saveRadarIdea(store, idea));
  ipcMain.handle('hub:deleteRadarIdea', (_e, ideaId: string) => deleteRadarIdea(store, ideaId));
  ipcMain.handle('hub:getCachedTapTapFeedback', (_e, projectPath: string) =>
    store.getTapTapFeedback(projectPath)
  );
  ipcMain.handle(
    'hub:fetchTapTapStats',
    (_e, projectPath: string, appId: string | number, options?: { force?: boolean }) =>
      syncSingleProjectTapTapStats(store, projectPath, appId, options || {})
  );
  ipcMain.handle('hub:syncAllTapTapStats', (_e, options?: { force?: boolean }) =>
    syncAllProjectsTapTapStats(store, options || {}, (progress) => {
      mainWindow?.webContents.send('taptap:stats-progress', progress);
    })
  );
  ipcMain.handle(
    'hub:fetchTapTapFeedback',
    async (
      _e,
      projectPath: string,
      appId: string | number,
      options?: { forceFull?: boolean }
    ) => {
      const existing = store.getTapTapFeedback(projectPath);
      const res = await fetchTapTapFeedback(appId, {
        projectPath,
        existing,
        forceFull: Boolean(options?.forceFull),
        onProgress: (progress) => {
          mainWindow?.webContents.send('taptap:feedback-progress', progress);
        },
      });
      if (res.ok && res.data) {
        const saved = store.saveTapTapFeedback(projectPath, res.data);
        return { ok: true, data: saved };
      }
      return res;
    }
  );
  ipcMain.handle(
    'hub:summarizeTapTapFeedback',
    async (
      _e,
      projectPath: string,
      projectName: string,
      version?: string,
      scope?: 'all' | 'new',
      reasoningEffort?: AiReasoningEffort
    ) => {
      const cached = store.getTapTapFeedback(projectPath);
      if (!cached) {
        return { ok: false, error: '请先拉取该游戏的玩家评价与论坛数据' };
      }
      const res = await summarizeFeedbackWithAi(
        cached,
        projectName,
        version,
        store.getState().settings.ai,
        scope || 'all',
        reasoningEffort
      );
      if (res.ok && res.summary) {
        store.saveTapTapAiSummary(projectPath, res.summary);
      }
      return res;
    }
  );
  ipcMain.handle('hub:testAiConnection', (_e, config: AiProviderConfig) =>
    testAiConnection(config)
  );
  ipcMain.handle('hub:listAiModels', (_e, config: AiProviderConfig) =>
    listAiModels(config)
  );
  ipcMain.handle('hub:getSopLibrary', () => getSopLibrary(store));
  ipcMain.handle('hub:readSopDoc', (_e, absPath: string) => readSopDocument(store, absPath));
  ipcMain.handle('hub:openSopFolder', async () => {
    const { rootPath } = resolveSopRoot(store);
    if (rootPath && fs.existsSync(rootPath)) {
      await shell.openPath(rootPath);
    }
  });
  ipcMain.handle('hub:openSopAsset', async (_e, relPath: string) => {
    const abs = resolveSopAssetFile(store, relPath);
    if (!abs) return false;
    await shell.openPath(abs);
    return true;
  });
  ipcMain.handle('hub:connectProjectSop', (_e, projectPath: string, mode: 'new' | 'existing') =>
    connectProjectToSop(store, projectPath, mode)
  );
  ipcMain.handle('hub:getSopProjectBoard', (_e, projectPath: string) =>
    getSopProjectBoard(projectPath)
  );
  ipcMain.handle(
    'hub:saveSopProjectBoard',
    (_e, projectPath: string, board: import('./types').SopProjectBoard, syncMarkdown?: boolean) =>
      saveSopProjectBoard(store, projectPath, board, Boolean(syncMarkdown))
  );
  ipcMain.handle('hub:listSopDrafts', () => listSopDrafts(store));
  ipcMain.handle('hub:getSopDraft', (_e, draftId: string) => getSopDraft(store, draftId));
  ipcMain.handle(
    'hub:saveSopDraft',
    (_e, draftId: string, board: import('./types').SopProjectBoard) =>
      saveSopDraft(store, draftId, board)
  );
  ipcMain.handle('hub:deleteSopDraft', (_e, draftId: string) => deleteSopDraft(store, draftId));
  ipcMain.handle(
    'hub:createSopGameProject',
    (_e, options: import('./types').SopCreateGameOptions) => createSopGameProject(store, options)
  );
  ipcMain.handle('hub:installSopSkill', (_e, options?: SopSkillInstallOptions) =>
    installSopSkill(store, options)
  );
  ipcMain.handle('hub:downloadSopFonts', () =>
    downloadSopFonts(store, (progress) => {
      mainWindow?.webContents.send('sop:font-download-progress', progress);
    })
  );

  ipcMain.handle('hub:getState', () => store.getState());
  ipcMain.handle('hub:setTheme', (_e, theme: 'dark' | 'light') => store.setTheme(theme));
  ipcMain.handle('hub:updateSettings', (_e, patch: Partial<AppSettings>) => {
    const updated = store.updateSettings(patch);
    if (patch.autoRecordRadarEvery20m !== undefined) {
      radarRecorder?.syncEnabled(Boolean(updated.settings.autoRecordRadarEvery20m));
    }
    return updated;
  });
  ipcMain.handle('hub:getLoginStartup', () => {
    try {
      return app.getLoginItemSettings().openAtLogin;
    } catch {
      return false;
    }
  });
  ipcMain.handle('hub:setLoginStartup', (_e, enabled: boolean) => {
    try {
      app.setLoginItemSettings({ openAtLogin: enabled });
      return app.getLoginItemSettings().openAtLogin;
    } catch {
      return false;
    }
  });
  ipcMain.handle('hub:getAppVersion', () => app.getVersion());
  ipcMain.handle('hub:checkForUpdates', () => checkForUpdates());
  ipcMain.handle('hub:applyAppUpdate', (_e, info: UpdateCheckResult) =>
    applyAppUpdate(store, info, (progress) => {
      mainWindow?.webContents.send('hub:update-progress', progress);
    })
  );
  ipcMain.handle('hub:getDataPath', () => store.getDataFilePath());
  ipcMain.handle('hub:exportBackup', async () => {
    if (!mainWindow) return null;
    const today = new Date().toISOString().slice(0, 10);
    const res = await dialog.showSaveDialog(mainWindow, {
      title: '导出 GameHub 配置与数据备份',
      defaultPath: `GameHub-Backup-${today}.json`,
      filters: [{ name: 'JSON 备份文件', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, JSON.stringify(store.getState(), null, 2), 'utf-8');
    return res.filePath;
  });
  ipcMain.handle('hub:importBackup', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '导入 GameHub 备份文件',
      properties: ['openFile'],
      filters: [{ name: 'JSON 备份文件', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    const raw = fs.readFileSync(res.filePaths[0], 'utf-8');
    return store.replaceStateFromBackup(raw);
  });
  ipcMain.handle('hub:addRoot', (_e, rootPath: string) => store.addRoot(rootPath));
  ipcMain.handle('hub:removeRoot', (_e, rootPath: string) => store.removeRoot(rootPath));
  ipcMain.handle('hub:setGlobalNotes', (_e, notes: QuickNoteItem[]) => store.setGlobalNotes(notes));

  ipcMain.handle('hub:updateProjectMeta', (_e, projectPath: string, patch: Partial<ProjectUserMeta>) =>
    store.updateProjectMeta(projectPath, patch)
  );
  ipcMain.handle('hub:removeProjectsFromHub', (_e, projectPaths: string[]) =>
    store.removeProjectsFromHub(projectPaths)
  );
  ipcMain.handle('hub:restoreRemovedProjects', (_e, projectPaths?: string[]) =>
    store.restoreRemovedProjects(projectPaths)
  );
  ipcMain.handle('hub:setProjectTodos', (_e, projectPath: string, todos: StageTodoItem[]) =>
    store.setProjectTodos(projectPath, todos)
  );
  ipcMain.handle('hub:setProjectNotes', (_e, projectPath: string, notes: QuickNoteItem[]) =>
    store.setProjectNotes(projectPath, notes)
  );
  ipcMain.handle(
    'hub:addBuildLog',
    (_e, projectPath: string, entry: Omit<BuildLogEntry, 'id' | 'timestamp' | 'source'>) =>
      store.addBuildLog(projectPath, entry)
  );
  ipcMain.handle('hub:deleteBuildLog', (_e, projectPath: string, logId: string) =>
    store.deleteBuildLog(projectPath, logId)
  );

  ipcMain.handle('hub:pickFolder', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory'],
      title: '选择游戏项目根目录',
    });
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle('hub:pickImage', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      title: '选择自定义封面图',
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    return res.canceled ? null : res.filePaths[0] || null;
  });

  ipcMain.handle('hub:openFolder', async (_e, targetPath: string) => {
    const safePath = isSafeOpenablePath(targetPath);
    if (safePath) {
      await shell.openPath(safePath);
    }
  });

  ipcMain.handle('hub:openTerminal', (_e, targetPath: string) => {
    if (hasUnsafePathChars(targetPath)) return;
    const resolved = path.resolve(targetPath);
    try {
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) return;
    } catch {
      return;
    }
    // Pass target directory exclusively via environment variable to eliminate shell injection
    spawn(
      'cmd.exe',
      ['/d', '/c', 'start', '""', 'powershell.exe', '-NoExit', '-Command', 'Set-Location -LiteralPath $env:GAMEHUB_TERM_CWD'],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: { ...process.env, GAMEHUB_TERM_CWD: resolved },
      }
    ).unref();
  });

  ipcMain.handle('hub:openEditor', (_e, targetPath: string) => {
    if (hasUnsafePathChars(targetPath)) return false;
    const resolved = path.resolve(targetPath);
    try {
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) return false;
    } catch {
      return false;
    }
    const pref = store.getState().settings.preferredEditor || 'auto';
    const order: ('cursor' | 'code' | 'trae')[] =
      pref === 'cursor'
        ? ['cursor']
        : pref === 'code'
        ? ['code']
        : pref === 'trae'
        ? ['trae']
        : ['cursor', 'code', 'trae'];

    for (const editor of order) {
      const exe = resolveEditorExecutable(editor);
      if (exe) {
        return launchEditorSafe(exe, resolved);
      }
    }
    shell.openPath(resolved).catch(() => {});
    return true;
  });

  ipcMain.handle('hub:openExternal', async (_e, url: string) => {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
      await shell.openExternal(parsed.toString());
      return true;
    } catch {
      return false;
    }
  });

  // Window controls
  ipcMain.handle('win:minimize', () => mainWindow?.minimize());
  ipcMain.handle('win:maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    }
    mainWindow.maximize();
    return true;
  });
  ipcMain.handle('win:close', () => mainWindow?.close());
  ipcMain.handle('win:isMaximized', () => mainWindow?.isMaximized() ?? false);

  createWindow();
});

app.on('before-quit', () => {
  radarRecorder?.stop();
});

app.on('window-all-closed', () => {
  radarRecorder?.stop();
  app.quit();
});
