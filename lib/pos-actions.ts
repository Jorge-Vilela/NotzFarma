import { createHash, randomUUID } from 'node:crypto';
import { ensure, scope, transaction, type Identity } from './server';
import { availableLocation, fits, Store } from './stock-query';
import { isManager, type Product } from './stock-model';
import {
  mayPos,
  posCommand,
  posPaths,
  type PosCommand,
  type PosInstruction,
  type Sale,
  type SaleFiscal,
  type SaleItem,
  type SalePayment,
  type ShiftClosing,
} from './pos-model';

type SaleRow = Sale & { cliente_id: string | null };

async function getSale(q: Store, id: string): Promise<SaleRow> {
  return q.one<SaleRow>(
    `select id,turno_id,numero::text,cliente_id,estado,itens,desconto_centavos,subtotal_centavos,
      total_centavos,prazo_minimo_dias,revisao_necessaria,revisao_estado,revisao_motivo,
      pagamentos,fiscal,versao,criado_em::text,'' as autor,
      tipo_operacao,convenio_id,repasse_centavos,troco_centavos
     from farmacia.vendas where org_id=$1 and loja_id=$2 and id=$3`,
    [...q.args, id],
  );
}

async function releaseReservations(q: Store, vendaId: string) {
  const active = await q.rows<{ id: string; endereco_id: string; lote_id: string; quantidade: number }>(
    `select id,endereco_id,lote_id,quantidade from farmacia.reservas
     where org_id=$1 and loja_id=$2 and venda_id=$3 and ativa order by id`,
    [...q.args, vendaId],
  );
  for (const r of active) {
    await q.db.query(
      `update farmacia.posicoes set reservado=reservado-$3
       where org_id=$1 and endereco_id=$2 and lote_id=$4`,
      [q.org, r.endereco_id, r.quantidade, r.lote_id],
    );
  }
  if (active.length) {
    await q.db.query(
      'update farmacia.reservas set ativa=false where org_id=$1 and loja_id=$2 and venda_id=$3 and ativa',
      [...q.args, vendaId],
    );
  }
}

async function savePrice(q: Store, c: PosInstruction<'preco'>) {
  const pack = await q.one<{ id: string; embalagem: string; produto_id: string }>(
    'select id,embalagem,produto_id from farmacia.embalagens where org_id=$1 and ean=$2',
    [q.org, c.ean],
  );
  const inicio = c.inicio ?? new Date().toISOString();
  const fim = c.fim ?? null;
  ensure(!fim || Date.parse(fim) > Date.parse(inicio), 422, 'Fim da vigência deve ser após o início.');
  const existing = await q.rows<{ id: string; historico: unknown[] }>(
    'select id,historico from farmacia.precos where org_id=$1 and loja_id=$2 and embalagem_id=$3 and ativo',
    [...q.args, pack.id],
  );
  const entry = { valor_centavos: c.valorCentavos, data: new Date().toISOString(), autor: q.uid };
  if (existing[0]) {
    const hist = [...(existing[0].historico || []), entry];
    await q.db.query(
      'update farmacia.precos set valor_centavos=$1,inicio=$2,fim=$3,historico=$4 where id=$5',
      [c.valorCentavos, inicio, fim, JSON.stringify(hist), existing[0].id],
    );
    return { id: existing[0].id, resumo: 'Preço atualizado · ' + c.ean };
  }
  const id = await q.insert(
    `insert into farmacia.precos(org_id,loja_id,embalagem_id,valor_centavos,inicio,fim,historico,criado_por)
     values($1,$2,$3,$4,$5,$6,$7,$8)`,
    [...q.args, pack.id, c.valorCentavos, inicio, fim, JSON.stringify([entry]), q.uid],
  );
  return { id, resumo: 'Preço cadastrado · ' + c.ean };
}

async function openShift(q: Store, c: PosInstruction<'abrirTurno'>) {
  const open = await q.rows<{ id: string }>(
    "select id from farmacia.turnos where org_id=$1 and loja_id=$2 and terminal=$3 and estado='Aberto'",
    [...q.args, c.terminal],
  );
  ensure(!open.length, 409, 'Já existe um turno aberto neste terminal.');
  const id = await q.insert(
    `insert into farmacia.turnos(org_id,loja_id,terminal,operador_id,abertura_centavos,limite_sangria_centavos)
     values($1,$2,$3,$4,$5,$6)`,
    [...q.args, c.terminal, q.uid, c.aberturaCentavos, c.limiteSangriaCentavos ?? null],
  );
  return { id, resumo: 'Turno aberto · ' + c.terminal };
}

async function cashMove(q: Store, c: PosInstruction<'movimentoCaixa'>) {
  const shift = await q.one<{ id: string; estado: string }>(
    'select id,estado from farmacia.turnos where org_id=$1 and loja_id=$2 and id=$3',
    [...q.args, c.turno],
  );
  ensure(shift.estado === 'Aberto', 409, 'Turno já está fechado.');
  const id = await q.insert(
    `insert into farmacia.movimentos_caixa(org_id,loja_id,turno_id,tipo,meio,valor_centavos,motivo,criado_por)
     values($1,$2,$3,$4,'Dinheiro',$5,$6,$7)`,
    [...q.args, c.turno, c.tipo, c.valorCentavos, c.motivo, q.uid],
  );
  return { id, resumo: c.tipo + ' registrada no caixa' };
}

