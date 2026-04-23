import { app, shell, BrowserWindow, ipcMain, Menu } from 'electron';
import { join } from 'node:path';
import { electronApp, optimizer, is } from '@electron-toolkit/utils';
import { initDatabase, closeDatabase } from '@main/db';
import { ProjectRepo } from '@main/db/repos/projectRepo';
import { ConnectionRepo } from '@main/db/repos/connectionRepo';
import { registerProjectHandlers } from '@main/ipc/projectHandlers';
import { registerConnectionHandlers } from '@main/ipc/connectionHandlers';
import { registerClaudeHandlers, closeAllSessions } from '@main/claude/bridge';
import { QueryHistoryRepo } from '@main/db/repos/queryHistoryRepo';
import { SessionRepo } from '@main/db/repos/sessionRepo';
import { LogSourceRepo } from '@main/db/repos/logSourceRepo';
import { registerDbViewerHandlers, closeAllDrivers } from '@main/ipc/dbViewerHandlers';
import { registerMessageHandlers } from '@main/ipc/messageHandlers';
import { registerLogHandlers, closeAllWatchers } from '@main/ipc/logHandlers';
import { registerSafetyHandlers } from '@main/ipc/safetyHandlers';
import { registerSafetyGateHandlers } from '@main/safety/safetyGate';
import { registerWebStateHandlers } from '@main/web/webState';
import { registerGitHandlers } from '@main/ipc/gitHandlers';
import { registerClaudeAuthHandlers } from '@main/ipc/claudeAuthHandlers';
import { setupPath } from '@main/utils/setupPath';
import { startMcpServer, stopMcpServer } from '@main/mcp-server/runner';
import { registerMcpToolHandlers } from '@main/mcp-server/handlers';
import { warmupPlaywrightMcp } from '@main/utils/playwrightWarmup';
import { migrateUserDataFolder, migrateKeytarService } from '@main/utils/migrateAppName';

function createWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    show: false,
    autoHideMenuBar: true,
    title: 'claude-studio',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  });

  mainWindow.on('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url);
    return { action: 'deny' };
  });

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }

  return mainWindow;
}

function setupDatabase(
  getMainWindow: () => BrowserWindow | null
): {
  projectRepo: ProjectRepo;
  connRepo: ConnectionRepo;
  logSourceRepo: LogSourceRepo;
  sessionRepo: SessionRepo;
} {
  const dbPath = join(app.getPath('userData'), 'data.db');
  // 개발 시 migrations는 프로젝트 루트 기준. 빌드 후에는 extraResources 처리 별도 필요.
  const migrationsDir = is.dev
    ? join(process.cwd(), 'src', 'main', 'db', 'migrations')
    : join(process.resourcesPath, 'migrations');
  const db = initDatabase(dbPath, migrationsDir);

  const projectRepo = new ProjectRepo(db);
  const connRepo = new ConnectionRepo(db);
  const historyRepo = new QueryHistoryRepo(db);
  const sessionRepo = new SessionRepo(db);
  const logSourceRepo = new LogSourceRepo(db);
  registerProjectHandlers(projectRepo);
  registerConnectionHandlers(connRepo, projectRepo);
  registerDbViewerHandlers(connRepo, historyRepo, getMainWindow);
  registerSafetyHandlers(connRepo);
  registerSafetyGateHandlers();
  registerWebStateHandlers();
  registerGitHandlers(projectRepo);
  registerMessageHandlers(sessionRepo);
  registerLogHandlers(logSourceRepo);
  return { projectRepo, connRepo, logSourceRepo, sessionRepo };
}

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.claude-studio');

  // 기본 메뉴바(File/Edit/View/Window/Help) 제거 — 본 앱은 자체 UI만 사용
  Menu.setApplicationMenu(null);

  // 앱 이름 변경 마이그레이션: claude-dev-studio → claude-studio
  // (옛 사용자 데이터·keytar 자동 이전, 신규 사용자는 no-op)
  migrateUserDataFolder();

  // Electron 앱의 PATH 보강 (npm global bin 등 누락 보완)
  await setupPath();

  // Playwright MCP 패키지 npx 캐시 사전 다운로드 (백그라운드, await X)
  warmupPlaywrightMcp();

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window);
  });

  // 기본 IPC
  ipcMain.handle('app:get-version', () => app.getVersion());

  // 메인 창 핸들. lazy 접근 함수로 전달 (DB/MCP 핸들러들은 ready-to-show 이전에 등록되므로 getter 필요).
  let mainWinRef: BrowserWindow | null = null;
  const getMainWindow = (): BrowserWindow | null => mainWinRef;

  // DB 초기화 + 도메인 IPC 등록
  const { projectRepo, connRepo, logSourceRepo, sessionRepo } = setupDatabase(getMainWindow);

  // keytar 마이그레이션 (DB 초기화 후 — connection IDs 알아야 함)
  void (async (): Promise<void> => {
    const allConnIds = projectRepo
      .list()
      .flatMap((p) => connRepo.listByProject(p.id))
      .map((c) => c.id);
    await migrateKeytarService(allConnIds);
  })();

  // claude-studio MCP HTTP 브리지 시작 + 도구 핸들러 등록 (FR-12)
  registerMcpToolHandlers({
    projectRepo,
    connRepo,
    logSourceRepo,
    getMainWindow
  });
  await startMcpServer();

  const win = createWindow();
  mainWinRef = win;
  if (win) {
    registerClaudeHandlers(win, projectRepo, connRepo, sessionRepo);
    registerClaudeAuthHandlers(win);
  }

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) {
      const w = createWindow();
      mainWinRef = w;
      if (w) {
        registerClaudeHandlers(w, projectRepo, connRepo, sessionRepo);
        registerClaudeAuthHandlers(w);
      }
    }
  });
});

app.on('window-all-closed', () => {
  closeAllSessions();
  closeAllDrivers();
  closeAllWatchers();
  stopMcpServer();
  closeDatabase();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
