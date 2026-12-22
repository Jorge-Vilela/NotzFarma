import { packager } from '@electron/packager';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const desktopDir = path.join(root, 'desktop');
const outDir = path.join(root, 'executaveis');
const icoPath = path.join(desktopDir, 'notzfarma.ico');

// 3 executáveis oficiais: PDV (balconista/caixa), Varejo/Estoque (operação/burocracia), Admin (exclusivo dono/gerente)
const apps = [
  { name: 'NotzFarma-PDV', mode: 'pdv', title: 'NOTZFARMA - PDV' },
  { name: 'NotzFarma-Varejo', mode: 'varejo', title: 'NOTZFARMA - VAREJO' },
  { name: 'NotzFarma-Admin', mode: 'admin', title: 'NOTZFARMA - ADMIN' },
];

fs.mkdirSync(outDir, { recursive: true });

// Remove pastas antigas dos módulos separados (Estoque e Gestao foram unificados em Varejo)
for (const legacy of ['NotzFarma-Estoque-win32-x64', 'NotzFarma-Gestao-win32-x64', 'NotzFarma-Estoque.lnk', 'NotzFarma-Gestao.lnk']) {
  try {
    fs.rmSync(path.join(outDir, legacy), { recursive: true, force: true });
  } catch {
    console.warn(`Aviso: ${legacy} está em uso; feche o aplicativo para remover depois.`);
  }
}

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
  try {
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
  } catch (err) {
    const appDir = path.join(outDir, `${item.name}-win32-x64`, 'resources', 'app');
    if (fs.existsSync(appDir)) {
      fs.copyFileSync(path.join(stage, 'main.cjs'), path.join(appDir, 'main.cjs'));
      fs.copyFileSync(path.join(stage, 'app-config.json'), path.join(appDir, 'app-config.json'));
      console.warn(`Aviso: ${item.name}.exe estava aberto; configuração atualizada in-place.`);
    } else {
      throw err;
    }
  }
  fs.rmSync(stage, { recursive: true, force: true });
}

console.log('3 executáveis gerados em:', outDir);
