import { type APIRequestContext, expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { paths, stockPath, ledgerPath, type Stock, type Ledger } from '../lib/stock-model';
import { structurePath, usersPath } from '../lib/model';

type Inputs = {
  admin: APIRequestContext;
  login: (email: string) => Promise<APIRequestContext>;
  a: string;
  b: string;
  org: string;
  senha: string;
  page: Page;
  userEmail: string;
};
export async function stockScenario({ admin, login, a, b, org, senha, page, userEmail }: Inputs) {
  const ean = '0123456789012',
    emit = '11111111000191',
    cnpj = '22222222000191';
  const send = async (
    data: { acao: string; [field: string]: unknown },
    ctx = admin,
    expected = 200,
    store = a,
    key: string = randomUUID(),
  ) => {
    const route =
      data.acao === 'usuario'
        ? usersPath
        : data.acao === 'deposito' || data.acao === 'situacao'
          ? structurePath
          : '/api/v1/' + paths[data.acao as keyof typeof paths];
    const result = await ctx.post(route + '?lojaId=' + store, { data, headers: { 'Idempotency-Key': key } });
    const output = await result.json();
    expect(result.status(), data.acao + ' ' + JSON.stringify(output)).toBe(expected);
    return output as { id: string; etiqueta: string; repetida?: boolean };
  };
  const stock = async (ctx = admin, store = a): Promise<Stock> => {
    const res = await ctx.get('/api/v1/' + stockPath + '?lojaId=' + store);
    expect(res.status()).toBe(200);
    return res.json();
  };
  const ledger = async (filter = ''): Promise<Ledger> =>
    (await admin.get('/api/v1/' + ledgerPath + '?lojaId=' + a + filter)).json();
  async function account(index: number, perfil: string) {
    const email = 'op' + index + org + '@teste.test';
    await send({ acao: 'usuario', nome: 'Pessoa ' + index, email, senha, perfil, fim: null });
    return login(email);
  }
  const op = await account(1, 'Operador'),
    op2 = await account(2, 'Operador'),
    ph = await account(3, 'Farmacêutico');
  const product = {
    acao: 'produto',
    sku: 'TEST1',
    descricao: 'Sabonete teste',
    categoria: 'Higiene',
    fabricante: 'Indústria',
    unidade: 'UN',
    exigeLote: true,
    ean,
    embalagem: 'CX',
    fator: 12,
  };
  const partner = {
    acao: 'parceiro',
    tipo: 'Fornecedor',
    codigo: '00041',
    documento: emit,
    nome: 'Fornecedor',
    cidade: 'Natal',
    endereco: 'Rua A',
    prazo: 10,
  };
  const { id: produto } = await send(product);
  await send({ ...product, sku: 'TEST2' }, admin, 409);
  await send({ ...product, sku: 'TEST2', ean: '0123456789013' }, admin, 400);
  await send(product, op, 403);
  const { id: fornecedor } = await send(partner);
  await send({ ...partner, tipo: 'Cliente', codigo: '00042' });
  expect((await stock()).parceiros.some((p) => p.codigo === '00042')).toBeTruthy();
  const { id: deposito } = await send({
    acao: 'deposito',
    nome: 'Entrada',
    codigo: 'RC',
    tipo: 'Recebimento',
  });
  const { id: ret } = await send({ acao: 'deposito', nome: 'Retaguarda', codigo: 'RT', tipo: 'Retaguarda' });
  const loc = {
    acao: 'endereco',
    deposito,
    zona: 'A',
    rua: '1',
    predio: '1',
    nivel: '1',
    posicao: '1',
    capacidade: 500,
    minimo: 15,
    maximo: 25,
  };
  const source = await send(loc),
    dest = await send({ ...loc, deposito: ret });
  await send({ acao: 'destinatario', cnpj });
  const order = {
    acao: 'compra',
    fornecedor,
    itens: [{ ean, quantidade: 100, preco: '5.00' }],
    prazo: 30,
    prevista: '2030-01-01',
  };
  await send({ acao: 'situacaoParceiro', id: fornecedor, bloqueado: true, motivo: 'Verificação' });
  await send(order, admin, 422);
  await send({ acao: 'situacaoParceiro', id: fornecedor, bloqueado: false, motivo: 'Verificado' });
  const { id: compra } = await send(order);
  const step = { acao: 'pedido', id: compra, versao: 1, etapa: 'Aprovar' };
  await send(step);
  await send({ ...order, id: compra, versao: 2 });
  await send({ ...step, versao: 3, etapa: 'Enviar' }, admin, 409);
  await send({ ...step, versao: 3 });
  await send({ ...step, versao: 4, etapa: 'Enviar' });
  await send({ ...order, id: compra, versao: 5 }, admin, 409);
  const xml = (n: number, qty: number) =>
    '<NFe><infNFe Id="NFe352610' +
    emit +
    String(n).padStart(24, '0') +
    '"><emit><CNPJ>' +
    emit +
    '</CNPJ></emit><dest><CNPJ>' +
    cnpj +
    '</CNPJ></dest><det><prod><cEAN>' +
    ean +
    '</cEAN><uCom>CX</uCom><qCom>' +
    qty +
    '.0000</qCom><vUnCom>5.00</vUnCom></prod></det></infNFe></NFe>';
  const note = { acao: 'xml', compra, deposito, xml: xml(1, 2) };
  await send({ ...note, xml: '<!DOCTYPE nota>' + note.xml }, admin, 422);
  await send({ ...note, xml: note.xml.replace(cnpj, '12345678901234') }, admin, 422);
  await send(note, admin, 422, b);
  const read = { ean, lote: 'LT1', quantidade: 2, validade: '2035-10-01' };
  const { id: entrada } = await send(note);
  const blind = await stock(op);
  expect(blind.compras).toHaveLength(0);
  expect(JSON.stringify(blind.entradas)).not.toMatch(/quantidade|itens|observacoes|preco/);
  const count = { acao: 'contar', entrada, endereco: source.etiqueta, itens: [read] };
  await send(count, admin, 403);
  await send({ ...count, endereco: dest.etiqueta }, op, 422);
  const { id: rodada } = await send(count, op);
  const ok = { acao: 'aceitar', entrada, rodada, quantidades: [2], motivo: 'Conferido' };
  await send(ok, op, 403);
  const key = randomUUID();
  await Promise.all([send(ok, admin, 200, a, key), send(ok, admin, 200, a, key)]);
  expect((await send(note)).repetida).toBe(true);
  const initial = await stock();
  expect(initial.saldos[0]).toMatchObject({ fisico: 24, disponivel: 0 });
  expect(initial.embalagens[0].ean).toBe(ean);
  expect((await stock(admin, b)).saldos).toEqual([]);
  await send(
    { acao: 'situacao', entidade: 'deposito', id: deposito, versao: 1, ativo: false, motivo: 'Teste' },
    admin,
    422,
  );
  await send({ acao: 'embalagem', produto, embalagem: 'CX', ean, fator: 1 });
  expect((await stock()).embalagens[0].historico).toHaveLength(2);
  const move = {
    acao: 'guardar',
    tarefa: initial.tarefas[0].id,
    origem: source.etiqueta,
    destino: dest.etiqueta,
    ean,
    lote: 'LT1',
    quantidade: 24,
  };
  await send({ ...move, ean: '7891234567895' }, op, 422);
  await send({ ...move, lote: 'NAO' }, op, 422);
  await send(move, op);
  await send(move, op, 409);
  expect((await ledger()).final).toBe(24);
  expect((await ledger('&endereco=' + dest.etiqueta)).entradas).toBe(24);
  await test.step('Controle de qualidade e segregação', async () => {
    const block = {
      acao: 'bloquear',
      lote: initial.lotes[0].id,
      motivo: 'Bloqueio teste',
      evidencia: 'Registro',
    };
    const { id: bloqueio } = await send(block);
    expect((await stock()).saldos[0].disponivel).toBe(0);
    const release = { acao: 'liberar', bloqueio, motivo: 'Revisão profissional' };
    await send(release, admin, 403);
    await send(release, ph);
    const measurement = {
      acao: 'medir',
      endereco: dest.id,
      leitura: 31,
      equipamento: 'S1',
      evidencia: 'Arquivo',
      data: new Date().toISOString(),
    };
    await send(measurement, ph);
    await send({ ...measurement, leitura: 20 }, ph);
    expect((await stock()).saldos[0].status).toBe('Bloqueado');
    const ficha = {
      acao: 'ficha',
      produto,
      principio: '',
      concentracao: '',
      forma: '',
      apresentacao: 'Caixa',
      via: '',
      receita: 'Dispensada',
      conservacao: 'Conforme ficha',
      minimo: 15,
      maximo: 25,
      liberado: true,
    };
    await send(ficha, admin, 403);
    await send(ficha, ph);
  });
  await test.step('Divergência, saldo parcial e dois lotes', async () => {
    const { id: second } = await send({ ...order, itens: [{ ean, quantidade: 100, preco: '5.00' }] });
    await send({ ...step, id: second });
    await send({ ...step, id: second, versao: 2, etapa: 'Enviar' });
    const { id: entry } = await send({ ...note, compra: second, xml: xml(2, 50) });
    const repeat = { ...count, entrada: entry, itens: [{ ...read, lote: 'B', quantidade: 48 }] };
    const first = await send(repeat, op);
    await send({ ...ok, entrada: entry, rodada: first.id, quantidades: [48] }, admin, 409);
    await send(repeat, op, 403);
    expect((await ledger()).final).toBe(24);
    const next = await send(repeat, op2);
    await send({ ...ok, entrada: entry, rodada: next.id, quantidades: [49] }, admin, 422);
    await send({ ...ok, entrada: entry, rodada: next.id, quantidades: [48] });
    const task = (await stock()).tarefas.find((t) => t.numero === 'B')!;
    await send({ ...move, tarefa: task.id, lote: 'B', quantidade: 20 }, op);
    const state = await stock();
    expect(
      state.saldos
        .filter((p) => p.numero === 'B')
        .map((p) => p.fisico)
        .sort(),
    ).toEqual([20, 28]);
    expect((await ledger('&lote=B')).final).toBe(48);
    const { id: third } = await send({ ...note, compra: second, xml: xml(3, 22) });
    const round = await send(
      {
        ...count,
        entrada: third,
        itens: [
          { ...read, lote: 'C', quantidade: 6 },
          { ...read, lote: 'D', quantidade: 16 },
        ],
      },
      op,
    );
    await send({ ...ok, entrada: third, rodada: round.id, quantidades: [6, 16] });
    const item = (await stock()).compras.find((o) => o.id === second)!.itens[0];
    expect(item.quantidade - item.recebido).toBe(30);
  });
  await test.step('F13 · produto pendente e validade incompleta não são liberados', async () => {
    const gtin = '7891234567895';
    const { id: medicine } = await send({
      ...product,
      ean: gtin,
      sku: 'MED1',
      categoria: 'Medicamento',
      descricao: 'Produto de teste',
      fator: 1,
    });
    const { id: purchase } = await send({ ...order, itens: [{ ean: gtin, quantidade: 2, preco: '5.00' }] });
    await send({ ...step, id: purchase });
    await send({ ...step, id: purchase, versao: 2, etapa: 'Enviar' });
    const { id: doc } = await send({ ...note, compra: purchase, xml: xml(4, 2).replace(ean, gtin) });
    const lot = { ean: gtin, quantidade: 1, lote: 'X', validade: '2035-01-01' };
    const newCount = await send(
      { ...count, entrada: doc, itens: [lot, { ...lot, lote: 'Y', validade: '2035-05' }] },
      op,
    );
    await send({ ...ok, entrada: doc, rodada: newCount.id, quantidades: [1, 1] });
    const before = await stock(),
      pending = before.tarefas.find((t) => t.numero === 'X')!;
    expect(pending.status).toBe('Em análise');
    await send({ ...move, tarefa: pending.id, lote: 'X', ean: gtin, quantidade: 1 }, op, 422);
    await send(
      {
        acao: 'ficha',
        produto: medicine,
        principio: 'Teste',
        concentracao: 'Fictícia',
        forma: 'Teste',
        apresentacao: 'Teste',
        via: 'Teste',
        receita: 'Teste',
        conservacao: 'Teste',
        minimo: 15,
        maximo: 25,
        liberado: true,
      },
      ph,
    );
    const after = await stock();
    expect(after.tarefas.find((t) => t.numero === 'Y')?.status).toBe('Validar data');
    expect(after.tarefas.find((t) => t.numero === 'X')?.status).toBe('Liberado');
    await send({
      acao: 'bloquear',
      lote: after.lotes.find((l) => l.numero === 'X')!.id,
      motivo: 'Interceptar',
      evidencia: 'Teste',
    });
    await send({ ...move, tarefa: pending.id, lote: 'X', ean: gtin, quantidade: 1 }, op, 422);
  });
  for (const ctx of [op, op2, ph]) await ctx.dispose();
  await page.goto('/');
  await page.locator('#email').fill(userEmail);
  await page.locator('#senha').fill(senha);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Visão geral' })).toBeVisible();
  await page.locator('.inf-toolbar').getByRole('button', { name: 'Estoque', exact: true }).click();
  await page.getByRole('button', { name: 'Extrato', exact: true }).first().click();
  await page.getByLabel('Lote', { exact: true }).fill('B');
  await page.getByRole('button', { name: 'Filtrar' }).click();
  await expect(page.locator('.totals').last()).toContainText('Saldo final48');
  await page.getByRole('button', { name: 'Clientes e fornecedores' }).click();
  await page.getByLabel('Buscar registros').fill('00042');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: 'Produtos', exact: true }).click();
  await page.getByRole('button', { name: 'Novo produto' }).click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('Descrição').fill('Higiene de teste');
  await modal.getByLabel('SKU').fill('HIG2');
  await modal.getByLabel('Fabricante').fill('Fábrica');
  await modal.getByLabel('GTIN / EAN').fill('12345670');
  await modal.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Higiene de teste')).toBeVisible();
  for (const mode of ['gestao', 'admin', 'estoque']) {
    await page.goto('/?app=' + mode);
    await page.getByLabel('Empresa e filial').selectOption(b);
    await page.getByRole('button', { name: 'Notas XML', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Recebimento' })).toBeVisible();
    await page.getByRole('button', { name: 'Importar XML', exact: true }).click();
    await modal.locator('input[type=file]').setInputFiles({
      name: 'nota.xml', mimeType: 'application/xml', buffer: Buffer.from(note.xml),
    });
    await modal.getByRole('button', { name: 'Importar XML' }).click();
    await expect(page.getByText(/Nota já importada. O saldo foi preservado./)).toBeVisible();
  }
}
