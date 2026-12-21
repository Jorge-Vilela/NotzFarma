import { execFileSync } from 'node:child_process';
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';

const cli = (...args) =>
  execFileSync(process.execPath, ['node_modules/supabase/dist/supabase.js', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    windowsHide: true,
  });
const omit =
  'realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor';
// Solicita loopback para este projeto. Algumas versões do Docker Desktop
// publicam portas em todas as interfaces mesmo com a opção na bridge.
const bridge = 'notzfarma_loopback';
const binding = 'com.docker.network.bridge.host_binding_ipv4';
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', windowsHide: true }).trim();
if (!docker('network', 'ls', '--format', '{{.Name}}').split(/\r?\n/).includes(bridge))
  docker('network', 'create', '--driver', 'bridge', '--opt', binding + '=127.0.0.1', bridge);
if (JSON.parse(docker('network', 'inspect', bridge))[0].Options[binding] !== '127.0.0.1')
  throw Error('A configuração da rede do NOTZFARMA diverge da configuração local esperada.');
cli('start', '--network-id', bridge, '--exclude', omit);
for (const [service, port] of [
  ['db', '5432'],
  ['kong', '8000'],
]) {
  if (/^(0\.0\.0\.0|\[::\]):/m.test(docker('port', 'supabase_' + service + '_notzfarma', port)))
    console.warn(
      'Docker publicou o serviço ' +
        service +
        ' em todas as interfaces. Use apenas dados fictícios em rede confiável.',
    );
}
cli('migration', 'up');
const conf = JSON.parse(cli('status', '--output', 'json'));
if (new URL(conf.DB_URL).hostname !== '127.0.0.1' || new URL(conf.API_URL).hostname !== '127.0.0.1')
  throw Error('Use apenas o projeto local.');
const dest = '.env.local';
const marker = '# Gerado por scripts/local.mjs';
if (existsSync(dest) && !readFileSync(dest, 'utf8').startsWith(marker))
  throw Error('Configuração já existente. Preserve seu .env.local.');
writeFileSync(
  dest,
  [
    marker,
    'DATABASE_URL=' + conf.DB_URL,
    'SUPABASE_URL=' + conf.API_URL,
    'SUPABASE_KEY=' + conf.PUBLISHABLE_KEY,
    'SUPABASE_SECRET=' + conf.SECRET_KEY,
    '',
  ].join('\n'),
  { mode: 0o600 },
);
const admin = createClient(conf.API_URL, conf.SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
}).auth.admin;
const db = new pg.Client({ connectionString: conf.DB_URL });
await db.connect();
const newPassword = () => randomBytes(12).toString('base64url') + '9!';
async function seed(label, people, lojas) {
  const main = people[0][1];
  const existing = (await db.query('select id from farmacia.usuarios where email=$1', [main])).rows[0];
  if (existing) {
    if (process.argv.includes('--nova-senha') && main === 'jorge@notzfarma.test') {
      const password = newPassword();
      const { error } = await admin.updateUserById(existing.id, { password });
      if (error) throw error;
      console.log('Acesso local:', main, password);
    }
    return;
  }
  const org = randomUUID(),
    users = [];
  for (const [name, email, perfil] of people) {
    const password = newPassword();
    const { data, error } = await admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    users.push({ name, email, perfil, id: data.user.id, password });
  }
  const creator = users[0].id;
  await db.query('begin');
  try {
    await db.query('insert into farmacia.organizacoes(id,nome) values($1,$2)', [org, label]);
    for (const u of users)
      await db.query(
        'insert into farmacia.usuarios(id,org_id,nome,email,rede,criado_por) values($1,$2,$3,$4,$5,$6)',
        [u.id, org, u.name, u.email, u.id === creator, creator],
      );
    const company = randomUUID();
    await db.query(
      "insert into farmacia.empresas (id,org_id,codigo,nome,criado_por) values($1,$2,'01',$3,$4)",
      [company, org, label, creator],
    );
    for (const [index, name] of lojas.entries()) {
      const store = randomUUID();
      await db.query(
        "insert into farmacia.lojas(id,org_id,empresa_id,codigo,nome,cidade,fuso,criado_por) values($1,$2,$3,$4,$5,'Fortaleza, CE','America/Fortaleza',$6)",
        [store, org, company, '00' + (index + 1), name, creator],
      );
      async function log(grupo, resumo, alvo) {
        await db.query(
          'insert into farmacia.auditoria(org_id,loja_id,criado_por,grupo,resumo,alvo,request_id) values($1,$2,$3,$4,$5,$6,$7)',
          [org, store, creator, grupo, resumo, alvo, randomUUID()],
        );
      }
      await log('filial', 'Filial ' + name + ' cadastrada', store);
      const depots = [
        ['Salão de vendas', 'Salão de vendas'],
        ['Estoque central', 'Retaguarda'],
        ['Área de recebimento', 'Recebimento'],
        ['Quarentena', 'Quarentena'],
      ];
      for (const [i, [nome, tipo]] of depots.slice(0, index === 0 ? 4 : 2).entries()) {
        const depot = randomUUID();
        await db.query(
          'insert into farmacia.depositos(id,org_id,loja_id,codigo,nome,tipo,criado_por) values($1,$2,$3,$4,$5,$6,$7)',
          [depot, org, store, 'D0' + (i + 1), nome, tipo, creator],
        );
        await log('deposito', 'Depósito cadastrado · ' + nome, depot);
      }
      for (const u of users.slice(0, index === 0 ? users.length : 2)) {
        await db.query(
          'insert into farmacia.acessos(org_id,loja_id,usuario_id,perfil,criado_por) values($1,$2,$3,$4,$5)',
          [org, store, u.id, u.perfil, creator],
        );
        await log('acesso', 'Acesso concedido a ' + u.name, u.id);
      }
    }
    await db.query('commit');
    if (main === 'jorge@notzfarma.test') console.log('Acesso local:', main, users[0].password);
  } catch (e) {
    await db.query('rollback');
    throw e;
  }
}
try {
  await seed(
    'Farmácia Horizonte',
    [
      ['Jorge Vilela', 'jorge@notzfarma.test', 'Administrador'],
      ['Luísa Costa', 'luisa@notzfarma.test', 'Gestor'],
      ['Bruno Lima', 'bruno@notzfarma.test', 'Operador'],
      ['Carla Freitas', 'carla@notzfarma.test', 'Consulta'],
      ['Paulo Melo', 'paulo@notzfarma.test', 'Operador'],
      ['Ana Silva', 'ana@notzfarma.test', 'Gestor'],
    ],
    ['Centro', 'Aldeota'],
  );
  await seed('Drogaria Exemplo', [['Rita Alves', 'rita@exemplo.test', 'Administrador']], ['Norte']);
  console.log('Base local pronta.');
} finally {
  await db.end();
}
