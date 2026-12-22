import { ensure } from './server';
import { type Instruction, type Item, type InputLot } from './stock-model';
import { Store, availableLocation, fits, orderState } from './stock-query';
import { parseInvoice } from './nfe';
import { scope, transaction, type Identity } from './server';
import { isManager, type InvoiceTarget } from './stock-model';

export async function invoiceTarget(actor: Identity, xml: string): Promise<InvoiceTarget> {
  const nota = parseInvoice(xml);
  return transaction(async (db) => {
    const access = await scope(db, actor);
    const ids = access.branches.filter((b) => b.ativo && isManager(b.perfil)).map((b) => b.id);
    const branch = (await db.query<{ id: string; nome: string }>(
      'select id,nome from farmacia.lojas where org_id=$1 and cnpj=$2 and id=any($3::uuid[])',
      [access.org, nota.dest, ids],
    )).rows[0];
    ensure(branch, 422, 'CNPJ destinatário ' + nota.dest + ' sem unidade ativa disponível para importação.');
    const q = new Store(db, await scope(db, actor, branch.id));
    const existing = (await q.rows<{ compra_id: string; deposito_id: string }>(
      'select compra_id,deposito_id from farmacia.entradas where org_id=$1 and loja_id=$2 and chave=$3',
      [...q.args, nota.chave],
    ))[0];
    const pedidos = await q.rows<InvoiceTarget['pedidos'][number]>(
      `select c.id,c.numero::text from farmacia.compras c join farmacia.parceiros p on p.id=c.fornecedor_id
       where c.org_id=$1 and c.loja_id=$2 and p.documento=$3 and
       (case when $4::uuid is null then c.estado in ('Enviado','Parcial') else c.id=$4 end)
       order by c.numero`, [...q.args, nota.emit, existing?.compra_id ?? null],
    );
    const depositos = await q.rows<InvoiceTarget['depositos'][number]>(
      `select d.id,d.nome from farmacia.depositos d where d.org_id=$1 and d.loja_id=$2 and
       (case when $3::uuid is null then d.ativo and d.tipo='Recebimento' and exists
         (select 1 from farmacia.enderecos e where e.deposito_id=d.id and e.etiqueta is not null)
        else d.id=$3 end) order by d.codigo`, [...q.args, existing?.deposito_id ?? null],
    );
    return { loja: branch.id, unidade: branch.nome, cnpj: nota.dest, razao: nota.razaoDest, pedidos, depositos };
  });
}

export async function importXML(q: Store, c: Instruction<'xml'>) {
  const parsed = parseInvoice(c.xml);
  const [prev] = await q.rows<{ id: string; loja_id: string }>(
    'select id,loja_id from farmacia.entradas where org_id=$1 and chave=$2',
    [q.org, parsed.chave],
  );
  if (prev) {
    ensure(prev.loja_id === q.loja);
    return { id: prev.id, resumo: 'Nota já importada. O saldo foi preservado.', repetida: true };
  }
  ensure(parsed.dest === (await q.cnpj()), 422, 'Destinatário diferente do CNPJ desta filial.');
  const purchase = await q.purchase(c.compra);
  ensure(
    ['Enviado', 'Parcial'].includes(purchase.estado),
    409,
    'Escolha um pedido enviado com saldo pendente.',
  );
  const supplier = await q.one<{ documento: string }>(
    'select documento from farmacia.parceiros where org_id=$1 and id=$2',
    [q.org, purchase.fornecedor_id],
  );
  ensure(supplier.documento === parsed.emit, 422, 'Emitente diferente do fornecedor do pedido.');
  ensure(
    (await q.locations()).some((e) => e.deposito_id === c.deposito && e.tipo === 'Recebimento'),
    422,
    'Cadastre um endereço no depósito de recebimento.',
  );
  const itens: Item[] = [],
    obs: string[] = [];
  for (const part of parsed.items) {
    const item = purchase.itens.find((i) => i.ean === part.ean);
    ensure(
      item && part.unidade === item.embalagem,
      422,
      'GTIN ou embalagem sem correspondência no pedido. Verifique a conversão.',
    );
    const stored = itens.find((i) => i.ean === part.ean);
    if (stored) {
      ensure(stored.preco === part.preco, 422, 'Mais de um preço por embalagem na nota.');
      stored.quantidade += part.quantidade;
    } else itens.push({ ...item, quantidade: part.quantidade, preco: part.preco, recebido: 0 });
  }
  for (const ordered of purchase.itens) {
    const part = itens.find((i) => i.ean === ordered.ean);
    const pending = ordered.quantidade - ordered.recebido;
    if ((part?.quantidade || 0) !== pending)
      obs.push(ordered.descricao + ': nota ' + (part?.quantidade || 0) + ', pendente ' + pending + '.');
    if (part && Number(part.preco) !== Number(ordered.preco))
      obs.push(
        ordered.descricao + ': preço na nota R$ ' + part.preco + ', aprovado R$ ' + ordered.preco + '.',
      );
  }
  const id = await q.insert(
    'insert into farmacia.entradas(org_id,loja_id,compra_id,chave,itens,observacoes,deposito_id,criado_por) values ($1,$2,$3,$4,$5,$6,$7,$8)',
    [...q.args, c.compra, parsed.chave, JSON.stringify(itens), obs, c.deposito, q.uid],
  );
  return { id, resumo: 'Nota importada para conferência' };
}

