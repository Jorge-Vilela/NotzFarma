const { app, BrowserWindow, dialog } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');

const cfgPath = path.join(__dirname, 'app-config.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8').replace(/^\uFEFF/, ''));
// Cada executável usa sua própria pasta userData (evita lock do Chromium ao abrir vários juntos);
// a sessão compartilhada até o fim do dia é sincronizada pelo servidor local.
app.setPath('userData', path.join(app.getPath('appData'), 'NotzFarma-' + (cfg.mode || 'app')));
const BASE_URL = (cfg.serverUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const isLocal = BASE_URL.includes('127.0.0.1') || BASE_URL.includes('localhost');
let serverProc = null;

function pingServer() {
  return new Promise((resolve) => {
    const client = BASE_URL.startsWith('https') ? https : http;
    const req = client.get(BASE_URL + '/api/v1/sessao', (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureBackend() {
  if (await pingServer()) return true;
  if (!isLocal) return false;
  const projectDir = cfg.projectDir;
  if (!projectDir || !fs.existsSync(projectDir)) return false;
  serverProc = spawn('npm.cmd', ['run', 'start'], {
    cwd: projectDir,
    windowsHide: true,
    stdio: 'ignore',
    detached: false,
  });
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await pingServer()) return true;
  }
  return false;
}

async function createWindow() {
  const iconPath = path.join(__dirname, 'notzfarma.ico');
  const win = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: cfg.title,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    backgroundColor: '#e7ecf2',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);

  const ok = await ensureBackend();
  if (!ok) {
    dialog.showErrorBox(
      cfg.title,
      `Não foi possível conectar ao servidor NOTZFARMA em ${BASE_URL}.\nVerifique se o servidor da farmácia e o banco estão ativos.`,
    );
    app.quit();
    return;
  }

  await win.loadURL(`${BASE_URL}/?app=${encodeURIComponent(cfg.mode)}`);
  win.setTitle(cfg.title);
  win.on('page-title-updated', (e) => {
    e.preventDefault();
    win.setTitle(cfg.title);
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (serverProc && !serverProc.killed) {
    try {
      serverProc.kill();
    } catch {}
  }
  app.quit();
});
