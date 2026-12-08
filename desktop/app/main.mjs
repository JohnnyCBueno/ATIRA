import { app, BrowserWindow, dialog, ipcMain, Menu, safeStorage, shell, Tray } from 'electron';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEncryptedObservations, rewriteEncryptedObservations } from '../collector/encrypted-observation-store.mjs';
import { createEncryptedRepositoryStore, readEncryptedRepositoryState, writeEncryptedRepositoryState } from './encrypted-repository.mjs';
import { WINDOWS_BACKGROUND_ARGUMENT, windowsLoginItemOptions } from './login-item.mjs';
import { squirrelEventAction } from './squirrel-events.mjs';
import { DESKTOP_CONTENT_SECURITY_POLICY, isSafeExternalUrl, isTrustedRendererUrl, validateCollectorReadPath, validateRepositorySnapshot } from './bridge-policy.mjs';
import { loadOrCreateDesktopIdentity } from '../collector/device-identity.mjs';
import { createDeviceSyncService } from './device-sync-service.mjs';

const squirrelEventHandled = handleSquirrelEvent();

const isDevelopment = process.argv.includes('--dev');
const isBackgroundLaunch = process.argv.includes(WINDOWS_BACKGROUND_ARGUMENT);
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const iconPath = path.join(appRoot, 'assets', 'icon.png');
const desktopUrl = isDevelopment ? 'http://localhost:8081' : 'http://127.0.0.1:43124';
let mainWindow = null;
let tray = null;
let staticServer = null;
let collectorProcess = null;
let collectorControlToken = null;
let collectorPaused = false;
let launchAtLogin = false;
let isQuitting = false;
let shutdownStarted = false;
let collectorRestartTimer = null;
let collectorRestartAttempts = 0;
let repositoryStore = null;

if (!squirrelEventHandled) {
  const ownsInstance = app.requestSingleInstanceLock();
  if (!ownsInstance) app.quit();

  app.setAppUserModelId('com.squirrel.ATIRA.ATIRA');

  app.on('second-instance', () => showWindow());
  app.on('before-quit', (event) => {
    isQuitting = true;
    if (shutdownStarted) return;
    event.preventDefault();
    shutdownStarted = true;
    void shutdownOwnedServices().finally(() => app.exit(0));
  });

  app.whenReady().then(async () => {
    registerDesktopBridge();
    if (!isDevelopment) staticServer = await startStaticServer(path.join(appRoot, 'dist'), 43124);
    collectorPaused = await readCollectorPauseState();
    launchAtLogin = await readLaunchAtLoginPreference();
    applyLaunchAtLoginSetting();
    await startCollector();
    createTray();
    if (!isBackgroundLaunch) createWindow();
  });

  app.on('activate', () => showWindow());
  app.on('window-all-closed', () => {
    // The tray owns the app lifecycle on Windows so passive collection can continue.
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    title: 'ATIRA',
    width: isDevelopment ? 1440 : 1380,
    height: 900,
    minWidth: 980,
    minHeight: 680,
    backgroundColor: '#F5F1E9',
    icon: iconPath,
    show: isDevelopment,
    webPreferences: {
      preload: path.join(appRoot, 'desktop', 'app', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });
  mainWindow.removeMenu();
  mainWindow.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  if (isDevelopment) {
    mainWindow.webContents.on('before-input-event', (event, input) => {
      const key = input.key.toLowerCase();
      if (input.type === 'keyDown' && (input.key === 'F5' || ((input.control || input.meta) && key === 'r'))) {
        event.preventDefault();
        mainWindow?.webContents.reloadIgnoringCache();
      } else if (input.type === 'keyDown' && (input.key === 'F12' || ((input.control || input.meta) && input.shift && key === 'i'))) {
        event.preventDefault();
        mainWindow?.webContents.toggleDevTools();
      }
    });
  } else {
    mainWindow.webContents.on('before-input-event', (event, input) => {
      const key = input.key.toLowerCase();
      if (input.type === 'keyDown' && (input.key === 'F12' || ((input.control || input.meta) && input.shift && key === 'i'))) {
        event.preventDefault();
      }
    });
  }
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedRendererUrl(url, desktopUrl)) event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    mainWindow?.focus();
  });
  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    mainWindow?.hide();
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  void mainWindow.loadURL(desktopUrl);
}

