// STA PORTAL for Windows. The window shows the live portal itself, so every portal update appears here at once;
// this program only adds what a browser tab cannot: its own window and icon, the tray, start with Windows,
// the unread mark on the taskbar and its own updates from GitHub Releases.
const { app, BrowserWindow, Menu, Tray, shell, session, nativeImage, dialog, Notification, ipcMain, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const { autoUpdater } = require('electron-updater');

const PORTAL = process.env.STA_PORTAL_URL || 'https://portal.sparktech.agency';
const ORIGIN = new URL(PORTAL).origin;
const APP_ID = 'agency.sparktech.staportal';
const ICON = path.join(__dirname, '..', 'build', 'icon.png');
const TRAY_ICON = path.join(__dirname, '..', 'build', 'tray.png');
const UPDATE_EVERY_MS = 4 * 60 * 60 * 1000;

let win = null;
let tray = null;
let quitting = false;
let unread = 0;

// ───────────── One window only ─────────────

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
}
app.setAppUserModelId(APP_ID); // Windows needs it for notifications and the taskbar

// ───────────── Settings kept between runs ─────────────

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const readSettings = () => {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
  } catch {
    return {};
  }
};
const saveSettings = (patch) => {
  const next = { ...readSettings(), ...patch };
  try {
    fs.writeFileSync(settingsFile(), JSON.stringify(next));
  } catch {
    /* settings are a convenience; the app works without them */
  }
  return next;
};

const isPortal = (url) => {
  try {
    return new URL(url).origin === ORIGIN;
  } catch {
    return false;
  }
};

// ───────────── Window ─────────────

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow() {
  const s = readSettings();
  const bounds = s.bounds || { width: 1366, height: 860 };
  win = new BrowserWindow({
    ...bounds,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: 'STA PORTAL',
    icon: ICON,
    backgroundColor: '#f3f6f0',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      spellcheck: true,
    },
  });
  win.setMenuBarVisibility(false);
  if (s.maximized !== false) win.maximize();

  win.once('ready-to-show', () => {
    if (!process.argv.includes('--hidden')) win.show();
  });

  const keepBounds = () => {
    if (!win || win.isMinimized()) return;
    saveSettings(win.isMaximized() ? { maximized: true } : { maximized: false, bounds: win.getBounds() });
  };
  win.on('resize', keepBounds);
  win.on('move', keepBounds);

  // Closing hides to the tray, so notifications keep coming. Quit from the tray menu.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!readSettings().trayHintShown && Notification.isSupported()) {
      new Notification({ title: 'STA PORTAL is still running', body: 'It stays in the tray to show new notifications. Right-click the tray icon to quit.', icon: ICON }).show();
      saveSettings({ trayHintShown: true });
    }
  });

  const wc = win.webContents;
  wc.setUserAgent(`${wc.getUserAgent()} STAPortalDesktop/${app.getVersion()}`);

  // Portal pages open here; anything else (files, client sites, Google Sheets) opens in the default browser.
  wc.setWindowOpenHandler(({ url }) => {
    if (isPortal(url)) {
      wc.loadURL(url);
      return { action: 'deny' };
    }
    if (/^https?:|^mailto:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    if (isPortal(url) || url.startsWith('file:')) return;
    e.preventDefault();
    if (/^https?:|^mailto:/.test(url)) shell.openExternal(url);
  });

  // The page title carries the unread count, "(3) STA PORTAL" (browser-notice.ts): mirror it on the taskbar.
  wc.on('page-title-updated', (_e, title) => setUnread(title));

  // No internet or the server is down: a small page that retries by itself.
  wc.on('did-fail-load', (_e, code, _desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3: the load was replaced by another one
    win.loadFile(path.join(__dirname, 'offline.html'), { query: { to: isPortal(url) ? url : PORTAL } });
  });

  // A click on a portal notification calls window.focus(): bring the window back from the tray too.
  wc.on('dom-ready', () => {
    if (!isPortal(wc.getURL())) return;
    wc.executeJavaScript(
      `(() => { if (window.__staFocus) return; window.__staFocus = true; const f = window.focus.bind(window);
        window.focus = () => { try { window.staDesktop && window.staDesktop.show(); } catch (e) {} f(); }; })();`,
    ).catch(() => {});
  });

  wc.on('context-menu', (_e, p) => contextMenu(p).popup({ window: win }));

  win.loadURL(PORTAL);
}

// ───────────── Right-click menu (a bare window has none) ─────────────

function contextMenu(p) {
  const items = [];
  if (p.misspelledWord) {
    for (const s of p.dictionarySuggestions.slice(0, 5)) items.push({ label: s, click: () => win.webContents.replaceMisspelling(s) });
    if (items.length) items.push({ type: 'separator' });
  }
  if (p.linkURL) {
    items.push({ label: 'Open link in browser', click: () => shell.openExternal(p.linkURL) });
    items.push({ label: 'Copy link', click: () => clipboard.writeText(p.linkURL) });
    items.push({ type: 'separator' });
  }
  if (p.mediaType === 'image' && p.srcURL) {
    items.push({ label: 'Copy image', click: () => win.webContents.copyImageAt(p.x, p.y) });
    items.push({ label: 'Save image as…', click: () => win.webContents.downloadURL(p.srcURL) });
    items.push({ type: 'separator' });
  }
  if (p.isEditable) items.push({ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' });
  else if (p.selectionText) items.push({ role: 'copy' });
  if (items.length && items[items.length - 1].type !== 'separator') items.push({ type: 'separator' });
  items.push({ label: 'Back', enabled: win.webContents.navigationHistory.canGoBack(), click: () => win.webContents.navigationHistory.goBack() });
  items.push({ label: 'Reload', click: () => win.webContents.reload() });
  return Menu.buildFromTemplate(items);
}

// ───────────── Unread mark on the taskbar ─────────────

/** A small amber dot with a white ring, drawn pixel by pixel (Windows overlay icons are 16 x 16). */
function dotImage() {
  const size = 32;
  const buf = Buffer.alloc(size * size * 4);
  const c = size / 2 - 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - c, y - c);
      const i = (y * size + x) * 4; // BGRA
      if (d <= 12) buf.set([0x3d, 0xa3, 0xe8, 0xff], i);
      else if (d <= 15) buf.set([0xff, 0xff, 0xff, 0xff], i);
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size }).resize({ width: 16, height: 16 });
}
let dot = null;