async function closeShift(q: Store, c: PosInstruction<'fecharTurno'>) {
  const shift = await q.one<{ id: string; estado: string; abertura_centavos: number; terminal: string }>(
    'select id,estado,abertura_centavos,terminal from farmacia.turnos where org_id=$1 and loja_id=$2 and id=$3',
    [...q.args, c.turno],
  );
  ensure(shift.estado === 'Aberto', 409, 'Turno já está fechado.');

  const pendingSales = await q.rows<{ estado: string; pagamentos: SalePayment[] }>(
    'select estado,pagamentos from farmacia.vendas where org_id=$1 and loja_id=$2 and turno_id=$3',
    [...q.args, c.turno],
  );
  const hasUndefinedPayment = pendingSales.some((v) =>
    (v.pagamentos || []).some((p) => p.status === 'Indefinido'),
  );
  ensure(
    !hasUndefinedPayment,
    422,
    'Existe pagamento indefinido neste turno. Resolva antes de fechar o caixa.',
  );
  const hasPendingFiscal = pendingSales.some((v) => v.estado === 'Pendente fiscal');
  ensure(!hasPendingFiscal, 422, 'Existe venda com protocolo fiscal pendente neste turno.');

  const moves = await q.rows<{ tipo: string; meio: string; valor_centavos: number }>(
    'select tipo,meio,valor_centavos from farmacia.movimentos_caixa where org_id=$1 and loja_id=$2 and turno_id=$3',
    [...q.args, c.turno],
  );
  let vendasDinheiro = 0,
    pixTotal = 0,
    creditoTotal = 0,
    debitoTotal = 0,
    suprimentosTotal = 0,
    sangriasTotal = 0,
    estornosDinheiro = 0,
    estornosTotal = 0;

  for (const m of moves) {
    if (m.tipo === 'Venda') {
      if (m.meio === 'Dinheiro') vendasDinheiro += m.valor_centavos;
      else if (m.meio === 'Pix') pixTotal += m.valor_centavos;
      else if (m.meio === 'Cartão crédito') creditoTotal += m.valor_centavos;
      else if (m.meio === 'Cartão débito') debitoTotal += m.valor_centavos;
    } else if (m.tipo === 'Suprimento') {
      suprimentosTotal += m.valor_centavos;
    } else if (m.tipo === 'Sangria') {
      sangriasTotal += m.valor_centavos;
    } else if (m.tipo === 'Estorno') {
      estornosTotal += m.valor_centavos;
      if (m.meio === 'Dinheiro') estornosDinheiro += m.valor_centavos;
    }
  }
  const vendasTotal = vendasDinheiro + pixTotal + creditoTotal + debitoTotal;
  const especieEsperado =
    shift.abertura_centavos + vendasDinheiro + suprimentosTotal - sangriasTotal - estornosDinheiro;
  const fechamento: ShiftClosing = {
    especieEsperado,
    especieContado: c.contadoEspecieCentavos,
    diferencaEspecie: c.contadoEspecieCentavos - especieEsperado,
    pixTotal,
    creditoTotal,
    debitoTotal,
    vendasTotal,
    suprimentosTotal,
    sangriasTotal,
    estornosTotal,
  };
  await q.db.query(
    "update farmacia.turnos set estado='Fechado',fechamento=$1,fechado_em=now(),versao=versao+1 where id=$2",
    [JSON.stringify(fechamento), c.turno],
  );
  return { id: c.turno, resumo: 'Turno fechado · ' + shift.terminal, fechamento };
}

