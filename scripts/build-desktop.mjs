import { packager } from '@electron/packager';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const desktopDir = path.join(root, 'desktop');
const outDir = path.join(root, 'executaveis');
const icoPath = path.join(desktopDir, 'notzfarma.ico');

const apps = [
  { name: 'NotzFarma-PDV', mode: 'pdv', title: 'NOTZFARMA - PDV' },
  { name: 'NotzFarma-Estoque', mode: 'estoque', title: 'NOTZFARMA - ESTOQUE' },
  { name: 'NotzFarma-Gestao', mode: 'gestao', title: 'NOTZFARMA - VAREJO' },
  { name: 'NotzFarma-Admin', mode: 'admin', title: 'NOTZFARMA - ADMIN' },
];

fs.mkdirSync(outDir, { recursive: true });

for (const item of apps) {
  const stage = path.join(root, '.local', 'stage-' + item.mode);
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  fs.copyFileSync(path.join(desktopDir, 'main.cjs'), path.join(stage, 'main.cjs'));
  fs.copyFileSync(path.join(desktopDir, 'package.json'), path.join(stage, 'package.json'));
  if (fs.existsSync(icoPath)) {
    fs.copyFileSync(icoPath, path.join(stage, 'notzfarma.ico'));
  }
  fs.writeFileSync(
    path.join(stage, 'app-config.json'),
    JSON.stringify(
      {
        mode: item.mode,
        title: item.title,
        serverUrl: 'http://127.0.0.1:3000',
        projectDir: root,
      },
      null,
      2,
    ),
    'utf8',
  );

  console.log(`Gerando ${item.name}.exe...`);
  await packager({
    dir: stage,
    name: item.name,
    platform: 'win32',
    arch: 'x64',
    out: outDir,
    icon: fs.existsSync(icoPath) ? icoPath : undefined,
    overwrite: true,
    asar: false,
    quiet: true,
  });
  fs.rmSync(stage, { recursive: true, force: true });
}

console.log('4 executáveis gerados em:', outDir);
