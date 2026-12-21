import { packager } from '@electron/packager';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const desktopDir = path.join(root, 'desktop');
const outDir = path.join(root, 'executaveis');

const apps = [
  { name: 'NotzFarma-PDV', mode: 'pdv', title: 'NOTZFARMA · PDV e Frente de Caixa' },
  {
    name: 'NotzFarma-Estoque',
    mode: 'estoque',
    title: 'NOTZFARMA · Estoque, Notas XML, Transferências e Balanço',
  },
  {
    name: 'NotzFarma-Gestao',
    mode: 'gestao',
    title: 'NOTZFARMA · Gestão, Vendas por Vendedor e Curvas ABCDEFZ',
  },
  { name: 'NotzFarma-Admin', mode: 'admin', title: 'NOTZFARMA · Administração, Filiais e Acessos' },
];

fs.mkdirSync(outDir, { recursive: true });

for (const item of apps) {
  const stage = path.join(root, '.local', 'stage-' + item.mode);
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });
  fs.copyFileSync(path.join(desktopDir, 'main.cjs'), path.join(stage, 'main.cjs'));
  fs.copyFileSync(path.join(desktopDir, 'package.json'), path.join(stage, 'package.json'));
  fs.writeFileSync(
    path.join(stage, 'app-config.json'),
    JSON.stringify({ mode: item.mode, title: item.title, projectDir: root }, null, 2),
  );

  console.log(`Gerando ${item.name}.exe...`);
  await packager({
    dir: stage,
    name: item.name,
    platform: 'win32',
    arch: 'x64',
    out: outDir,
    overwrite: true,
    asar: false,
    quiet: true,
  });
  fs.rmSync(stage, { recursive: true, force: true });
}

console.log('4 executáveis gerados em:', outDir);
