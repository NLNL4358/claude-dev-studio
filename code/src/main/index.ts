import { app, shell, BrowserWindow, ipcMain } from 'electron';
import { join } from 'node:path';
import { electronApp, optimizer, is } from '@electron-toolkit/utils';
import { initDatabase, closeDatabase } from '@main/db';
import { ProjectRepo } from '@main/db/repos/projectRepo';
import { ConnectionRepo } from '@main/db/repos/connectionRepo';
import { registerProjectHandlers } from '@main/ipc/projectHandlers';
import { registerConnectionHandlers } from '@main/ipc/connectionHandlers';

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    show: false,
    autoHideMenuBar: false,
    title: 'claude-dev-studio',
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
}

function setupDatabase(): void {
  const dbPath = join(app.getPath('userData'), 'data.db');
  // 개발 시 migrations는 프로젝트 루트 기준. 빌드 후에는 extraResources 처리 별도 필요.
  const migrationsDir = is.dev
    ? join(process.cwd(), 'src', 'main', 'db', 'migrations')
    : join(process.resourcesPath, 'migrations');
  const db = initDatabase(dbPath, migrationsDir);

  const projectRepo = new ProjectRepo(db);
  const connRepo = new ConnectionRepo(db);
  registerProjectHandlers(projectRepo);
  registerConnectionHandlers(connRepo, projectRepo);
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.claude-dev-studio');

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window);
  });

  // 기본 IPC
  ipcMain.handle('app:get-version', () => app.getVersion());

  // DB 초기화 + 도메인 IPC 등록
  setupDatabase();

  createWindow();

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  closeDatabase();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