async function saveBasket(q: Store, c: PosInstruction<'cesta'>) {
  const shift = await q.one<{ estado: string }>(
    'select estado from farmacia.turnos where org_id=$1 and loja_id=$2 and id=$3',
    [...q.args, c.turno],
  );
  ensure(shift.estado === 'Aberto', 409, 'Abra um turno antes de iniciar a venda.');

  const itens: SaleItem[] = [];
  let subtotal = 0;
  let needsReview = false;

  for (const reqItem of c.itens) {
    ensure(!itens.some((i) => i.ean === reqItem.ean), 422, 'Agrupe quantidades da mesma apresentação.');
    const row = await q.one<{
      embalagem_id: string;
      produto_id: string;
      fator: number;
      embalagem: string;
      sku: string;
      descricao: string;
      categoria: string;
      ficha: Product['ficha'];
    }>(
      `select e.id as embalagem_id,e.produto_id,e.fator,e.embalagem,p.sku,p.descricao,p.categoria,p.ficha
       from farmacia.embalagens e join farmacia.produtos p on p.id=e.produto_id
       where e.org_id=$1 and e.ean=$2`,
      [q.org, reqItem.ean],
    );
    if (row.categoria === 'Medicamento' && row.ficha) {
      ensure(row.ficha.liberado, 422, 'Venda suspensa para este medicamento.');
    }
    const exigeRevisao =
      row.categoria === 'Medicamento' &&
      row.ficha !== null &&
      Boolean(row.ficha.receita) &&
      row.ficha.receita !== 'Dispensada' &&
      row.ficha.receita.toLowerCase() !== 'sem receita';
    if (exigeRevisao) needsReview = true;

    const priceRows = await q.rows<{
      valor_centavos: number;
      promocao_centavos: number | null;
      promocao_fim: string | null;
    }>(
      `select valor_centavos,promocao_centavos,promocao_fim::text from farmacia.precos
       where org_id=$1 and loja_id=$2 and embalagem_id=$3 and ativo
         and inicio <= now() and (fim is null or fim > now())
       order by inicio desc limit 1`,
      [...q.args, row.embalagem_id],
    );
    ensure(priceRows[0], 422, 'Produto sem preço vigente nesta filial · ' + row.descricao);
    const promoAtiva =
      priceRows[0].promocao_centavos !== null &&
      (!priceRows[0].promocao_fim || Date.parse(priceRows[0].promocao_fim) > Date.now());
    const precoCentavos = promoAtiva ? priceRows[0].promocao_centavos! : priceRows[0].valor_centavos;
    const totalItem = precoCentavos * reqItem.quantidade;
    subtotal += totalItem;
    itens.push({
      ean: reqItem.ean,
      produto_id: row.produto_id,
      sku: row.sku,
      descricao: row.descricao,
      embalagem: row.embalagem,
      fator: row.fator,
      quantidade: reqItem.quantidade,
      unidades: reqItem.quantidade * row.fator,
      preco_centavos: precoCentavos,
      total_centavos: totalItem,
      exige_revisao: exigeRevisao,
    });
  }

  let desconto = c.descontoCentavos ?? 0;
  let descontoInvalidado = false;
  let revisaoEstado = needsReview ? 'Pendente' : 'Dispensada';

  if (c.id) {
    const prev = await getSale(q, c.id);
    ensure(
      prev.versao === c.versao && ['Rascunho', 'Reservada'].includes(prev.estado),
      409,
      'Venda já avançou ou foi alterada. Atualize a tela.',
    );
    // Se quantidade ou apresentação mudou, invalida desconto anterior e decisão farmacêutica!
    const changedQtyOrPack =
      prev.itens.length !== itens.length ||
      itens.some((it, idx) => prev.itens[idx]?.ean !== it.ean || prev.itens[idx]?.quantidade !== it.quantidade);
    if (changedQtyOrPack && prev.desconto_centavos > 0 && c.descontoCentavos === undefined) {
      desconto = 0;
      descontoInvalidado = true;
    } else if (changedQtyOrPack && prev.desconto_centavos > 0 && desconto === prev.desconto_centavos) {
      desconto = 0;
      descontoInvalidado = true;
    }
    if (!changedQtyOrPack && prev.revisao_estado === 'Aprovada' && needsReview) {
      revisaoEstado = 'Aprovada';
    }
    if (prev.estado === 'Reservada') {
      await releaseReservations(q, prev.id);
    }
  }

  let repasseCentavos = 0;
  let convenioId: string | null = c.convenioId ?? null;
  if (convenioId) {
    const conv = await q.one<{ desconto_pct: number; repasse_pct: number; ativo: boolean }>(
      'select desconto_pct::float8,repasse_pct::float8,ativo from farmacia.convenios where org_id=$1 and id=$2',
      [q.org, convenioId],
    );
    ensure(conv.ativo, 422, 'Convênio/PBM inativo.');
    if (desconto === 0 && conv.desconto_pct > 0) {
      desconto = Math.round((subtotal * conv.desconto_pct) / 100);
    }
    repasseCentavos = Math.round(((subtotal - desconto) * conv.repasse_pct) / 100);
  } else {
    convenioId = null;
  }

  ensure(desconto <= subtotal, 422, 'Desconto maior que o subtotal da venda.');
  if (!isManager(q.s.current.perfil) && !convenioId && subtotal > 0) {
    ensure(desconto * 20 <= subtotal, 403, 'Operador pode aplicar no máximo 5% de desconto.');
  }
  const total = Math.max(0, subtotal - desconto - repasseCentavos);

  let vendedorId = q.uid;
  let vendedorCodigo: string | null = null;
  if (c.vendedorCodigo) {
    const seller = await q.one<{ id: string; codigo_vendedor: string }>(
      'select id,codigo_vendedor from farmacia.usuarios where org_id=$1 and upper(codigo_vendedor)=$2',
      [q.org, c.vendedorCodigo.toUpperCase()],
    );
    vendedorId = seller.id;
    vendedorCodigo = seller.codigo_vendedor;
  } else {
    const self = await q.rows<{ codigo_vendedor: string | null }>(
      'select codigo_vendedor from farmacia.usuarios where org_id=$1 and id=$2',
      [q.org, q.uid],
    );
    vendedorCodigo = self[0]?.codigo_vendedor ?? null;
  }

  if (c.id) {
    await q.db.query(
      `update farmacia.vendas
       set itens=$1,desconto_centavos=$2,subtotal_centavos=$3,total_centavos=$4,
           prazo_minimo_dias=$5,revisao_necessaria=$6,revisao_estado=$7,
           revisao_por=case when $7='Aprovada' then revisao_por else null end,
           revisao_em=case when $7='Aprovada' then revisao_em else null end,
           revisao_motivo=case when $7='Aprovada' then revisao_motivo else null end,
           documento_consumidor=case when $9 then $10 else documento_consumidor end,
           tipo_operacao=coalesce($11,tipo_operacao),
           convenio_id=$12,
           repasse_centavos=$13,
           vendedor_id=case when $14 then $15 else vendedor_id end,
           vendedor_codigo=case when $14 then $16 else vendedor_codigo end,
           estado='Rascunho',versao=versao+1,atualizado_em=now()
       where id=$8`,
      [
        JSON.stringify(itens),
        desconto,
        subtotal,
        total,
        c.prazoMinimoDias ?? 0,
        needsReview,
        revisaoEstado,
        c.id,
        c.documentoConsumidor !== undefined,
        c.documentoConsumidor ?? null,
        c.tipoOperacao ?? null,
        convenioId,
        repasseCentavos,
        Boolean(c.vendedorCodigo),
        vendedorId,
        vendedorCodigo,
      ],
    );
    return {
      id: c.id,
      resumo: 'Cesta atualizada',
      descontoInvalidado,
      descontoCentavos: desconto,
      totalCentavos: total,
      revisaoEstado,
    };
  }

  const id = await q.insert(
    `insert into farmacia.vendas(org_id,loja_id,turno_id,cliente_id,vendedor_id,vendedor_codigo,tipo_operacao,convenio_id,repasse_centavos,itens,desconto_centavos,subtotal_centavos,total_centavos,prazo_minimo_dias,revisao_necessaria,revisao_estado,criado_por,documento_consumidor)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
    [
      ...q.args,
      c.turno,
      c.cliente ?? null,
      vendedorId,
      vendedorCodigo,
      c.tipoOperacao ?? 'Venda',
      convenioId,
      repasseCentavos,
      JSON.stringify(itens),
      desconto,
      subtotal,
      total,
      c.prazoMinimoDias ?? 0,
      needsReview,
      revisaoEstado,
      q.uid,
      c.documentoConsumidor ?? null,
    ],
  );
  return {
    id,
    resumo:
      (c.tipoOperacao === 'Pré-venda' ? 'Pré-venda criada' : 'Cesta criada') +
      (vendedorCodigo ? ' · Vendedor ' + vendedorCodigo : ''),
    descontoCentavos: desconto,
    repasseCentavos,
    totalCentavos: total,
    revisaoEstado,
    vendedorCodigo,
  };
}

async function reserveSale(q: Store, c: PosInstruction<'reservar'>) {
  ensure(c.permitirParcial !== true, 422, 'Reserva parcial não é permitida nesta versão.');
  const sale = await getSale(q, c.venda);
  ensure(sale.versao === c.versao && sale.estado === 'Rascunho', 409, 'Venda já reservada ou alterada.');

  const locations = await q.locations();
  const lots = await q.lots();
  const products = await q.rows<{ id: string; ficha: Product['ficha'] }>(
    'select id,ficha from farmacia.produtos where org_id=$1',
    [q.org],
  );
  const storeDate = (
    await q.one<{ hoje: string }>(
      'select (now() at time zone fuso)::date::text as hoje from farmacia.lojas where id=$1',
      [q.loja],
    )
  ).hoje;
  const minDateObj = new Date(storeDate + 'T00:00:00Z');
  minDateObj.setUTCDate(minDateObj.getUTCDate() + sale.prazo_minimo_dias);
  const minValidity = minDateObj.toISOString().slice(0, 10);

  // Travar posições em ordem estável para evitar corrida entre sessões concorrentes.
  const lockedPos = await q.rows<{
    id: string;
    endereco_id: string;
    lote_id: string;
    fisico: number;
    reservado: number;
  }>(
    `select p.id,p.endereco_id,p.lote_id,p.fisico,p.reservado
     from farmacia.posicoes p join farmacia.lotes l on l.id=p.lote_id
     where p.org_id=$1 and l.loja_id=$2 and p.fisico > p.reservado
     order by p.id for update`,
  );

  const allocations: {
    posId: string;
    enderecoId: string;
    loteId: string;
    lote: string;
    produtoId: string;
    ean: string;
    quantidade: number;
  }[] = [];
  const shortages: { ean: string; faltando: number }[] = [];
  const remainingByPos = new Map(lockedPos.map((p) => [p.id, p.fisico - p.reservado]));

  for (const item of sale.itens) {
    const prod = products.find((p) => p.id === item.produto_id);
    const eligible = lockedPos
      .map((p) => {
        const lot = lots.find((l) => l.id === p.lote_id);
        const loc = locations.find((e) => e.id === p.endereco_id);
        return { p, lot, loc };
      })
      .filter(({ lot, loc }) => {
        if (!lot || !loc || lot.produto_id !== item.produto_id) return false;
        if (lot.status !== 'Liberado') return false;
        if (!availableLocation(loc) || !fits(loc, prod?.ficha ?? null)) return false;
        if (lot.validade && lot.validade < minValidity) return false;
        return true;
      })
      // FEFO: primeiro o lote que vence antes.
      .sort((a, b) => {
        const va = a.lot!.validade || '9999-12-31';
        const vb = b.lot!.validade || '9999-12-31';
        return va !== vb ? va.localeCompare(vb) : a.p.id.localeCompare(b.p.id);
      });

    let need = item.unidades;
    for (const { p, lot } of eligible) {
      if (need <= 0) break;
      const avail = remainingByPos.get(p.id) ?? 0;
      if (avail <= 0) continue;
      const take = Math.min(avail, need);
      remainingByPos.set(p.id, avail - take);
      need -= take;
      allocations.push({
        posId: p.id,
        enderecoId: p.endereco_id,
        loteId: p.lote_id,
        lote: lot!.numero,
        produtoId: item.produto_id,
        ean: item.ean,
        quantidade: take,
      });
    }
    if (need > 0) shortages.push({ ean: item.ean, faltando: need });
  }

  ensure(
    !shortages.length,
    422,
    'Estoque insuficiente para reserva integral: ' +
      shortages.map((s) => s.ean + ' (faltam ' + s.faltando + ' un)').join(', '),
  );

  for (const a of allocations) {
    await q.db.query('update farmacia.posicoes set reservado=reservado+$1 where id=$2', [
      a.quantidade,
      a.posId,
    ]);
    await q.db.query(
      `insert into farmacia.reservas(org_id,loja_id,venda_id,produto_id,ean,lote_id,endereco_id,quantidade)
       values($1,$2,$3,$4,$5,$6,$7,$8)`,
      [...q.args, sale.id, a.produtoId, a.ean, a.loteId, a.enderecoId, a.quantidade],
    );
  }

  await q.db.query(
    "update farmacia.vendas set estado='Reservada',versao=versao+1,atualizado_em=now() where id=$1",
    [sale.id],
  );
  return {
    id: sale.id,
    resumo: 'Estoque reservado (FEFO) · Venda ' + sale.numero,
    alocacoes: allocations.map((a) => ({ lote: a.lote, quantidade: a.quantidade })),
  };
}

async function pickSale(q: Store, c: PosInstruction<'separar'>) {
  const sale = await getSale(q, c.venda);
  ensure(sale.versao === c.versao && sale.estado === 'Reservada', 409, 'Venda não está aguardando separação.');

  const active = await q.rows<{
    id: string;
    ean: string;
    lote: string;
    etiqueta: string;
    quantidade: number;
  }>(
    `select r.id,r.ean,l.numero as lote,e.etiqueta,r.quantidade
     from farmacia.reservas r
     join farmacia.lotes l on l.id=r.lote_id
     join farmacia.enderecos e on e.id=r.endereco_id
     where r.org_id=$1 and r.loja_id=$2 and r.venda_id=$3 and r.ativa`,
    [...q.args, sale.id],
  );
  ensure(active.length === c.leituras.length, 422, 'Leia todos os lotes reservados para concluir a separação.');

  const matched = new Set<string>();
  for (const read of c.leituras) {
    const found = active.find(
      (r) =>
        !matched.has(r.id) &&
        r.etiqueta === read.endereco &&
        r.ean === read.ean &&
        r.lote === read.lote &&
        r.quantidade === read.quantidade,
    );
    ensure(
      found,
      422,
      'Leitura divergente da reserva (' +
        read.lote +
        ' em ' +
        read.endereco +
        '). Use a troca explícita de lote.',
    );
    matched.add(found.id);
  }

  await q.db.query(
    'update farmacia.reservas set separado=true where org_id=$1 and loja_id=$2 and venda_id=$3 and ativa',
    [...q.args, sale.id],
  );
  await q.db.query(
    "update farmacia.vendas set estado='Separada',versao=versao+1,atualizado_em=now() where id=$1",
    [sale.id],
  );
  return { id: sale.id, resumo: 'Separação conferida · Venda ' + sale.numero };
}

async function swapLot(q: Store, c: PosInstruction<'trocarLote'>) {
  const sale = await getSale(q, c.venda);
  ensure(
    sale.versao === c.versao && ['Reservada', 'Separada'].includes(sale.estado),
    409,
    'Venda não permite troca de lote neste estado.',
  );
  const resv = await q.one<{
    id: string;
    produto_id: string;
    endereco_id: string;
    lote_id: string;
    quantidade: number;
  }>(
    `select id,produto_id,endereco_id,lote_id,quantidade from farmacia.reservas
     where org_id=$1 and loja_id=$2 and venda_id=$3 and id=$4 and ativa`,
    [...q.args, sale.id, c.reserva],
  );
  const locations = await q.locations();
  const newLoc = locations.find((e) => e.etiqueta === c.novoEndereco);
  ensure(newLoc && availableLocation(newLoc), 422, 'Endereço de destino inválido para venda.');
  const lots = await q.lots();
  const newLot = lots.find((l) => l.produto_id === resv.produto_id && l.numero === c.novoLote);
  ensure(newLot && newLot.status === 'Liberado', 422, 'Novo lote indisponível ou bloqueado.');

  const prod = await q.one<{ ficha: Product['ficha'] }>(
    'select ficha from farmacia.produtos where org_id=$1 and id=$2',
    [q.org, resv.produto_id],
  );
  ensure(fits(newLoc, prod.ficha), 422, 'Endereço incompatível com a conservação do produto.');

  const newPosRows = await q.rows<{ id: string; fisico: number; reservado: number }>(
    'select id,fisico,reservado from farmacia.posicoes where org_id=$1 and endereco_id=$2 and lote_id=$3 for update',
    [q.org, newLoc.id, newLot.id],
  );
  ensure(
    newPosRows[0] && newPosRows[0].fisico - newPosRows[0].reservado >= resv.quantidade,
    422,
    'Novo lote sem saldo disponível suficiente para troca.',
  );

  await q.db.query(
    'update farmacia.posicoes set reservado=reservado-$1 where org_id=$2 and endereco_id=$3 and lote_id=$4',
    [resv.quantidade, q.org, resv.endereco_id, resv.lote_id],
  );
  await q.db.query('update farmacia.posicoes set reservado=reservado+$1 where id=$2', [
    resv.quantidade,
    newPosRows[0].id,
  ]);
  await q.db.query(
    'update farmacia.reservas set endereco_id=$1,lote_id=$2,separado=false where id=$3',
    [newLoc.id, newLot.id, resv.id],
  );
  await q.db.query(
    "update farmacia.vendas set estado='Reservada',versao=versao+1,atualizado_em=now() where id=$1",
    [sale.id],
  );
  return { id: sale.id, resumo: 'Lote realocado para ' + c.novoLote + ' · Venda ' + sale.numero };
}

async function reviewSale(q: Store, c: PosInstruction<'revisarVenda'>) {
  const sale = await getSale(q, c.venda);
  ensure(
    sale.versao === c.versao && ['Rascunho', 'Reservada', 'Separada'].includes(sale.estado),
    409,
    'Venda não está disponível para revisão.',
  );
  ensure(sale.revisao_necessaria, 422, 'Esta venda não exige revisão farmacêutica.');
  const next = c.decisao === 'Aprovar' ? 'Aprovada' : 'Recusada';
  await q.db.query(
    `update farmacia.vendas
     set revisao_estado=$1,revisao_por=$2,revisao_em=now(),revisao_motivo=$3,versao=versao+1,atualizado_em=now()
     where id=$4`,
    [next, q.uid, c.motivo, sale.id],
  );
  return { id: sale.id, resumo: 'Revisão farmacêutica: ' + next + ' · Venda ' + sale.numero };
}

async function finalizeSaleAtomic(
  q: Store,
  sale: SaleRow,
  pagamentos: SalePayment[],
  fiscal: SaleFiscal,
  trocoCentavos = 0,
) {
  const active = await q.rows<{
    id: string;
    endereco_id: string;
    lote_id: string;
    quantidade: number;
  }>(
    `select id,endereco_id,lote_id,quantidade from farmacia.reservas
     where org_id=$1 and loja_id=$2 and venda_id=$3 and ativa order by id`,
    [...q.args, sale.id],
  );
  ensure(active.length > 0, 409, 'Nenhuma reserva ativa para baixar.');

  // F12 + F20: revalidar que nenhum lote foi bloqueado ou venceu após a separação!
  const lots = await q.lots();
  for (const r of active) {
    const lot = lots.find((l) => l.id === r.lote_id);
    ensure(
      lot && lot.status === 'Liberado',
      422,
      'Lote ' + (lot?.numero ?? '') + ' bloqueado ou indisponível após separação. Baixa impedida.',
    );
  }

  for (const r of active) {
    const upd = await q.db.query(
      `update farmacia.posicoes set fisico=fisico-$1,reservado=reservado-$1
       where org_id=$2 and endereco_id=$3 and lote_id=$4 and fisico>=$1 and reservado>=$1`,
      [r.quantidade, q.org, r.endereco_id, r.lote_id],
    );
    ensure(upd.rowCount, 409, 'Saldo reservado inconsistente na baixa.');
    await q.db.query(
      `insert into farmacia.movimentos(org_id,loja_id,lote_id,origem_id,destino_id,quantidade,tipo,referencia,criado_por)
       values($1,$2,$3,$4,null,$5,'Venda',$6,$7)`,
      [...q.args, r.lote_id, r.endereco_id, r.quantidade, 'VENDA-' + sale.numero, q.uid],
    );
  }

  await q.db.query(
    'update farmacia.reservas set ativa=false where org_id=$1 and loja_id=$2 and venda_id=$3 and ativa',
    [...q.args, sale.id],
  );

  let trocoRestante = trocoCentavos;
  for (const p of pagamentos) {
    let valorCaixa = p.valorCentavos;
    if (p.meio === 'Dinheiro' && trocoRestante > 0) {
      const abater = Math.min(valorCaixa, trocoRestante);
      valorCaixa -= abater;
      trocoRestante -= abater;
    }
    if (valorCaixa > 0) {
      await q.db.query(
        `insert into farmacia.movimentos_caixa(org_id,loja_id,turno_id,tipo,meio,valor_centavos,motivo,referencia,criado_por)
         values($1,$2,$3,'Venda',$4,$5,$6,$7,$8)`,
        [...q.args, sale.turno_id, p.meio, valorCaixa, 'Venda #' + sale.numero, sale.id, q.uid],
      );
    }
  }

  // Se houver repasse de Convênio/PBM, gerar automaticamente o título a receber!
  if ((sale.repasse_centavos ?? 0) > 0 && sale.convenio_id) {
    const conv = await q.one<{ nome: string; prazo_dias: number }>(
      'select nome,prazo_dias from farmacia.convenios where org_id=$1 and id=$2',
      [q.org, sale.convenio_id],
    );
    const due = new Date();
    due.setUTCDate(due.getUTCDate() + conv.prazo_dias);
    await q.db.query(
      `insert into farmacia.titulos(org_id,loja_id,tipo,parceiro_nome,descricao,origem,vencimento,valor_centavos,criado_por)
       values($1,$2,'Receber',$3,$4,$5,$6,$7,$8)`,
      [
        ...q.args,
        conv.nome,
        'Repasse Convênio/PBM · Venda #' + sale.numero,
        'VENDA-' + sale.numero,
        due.toISOString().slice(0, 10),
        sale.repasse_centavos,
        q.uid,
      ],
    );
  }

  await q.db.query(
    `update farmacia.vendas
     set estado='Concluída',pagamentos=$1,fiscal=$2,troco_centavos=$3,versao=versao+1,atualizado_em=now()
     where id=$4`,
    [JSON.stringify(pagamentos), JSON.stringify(fiscal), trocoCentavos, sale.id],
  );
}

async function paySale(q: Store, c: PosInstruction<'pagar'>) {
  const sale = await getSale(q, c.venda);
  ensure(
    sale.versao === c.versao && ['Reservada', 'Separada'].includes(sale.estado),
    409,
    'Venda precisa estar reservada ou separada para pagamento.',
  );
  const shift = await q.one<{ estado: string }>(
    'select estado from farmacia.turnos where org_id=$1 and loja_id=$2 and id=$3',
    [...q.args, sale.turno_id],
  );
  ensure(shift.estado === 'Aberto', 409, 'Turno de caixa fechado.');
  ensure(
    !sale.revisao_necessaria || sale.revisao_estado === 'Aprovada',
    422,
    'Venda aguarda aprovação do farmacêutico.',
  );

  const sum = c.pagamentos.reduce((acc, p) => acc + p.valorCentavos, 0);
  const cashSum = c.pagamentos.filter((p) => p.meio === 'Dinheiro').reduce((acc, p) => acc + p.valorCentavos, 0);
  const trocoCentavos = sum - sale.total_centavos;
  ensure(
    trocoCentavos === 0 || (trocoCentavos > 0 && trocoCentavos < cashSum),
    422,
    'Soma dos pagamentos difere do total da venda (troco só é permitido em Dinheiro).',
  );

  const pagamentos: SalePayment[] = c.pagamentos.map((p) => ({
    meio: p.meio,
    valorCentavos: p.valorCentavos,
    status: p.status ?? 'Confirmado',
  }));

  const hasIndef = pagamentos.some((p) => p.status === 'Indefinido');
  if (hasIndef) {
    await q.db.query(
      "update farmacia.vendas set estado='Revisão',pagamentos=$1,versao=versao+1,atualizado_em=now() where id=$2",
      [JSON.stringify(pagamentos), sale.id],
    );
    return { id: sale.id, resumo: 'Pagamento indefinido · Venda em revisão', estado: 'Revisão' };
  }

  const protocolo = 'NFC-' + randomUUID().slice(0, 8).toUpperCase();
  const sim = c.simuladoFiscal ?? 'aprovar';

  if (sim === 'rejeitar') {
    const fiscal: SaleFiscal = {
      status: 'Rejeitada',
      protocolo,
      atualizadoEm: new Date().toISOString(),
    };
    await q.db.query(
      "update farmacia.vendas set estado='Revisão',pagamentos=$1,fiscal=$2,versao=versao+1,atualizado_em=now() where id=$3",
      [JSON.stringify(pagamentos), JSON.stringify(fiscal), sale.id],
    );
    return {
      id: sale.id,
      resumo: 'Documento fiscal rejeitado · Venda enviada para revisão',
      estado: 'Revisão',
      fiscal,
    };
  }

  if (sim === 'incerto') {
    const fiscal: SaleFiscal = {
      status: 'Incerto',
      protocolo,
      atualizadoEm: new Date().toISOString(),
    };
    await q.db.query(
      "update farmacia.vendas set estado='Pendente fiscal',pagamentos=$1,fiscal=$2,versao=versao+1,atualizado_em=now() where id=$3",
      [JSON.stringify(pagamentos), JSON.stringify(fiscal), sale.id],
    );
    return {
      id: sale.id,
      resumo: 'Envio fiscal incerto · Consultar protocolo ' + protocolo,
      estado: 'Pendente fiscal',
      fiscal,
    };
  }

  const fiscal: SaleFiscal = {
    status: 'Autorizada',
    protocolo,
    atualizadoEm: new Date().toISOString(),
  };
  await finalizeSaleAtomic(q, sale, pagamentos, fiscal, trocoCentavos);
  return {
    id: sale.id,
    resumo: 'Venda concluída · #' + sale.numero,
    estado: 'Concluída',
    fiscal,
    trocoCentavos,
  };
}

async function queryFiscal(q: Store, c: PosInstruction<'consultarFiscal'>) {
  const sale = await getSale(q, c.venda);
  ensure(sale.versao === c.versao && sale.estado === 'Pendente fiscal', 409, 'Venda não possui envio fiscal pendente.');
  const protocolo = sale.fiscal?.protocolo ?? 'NFC-' + randomUUID().slice(0, 8).toUpperCase();
  const outcome = c.simuladoResultado ?? 'aprovar';
  if (outcome === 'rejeitar') {
    const fiscal: SaleFiscal = {
      status: 'Rejeitada',
      protocolo,
      atualizadoEm: new Date().toISOString(),
    };
    await q.db.query(
      "update farmacia.vendas set estado='Revisão',fiscal=$1,versao=versao+1,atualizado_em=now() where id=$2",
      [JSON.stringify(fiscal), sale.id],
    );
    return { id: sale.id, resumo: 'Protocolo rejeitado · Venda em revisão', estado: 'Revisão', fiscal };
  }
  const fiscal: SaleFiscal = {
    status: 'Autorizada',
    protocolo,
    atualizadoEm: new Date().toISOString(),
  };
  await finalizeSaleAtomic(q, sale, sale.pagamentos, fiscal);
  return { id: sale.id, resumo: 'Protocolo confirmado · Venda #' + sale.numero + ' concluída', estado: 'Concluída', fiscal };
}

async function cancelSale(q: Store, c: PosInstruction<'cancelarVenda'>) {
  const sale = await getSale(q, c.venda);
  ensure(
    sale.versao === c.versao && ['Rascunho', 'Reservada', 'Separada', 'Revisão'].includes(sale.estado),
    409,
    'Venda não pode ser cancelada neste estado.',
  );
  await releaseReservations(q, sale.id);
  await q.db.query(
    "update farmacia.vendas set estado='Cancelada',versao=versao+1,atualizado_em=now() where id=$1",
    [sale.id],
  );
  return { id: sale.id, resumo: 'Venda cancelada · #' + sale.numero };
}

async function returnItem(q: Store, c: PosInstruction<'devolver'>) {
  const sale = await getSale(q, c.venda);
  ensure(sale.estado === 'Concluída', 422, 'Somente vendas concluídas aceitam devolução.');
  const shift = await q.one<{ estado: string }>(
    'select estado from farmacia.turnos where org_id=$1 and loja_id=$2 and id=$3',
    [...q.args, c.turno],
  );
  ensure(shift.estado === 'Aberto', 409, 'Abra um turno para registrar o estorno da devolução.');

  const locations = await q.locations();
  const dest = locations.find((e) => e.etiqueta === c.destino);
  ensure(
    dest && !availableLocation(dest),
    422,
    'Devolução deve ser segregada em endereço de recebimento ou quarentena.',
  );

  const sold = (
    await q.one<{ total: number }>(
      `select coalesce(sum(quantidade),0)::int as total from farmacia.movimentos
       where org_id=$1 and loja_id=$2 and tipo='Venda' and referencia=$3 and lote_id=$4`,
      [...q.args, 'VENDA-' + sale.numero, c.lote],
    )
  ).total;
  const alreadyReturned = (
    await q.one<{ total: number }>(
      `select coalesce(sum(quantidade),0)::int as total from farmacia.devolucoes
       where org_id=$1 and loja_id=$2 and venda_id=$3 and lote_id=$4`,
      [...q.args, sale.id, c.lote],
    )
  ).total;
  ensure(
    sold > 0 && c.quantidade <= sold - alreadyReturned,
    422,
    'Quantidade devolvida excede o saldo vendido deste lote.',
  );

  const lot = (await q.lots()).find((l) => l.id === c.lote);
  ensure(lot, 404, 'Lote não encontrado.');
  const item = sale.itens.find((i) => i.produto_id === lot.produto_id);
  const unitCents = item ? Math.round(item.preco_centavos / item.fator) : 100;
  const valorCentavos = Math.max(1, unitCents * c.quantidade);

  await q.db.query(
    `insert into farmacia.posicoes(org_id,endereco_id,lote_id,fisico) values($1,$2,$3,$4)
     on conflict(endereco_id,lote_id) do update set fisico=farmacia.posicoes.fisico+excluded.fisico`,
    [q.org, dest.id, c.lote, c.quantidade],
  );
  await q.db.query(
    `insert into farmacia.movimentos(org_id,loja_id,lote_id,origem_id,destino_id,quantidade,tipo,referencia,criado_por)
     values($1,$2,$3,null,$4,$5,'Devolução',$6,$7)`,
    [...q.args, c.lote, dest.id, c.quantidade, 'DEV-VENDA-' + sale.numero, q.uid],
  );
  const id = await q.insert(
    `insert into farmacia.devolucoes(org_id,loja_id,venda_id,turno_id,lote_id,destino_id,quantidade,valor_centavos,meio_estorno,motivo,criado_por)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [...q.args, sale.id, c.turno, c.lote, dest.id, c.quantidade, valorCentavos, c.meioEstorno, c.motivo, q.uid],
  );
  await q.db.query(
    `insert into farmacia.movimentos_caixa(org_id,loja_id,turno_id,tipo,meio,valor_centavos,motivo,referencia,criado_por)
     values($1,$2,$3,'Estorno',$4,$5,$6,$7,$8)`,
    [...q.args, c.turno, c.meioEstorno, valorCentavos, 'Estorno devolução #' + sale.numero, id, q.uid],
  );
  return { id, resumo: 'Devolução segregada e estorno registrado · Venda #' + sale.numero, valorCentavos };
}

