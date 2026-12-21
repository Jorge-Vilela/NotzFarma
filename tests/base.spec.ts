import { test, expect, request, type APIRequestContext } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { randomUUID, randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { structurePath, usersPath, type View } from '../lib/model';
import { stockScenario } from './stock-scenario';
import { posScenario } from './pos-scenario';

process.loadEnvFile('.env.local');
const org = randomUUID(),
  company = randomUUID(),
  a = randomUUID(),
  b = randomUUID();
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const userEmail = 'admin-' + org + '@exemplo.test',
  staffEmail = 'caixa-' + org + '@exemplo.test',
  uiEmail = 'equipe-' + org + '@exemplo.test';
const senha = randomBytes(18).toString('hex');
const supa = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET!, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const tokenIds = new Set<string>();
let admin: APIRequestContext;
const url = process.env.NOTZ_TEST_DEV === 'true' ? 'http://127.0.0.1:3011' : 'http://127.0.0.1:3000';
const getPanel = (ctx: APIRequestContext, store = a) => ctx.get('/api/v1/painel?lojaId=' + store);
const post = (ctx: APIRequestContext, path: string, data: object, store = a, key: string = randomUUID()) =>
  ctx.post(path + '?lojaId=' + store, { data, headers: { 'Idempotency-Key': key } });
const depot = { acao: 'deposito', codigo: '01', nome: 'Salão', tipo: 'Salão de vendas' };
const user = {
  acao: 'usuario',
  email: staffEmail,
  senha,
  nome: 'Pessoa Teste',
  perfil: 'Consulta',
  fim: null,
};

async function login(email: string) {
  const ctx = await request.newContext({ baseURL: url });
  const response = await ctx.post('/api/v1/entrar', { data: { email, senha } });
  expect(response.status()).toBe(200);
  return ctx;
}
test.beforeAll(async () => {
  for (const value of [process.env.DATABASE_URL, process.env.SUPABASE_URL])
    expect(new URL(value!).hostname).toBe('127.0.0.1');
  const { data, error } = await supa.auth.admin.createUser({
    email: userEmail,
    password: senha,
    email_confirm: true,
  });
  expect(error).toBeNull();
  const uid = data.user!.id;
  tokenIds.add(uid);
  await db.query("insert into farmacia.organizacoes values($1,'Somente testes')", [org]);
  await db.query(
    "insert into farmacia.usuarios(id,org_id,nome,email,rede,criado_por) values($1,$2,'Teste E0',$3,true,$1)",
    [uid, org, userEmail],
  );
  await db.query(
    "insert into farmacia.empresas(id,org_id,nome,codigo,criado_por) values($1,$2,'Exemplo','01',$3)",
    [company, org, uid],
  );
  for (const [i, id] of [a, b].entries()) {
    await db.query(
      `insert into farmacia.lojas(id,org_id,empresa_id,codigo,nome,cidade,fuso,criado_por)
      values($1,$2,$3,$4,$5,'Fortaleza','America/Fortaleza',$6)`,
      [id, org, company, '0' + i, 'Unidade ' + i, uid],
    );
    await db.query(
      "insert into farmacia.acessos(org_id,loja_id,usuario_id,perfil,criado_por) values($1,$2,$3,'Administrador',$3)",
      [org, id, uid],
    );
  }
  admin = await login(userEmail);
});
test.afterAll(async () => {
  await admin?.dispose();
  const ids = await db.query('select id from auth.users where email=$1 or email=$2 or email=$3', [
    userEmail,
    staffEmail,
    uiEmail,
  ]);
  const other = await db.query('select id from farmacia.usuarios where org_id=$1', [org]);
  for (const row of other.rows) tokenIds.add(row.id);
  for (const row of ids.rows) tokenIds.add(row.id);
  for (const table of [
    'idempotencia',
    'auditoria',
    'cotacoes',
    'conciliacoes',
    'deliveries',
    'fidelidade_contas',
    'integracoes',
    'encomendas',
    'perdas',
    'sngpc_escrituracao',
    'titulos',
    'transferencias',
    'parametros_estoque',
    'atendimentos',
    'demandas_perdidas',
    'inventarios',
    'devolucoes',
    'reservas',
    'vendas',
    'convenios',
    'movimentos_caixa',
    'turnos',
    'precos',
    'bloqueios',
    'ocorrencias',
    'movimentos',
    'contagens',
    'tarefas',
    'posicoes',
    'lotes',
    'entradas',
    'compras',
    'parceiros',
    'embalagens',
    'produtos',
    'enderecos',
    'depositos',
    'acessos',
    'lojas',
    'empresas',
    'usuarios',
  ])
    await db.query('delete from farmacia.' + table + ' where org_id=$1', [org]);
  await db.query('delete from farmacia.organizacoes where id=$1', [org]);
  for (const uid of tokenIds) await supa.auth.admin.deleteUser(uid);
  await db.end();
});
test('E1 · F03 a F14 em duas filiais e quatro perfis', async ({ page }) => {
  test.setTimeout(120000);
  await stockScenario({ admin, login, a, b, org, senha, page, userEmail });
});
test('E2 · F15 a F29 balcão, FEFO concorrente, revisão, caixa e inventário', async ({ page }) => {
  test.setTimeout(120000);
  await posScenario({ admin, login, a, org, senha, page, userEmail });
});
test('F01 · login inválido, sessão ausente, isolamento entre organizações e logout', async ({
  request: ctx,
}) => {
  expect((await getPanel(ctx)).status()).toBe(401);
  expect(
    (await ctx.post('/api/v1/entrar', { data: { email: userEmail, senha: 'incorreta' } })).status(),
  ).toBe(401);
  const other = (await db.query('select id from farmacia.lojas where org_id<>$1 limit 1', [org])).rows[0];
  expect((await getPanel(admin, other.id)).status()).toBe(403);
  const copy = await login(userEmail);
  const saved = await copy.storageState();
  expect(saved.cookies[0].httpOnly).toBe(true);
  expect((await copy.post('/api/v1/sair', { data: {} })).status()).toBe(200);
  const old = await request.newContext({ baseURL: url, storageState: saved });
  expect([401, 403]).toContain((await getPanel(old)).status());
  await copy.dispose();
  await old.dispose();
});
test('F01 · concessão, repetição, URL de outra loja, perfil e revogação imediata', async () => {
  const key = randomUUID();
  const response = await post(admin, usersPath, user, a, key);
  expect(response.status()).toBe(200);
  expect(await (await post(admin, usersPath, user, a, key)).json()).toEqual(await response.json());
  expect((await post(admin, usersPath, { ...user, nome: 'Outra pessoa' }, a, key)).status()).toBe(409);
  const ctx = await login(staffEmail);
  const initial: View = await (await getPanel(ctx)).json();
  expect(initial.branches.map((s) => s.id)).toEqual([a]);
  expect(initial.members).toEqual([]);
  const denied = await getPanel(ctx, b);
  expect(denied.status()).toBe(403);
  expect(await denied.text()).not.toContain('Unidade 1');
  expect((await post(ctx, structurePath, depot)).status()).toBe(403);
  expect((await post(ctx, usersPath, user)).status()).toBe(403);
  expect((await ctx.get(usersPath + '?lojaId=' + a)).status()).toBe(403);
  const { id } = await response.json();
  const update = {
    acao: 'acesso',
    id,
    versao: 1,
    perfil: 'Gestor',
    fim: null,
    ativo: true,
    motivo: 'Mudança de função',
  };
  expect((await post(admin, usersPath, { ...update, fim: '2020-02-01' })).status()).toBe(422);
  expect((await post(admin, usersPath, update)).status()).toBe(200);
  const before = randomUUID();
  const insert = { ...depot, codigo: 'STAFF' };
  expect((await post(ctx, structurePath, insert, a, before)).status()).toBe(200);
  expect((await post(admin, usersPath, { ...update, ativo: false, versao: 2 })).status()).toBe(200);
  expect((await getPanel(ctx)).status()).toBe(403);
  expect((await post(ctx, structurePath, insert, a, before)).status()).toBe(403);
  const link = { acao: 'vincular', email: staffEmail, perfil: 'Consulta', fim: null };
  expect((await post(admin, usersPath, link, b)).status()).toBe(200);
  expect((await getPanel(ctx, b)).status()).toBe(200);
  expect((await getPanel(ctx, a)).status()).toBe(403);
  await ctx.dispose();
});
test('F02 · concorrência, idempotência, códigos por pai e auditoria', async () => {
  const key = randomUUID();
  const writes = await Promise.all([
    post(admin, structurePath, depot, a, key),
    post(admin, structurePath, depot, a, key),
  ]);
  expect(writes.map((r) => r.status())).toEqual([200, 200]);
  expect(await writes[0].json()).toEqual(await writes[1].json());
  const { id } = await writes[0].json();
  expect((await db.query('select id from farmacia.auditoria where alvo=$1', [id])).rowCount).toBe(1);
  expect((await post(admin, structurePath, { ...depot, codigo: '02' }, a, key)).status()).toBe(409);
  expect((await post(admin, structurePath, depot)).status()).toBe(409);
  expect((await post(admin, structurePath, depot, b)).status()).toBe(200);
  const edit = { ...depot, acao: 'editarDeposito', id, versao: 1, nome: 'Loja editada' };
  expect((await post(admin, structurePath, edit, b)).status()).toBe(409);
  expect((await post(admin, structurePath, edit)).status()).toBe(200);
  expect((await post(admin, structurePath, edit)).status()).toBe(409);
  expect((await post(admin, structurePath, { ...depot, org_id: org })).status()).toBe(400);
});
test('F02 · uma unidade ou uma tarefa aberta impede inativação', async () => {
  const { id } = await (await post(admin, structurePath, { ...depot, codigo: 'PEND' })).json();
  const cmd = { acao: 'situacao', id, versao: 1, ativo: false, entidade: 'deposito', motivo: 'Encerramento' };
  const pos = randomUUID();
  await db.query("insert into farmacia.enderecos(id,org_id,deposito_id,codigo) values($1,$2,$3,'P1')", [
    pos,
    org,
    id,
  ]);
  const uid = (await db.query('select id from farmacia.usuarios where email=$1', [userEmail])).rows[0].id;
  const product = randomUUID(),
    lot = randomUUID();
  await db.query(
    "insert into farmacia.produtos(id,org_id,sku,descricao,fabricante,categoria,unidade,exige_lote,criado_por) values($1,$2,'TESTE','Amostra','Teste','Higiene','UN',true,$3)",
    [product, org, uid],
  );
  await db.query("insert into farmacia.lotes(id,org_id,loja_id,produto_id,numero) values($1,$2,$3,$4,'L1')", [
    lot,
    org,
    a,
    product,
  ]);
  await db.query('insert into farmacia.posicoes(org_id,endereco_id,lote_id,fisico) values ($1,$2,$3,1)', [
    org,
    pos,
    lot,
  ]);
  expect((await post(admin, structurePath, cmd)).status()).toBe(422);
  expect((await post(admin, structurePath, { ...cmd, id: a, entidade: 'filial' }, b)).status()).toBe(422);
  await db.query('update farmacia.posicoes set fisico=0 where endereco_id=$1', [pos]);
  await db.query('insert into farmacia.tarefas(org_id,deposito_id) values($1,$2)', [org, id]);
  expect((await post(admin, structurePath, cmd)).status()).toBe(422);
  await db.query('update farmacia.tarefas set aberta=false where deposito_id=$1', [id]);
  expect((await post(admin, structurePath, cmd)).status()).toBe(200);
  expect((await post(admin, structurePath, { ...cmd, versao: 2, ativo: true })).status()).toBe(200);
});
test('F02 · nova empresa e filial, bloqueio do pai, inativação e reativação', async () => {
  const resp = await post(admin, structurePath, { acao: 'empresa', nome: 'Segunda empresa', codigo: '02' });
  const { id } = await resp.json();
  const branch = {
    acao: 'filial',
    empresaId: id,
    nome: 'Nova filial',
    codigo: '00',
    cidade: 'Natal',
    fuso: 'America/Fortaleza',
  };
  const created = await post(admin, structurePath, branch);
  expect(created.status()).toBe(200);
  const store = (await created.json()).id;
  expect((await getPanel(admin, store)).status()).toBe(200);
  const off = {
    acao: 'situacao',
    id,
    entidade: 'empresa',
    versao: 1,
    ativo: false,
    motivo: 'Teste de vínculo',
  };
  expect((await post(admin, structurePath, off)).status()).toBe(422);
  expect((await post(admin, structurePath, { ...off, entidade: 'filial', id: store })).status()).toBe(200);
  expect((await getPanel(admin, store)).status()).toBe(403);
  expect((await post(admin, structurePath, off)).status()).toBe(200);
  expect((await post(admin, structurePath, { ...off, versao: 2, ativo: true })).status()).toBe(200);
  expect(
    (
      await post(admin, structurePath, { ...off, versao: 2, ativo: true, id: store, entidade: 'filial' })
    ).status(),
  ).toBe(200);
});
test('Navegador · login, troca de filial, cadastro, filtro, tela móvel e saída', async ({ page }) => {
  await page.goto('/');
  await page.locator('#email').fill(userEmail);
  await page.locator('#senha').fill(senha);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.getByLabel('Empresa e filial').selectOption(b);
  await expect(page.getByText('Filial Unidade 1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cadastros', exact: true }).click();
  await page.getByRole('button', { name: 'Depósitos', exact: true }).click();
  await page.getByRole('button', { name: 'Novo depósito' }).click();
  await page.getByLabel('Código', { exact: true }).fill('MOV');
  await page.getByLabel('Nome', { exact: true }).fill('Área de teste');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('cell', { name: 'Área de teste', exact: true })).toBeVisible();
  await page.getByLabel('Buscar').fill('inexistente');
  await expect(page.getByText(/Nada encontrado/)).toBeVisible();
  await page.getByLabel('Empresa e filial').selectOption(a);
  await expect(page.getByText('Filial Unidade 0', { exact: true })).toBeVisible();
  await expect(page.getByText('Área de teste')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('button', { name: 'Sistema', exact: true }).click();
  await page.getByRole('button', { name: 'Sair da Conta', exact: true }).click();
  await expect(page.locator('#email')).toBeVisible();
});
test('Navegador · usuário, perfil, justificativa de revogação e histórico', async ({ page }) => {
  await page.goto('/');
  await page.locator('#email').fill(userEmail);
  await page.locator('#senha').fill(senha);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.getByRole('button', { name: 'Cadastros', exact: true }).click();
  await page.getByRole('button', { name: 'Usuários e Permissões', exact: true }).click();
  await page.getByRole('button', { name: 'Novo usuário' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nome completo').fill('Equipe de teste');
  await dialog.getByLabel('E-mail').fill(uiEmail);
  await dialog.getByLabel('Senha').fill(senha);
  await dialog.getByLabel('Perfil de acesso').selectOption('Operador');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  const row = page.getByRole('row').filter({ hasText: uiEmail });
  await expect(row).toContainText('Operador');
  await row.getByLabel('Editar Equipe de teste').click();
  await dialog.getByLabel('Perfil de acesso').selectOption('Gestor');
  await dialog.getByLabel('Justificativa').fill('Promoção');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(row).toContainText('Gestor');
  await row.getByLabel('Inativar Equipe de teste').click();
  await dialog.getByLabel('Justificativa').fill('Fim de contrato');
  await dialog.getByRole('button', { name: 'Revogar acesso' }).click();
  await expect(row).toContainText('Revogado');
  await page.getByRole('button', { name: 'Relatórios', exact: true }).click();
  await page.getByRole('button', { name: 'Histórico / Auditoria da Filial', exact: true }).click();
  await expect(page.getByText('Fim de contrato')).toBeVisible();
  await expect(page.getByText('Promoção')).toBeVisible();
});
