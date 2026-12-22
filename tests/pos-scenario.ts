import { type APIRequestContext, expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { paths, stockPath, ledgerPath, type Stock, type Ledger } from '../lib/stock-model';
import { posPaths, posViewPath, type PosView, type ShiftClosing } from '../lib/pos-model';
import { gestaoPaths, reportsPath, type ReportsView } from '../lib/gestao-model';
import { gestaoProPaths, gestaoProViewPath, type GestaoProView } from '../lib/gestao-pro-model';
import { structurePath, usersPath } from '../lib/model';

type Inputs = {
  admin: APIRequestContext;
  login: (email: string) => Promise<APIRequestContext>;
  a: string;
  org: string;
  senha: string;
  page: Page;
  userEmail: string;
};

function futureDate(days: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function posScenario({ admin, login, a, org, senha, page, userEmail }: Inputs) {
  const ean = '7894900011517';
  const medEan = '7891000100103';
  const emit = '33333333000191';

  const sendStock = async (
    data: { acao: string; [field: string]: unknown },
    ctx = admin,
    expected = 200,
    key: string = randomUUID(),
  ) => {
    const route =
      data.acao === 'usuario'
        ? usersPath
        : data.acao === 'deposito'
          ? structurePath
          : '/api/v1/' + paths[data.acao as keyof typeof paths];
    const res = await ctx.post(route + '?lojaId=' + a, { data, headers: { 'Idempotency-Key': key } });
    const body = await res.json();
    expect(res.status(), 'stock:' + data.acao + ' ' + JSON.stringify(body)).toBe(expected);
    return body as { id: string; etiqueta: string };
  };

  const sendPos = async (
    data: { acao: keyof typeof posPaths; [field: string]: unknown },
    ctx = admin,
    expected = 200,
    key: string = randomUUID(),
  ) => {
    const route = '/api/v1/' + posPaths[data.acao];
    const res = await ctx.post(route + '?lojaId=' + a, { data, headers: { 'Idempotency-Key': key } });
    const body = await res.json();
    expect(res.status(), 'pos:' + data.acao + ' ' + JSON.stringify(body)).toBe(expected);
    return body as Record<string, unknown>;
  };

  const getStock = async (ctx = admin): Promise<Stock> => {
    const res = await ctx.get('/api/v1/' + stockPath + '?lojaId=' + a);
    expect(res.status()).toBe(200);
    return res.json();
  };

  const getPos = async (ctx = admin): Promise<PosView> => {
    const res = await ctx.get('/api/v1/' + posViewPath + '?lojaId=' + a);
    expect(res.status()).toBe(200);
    return res.json();
  };

  const getLedger = async (filter = ''): Promise<Ledger> =>
    (await admin.get('/api/v1/' + ledgerPath + '?lojaId=' + a + filter)).json();

  // Criar contas dedicadas para E2 (operador de balcão e farmacêutico).
  const opEmail = 'pdv-op-' + org.slice(0, 8) + '@teste.test';
  const phEmail = 'pdv-ph-' + org.slice(0, 8) + '@teste.test';
  await sendStock({ acao: 'usuario', nome: 'Caixa E2', email: opEmail, senha, perfil: 'Operador', fim: null });
  await sendStock({
    acao: 'usuario',
    nome: 'Farmacêutico E2',
    email: phEmail,
    senha,
    perfil: 'Farmacêutico',
    fim: null,
  });
  const op = await login(opEmail);
  const ph = await login(phEmail);

  // Preparar depósitos, endereços, produto HIG (14 caixas em 2 lotes: 6 A venc 40d, 8 B venc 90d) e 1 medicamento controlado.
  const { id: depRec } = await sendStock({
    acao: 'deposito',
    nome: 'Recebimento E2',
    codigo: 'RCE2',
    tipo: 'Recebimento',
  });
  const { id: depSalao } = await sendStock({
    acao: 'deposito',
    nome: 'Salão E2',
    codigo: 'SLE2',
    tipo: 'Salão de vendas',
  });
  const addrBase = { zona: 'P', rua: '1', predio: '1', nivel: '1', posicao: '1', capacidade: 500, minimo: 15, maximo: 25 };
  const endRec = await sendStock({ acao: 'endereco', deposito: depRec, ...addrBase });
  const endSalao = await sendStock({ acao: 'endereco', deposito: depSalao, ...addrBase });

  const { id: prodHig } = await sendStock({
    acao: 'produto',
    sku: 'E2HIG1',
    descricao: 'Vitamina E2',
    fabricante: 'Lab E2',
    categoria: 'Higiene',
    unidade: 'UN',
    exigeLote: true,
    ean,
    embalagem: 'CX',
    fator: 1,
  });
  const { id: prodMed } = await sendStock({
    acao: 'produto',
    sku: 'E2MED1',
    descricao: 'Antibiótico E2',
    fabricante: 'Lab E2',
    categoria: 'Medicamento',
    unidade: 'UN',
    exigeLote: true,
    ean: medEan,
    embalagem: 'CX',
    fator: 1,
  });
  await sendStock(
    {
      acao: 'ficha',
      produto: prodMed,
      principio: 'Amoxicilina Teste',
      concentracao: '500mg',
      forma: 'Cápsula',
      apresentacao: 'Caixa',
      via: 'Oral',
      receita: 'Retida',
      conservacao: 'Ambiente',
      minimo: 15,
      maximo: 25,
      liberado: true,
    },
    ph,
  );

  const { id: forn } = await sendStock({
    acao: 'parceiro',
    tipo: 'Fornecedor',
    codigo: 'F-E2',
    documento: emit,
    nome: 'Distribuidora E2',
    cidade: 'Natal',
    endereco: 'Av E2',
    prazo: 15,
  });
  const cnpj = (await getStock()).cnpj || '22222222000191';
  if (!(await getStock()).cnpj) await sendStock({ acao: 'destinatario', cnpj });

  const { id: compra } = await sendStock({
    acao: 'compra',
    fornecedor: forn,
    itens: [
      { ean, quantidade: 14, preco: '10.00' },
      { ean: medEan, quantidade: 5, preco: '20.00' },
    ],
    prazo: 15,
    prevista: '2030-01-01',
  });
  await sendStock({ acao: 'pedido', id: compra, versao: 1, etapa: 'Aprovar' });
  await sendStock({ acao: 'pedido', id: compra, versao: 2, etapa: 'Enviar' });

  const xml =
    '<NFe><infNFe Id="NFe352610' +
    emit +
    '000000000000000000000901"><emit><CNPJ>' +
    emit +
    '</CNPJ></emit><dest><CNPJ>' +
    cnpj +
    '</CNPJ></dest>' +
    `<det><prod><cEAN>${ean}</cEAN><uCom>CX</uCom><qCom>14.0000</qCom><vUnCom>10.00</vUnCom></prod></det>` +
    `<det><prod><cEAN>${medEan}</cEAN><uCom>CX</uCom><qCom>5.0000</qCom><vUnCom>20.00</vUnCom></prod></det>` +
    '</infNFe></NFe>';
  const { id: entrada } = await sendStock({ acao: 'xml', compra, deposito: depRec, xml });
  const val40 = futureDate(40);
  const val90 = futureDate(90);
  const { id: rodada } = await sendStock(
    {
      acao: 'contar',
      entrada,
      endereco: endRec.etiqueta,
      itens: [
        { ean, lote: 'LOTE-A', validade: val40, quantidade: 6 },
        { ean, lote: 'LOTE-B', validade: val90, quantidade: 8 },
        { ean: medEan, lote: 'LOTE-M', validade: val90, quantidade: 5 },
      ],
    },
    op,
  );
  await sendStock({ acao: 'aceitar', entrada, rodada, quantidades: [6, 8, 5], motivo: 'Entrada E2' });
  const afterAccept = await getStock();
  for (const t of afterAccept.tarefas.filter((x) => ['LOTE-A', 'LOTE-B', 'LOTE-M'].includes(x.numero))) {
    await sendStock(
      {
        acao: 'guardar',
        tarefa: t.id,
        origem: endRec.etiqueta,
        destino: endSalao.etiqueta,
        ean: t.ean,
        lote: t.numero,
        quantidade: t.pendente,
      },
      op,
    );
  }

  // 1. Turno único por terminal, preço vigente e invalidação de desconto
  const turno1 = (await sendPos({ acao: 'abrirTurno', terminal: 'CX-E2-1', aberturaCentavos: 10000 }, op)).id as string;
  await sendPos({ acao: 'abrirTurno', terminal: 'CX-E2-1', aberturaCentavos: 5000 }, op, 409);

  // Sem preço vigente -> 422
  await sendPos({ acao: 'cesta', turno: turno1, itens: [{ ean, quantidade: 1 }] }, op, 422);

  // Definir preços: Vitamina E2 = R$ 10,00 (1000 centavos), Antibiótico E2 = R$ 25,00 (2500 centavos)
  await sendPos({ acao: 'preco', ean, valorCentavos: 1000 });
  await sendPos({ acao: 'preco', ean: medEan, valorCentavos: 2500 });

  // Cesta com desconto e invalidação ao mudar quantidade
  const cestaDesc = await sendPos(
    { acao: 'cesta', turno: turno1, descontoCentavos: 100, itens: [{ ean, quantidade: 2 }] },
    admin,
  );
  expect(cestaDesc.descontoCentavos).toBe(100);
  const cestaEdit = await sendPos(
    {
      acao: 'cesta',
      id: cestaDesc.id,
      versao: 1,
      turno: turno1,
      descontoCentavos: 100,
      itens: [{ ean, quantidade: 3 }],
    },
    admin,
  );
  expect(cestaEdit.descontoInvalidado).toBe(true);
  expect(cestaEdit.descontoCentavos).toBe(0);
  await sendPos({ acao: 'cancelarVenda', venda: cestaDesc.id, versao: 2, motivo: 'Teste desconto' }, admin);

  // 2. Prova de estoque em duas sessões (FEFO 6 A + 8 B = 14; disputa 9 vs 6; reserva parcial rejeitada; F12 pós-separação)
  await test.step('Prova FEFO concorrente (9 vs 6) + separação + F12 bloqueio pós-separação', async () => {
    const v1 = (await sendPos({ acao: 'cesta', turno: turno1, itens: [{ ean, quantidade: 9 }] }, op)).id as string;
    const v2 = (await sendPos({ acao: 'cesta', turno: turno1, itens: [{ ean, quantidade: 6 }] }, op)).id as string;

    // Ajuste 04: permitirParcial=true rejeitado
    await sendPos({ acao: 'reservar', venda: v1, versao: 1, permitirParcial: true }, op, 422);

    // Disputa simultânea (Promise.all): exatamente uma vence e a outra recebe 422!
    const [r1, r2] = await Promise.all([
      op.post('/api/v1/' + posPaths.reservar + '?lojaId=' + a, {
        data: { acao: 'reservar', venda: v1, versao: 1 },
        headers: { 'Idempotency-Key': randomUUID() },
      }),
      admin.post('/api/v1/' + posPaths.reservar + '?lojaId=' + a, {
        data: { acao: 'reservar', venda: v2, versao: 1 },
        headers: { 'Idempotency-Key': randomUUID() },
      }),
    ]);
    const statuses = [r1.status(), r2.status()].sort();
    expect(statuses).toEqual([200, 422]);

    const winnerId = r1.status() === 200 ? v1 : v2;
    const loserId = r1.status() === 200 ? v2 : v1;
    await sendPos({ acao: 'cancelarVenda', venda: winnerId, versao: 2, motivo: 'Reiniciar sequência determinística' });
    await sendPos({ acao: 'cancelarVenda', venda: loserId, versao: 1, motivo: 'Reiniciar sequência determinística' });

    // Sequência determinística do plano: Caixa 1 reserva 9 (6 A + 3 B) -> sobram 5; Caixa 2 pede 6 -> 422
    const c1 = (await sendPos({ acao: 'cesta', turno: turno1, itens: [{ ean, quantidade: 9 }] }, op)).id as string;
    const c2 = (await sendPos({ acao: 'cesta', turno: turno1, itens: [{ ean, quantidade: 6 }] }, op)).id as string;

    const resv1 = await sendPos({ acao: 'reservar', venda: c1, versao: 1 }, op);
    expect(resv1.alocacoes).toEqual([
      { lote: 'LOTE-A', quantidade: 6 },
      { lote: 'LOTE-B', quantidade: 3 },
    ]);
    // Caixa 2 tenta reservar 6 -> recusado sem reter saldo
    await sendPos({ acao: 'reservar', venda: c2, versao: 1 }, op, 422);
    const midStock = (await getStock()).saldos.filter((s) => s.sku === 'E2HIG1');
    expect(midStock.reduce((s, x) => s + x.fisico, 0)).toBe(14);
    expect(midStock.reduce((s, x) => s + x.disponivel, 0)).toBe(5);

    // Separação: leitura de lote errado interrompe (422)
    await sendPos(
      {
        acao: 'separar',
        venda: c1,
        versao: 2,
        leituras: [
          { endereco: endSalao.etiqueta, ean, lote: 'LOTE-B', quantidade: 6 },
          { endereco: endSalao.etiqueta, ean, lote: 'LOTE-B', quantidade: 3 },
        ],
      },
      op,
      422,
    );
    // Leitura correta conclui separação
    await sendPos(
      {
        acao: 'separar',
        venda: c1,
        versao: 2,
        leituras: [
          { endereco: endSalao.etiqueta, ean, lote: 'LOTE-A', quantidade: 6 },
          { endereco: endSalao.etiqueta, ean, lote: 'LOTE-B', quantidade: 3 },
        ],
      },
      op,
    );

    // F12: bloquear LOTE-A após separação impede conclusão da venda!
    const lotA = (await getStock()).lotes.find((l) => l.numero === 'LOTE-A')!;
    const { id: bloqId } = await sendStock({
      acao: 'bloquear',
      lote: lotA.id,
      motivo: 'Bloqueio pós-separação F12',
      evidencia: 'Teste E2',
    });
    await sendPos(
      { acao: 'pagar', venda: c1, versao: 3, pagamentos: [{ meio: 'Pix', valorCentavos: 9000 }] },
      op,
      422,
    );
    // Farmacêutico libera bloqueio -> venda conclui com idempotência (repetição mantém 1 baixa -> 5 físicos)
    await sendStock({ acao: 'liberar', bloqueio: bloqId, motivo: 'Liberado após análise' }, ph);
    const payKey = randomUUID();
    await sendPos(
      { acao: 'pagar', venda: c1, versao: 3, pagamentos: [{ meio: 'Pix', valorCentavos: 9000 }] },
      op,
      200,
      payKey,
    );
    await sendPos(
      { acao: 'pagar', venda: c1, versao: 3, pagamentos: [{ meio: 'Pix', valorCentavos: 9000 }] },
      op,
      200,
      payKey,
    );
    const finalStock = (await getStock()).saldos.filter((s) => s.sku === 'E2HIG1');
    expect(finalStock.reduce((s, x) => s + x.fisico, 0)).toBe(5);
    expect(finalStock.reduce((s, x) => s + x.disponivel, 0)).toBe(5);
    await sendPos({ acao: 'cancelarVenda', venda: c2, versao: 1, motivo: 'Encerrar cesta recusada' });
  });

  // 3. Prova de caixa do plano: Abrir R$ 100, vender R$ 50 (R$ 30 Pix + R$ 20 Dinheiro), repetir confirmação, sangrar R$ 10 -> R$ 110 espécie, R$ 30 Pix, R$ 50 vendas!
  await test.step('Prova de caixa (R$ 100 abertura + R$ 30 Pix + R$ 20 Dinheiro - R$ 10 sangria = R$ 110 espécie)', async () => {
    const turnoCaixa = (
      await sendPos({
        acao: 'abrirTurno', terminal: 'CX-PROVA', aberturaCentavos: 10000, limiteSangriaCentavos: 2000,
      }, op)
    ).id as string;
    const alertForShift = async () => (await getPos(op)).turnos.find((t) => t.id === turnoCaixa)?.alerta_sangria;
    expect(await alertForShift()).toBe(false);
    await sendPos({ acao: 'cesta', turno: turnoCaixa, documentoConsumidor: '123', itens: [{ ean, quantidade: 5 }] }, op, 400);
    const v50 = (
      await sendPos({ acao: 'cesta', turno: turnoCaixa, documentoConsumidor: '12345678901', itens: [{ ean, quantidade: 5 }] }, op)
    ).id as string;
    await sendPos({ acao: 'reservar', venda: v50, versao: 1 }, op);
    const key50 = randomUUID();
    await sendPos(
      {
        acao: 'pagar',
        venda: v50,
        versao: 2,
        pagamentos: [
          { meio: 'Pix', valorCentavos: 3000 },
          { meio: 'Dinheiro', valorCentavos: 2000 },
        ],
      },
      op,
      200,
      key50,
    );
    // Repetir confirmação -> 1 única baixa e 1 lançamento no caixa
    await sendPos(
      {
        acao: 'pagar',
        venda: v50,
        versao: 2,
        pagamentos: [
          { meio: 'Pix', valorCentavos: 3000 },
          { meio: 'Dinheiro', valorCentavos: 2000 },
        ],
      },
      op,
      200,
      key50,
    );
    const panel = await getPos(op);
    expect(await alertForShift()).toBe(true);
    expect(panel.turnos.find((t) => t.id === turno1)?.alerta_sangria).toBe(false);
    const sale = panel.vendas.find((v) => v.id === v50)!;
    expect(sale.documento_mascarado).toBe('***.***.***-01');
    expect(JSON.stringify(sale)).not.toContain('12345678901');

    await page.goto('/?app=pdv');
    await page.locator('#email').fill(opEmail);
    await page.locator('#senha').fill(senha);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    const terminal = page.getByLabel('Terminal do turno');
    await terminal.selectOption(turno1);
    const alert = page.getByRole('button', { name: 'Registrar sangria' });
    await expect(alert).toHaveCount(0);
    await terminal.selectOption(turnoCaixa);
    await alert.click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Valor (R$)').fill('10,00');
    await dialog.getByRole('button', { name: 'Confirmar' }).click();
    await expect(alert).toHaveCount(0);
    expect(await alertForShift()).toBe(false);

    await page.keyboard.press('F2');
    await expect(dialog.getByText(/Pesquisa de Produtos/)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('F3');
    await dialog.getByLabel('CPF ou CNPJ').fill('33333333000191');
    await dialog.getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.locator('.inf-pdv-banner')).toContainText('33333333000191');
    await page.getByRole('button', { name: 'Atendimento 2', exact: true }).click();
    await expect(page.locator('.inf-pdv-banner')).not.toContainText('33333333000191');
    await page.getByRole('button', { name: 'Atendimento 1', exact: true }).click();
    await expect(page.locator('.inf-pdv-banner')).toContainText('33333333000191');
    await page.evaluate(() => { window.print = () => {}; });
    await page.getByRole('button', { name: 'Histórico / Pré-vendas', exact: true }).click();
    await page.getByRole('row').filter({ hasText: '#' + sale.numero + ' ' }).getByTitle('Imprimir cupom 80mm').click();
    await expect(page.locator('.thermal-receipt')).toContainText('***.***.***-01');
    await expect(page.locator('.thermal-receipt')).not.toContainText('33333333000191');
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.thermal-receipt')).toBeVisible();
    await expect(page.locator('.inf-pdv-banner')).toBeHidden();
    await expect(terminal).toBeHidden();
    await page.emulateMedia({ media: 'screen' });
    await page.keyboard.press('F10');
    await expect(page.locator('.inf-pdv-banner')).not.toContainText('33333333000191');
    await page.getByRole('button', { name: 'Caixa e turnos', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Caixa e turnos' })).toBeVisible();
    await expect(terminal).toHaveValue(turnoCaixa);
    await page.keyboard.press('F6');
    await expect(dialog.getByText('Sangria ou suprimento')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('F10');
    await expect(dialog.getByText('Fechar turno de caixa')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.context().clearCookies();
    const closeRes = await sendPos(
      { acao: 'fecharTurno', turno: turnoCaixa, contadoEspecieCentavos: 11000 },
      op,
    );
    const fech = closeRes.fechamento as ShiftClosing;
    expect(fech.especieEsperado).toBe(11000);
    expect(fech.pixTotal).toBe(3000);
    expect(fech.vendasTotal).toBe(5000);
    expect(fech.diferencaEspecie).toBe(0);
  });

  // 4. Revisão farmacêutica (F23/F24), fiscal rejeitado, fiscal incerto + consulta de protocolo, devolução segregada (F21), inventário (F22) e demanda perdida (Ajuste 06)
  await test.step('Revisão farmacêutica, fiscal incerto/rejeitado, devolução, inventário e demanda perdida', async () => {
    const vMed = (
      await sendPos({ acao: 'cesta', turno: turno1, itens: [{ ean: medEan, quantidade: 2 }] }, op)
    ).id as string;
    await sendPos({ acao: 'reservar', venda: vMed, versao: 1 }, op);
    // Pagar sem revisão farmacêutica -> 422
    await sendPos(
      { acao: 'pagar', venda: vMed, versao: 2, pagamentos: [{ meio: 'Pix', valorCentavos: 5000 }] },
      op,
      422,
    );
    // Operador tentando revisar -> 403
    await sendPos(
      { acao: 'revisarVenda', venda: vMed, versao: 2, decisao: 'Aprovar', motivo: 'Tentativa indevida' },
      op,
      403,
    );
    // Farmacêutico aprova
    await sendPos(
      { acao: 'revisarVenda', venda: vMed, versao: 2, decisao: 'Aprovar', motivo: 'Receita conferida OK' },
      ph,
    );
    // Operador recebe apenas situação (sem revisao_motivo)
    const opView = await getPos(op);
    const opSale = opView.vendas.find((v) => v.id === vMed)!;
    expect(opSale.revisao_estado).toBe('Aprovada');
    expect(opSale.revisao_motivo).toBeNull();

    // Simular envio fiscal incerto -> Pendente fiscal -> consultar protocolo conclui uma única vez!
    const inc = await sendPos(
      {
        acao: 'pagar',
        venda: vMed,
        versao: 3,
        pagamentos: [{ meio: 'Pix', valorCentavos: 5000 }],
        simuladoFiscal: 'incerto',
      },
      op,
    );
    expect(inc.estado).toBe('Pendente fiscal');
    const conf = await sendPos(
      { acao: 'consultarFiscal', venda: vMed, versao: 4, simuladoResultado: 'aprovar' },
      op,
    );
    expect(conf.estado).toBe('Concluída');
    // Tentar consultar de novo -> 409
    await sendPos({ acao: 'consultarFiscal', venda: vMed, versao: 5 }, op, 409);

    // Simular fiscal rejeitado -> Revisão sem baixar estoque
    const vRej = (
      await sendPos({ acao: 'cesta', turno: turno1, itens: [{ ean: medEan, quantidade: 1 }] }, op)
    ).id as string;
    await sendPos({ acao: 'reservar', venda: vRej, versao: 1 }, op);
    await sendPos(
      { acao: 'revisarVenda', venda: vRej, versao: 2, decisao: 'Aprovar', motivo: 'Receita OK' },
      ph,
    );
    const rej = await sendPos(
      {
        acao: 'pagar',
        venda: vRej,
        versao: 3,
        pagamentos: [{ meio: 'Pix', valorCentavos: 2500 }],
        simuladoFiscal: 'rejeitar',
      },
      op,
    );
    expect(rej.estado).toBe('Revisão');
    await sendPos({ acao: 'cancelarVenda', venda: vRej, versao: 4, motivo: 'Cancelar após rejeição fiscal' });

    // Devolução segregada (F21): endereço de venda recusado (422), recebimento aceito
    const lotM = (await getStock()).lotes.find((l) => l.numero === 'LOTE-M')!;
    await sendPos(
      {
        acao: 'devolver',
        venda: vMed,
        turno: turno1,
        lote: lotM.id,
        destino: endSalao.etiqueta,
        quantidade: 1,
        meioEstorno: 'Pix',
        motivo: 'Embalagem avariada',
      },
      op,
      422,
    );
    await sendPos(
      {
        acao: 'devolver',
        venda: vMed,
        turno: turno1,
        lote: lotM.id,
        destino: endRec.etiqueta,
        quantidade: 1,
        meioEstorno: 'Pix',
        motivo: 'Devolução segregada',
      },
      op,
    );

    // Inventário (F22): contar e aprovar ajuste uma única vez
    const inv = await sendPos(
      {
        acao: 'contarInventario',
        endereco: endSalao.etiqueta,
        lote: lotM.id,
        contado: 4,
        motivo: 'Contagem cíclica E2',
      },
      op,
    );
    await sendPos(
      { acao: 'aprovarInventario', inventario: inv.id, aprovar: true, motivo: 'Ajuste aprovado' },
      admin,
    );
    await sendPos(
      { acao: 'aprovarInventario', inventario: inv.id, aprovar: true, motivo: 'Repetição bloqueada' },
      admin,
      409,
    );

    // Demanda perdida (Ajuste 06) + atendimento
    await sendPos(
      { acao: 'demandaPerdida', turno: turno1, produto: prodHig, quantidade: 3, motivo: 'Sem estoque na loja' },
      op,
    );
    await sendPos(
      { acao: 'demandaPerdida', turno: turno1, produto: prodHig, quantidade: 2, motivo: 'Novo pedido no balcão' },
      op,
    );
    const ticket = await sendPos({ acao: 'atendimento', turno: turno1, etapa: 'Emitir', senha: 'A001' }, op);
    await sendPos({ acao: 'atendimento', id: ticket.id, etapa: 'IniciarCaixa' }, op);
    await sendPos({ acao: 'atendimento', id: ticket.id, etapa: 'Concluir' }, op);

    // Pagamento indefinido impede fechamento definitivo do turno!
    const vInd = (
      await sendPos({ acao: 'cesta', turno: turno1, itens: [{ ean: medEan, quantidade: 1 }] }, op)
    ).id as string;
    await sendPos({ acao: 'reservar', venda: vInd, versao: 1 }, op);
    await sendPos(
      { acao: 'revisarVenda', venda: vInd, versao: 2, decisao: 'Aprovar', motivo: 'Receita OK' },
      ph,
    );
    await sendPos(
      {
        acao: 'pagar',
        venda: vInd,
        versao: 3,
        pagamentos: [{ meio: 'Pix', valorCentavos: 2500, status: 'Indefinido' }],
      },
      op,
    );
    await sendPos({ acao: 'fecharTurno', turno: turno1, contadoEspecieCentavos: 10000 }, op, 422);

    // Verificar extrato refletindo saídas de venda e devolução/ajuste
    const led = await getLedger('&lote=LOTE-M');
    expect(led.final).toBe(5);
  });

  // 4.5. Gestao: código de vendedor, vendas por vendedor, curvas ABCDEFZ, faltas e transferências
  await test.step('Gestao · código de vendedor, curvas ABCDEFZ, faltas e transferências', async () => {
    const sendInf = async (acao: keyof typeof gestaoPaths, payload: Record<string, unknown>, expected = 200) => {
      const res = await admin.post('/api/v1/' + gestaoPaths[acao] + '?lojaId=' + a, {
        data: { acao, ...payload },
        headers: { 'Idempotency-Key': randomUUID() },
      });
      const body = await res.json();
      expect(res.status(), 'gestao:' + acao + ' ' + JSON.stringify(body)).toBe(expected);
      return body as Record<string, unknown>;
    };
    await sendInf('parametroEstoque', { produto: prodHig, minimo: 10, maximo: 30 });
    const trf = await sendInf('transferir', {
      origemEndereco: endSalao.etiqueta,
      destinoLojaId: a,
      destinoEndereco: endRec.etiqueta,
      lote: (await getStock()).lotes.find((l) => l.numero === 'LOTE-M')!.id,
      quantidade: 1,
      motivo: 'Transferência de teste Gestao',
    });
    await sendInf('receberTransferencia', { transferencia: trf.id, quantidade: 1 });

    const repRes = await admin.get('/api/v1/' + reportsPath + '?lojaId=' + a);
    expect(repRes.status()).toBe(200);
    const rep: ReportsView = await repRes.json();
    expect(rep.falteiro).toMatchObject([{ sku: 'E2HIG1', quantidade: 5, registros: 2 }]);
    const invalidDay = await admin.get('/api/v1/' + reportsPath + '?lojaId=' + a + '&diaFalteiro=2026-02-31');
    expect(invalidDay.status()).toBe(400);
    expect(rep.resumoVendas.cupons).toBeGreaterThanOrEqual(3);
    expect(rep.vendasPorVendedor.length).toBeGreaterThanOrEqual(1);
    expect(rep.curvaABCDEFZ.some((c) => c.curva === 'A')).toBe(true);
    expect(rep.faltas.some((f) => f.sku === 'E2HIG1' && f.situacao === 'Zerado')).toBe(true);
    expect(rep.transferencias.some((t) => t.id === trf.id && t.estado === 'Recebida')).toBe(true);

    // Gestao Pro: Convênio/PBM + Financeiro baixa parcial + SNGPC + Perda + Encomenda + Comissão + DRE
    const sendPro = async (
      acao: keyof typeof gestaoProPaths,
      payload: Record<string, unknown>,
      ctx = admin,
      expected = 200,
    ) => {
      const res = await ctx.post('/api/v1/' + gestaoProPaths[acao] + '?lojaId=' + a, {
        data: { acao, ...payload },
        headers: { 'Idempotency-Key': randomUUID() },
      });
      const body = await res.json();
      expect(res.status(), 'pro:' + acao + ' ' + JSON.stringify(body)).toBe(expected);
      return body as Record<string, unknown>;
    };

    const conv = await sendPro('convenio', {
      codigo: 'PBM1',
      nome: 'Farmácia Popular Teste',
      tipo: 'Farmácia Popular',
      descontoPct: 10,
      repassePct: 30,
      prazoDias: 30,
    });
    expect(conv.id).toBeTruthy();

    const tit = await sendPro('titulo', {
      tipo: 'Pagar',
      parceiroNome: 'Distribuidora E2',
      descricao: 'Boleto NF teste',
      vencimento: '2026-12-31',
      valorCentavos: 10000,
    });
    const baixa = await sendPro('baixarTitulo', {
      titulo: tit.id,
      valorCentavos: 4000,
      meio: 'Pix',
      motivo: 'Pagamento parcial 40 de 100',
    });
    expect(baixa.estado).toBe('Parcial');
    expect(baixa.abertoCentavos).toBe(6000);

    const lotMId = (await getStock()).lotes.find((l) => l.numero === 'LOTE-M')!.id;
    await sendPro(
      'sngpc',
      {
        lote: lotMId,
        tipo: 'Saída Venda',
        quantidade: 1,
        numeroReceita: 'REC-344-001',
        prescritorCrm: 'CRM-RN-1234',
        compradorDocumento: '12345678901',
        observacao: 'Dispensação controlada',
      },
      ph,
    );
    await sendPro('perda', {
      endereco: endSalao.etiqueta,
      lote: lotMId,
      quantidade: 1,
      categoria: 'Avaria',
      motivo: 'Caixa danificada',
    });
    const enc = await sendPro('encomenda', {
      clienteNome: 'Maria Teste',
      telefone: '84999990000',
      produto: prodHig,
      quantidade: 2,
      observacao: 'Encomenda urgente',
    });
    await sendPro('etapaEncomenda', { encomenda: enc.id, estado: 'Disponível' });

    const proRes = await admin.get('/api/v1/' + gestaoProViewPath + '?lojaId=' + a);
    expect(proRes.status()).toBe(200);
    const pro: GestaoProView = await proRes.json();
    expect(pro.convenios.some((c) => c.codigo === 'PBM1')).toBe(true);
    expect(pro.titulos.some((t) => t.id === tit.id && t.estado === 'Parcial')).toBe(true);
    expect(pro.sngpc.length).toBeGreaterThanOrEqual(1);
    expect(pro.perdas.length).toBeGreaterThanOrEqual(1);
    expect(pro.encomendas.some((e) => e.id === enc.id && e.estado === 'Disponível')).toBe(true);
    expect(pro.dre.faturamentoLiquido).toBeGreaterThan(0);

    // Configurações de integrações + Importação CSV/CMED
    await sendPro('configIntegracoes', {
      fiscalProvedor: 'Focus NFe',
      fiscalAmbiente: 'Homologação',
      fiscalUf: 'RN',
      fiscalSerie: 1,
      pixChave: '11111111000191',
      pixRecebedor: 'Farmacia Horizonte',
      tefProvedor: 'Stone',
      pbmProvedor: 'Farmácia Popular',
      sngpcCrfRt: 'CRF-RN-9999',
      impressoraLarguraMm: 80,
      servidorRedeUrl: 'http://192.168.1.100:3000',
    });
    const imp = await sendPro('importarCatalogo', {
      csv: 'SKU;DESCRICAO;FABRICANTE;CATEGORIA;UNIDADE;EAN;EMBALAGEM;FATOR;PRECO;CUSTO;PMC;CONTROLADO\nCSV-1;Dipirona CSV 500mg;Medley;Medicamento;UN;7896422500111;CX;1;9.50;3.20;12.00;NAO\n',
    });
    expect(imp.importados).toBe(1);

    // Módulos extras Gestao: Fidelidade, Delivery, Conciliação, Tributação/SPED e Cotações B2B
    const fid = await sendPro('fidelidade', {
      cpf: '12345678901',
      nome: 'Cliente Fidelidade',
      telefone: '84999991111',
      operacao: 'Acumular',
      pontos: 120,
      motivo: 'Compra balcão',
    });
    expect(fid.pontos).toBe(120);
    const fidResg = await sendPro('fidelidade', {
      cpf: '12345678901',
      nome: 'Cliente Fidelidade',
      operacao: 'Resgatar',
      pontos: 20,
      motivo: 'Desconto resgate',
    });
    expect(fidResg.pontos).toBe(100);

    const del = await sendPro('delivery', {
      canal: 'WhatsApp',
      clienteNome: 'João Entrega',
      telefone: '84988887777',
      endereco: 'Rua Central, 100',
      entregador: 'Carlos Motoboy',
      taxaCentavos: 500,
      valorCentavos: 4500,
      meioPagamento: 'Pix',
    });
    await sendPro('etapaDelivery', { delivery: del.id, estado: 'Saiu p/ entrega' });
    await sendPro('etapaDelivery', { delivery: del.id, estado: 'Entregue' });

    const conc = await sendPro('conciliacao', {
      tipo: 'Cartão crédito',
      operadora: 'Stone',
      referencia: 'NSU-9901',
      valorBrutoCentavos: 10000,
      taxaCentavos: 250,
      previstoEm: '2026-12-31',
    });
    await sendPro('decidirConciliacao', {
      conciliacao: conc.id,
      estado: 'Conciliado',
      observacao: 'Conferido no extrato Stone',
    });

    await sendPro('tributacao', {
      produto: prodHig,
      ncm: '30049099',
      cest: '1300100',
      cfop: '5405',
      cstCsosn: '500',
      aliquotaIcms: 18,
      substTributaria: true,
    });

    const cot = await sendPro('cotacao', {
      ean,
      quantidade: 30,
      propostas: [{ fornecedorId: forn, fornecedorNome: 'Distribuidora E2', precoUnitCentavos: 820, prazoDias: 4 }],
    });
    await sendPro('fecharCotacao', { cotacao: cot.id, fornecedorId: forn });

    const pro2: GestaoProView = await (await admin.get('/api/v1/' + gestaoProViewPath + '?lojaId=' + a)).json();
    expect(pro2.fidelidade.some((f) => f.cpf === '12345678901' && f.pontos === 100)).toBe(true);
    expect(pro2.deliveries.some((d) => d.id === del.id && d.estado === 'Entregue')).toBe(true);
    expect(pro2.conciliacoes.some((c) => c.id === conc.id && c.estado === 'Conciliado')).toBe(true);
    expect(pro2.tributacao.some((t) => t.id === prodHig && t.ncm === '30049099' && t.subst_tributaria)).toBe(true);
    expect(pro2.cotacoes.some((c) => c.id === cot.id && c.estado === 'Fechada')).toBe(true);
  });

  for (const ctx of [op, ph]) await ctx.dispose();

  // 5. Conferência no navegador
  await page.goto('/');
  await page.locator('#email').fill(userEmail);
  await page.locator('#senha').fill(senha);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Visão geral' })).toBeVisible();
  await page.getByRole('button', { name: 'Balcão e PDV', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Balcão e PDV' })).toBeVisible();
  await page.getByRole('button', { name: 'Histórico / Pré-vendas', exact: true }).click();
  await expect(page.locator('td', { hasText: 'Vitamina E2' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Caixa e turnos', exact: true }).click();
  await expect(page.getByText('CX-PROVA')).toBeVisible();
  await page.getByRole('button', { name: 'Inventário e devoluções', exact: true }).click();
  await expect(page.getByText('LOTE-M').first()).toBeVisible();
  await page.getByRole('button', { name: 'Compras', exact: true }).first().click();
  await page.getByRole('button', { name: 'Falteiro do balcão' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'E2HIG1' })).toContainText('5 un');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^falteiro-\d{4}-\d{2}-\d{2}\.csv$/);
  await page.getByLabel('Dia das faltas').fill('2000-01-01');
  await expect(page.getByText(/Nenhuma falta registrada no balcão/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Exportar CSV' })).toBeDisabled();
}