export async function count(q: Store, c: Instruction<'contar'>) {
  const doc = await q.invoice(c.entrada);
  ensure(['Conferência', 'Recontagem'].includes(doc.estado), 409, 'Esta nota não aguarda contagem.');
  const prior = await q.rows<{ criado_por: string }>(
    'select criado_por from farmacia.contagens where entrada_id=$1',
    [c.entrada],
  );
  const isAdmin = q.s.current.perfil === 'Administrador';
  if (!isAdmin) {
    ensure(doc.criado_por !== q.uid, 403, 'O importador não pode conferir a nota.');
    ensure(!prior.some((r) => r.criado_por === q.uid), 403, 'A recontagem exige outro operador.');
  }
  const place = (await q.locations()).find((e) => e.etiqueta === c.endereco);
  ensure(
    place && place.deposito_id === doc.deposito_id && place.tipo === 'Recebimento',
    422,
    'Leia o endereço do depósito de recebimento indicado.',
  );
  const seen = new Set<string>();
  const dates = new Map<string, string>();
  for (const read of c.itens) {
    const key = read.ean + '|' + read.lote;
    ensure(!seen.has(key), 422, 'Agrupe a quantidade do mesmo GTIN e lote em uma linha.');
    seen.add(key);
    const item = doc.itens.find((i) => i.ean === read.ean);
    ensure(item, 422, 'Produto sem correspondência. Confira a leitura.');
    const lotKey = item.produto_id + '|' + read.lote;
    ensure(
      !dates.has(lotKey) || dates.get(lotKey) === read.validade,
      422,
      'Validades conflitantes para o mesmo lote.',
    );
    dates.set(lotKey, read.validade);
    const product = await q.one<{ exige_lote: boolean }>(
      'select exige_lote from farmacia.produtos where org_id=$1 and id=$2',
      [q.org, item.produto_id],
    );
    ensure(read.validade || !product.exige_lote, 422, 'Informe a validade do lote obrigatório.');
    const [existing] = await q.rows<{ validade: string | null }>(
      'select validade from farmacia.lotes where loja_id=$1 and produto_id=$2 and numero=$3',
      [q.loja, item.produto_id, read.lote],
    );
    ensure(
      !existing || existing.validade === (read.validade || null),
      409,
      'Conflito de validade. Revise a leitura antes de continuar.',
    );
  }
  const diff = doc.itens.some(
    (i) => i.quantidade !== c.itens.filter((r) => r.ean === i.ean).reduce((n, r) => n + r.quantidade, 0),
  );
  const id = await q.insert(
    'insert into farmacia.contagens(org_id,loja_id,entrada_id,endereco_id,rodada,itens,criado_por) values($1,$2,$3,$4,$5,$6,$7)',
    [...q.args, c.entrada, place.id, prior.length + 1, JSON.stringify(c.itens), q.uid],
  );
  await q.db.query('update farmacia.entradas set estado=$1 where id=$2', [
    diff && !prior.length ? 'Recontagem' : 'Aguardando aceite',
    doc.id,
  ]);
  return { id, resumo: 'Contagem registrada' };
}

