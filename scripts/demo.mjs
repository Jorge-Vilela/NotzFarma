// Demonstração em uma nova base local. Todas as movimentações passam pela API.
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from '@playwright/test';
const baseURL = process.env.NOTZ_TEST_DEV === 'true' ? 'http://127.0.0.1:3011' : 'http://127.0.0.1:3000';
const xml = readFileSync('exemplos/nota-dois-lotes.xml', 'utf8');
const password = process.env.NOTZ_DEMO_PASSWORD;
if (!password) throw Error('Defina NOTZ_DEMO_PASSWORD no terminal com a senha da conta local de Jorge.');
const admin = await request.newContext({ baseURL }),
  operator = await request.newContext({ baseURL });
async function login(ctx, email, senha) {
  const response = await ctx.post('/api/v1/entrar', { data: { email, senha } });
  if (!response.ok()) throw Error('Falha ao entrar na conta de demonstração.');
  return response.json();
}
const first = await login(admin, 'jorge@notzfarma.test', password);
const store = first.branches.find((b) => b.empresa === 'Farmácia Horizonte' && b.nome === 'Centro');
if (!store) throw Error('A filial de demonstração não está disponível.');
const suffix = '?lojaId=' + store.id;
const stock = async () => (await admin.get('/api/v1/gestao/estoque' + suffix)).json();
async function send(path, acao, input, ctx = admin) {
  const res = await ctx.post('/api/v1/' + path + suffix, {
    data: { acao, ...input },
    headers: { 'Idempotency-Key': randomUUID() },
  });
  const data = await res.json();
  if (!res.ok()) throw Error(acao + ': ' + data.mensagem);
  return data;
}
const data = await stock();
const date = (days) =>
  new Date(Date.now() + days * 86400000).toLocaleDateString('sv-SE', { timeZone: store.fuso });
async function demo() {
  const existing = data.entradas.find((e) => xml.includes(e.chave));
  if (existing) {
    const result = await send('gestao/importar-xml', 'xml', {
      compra: existing.compra_id,
      deposito: existing.deposito_id,
      xml,
    });
    console.log(result.resumo);
    return;
  }
  if (data.cnpj || data.produtos.length || data.compras.length || data.enderecos.length)
    throw Error('Use a demonstração apenas em uma base inicial sem dados de estoque.');
  const { depots } = await (await admin.get('/api/v1/painel' + suffix)).json();
  const depot = (type) => depots.find((p) => p.tipo === type && p.ativo).id;
  const email = 'conferencia@notzfarma.test',
    senha = randomBytes(12).toString('hex') + 'a!';
  await send('base/acessos-por-filial', 'usuario', {
    nome: 'Conferente Demo',
    email,
    senha,
    perfil: 'Operador',
    fim: null,
  });
  console.log('Conta de conferência da demonstração:', email, senha);
  await login(operator, email, senha);
  const ean = '0123456789012',
    deposito = depot('Recebimento');
  await send('gestao/destinatario', 'destinatario', { cnpj: '90000000000202' });
  await send('gestao/produtos-e-embalagens', 'produto', {
    sku: 'HIG-001',
    descricao: 'Sabonete neutro 90 g',
    fabricante: 'Linha Exemplo',
    categoria: 'Higiene',
    unidade: 'CX',
    exigeLote: true,
    ean,
    embalagem: 'CX',
    fator: 1,
  });
  const partner = { cidade: 'Fortaleza', endereco: 'Rua de Demonstração, 10', prazo: 0 };
  const { id: fornecedor } = await send('gestao/clientes-e-fornecedores', 'parceiro', {
    ...partner,
    tipo: 'Fornecedor',
    codigo: 'F001',
    documento: '90000000000101',
    nome: 'Distribuidora Modelo',
  });
  await send('gestao/clientes-e-fornecedores', 'parceiro', {
    ...partner,
    tipo: 'Cliente',
    codigo: '00042',
    documento: '00000000042',
    nome: 'Cliente Exemplo',
  });
  async function label(deposito, zona) {
    return (
      await send('wms/mapa-do-deposito', 'endereco', {
        deposito,
        zona,
        rua: '01',
        predio: '01',
        nivel: '01',
        posicao: '01',
        capacidade: 500,
        minimo: 15,
        maximo: 25,
      })
    ).etiqueta;
  }
  const origem = await label(deposito, 'REC'),
    shelf = await label(depot('Salão de vendas'), 'SAL'),
    back = await label(depot('Retaguarda'), 'RET');
  const purchasePath = 'gestao/pedido-de-compra';
  const { id: compra } = await send(purchasePath, 'compra', {
    fornecedor,
    itens: [{ ean, quantidade: 14, preco: '12.50' }],
    prazo: 30,
    prevista: date(0),
  });
  await send(purchasePath, 'pedido', { id: compra, versao: 1, etapa: 'Aprovar' });
  await send(purchasePath, 'pedido', { id: compra, versao: 2, etapa: 'Enviar' });
  const { id: entrada } = await send('gestao/importar-xml', 'xml', { compra, deposito, xml });
  const { id: rodada } = await send(
    'wms/conferencia-cega',
    'contar',
    {
      entrada,
      endereco: origem,
      itens: [
        { ean, lote: 'A', quantidade: 6, validade: date(40) },
        { ean, lote: 'B', quantidade: 8, validade: date(90) },
      ],
    },
    operator,
  );
  await send('wms/aceite-de-entrada', 'aceitar', {
    entrada,
    rodada,
    quantidades: [6, 8],
    motivo: 'Demonstração de dois lotes conferidos',
  });
  for (const t of (await stock()).tarefas)
    await send(
      'wms/armazenagem',
      'guardar',
      {
        tarefa: t.id,
        origem,
        ean,
        destino: t.numero === 'A' ? shelf : back,
        lote: t.numero,
        quantidade: t.pendente,
      },
      operator,
    );
  const duplicate = await send('gestao/importar-xml', 'xml', { compra, deposito, xml });
  const result = await stock();
  console.log(
    duplicate.resumo,
    result.saldos.map((s) => ({
      lote: s.numero,
      fisico: s.fisico,
      disponivel: s.disponivel,
      endereco: s.etiqueta,
    })),
  );
  if (!duplicate.repetida || result.saldos.reduce((n, x) => n + x.disponivel, 0) !== 14)
    throw Error('Verifique o saldo.');
}
try {
  await demo();
} finally {
  for (const ctx of [admin, operator]) {
    await ctx.post('/api/v1/sair', { data: {} });
    await ctx.dispose();
  }
}