function showWindow() {
  if (!mainWindow) createWindow();
  mainWindow?.show();
  mainWindow?.focus();
}

function createTray() {
  tray = new Tray(iconPath);
  tray.setToolTip('ATIRA · private life timeline');
  tray.on('double-click', () => showWindow());
  rebuildTrayMenu();
}

function rebuildTrayMenu() {
  const collectionLabel = collectorPaused ? 'Resume desktop collection' : 'Pause desktop collection';
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open ATIRA', click: () => showWindow() },
    { type: 'separator' },
    {
      label: collectionLabel,
      click: async () => {
        collectorPaused = !collectorPaused;
        await writeCollectorPauseState(collectorPaused);
        if (collectorPaused) await stopCollector();
        else await startCollector();
        rebuildTrayMenu();
      },
    },
    { label: 'Window titles: Off', enabled: false },
    { type: 'separator' },
    { label: 'Quit ATIRA', click: () => { isQuitting = true; app.quit(); } },
  ]));
}

async function startCollector() {
  if (process.platform !== 'win32' || collectorPaused || collectorProcess) return;
  if (collectorRestartTimer) {
    clearTimeout(collectorRestartTimer);
    collectorRestartTimer = null;
  }
  const collectorPath = path.join(appRoot, 'desktop', 'collector', 'collector.mjs');
  const dataDirectory = path.join(app.getPath('userData'), 'collector');
  const existingCompanion = await inspectRunningCompanion();
  if (existingCompanion) {
    if (isDevelopment && !existingCompanion.authenticationRequired) return;
    const reclaimed = await reclaimOrphanedCollector(dataDirectory);
    if (!reclaimed) {
      console.error('[ATIRA desktop] Port 43123 is occupied by an unowned collector; retrying shortly.');
      scheduleCollectorRestart();
      return;
    }
  }
  const encryptionKey = await loadOrCreateCollectorKey();
  collectorControlToken = randomBytes(32).toString('base64url');
  collectorProcess = spawn(process.execPath, [collectorPath, '--data-dir', dataDirectory, '--control-token', collectorControlToken, ...(isDevelopment ? ['--allow-dev-browser'] : [])], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ATIRA_COLLECTOR_ENCRYPTION_KEY: encryptionKey },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  collectorProcess.stdout.on('data', (data) => console.log(String(data).trim()));
  collectorProcess.stderr.on('data', (data) => console.error(String(data).trim()));
  const launchedAt = Date.now();
  collectorProcess.on('exit', () => {
    collectorProcess = null;
    collectorControlToken = null;
    rebuildTrayMenu();
    if (isQuitting || collectorPaused) return;
    if (Date.now() - launchedAt > 60_000) collectorRestartAttempts = 0;
    scheduleCollectorRestart();
  });
}

function scheduleCollectorRestart() {
  if (isQuitting || collectorPaused || collectorRestartTimer) return;
  const delay = Math.min(30_000, 1_000 * (2 ** Math.min(collectorRestartAttempts, 5)));
  collectorRestartAttempts = Math.min(collectorRestartAttempts + 1, 5);
  collectorRestartTimer = setTimeout(() => {
    collectorRestartTimer = null;
    void startCollector();
  }, delay);
}