async function credit(
  q: Store,
  address: string,
  lot: string,
  amount: number,
  source: string | null,
  doc: string,
) {
  await q.db.query(
    `insert into farmacia.posicoes(org_id,endereco_id,lote_id,fisico) values($1,$2,$3,$4)
   on conflict (endereco_id,lote_id) do update set fisico=farmacia.posicoes.fisico+excluded.fisico`,
    [q.org, address, lot, amount],
  );
  await q.db.query(
    'insert into farmacia.movimentos(org_id,loja_id,entrada_id,lote_id,origem_id,destino_id,quantidade,criado_por) values($1,$2,$3,$4,$5,$6,$7,$8)',
    [...q.args, doc, lot, source, address, amount, q.uid],
  );
}
export async function accept(q: Store, c: Instruction<'aceitar'>) {
  const doc = await q.invoice(c.entrada);
  ensure(doc.estado === 'Aguardando aceite', 409, 'A nota ainda requer conferência ou já foi decidida.');
  const rounds = await q.rows<{ id: string; criado_por: string; endereco_id: string; itens: InputLot[] }>(
    'select * from farmacia.contagens where entrada_id=$1 order by rodada desc',
    [doc.id],
  );
  const last = rounds[0];
  ensure(
    last.id === c.rodada && last.itens.length === c.quantidades.length,
    409,
    'Atualize a rodada de conferência.',
  );
  if (q.s.current.perfil !== 'Administrador') {
    ensure(!rounds.some((r) => r.criado_por === q.uid), 403, 'A decisão deve ser independente da contagem.');
  }
  const place = (await q.locations()).find((e) => e.id === last.endereco_id && e.tipo === 'Recebimento');
  ensure(place, 422, 'Endereço de recebimento indisponível.');
  const order = await q.purchase(doc.compra_id);
  const remaining = new Map(doc.itens.map((i) => [i.ean, i.quantidade]));
  let total = 0;
  for (const [index, read] of last.itens.entries()) {
    const item = order.itens.find((i) => i.ean === read.ean)!;
    const accepted = c.quantidades[index],
      pending = remaining.get(read.ean)!;
    ensure(
      accepted <= read.quantidade && accepted <= pending && accepted + item.recebido <= item.quantidade,
      422,
      'Aceite superior ao físico, à nota ou ao pedido pendente.',
    );
    if (!accepted) continue;
    remaining.set(read.ean, pending - accepted);
    const product = await q.one<{ exige_lote: boolean; categoria: string }>(
      'select exige_lote,categoria from farmacia.produtos where org_id=$1 and id=$2',
      [q.org, item.produto_id],
    );
    ensure(
      read.validade || (!product.exige_lote && product.categoria !== 'Medicamento'),
      422,
      'Informe a validade de todos os lotes obrigatórios na conferência.',
    );
    const qty = accepted * item.fator;
    total += qty;
    ensure(
      total + place.ocupado <= place.capacidade,
      422,
      'A capacidade do endereço de recebimento foi excedida.',
    );
    const lot = await q.one<{ id: string; validade: string | null }>(
      `insert into farmacia.lotes(org_id,loja_id,produto_id,numero,validade)
     values($1,$2,$3,$4,$5) on conflict(loja_id,produto_id,numero) do update set numero=excluded.numero returning id,validade`,
      [...q.args, item.produto_id, read.lote, read.validade || null],
    );
    ensure(
      lot.validade === (read.validade || null),
      409,
      'Lote já registrado com outra validade. Encaminhe para revisão.',
    );
    await credit(q, place.id, lot.id, qty, null, doc.id);
    await q.db.query(
      'insert into farmacia.tarefas(org_id,deposito_id,entrada_id,lote_id,origem_id,pendente) values($1,$2,$3,$4,$5,$6)',
      [q.org, place.deposito_id, doc.id, lot.id, place.id, qty],
    );
    // Garante preço inicial ativo no PDV para que itens recém-recebidos já fiquem disponíveis para venda.
    const emb = (
      await q.rows<{ id: string; pmc_centavos: number | null; custo_medio_centavos: number | null }>(
        `select e.id, p.pmc_centavos, p.custo_medio_centavos
         from farmacia.embalagens e join farmacia.produtos p on p.id=e.produto_id
         where e.org_id=$1 and e.ean=$2 limit 1`,
        [q.org, item.ean],
      )
    )[0];
    if (emb) {
      const hasPrice = (
        await q.rows<{ id: string }>(
          'select id from farmacia.precos where org_id=$1 and loja_id=$2 and embalagem_id=$3 and ativo limit 1',
          [...q.args, emb.id],
        )
      )[0];
      if (!hasPrice) {
        const notaCents = Math.round(Number(item.preco || 0) * 100);
        const autoPrice =
          emb.pmc_centavos && emb.pmc_centavos > 0
            ? emb.pmc_centavos
            : Math.max(100, Math.round((notaCents || emb.custo_medio_centavos || 1000) * 1.4));
        await q.db.query(
          `insert into farmacia.precos(org_id,loja_id,embalagem_id,valor_centavos,ativo,criado_por,historico)
           values($1,$2,$3,$4,true,$5,$6::jsonb)`,
          [
            ...q.args,
            emb.id,
            autoPrice,
            q.uid,
            JSON.stringify([{ valorCentavos: autoPrice, motivo: 'Preço inicial automático na entrada de NF-e', quando: new Date().toISOString() }]),
          ],
        );
      }
    }
    item.recebido += accepted;
  }
  await q.db.query('update farmacia.entradas set estado=$1,aceite=$2 where id=$3', [
    total ? 'Aceita' : 'Recusada',
    { quantidades: c.quantidades, motivo: c.motivo, autor: q.uid, rodada: c.rodada },
    doc.id,
  ]);
  if (total)
    await q.db.query('update farmacia.compras set itens=$1,estado=$2,versao=versao+1 where id=$3', [
      JSON.stringify(order.itens),
      orderState(order.itens),
      order.id,
    ]);
  return {
    id: doc.id,
    resumo: total ? 'Entrada aceita no recebimento' : 'Entrada recusada',
    unidades: total,
  };
}
export async function putAway(q: Store, c: Instruction<'guardar'>) {
  const task = await q.one<{
    lote_id: string;
    origem_id: string;
    entrada_id: string;
    pendente: number;
    aberta: boolean;
  }>(
    `select t.* from farmacia.tarefas t join farmacia.depositos d on d.id=t.deposito_id where t.org_id=$1 and d.loja_id=$2 and t.id=$3 for update of t`,
    [...q.args, c.tarefa],
  );
  ensure(task.aberta && task.pendente >= c.quantidade, 409, 'Quantidade superior à tarefa pendente.');
  const lot = (await q.lots()).find((l) => l.id === task.lote_id);
  ensure(lot && lot.status === 'Liberado', 422, 'Lote não liberado. Consulte a qualidade.');
  ensure(lot.numero === c.lote, 422, 'Lote diferente da tarefa.');
  const [pack] = await q.rows(
    'select 1 from farmacia.embalagens where org_id=$1 and produto_id=$2 and ean=$3',
    [q.org, lot.produto_id, c.ean],
  );
  ensure(pack, 422, 'O GTIN lido não corresponde ao produto desta tarefa.');
  const loc = await q.locations(),
    source = loc.find((e) => e.etiqueta === c.origem),
    dest = loc.find((e) => e.etiqueta === c.destino);
  ensure(
    source && source.id === task.origem_id && dest && availableLocation(dest),
    422,
    'Leia a origem correta e um destino de venda ou retaguarda desta filial.',
  );
  const product = await q.one<{ ficha: Instruction<'ficha'> | null }>(
    'select ficha from farmacia.produtos where org_id=$1 and id=$2',
    [q.org, lot.produto_id],
  );
  ensure(fits(dest, product.ficha), 422, 'Faixa de conservação do destino incompatível com a ficha.');
  ensure(dest.capacidade >= dest.ocupado + c.quantidade, 422, 'Destino sem capacidade suficiente.');
  const change = await q.db.query(
    'update farmacia.posicoes set fisico=fisico-$1 where endereco_id=$2 and lote_id=$3 and fisico-reservado>=$1',
    [c.quantidade, source.id, lot.id],
  );
  ensure(change.rowCount, 409, 'Saldo insuficiente na origem.');
  await credit(q, dest.id, lot.id, c.quantidade, source.id, task.entrada_id);
  await q.db.query('update farmacia.tarefas set pendente=pendente-$1,aberta=(pendente>$1) where id=$2', [
    c.quantidade,
    c.tarefa,
  ]);
  return { id: c.tarefa, resumo: 'Armazenagem · ' + lot.descricao + ' · ' + lot.numero };
}