async function countInventory(q: Store, c: PosInstruction<'contarInventario'>) {
  const loc = (await q.locations()).find((e) => e.etiqueta === c.endereco);
  ensure(loc, 404, 'Endereço não encontrado nesta filial.');
  const lot = (await q.lots()).find((l) => l.id === c.lote);
  ensure(lot, 404, 'Lote não encontrado nesta filial.');
  const pos = await q.rows<{ fisico: number }>(
    'select fisico from farmacia.posicoes where org_id=$1 and endereco_id=$2 and lote_id=$3',
    [q.org, loc.id, lot.id],
  );
  const esperado = pos[0]?.fisico ?? 0;
  const diferenca = c.contado - esperado;
  const id = await q.insert(
    `insert into farmacia.inventarios(org_id,loja_id,endereco_id,lote_id,esperado,contado,diferenca,motivo,criado_por)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [...q.args, loc.id, lot.id, esperado, c.contado, diferenca, c.motivo, q.uid],
  );
  return { id, resumo: 'Contagem de inventário registrada · ' + lot.numero, diferenca };
}

async function approveInventory(q: Store, c: PosInstruction<'aprovarInventario'>) {
  const inv = await q.one<{
    id: string;
    endereco_id: string;
    lote_id: string;
    contado: number;
    estado: string;
  }>(
    'select id,endereco_id,lote_id,contado,estado from farmacia.inventarios where org_id=$1 and loja_id=$2 and id=$3 for update',
    [...q.args, c.inventario],
  );
  ensure(inv.estado === 'Pendente', 409, 'Ajuste de inventário já processado.');
  if (!c.aprovar) {
    await q.db.query(
      "update farmacia.inventarios set estado='Cancelado',aprovado_por=$1,aprovado_em=now() where id=$2",
      [q.uid, inv.id],
    );
    return { id: inv.id, resumo: 'Ajuste de inventário cancelado' };
  }

  const pos = await q.rows<{ id: string; fisico: number; reservado: number }>(
    'select id,fisico,reservado from farmacia.posicoes where org_id=$1 and endereco_id=$2 and lote_id=$3 for update',
    [q.org, inv.endereco_id, inv.lote_id],
  );
  const atual = pos[0]?.fisico ?? 0;
  const reservado = pos[0]?.reservado ?? 0;
  ensure(inv.contado >= reservado, 422, 'Ajuste não pode ficar abaixo do saldo reservado (' + reservado + ').');
  const diff = inv.contado - atual;

  if (pos[0]) {
    await q.db.query('update farmacia.posicoes set fisico=$1 where id=$2', [inv.contado, pos[0].id]);
  } else if (inv.contado > 0) {
    await q.db.query(
      'insert into farmacia.posicoes(org_id,endereco_id,lote_id,fisico) values($1,$2,$3,$4)',
      [q.org, inv.endereco_id, inv.lote_id, inv.contado],
    );
  }
  if (diff !== 0) {
    await q.db.query(
      `insert into farmacia.movimentos(org_id,loja_id,lote_id,origem_id,destino_id,quantidade,tipo,referencia,criado_por)
       values($1,$2,$3,$4,$5,$6,'Ajuste',$7,$8)`,
      [
        ...q.args,
        inv.lote_id,
        diff < 0 ? inv.endereco_id : null,
        diff > 0 ? inv.endereco_id : null,
        Math.abs(diff),
        'INV-' + inv.id.slice(0, 8),
        q.uid,
      ],
    );
  }
  await q.db.query(
    "update farmacia.inventarios set estado='Aplicado',diferenca=$1,aprovado_por=$2,aprovado_em=now() where id=$3",
    [diff, q.uid, inv.id],
  );
  return { id: inv.id, resumo: 'Ajuste de inventário aplicado (' + (diff >= 0 ? '+' : '') + diff + ')', diferenca: diff };
}

async function lostDemand(q: Store, c: PosInstruction<'demandaPerdida'>) {
  await q.one('select id from farmacia.produtos where org_id=$1 and id=$2', [q.org, c.produto]);
  const id = await q.insert(
    `insert into farmacia.demandas_perdidas(org_id,loja_id,turno_id,produto_id,quantidade,motivo,criado_por)
     values($1,$2,$3,$4,$5,$6,$7)`,
    [...q.args, c.turno ?? null, c.produto, c.quantidade, c.motivo, q.uid],
  );
  return { id, resumo: 'Demanda perdida registrada (' + c.quantidade + ' un)' };
}

async function queueTicket(q: Store, c: PosInstruction<'atendimento'>) {
  if (c.etapa === 'Emitir') {
    const senha = c.senha || 'S' + String(Date.now()).slice(-4);
    const id = await q.insert(
      `insert into farmacia.atendimentos(org_id,loja_id,turno_id,senha,criado_por)
       values($1,$2,$3,$4,$5)`,
      [...q.args, c.turno ?? null, senha, q.uid],
    );
    return { id, resumo: 'Senha emitida · ' + senha, senha };
  }
  ensure(c.id, 400, 'Informe o atendimento.');
  const next = c.etapa === 'IniciarCaixa' ? 'Em caixa' : c.etapa === 'Concluir' ? 'Concluída' : 'Cancelada';
  const upd = await q.db.query(
    `update farmacia.atendimentos
     set estado=$1,
         inicio_caixa_em=case when $1='Em caixa' then now() else inicio_caixa_em end,
         encerrada_em=case when $1 in ('Concluída','Cancelada') then now() else encerrada_em end
     where org_id=$2 and loja_id=$3 and id=$4 and estado not in ('Concluída','Cancelada')`,
    [next, ...q.args, c.id],
  );
  ensure(upd.rowCount, 409, 'Atendimento já encerrado ou não encontrado.');
  return { id: c.id, resumo: 'Atendimento atualizado · ' + next };
}

async function applyPos(q: Store, c: PosCommand) {
  switch (c.acao) {
    case 'preco':
      return savePrice(q, c);
    case 'abrirTurno':
      return openShift(q, c);
    case 'movimentoCaixa':
      return cashMove(q, c);
    case 'fecharTurno':
      return closeShift(q, c);
    case 'cesta':
      return saveBasket(q, c);
    case 'reservar':
      return reserveSale(q, c);
    case 'separar':
      return pickSale(q, c);
    case 'trocarLote':
      return swapLot(q, c);
    case 'revisarVenda':
      return reviewSale(q, c);
    case 'pagar':
      return paySale(q, c);
    case 'consultarFiscal':
      return queryFiscal(q, c);
    case 'cancelarVenda':
      return cancelSale(q, c);
    case 'devolver':
      return returnItem(q, c);
    case 'contarInventario':
      return countInventory(q, c);
    case 'aprovarInventario':
      return approveInventory(q, c);
    case 'demandaPerdida':
      return lostDemand(q, c);
    case 'atendimento':
      return queueTicket(q, c);
  }
}

export async function posRun(
  actor: Identity,
  loja: string,
  key: string,
  path: string,
  body: unknown,
  requestId: string,
) {
  const parsed = posCommand.safeParse(body);
  ensure(
    parsed.success,
    400,
    !parsed.success && parsed.error.issues[0].code === 'custom'
      ? parsed.error.issues[0].message
      : 'Confira os campos, valores e quantidades da operação.',
  );
  const c = parsed.data;
  ensure(posPaths[c.acao] === path, 404, 'Operação de balcão/PDV inválida.');
  const hash = createHash('sha256').update(JSON.stringify({ loja, c })).digest('hex');
  const org = await transaction(async (db) => (await scope(db, actor, loja)).org);

  return transaction(async (db) => {
    const s = await scope(db, actor, loja);
    ensure(s.org === org && mayPos(s.current.perfil, c.acao));
    const q = new Store(db, s);
    const keys = [org, q.uid, 'pdv/' + c.acao, key];
    const [saved] = await q.rows<{ hash_payload: string; resultado: unknown }>(
      'select hash_payload,resultado from farmacia.idempotencia where org_id=$1 and criado_por=$2 and operacao=$3 and chave=$4',
      keys,
    );
    if (saved) {
      ensure(saved.hash_payload === hash, 409, 'Chave de repetição já usada com outro conteúdo.');
      return saved.resultado;
    }
    const result = await applyPos(q, c);
    await db.query(
      `insert into farmacia.auditoria(org_id,loja_id,criado_por,grupo,resumo,motivo,alvo,request_id)
       values($1,$2,$3,'pdv',$4,$5,$6,$7)`,
      [org, loja, q.uid, result.resumo, 'motivo' in c ? (c.motivo ?? null) : null, result.id, requestId],
    );
    await db.query(
      'insert into farmacia.idempotencia(org_id,criado_por,operacao,chave,hash_payload,resultado) values($1,$2,$3,$4,$5,$6)',
      [...keys, hash, result],
    );
    return result;
  }, org);
}
