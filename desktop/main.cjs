const { app, BrowserWindow, dialog } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const cfgPath = path.join(__dirname, 'app-config.json');
const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
const PORT = 3000;
const BASE_URL = `http://127.0.0.1:${PORT}`;
let serverProc = null;

function pingServer() {
  return new Promise((resolve) => {
    const req = http.get(BASE_URL + '/api/v1/sessao', (res) => {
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
  const projectDir = cfg.projectDir;
  if (!fs.existsSync(projectDir)) return false;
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
  const win = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: cfg.title,
    autoHideMenuBar: true,
    backgroundColor: '#f4f6f9',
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
      'Não foi possível conectar ao serviço local do NOTZFARMA na porta 3000.\nVerifique se o Docker/Supabase local está ativo (npm.cmd run db:start).',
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