function registerDesktopBridge() {
  // Every handler is restricted to this window's trusted, top-level renderer.
  const handle = (channel, callback) => ipcMain.handle(channel, (event, ...args) => {
    if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== event.sender.mainFrame || !isTrustedRendererUrl(event.senderFrame.url, desktopUrl)) throw new Error('Untrusted desktop bridge caller.');
    return callback(event, ...args);
  });
  handle('repository:read', () => readEncryptedRepository());
  handle('repository:write', (_event, state) => { validateRepositorySnapshot(state); return enqueueRepositoryWrite(state); });
  handle('collector:status', () => ({ paused: collectorPaused, running: Boolean(collectorProcess), launchAtLogin }));
  handle('collector:read', async (_event, input) => {
    const pathname = validateCollectorReadPath(input);
    const response = await fetch(`http://127.0.0.1:43123${pathname}`, {
      headers: collectorControlToken ? { Authorization: `Bearer ${collectorControlToken}` } : {},
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw new Error(`Collector request returned ${response.status}.`);
    return response.json();
  });
  handle('collector:set-paused', async (_event, paused) => {
    if (typeof paused !== 'boolean') throw new Error('Pause must be a boolean.');
    collectorPaused = Boolean(paused);
    await writeCollectorPauseState(collectorPaused);
    if (collectorPaused) await stopCollector();
    else await startCollector();
    rebuildTrayMenu();
    return { paused: collectorPaused, running: Boolean(collectorProcess), launchAtLogin };
  });
  handle('collector:set-launch-at-login', async (_event, enabled) => {
    if (typeof enabled !== 'boolean') throw new Error('Startup preference must be a boolean.');
    launchAtLogin = Boolean(enabled);
    await writeLaunchAtLoginPreference(launchAtLogin);
    applyLaunchAtLoginSetting();
    return { paused: collectorPaused, running: Boolean(collectorProcess), launchAtLogin };
  });
  handle('collector:delete', async (_event, range) => {
    if (!['7d', '30d', 'all'].includes(range)) throw new Error('Unsupported deletion range.');
    if (collectorProcess && collectorControlToken) {
      const response = await fetch('http://127.0.0.1:43123/control/delete', {
        method: 'POST',
        headers: { Authorization: `Bearer ${collectorControlToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ range }),
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) throw new Error(`Collector deletion returned ${response.status}.`);
      return response.json();
    }
    return deletePackagedCollectorHistory(range);
  });
  handle('collector:browser-pairing-code', () => collectorControlRequest('/control/browser-pairing-code'));
  handle('collector:browser-unpair', () => collectorControlRequest('/control/browser-unpair'));
  handle('collector:huawei-disconnect', () => collectorControlRequest('/control/huawei-disconnect'));
  const sync = createDeviceSyncService({
    identity: () => loadOrCreateDesktopIdentity(path.join(app.getPath('userData'), 'collector')),
    readSettings: async () => {
      const result = await readEncryptedRepositoryState(await deviceSyncStorage());
      return result?.state ?? null;
    },
    writeSettings: async (state) => writeEncryptedRepositoryState({ ...await deviceSyncStorage(), state, mirrorBackup: true }),
    readRepository: () => readEncryptedRepository(),
    chooseExport: async () => {
      const result = await dialog.showSaveDialog(mainWindow, { title: 'Export encrypted ATIRA device history', defaultPath: 'ATIRA-device.atira-sync', filters: [{ name: 'Encrypted ATIRA sync', extensions: ['atira-sync'] }] });
      return result.canceled ? null : result.filePath;
    },
    chooseImport: async () => {
      const result = await dialog.showOpenDialog(mainWindow, { title: 'Import encrypted ATIRA device history', properties: ['openFile'], filters: [{ name: 'Encrypted ATIRA sync', extensions: ['atira-sync'] }] });
      return result.canceled ? null : result.filePaths[0];
    },
  });
  handle('device-sync:status', () => sync.status());
  handle('device-sync:create-offer', () => sync.createOffer());
  handle('device-sync:accept-code', (_event, code) => sync.acceptCode(code));
  handle('device-sync:export', (_event, pairId) => sync.exportFile(pairId));
  handle('device-sync:import', () => sync.importFile());
  handle('device-sync:revoke', (_event, pairId) => sync.revoke(pairId));
}

async function deviceSyncStorage() {
  const directory = path.join(app.getPath('userData'), 'sync');
  const key = Buffer.from(await loadOrCreateProtectedKey('pairing-key.atira', 'sync'), 'hex');
  return { repositoryPath: path.join(directory, 'pairings.atira'), backupPath: path.join(directory, 'pairings.backup.atira'), key };
}

async function collectorControlRequest(pathname) {
  if (!collectorProcess || !collectorControlToken) throw new Error('The Windows collector is not running.');
  const response = await fetch(`http://127.0.0.1:43123${pathname}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${collectorControlToken}` },
    signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) throw new Error(`Collector control returned ${response.status}.`);
  return response.json();
}

async function deletePackagedCollectorHistory(range) {
  const collectorDirectory = path.join(app.getPath('userData'), 'collector');
  const observationPath = path.join(collectorDirectory, 'observations.atira');
  const key = Buffer.from(await loadOrCreateCollectorKey(), 'hex');
  let observations;
  try {
    observations = await loadEncryptedObservations(observationPath, key);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return { deleted: 0 };
    throw error;
  }
  const cutoff = range === 'all'
    ? Number.POSITIVE_INFINITY
    : Date.now() - (range === '7d' ? 7 : 30) * 86_400_000;
  const retained = observations.filter((item) => range !== 'all' && Date.parse(item.startedAt) < cutoff);
  await rewriteEncryptedObservations(observationPath, retained, key);
  return { deleted: observations.length - retained.length };
}

function getRepositoryStore() {
  repositoryStore ??= createEncryptedRepositoryStore({
    repositoryPath: path.join(app.getPath('userData'), 'repository.atira'),
    backupPath: path.join(app.getPath('userData'), 'repository.backup.atira'),
    getKey: async () => Buffer.from(await loadOrCreateProtectedKey('repository-key.atira'), 'hex'),
    ensureEncryptionAvailable: () => {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows protected storage is unavailable.');
    },
  });
  return repositoryStore;
}

async function readEncryptedRepository() {
  return getRepositoryStore().read();
}

function enqueueRepositoryWrite(state) {
  return getRepositoryStore().write(state);
}

async function loadOrCreateCollectorKey() {
  return loadOrCreateProtectedKey('collector-key.atira', 'collector');
}

async function readCollectorPauseState() {
  const settingsPath = path.join(app.getPath('userData'), 'collector-settings.atira');
  try {
    const encoded = await readFile(settingsPath, 'utf8');
    return safeStorage.decryptString(Buffer.from(encoded, 'base64')) === 'paused';
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

async function writeCollectorPauseState(paused) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows protected storage is unavailable.');
  const settingsPath = path.join(app.getPath('userData'), 'collector-settings.atira');
  const protectedValue = safeStorage.encryptString(paused ? 'paused' : 'running').toString('base64');
  await writeFile(settingsPath, protectedValue, { encoding: 'utf8', mode: 0o600 });
}

async function readLaunchAtLoginPreference() {
  const settingsPath = path.join(app.getPath('userData'), 'startup-settings.atira');
  try {
    const encoded = await readFile(settingsPath, 'utf8');
    return safeStorage.decryptString(Buffer.from(encoded, 'base64')) !== 'disabled';
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return true;
    throw error;
  }
}

async function writeLaunchAtLoginPreference(enabled) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows protected storage is unavailable.');
  const settingsPath = path.join(app.getPath('userData'), 'startup-settings.atira');
  const protectedValue = safeStorage.encryptString(enabled ? 'enabled' : 'disabled').toString('base64');
  await writeFile(settingsPath, protectedValue, { encoding: 'utf8', mode: 0o600 });
}

function applyLaunchAtLoginSetting() {
  if (process.platform !== 'win32' || isDevelopment) return;
  app.setLoginItemSettings(windowsLoginItemOptions(process.execPath, launchAtLogin));
}

async function loadOrCreateProtectedKey(fileName, directoryName = '') {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows protected storage is unavailable.');
  const dataDirectory = path.join(app.getPath('userData'), directoryName);
  const keyPath = path.join(dataDirectory, fileName);
  await mkdir(dataDirectory, { recursive: true });
  try {
    const encoded = await readFile(keyPath, 'utf8');
    return safeStorage.decryptString(Buffer.from(encoded, 'base64'));
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  const key = randomBytes(32).toString('hex');
  const protectedKey = safeStorage.encryptString(key).toString('base64');
  await writeFile(keyPath, protectedKey, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  return key;
}

async function stopCollector() {
  if (collectorRestartTimer) {
    clearTimeout(collectorRestartTimer);
    collectorRestartTimer = null;
  }
  if (!collectorProcess) return;
  const ownedProcess = collectorProcess;
  try {
    const response = await fetch('http://127.0.0.1:43123/control/stop', {
      method: 'POST',
      headers: { Authorization: `Bearer ${collectorControlToken}` },
      signal: AbortSignal.timeout(1000),
    });
    if (!response.ok) throw new Error(`Collector stop returned ${response.status}.`);
    await Promise.race([
      new Promise((resolve) => ownedProcess.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 1000)),
    ]);
  } catch {
    ownedProcess.kill();
  }
  if (collectorProcess === ownedProcess) {
    collectorProcess = null;
    collectorControlToken = null;
  }
}

async function shutdownOwnedServices() {
  await stopCollector();
  await repositoryStore?.flush();
  await new Promise((resolve) => {
    if (!staticServer) {
      resolve();
      return;
    }
    staticServer.close(resolve);
  });
}

async function inspectRunningCompanion() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 500);
  try {
    const response = await fetch('http://127.0.0.1:43123/health', { signal: controller.signal });
    if (!response.ok) return null;
    const payload = await response.json().catch(() => null);
    return { running: true, authenticationRequired: Boolean(payload?.authenticationRequired) };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function reclaimOrphanedCollector(dataDirectory) {
  let pid;
  try {
    pid = Number(String(await readFile(path.join(dataDirectory, 'collector.pid'), 'utf8')).trim());
  } catch {
    return false;
  }
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // Process may already have exited; verify whether the port cleared below.
  }
  for (let attempt = 0; attempt < 15; attempt++) {
    if (!await inspectRunningCompanion()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

async function startStaticServer(root, port) {
  const server = createServer(async (request, response) => {
    if (!['GET', 'HEAD'].includes(request.method ?? '')) {
      response.writeHead(405).end();
      return;
    }
    try {
      const requestUrl = new URL(request.url ?? '/', `http://127.0.0.1:${port}`);
      const relativePath = decodeURIComponent(requestUrl.pathname === '/' ? '/index.html' : requestUrl.pathname);
      const target = path.resolve(root, `.${relativePath}`);
      if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
        response.writeHead(403).end();
        return;
      }
      const body = await readFile(target);
      response.writeHead(200, {
        'Content-Type': contentType(target),
        'Cache-Control': target.endsWith('index.html') ? 'no-store' : 'public, max-age=31536000, immutable',
        'Content-Security-Policy': DESKTOP_CONTENT_SECURITY_POLICY,
        'X-Content-Type-Options': 'nosniff',
      });
      if (request.method === 'HEAD') response.end();
      else response.end(body);
    } catch (error) {
      const status = error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT' ? 404 : 500;
      response.writeHead(status).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
}

function contentType(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (filePath.endsWith('.json')) return 'application/json; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  if (filePath.endsWith('.png')) return 'image/png';
  if (filePath.endsWith('.ico')) return 'image/x-icon';
  return 'application/octet-stream';
}

function handleSquirrelEvent() {
  if (process.platform !== 'win32') return false;
  const action = squirrelEventAction(process.argv[1]);
  if (action === 'launch') return false;
  if (action === 'quit') return true;
  const updateExecutable = path.resolve(path.dirname(process.execPath), '..', 'Update.exe');
  const target = path.basename(process.execPath);
  const updateArguments = action === 'remove-shortcut'
    ? [`--removeShortcut=${target}`]
    : [`--createShortcut=${target}`];
  spawn(updateExecutable, updateArguments, { detached: true, windowsHide: true }).once('close', () => app.quit());
  return true;
}