function setUnread(title) {
  const m = /^\((\d+)\+?\)/.exec(title || '');
  const n = m ? Number(m[1]) : 0;
  if (!win || n === unread) return;
  const more = n > unread;
  unread = n;
  dot = dot || dotImage();
  win.setOverlayIcon(n > 0 ? dot : null, n > 0 ? `${n} unread` : '');
  if (tray) tray.setToolTip(n > 0 ? `STA PORTAL · ${n} unread` : 'STA PORTAL');
  if (more && !win.isFocused()) win.flashFrame(true);
}

// ───────────── Tray ─────────────

const startsWithWindows = () => app.getLoginItemSettings().openAtLogin;
const setStartWithWindows = (on) => app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });

function trayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Open STA PORTAL', click: () => showWindow() },
    { label: 'Reload', click: () => win && win.loadURL(PORTAL) },
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: startsWithWindows(), click: (i) => setStartWithWindows(i.checked) },
    { label: 'Check for updates', click: () => checkForUpdates(true) },
    { label: `Version ${app.getVersion()}`, enabled: false },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        quitting = true;
        app.quit();
      },
    },
  ]);
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(TRAY_ICON));
  tray.setToolTip('STA PORTAL');
  tray.setContextMenu(trayMenu());
  tray.on('click', () => showWindow());
  tray.on('right-click', () => tray.setContextMenu(trayMenu()));
}

// ───────────── Its own updates (GitHub Releases) ─────────────

let manualCheck = false;
function checkForUpdates(manual = false) {
  if (!app.isPackaged) {
    if (manual) dialog.showMessageBox({ type: 'info', message: 'Updates are checked only in the installed app.' });
    return;
  }
  manualCheck = manual;
  autoUpdater.checkForUpdates().catch(() => {
    if (manual) dialog.showMessageBox({ type: 'warning', message: 'Could not check for updates. Check the internet and try again.' });
  });
}

function setupUpdates() {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-not-available', () => {
    if (manualCheck) dialog.showMessageBox({ type: 'info', message: `STA PORTAL is up to date (version ${app.getVersion()}).` });
    manualCheck = false;
  });
  autoUpdater.on('update-downloaded', async (info) => {
    manualCheck = false;
    const { response } = await dialog.showMessageBox(win && win.isVisible() ? win : undefined, {
      type: 'info',
      buttons: ['Restart now', 'Later'],
      defaultId: 0,
      cancelId: 1,
      title: 'Update ready',
      message: `STA PORTAL ${info.version} is ready.`,
      detail: 'Restart now to use it. Otherwise it is installed the next time STA PORTAL closes.',
    });
    if (response === 0) {
      quitting = true;
      autoUpdater.quitAndInstall();
    }
  });
  checkForUpdates();
  setInterval(() => checkForUpdates(), UPDATE_EVERY_MS);
}

// ───────────── Start ─────────────

ipcMain.on('sta:show', () => showWindow());

app.whenReady().then(() => {
  // The portal asks for notifications, the microphone and camera (meetings) and the clipboard; nobody else gets anything.
  const allowed = new Set(['notifications', 'media', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen']);
  session.defaultSession.setPermissionRequestHandler((wc, permission, done) => done(isPortal(wc.getURL()) && allowed.has(permission)));
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => (origin ? isPortal(origin) : !!wc && isPortal(wc.getURL())) && allowed.has(permission));

  // Keyboard shortcuts of a browser, without a visible menu bar.
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'View',
        submenu: [
          { role: 'reload' },
          { role: 'reload', accelerator: 'F5', visible: false },
          { role: 'forceReload' },
          { role: 'zoomIn' },
          { role: 'zoomIn', accelerator: 'CommandOrControl+=', visible: false },
          { role: 'zoomOut' },
          { role: 'resetZoom' },
          { role: 'togglefullscreen' },
          { label: 'Back', accelerator: 'Alt+Left', click: () => win && win.webContents.navigationHistory.goBack() },
          { label: 'Forward', accelerator: 'Alt+Right', click: () => win && win.webContents.navigationHistory.goForward() },
          { role: 'toggleDevTools', accelerator: 'CommandOrControl+Shift+I' },
        ],
      },
      { role: 'editMenu' },
    ]),
  );

  // First run: start with Windows, hidden in the tray. The tray menu turns it off.
  if (!readSettings().firstRunDone) {
    if (app.isPackaged) setStartWithWindows(true);
    saveSettings({ firstRunDone: true });
  }

  createWindow();
  createTray();
  setupUpdates();
});

app.on('before-quit', () => {
  quitting = true;
});
app.on('window-all-closed', () => {
  /* stays in the tray */
});
