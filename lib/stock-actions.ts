import { createHash } from 'node:crypto';
import { scope, ensure, transaction, type Identity } from './server';
import { Store } from './stock-query';
import {
  isManager,
  may,
  paths,
  stockCommand,
  type StockCommand,
  type Instruction,
  type Item,
  type Product,
  type Pack,
} from './stock-model';
import { accept, count, importXML, putAway } from './receiving';

async function savePack(q: Store, c: Instruction<'produto' | 'embalagem'>, id: string) {
  const history = JSON.stringify([
    { fator: c.fator, embalagem: c.embalagem, data: new Date().toISOString(), autor: q.uid },
  ]);
  const result = await q.db.query(
    `insert into farmacia.embalagens(org_id,produto_id,ean,fator,embalagem,historico)
   values($1,$2,$3,$4,$5,$6) on conflict(org_id,ean) do update set fator=excluded.fator,historico=farmacia.embalagens.historico||excluded.historico
   where farmacia.embalagens.produto_id=excluded.produto_id and farmacia.embalagens.embalagem=excluded.embalagem`,
    [q.org, id, c.ean, c.fator, c.embalagem, history],
  );
  ensure(result.rowCount, 409, 'Este GTIN já pertence a outro produto ou embalagem.');
}
async function saveOrder(q: Store, c: Instruction<'compra'>) {
  const supplier = await q.one<{ bloqueado: boolean }>(
    "select bloqueado from farmacia.parceiros where org_id=$1 and tipo='Fornecedor' and id=$2",
    [q.org, c.fornecedor],
  );
  ensure(!supplier.bloqueado, 422, 'Fornecedor bloqueado para novos pedidos.');
  const itens: Item[] = [];
  for (const line of c.itens) {
    ensure(!itens.some((i) => i.ean === line.ean), 422, 'Agrupe as quantidades da mesma embalagem.');
    const pack = await q.one<Pick<Pack, 'fator' | 'embalagem' | 'produto_id'> & { descricao: string }>(
      `select e.fator,e.embalagem,e.produto_id,p.descricao from farmacia.embalagens e join farmacia.produtos p on p.id=e.produto_id where e.org_id=$1 and e.ean=$2`,
      [q.org, line.ean],
    );
    ensure(line.quantidade * pack.fator <= 10000000, 422, 'Quantidade convertida acima do limite.');
    itens.push({ ...line, ...pack, recebido: 0 });
  }
  const values = [...q.args, c.fornecedor, JSON.stringify(itens), c.prazo, c.prevista];
  if (c.id) {
    const order = await q.purchase(c.id);
    ensure(
      order.versao === c.versao && ['Rascunho', 'Aprovado'].includes(order.estado),
      409,
      'Pedido já enviado ou alterado.',
    );
    await q.db.query(
      "update farmacia.compras set fornecedor_id=$3,itens=$4,prazo=$5,prevista=$6,estado='Rascunho',versao=versao+1 where org_id=$1 and loja_id=$2 and id=$7",
      [...values, c.id],
    );
    return { id: c.id, resumo: 'Pedido alterado e devolvido à aprovação' };
  }
  const id = await q.insert(
    'insert into farmacia.compras(org_id,loja_id,fornecedor_id,itens,prazo,prevista,criado_por) values($1,$2,$3,$4,$5,$6,$7)',
    [...values, q.uid],
  );
  return { id, resumo: 'Pedido de compra criado' };
}
async function quality(q: Store, c: Instruction<'ficha' | 'medir' | 'bloquear' | 'liberar'>) {
  async function block(lote: string, motivo: string, evidencia: string, ocorrencia: string | null) {
    return q.insert(
      'insert into farmacia.bloqueios(org_id,loja_id,lote_id,motivo,evidencia,ocorrencia_id,criado_por) values($1,$2,$3,$4,$5,$6,$7)',
      [...q.args, lote, motivo, evidencia, ocorrencia, q.uid],
    );
  }
  if (c.acao === 'ficha') {
    const p = await q.one<Product>('select categoria from farmacia.produtos where org_id=$1 and id=$2', [
      q.org,
      c.produto,
    ]);
    ensure(c.minimo < c.maximo, 422, 'Faixa de conservação inválida.');
    ensure(
      p.categoria !== 'Medicamento' || [c.principio, c.concentracao, c.forma, c.via].every(Boolean),
      422,
      'Complete os dados da ficha de medicamento.',
    );
    await q.db.query('update farmacia.produtos set ficha=$1 where org_id=$2 and id=$3', [
      { ...c, revisor: q.uid, quando: new Date() },
      q.org,
      c.produto,
    ]);
    return { id: c.produto, resumo: 'Ficha farmacêutica revisada' };
  }
  if (c.acao === 'bloquear') {
    const lot = (await q.lots()).find((l) => l.id === c.lote);
    ensure(lot, 404, 'Lote não encontrado na filial.');
    return { id: await block(c.lote, c.motivo, c.evidencia, null), resumo: 'Lote bloqueado · ' + lot.numero };
  }
  if (c.acao === 'liberar') {
    const change = await q.db.query(
      'update farmacia.bloqueios set decisao=$1,decidido_por=$2,decidido_em=now() where org_id=$3 and loja_id=$4 and id=$5 and decisao is null',
      [c.motivo, q.uid, ...q.args, c.bloqueio],
    );
    ensure(change.rowCount, 409, 'Bloqueio já decidido ou indisponível.');
    return { id: c.bloqueio, resumo: 'Decisão farmacêutica registrada' };
  }
  const address = (await q.locations()).find((e) => e.id === c.endereco);
  ensure(
    address && address.minimo !== null && address.maximo !== null,
    422,
    'Defina uma faixa de conservação para este endereço.',
  );
  ensure(Date.parse(c.data) <= Date.now() + 60000, 422, 'A medição não pode estar no futuro.');
  // Uma medição atrasada deve alcançar os lotes presentes no momento informado, mesmo que já tenham saído do endereço.
  const lots = await q.rows<{ id: string; ficha: Product['ficha'] }>(
    `select l.id,p.ficha from farmacia.lotes l join farmacia.produtos p on p.id=l.produto_id
 where l.org_id=$1 and l.loja_id=$2 and l.id in (
   select m.lote_id from farmacia.movimentos m where m.org_id=$1 and m.loja_id=$2
     and m.criado_em<=$4::timestamptz and (m.destino_id=$3 or m.origem_id=$3)
   group by m.lote_id having sum(case when m.destino_id=$3 then m.quantidade else -m.quantidade end)>0
 )`,
    [...q.args, c.endereco, c.data],
  );
  const outside = (min: number, max: number) => c.leitura < min || c.leitura > max;
  const alert = outside(address.minimo, address.maximo);
  const id = await q.insert(
    'insert into farmacia.ocorrencias(org_id,loja_id,endereco_id,leitura,equipamento,evidencia,medido_em,limites,criado_por) values($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [
      ...q.args,
      c.endereco,
      c.leitura,
      c.equipamento,
      c.evidencia,
      c.data,
      {
        minimo: address.minimo,
        maximo: address.maximo,
        alert,
        lotes: lots.map((l) => ({ id: l.id, min: l.ficha?.minimo, max: l.ficha?.maximo })),
      },
      q.uid,
    ],
  );
  let blocked = 0;
  for (const l of lots)
    if (alert || (l.ficha && outside(l.ficha.minimo, l.ficha.maximo))) {
      await block(
        l.id,
        'Desvio de conservação em ' + address.etiqueta + ' (' + c.leitura + ' °C)',
        c.evidencia,
        id,
      );
      blocked++;
    }
  return {
    id,
    resumo:
      blocked || alert ? 'Desvio registrado · ' + blocked + ' lote(s) segregado(s)' : 'Leitura registrada',
  };
}
async function apply(q: Store, c: StockCommand) {
  switch (c.acao) {
    case 'produto': {
      const id = await q.insert(
        'insert into farmacia.produtos(org_id,sku,descricao,fabricante,categoria,unidade,exige_lote,criado_por) values($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          q.org,
          c.sku,
          c.descricao,
          c.fabricante,
          c.categoria,
          c.unidade,
          c.exigeLote || c.categoria === 'Medicamento',
          q.uid,
        ],
      );
      await savePack(q, c, id);
      return { id, resumo: 'Produto cadastrado · ' + c.descricao };
    }
    case 'embalagem': {
      await q.one('select id from farmacia.produtos where org_id=$1 and id=$2', [q.org, c.produto]);
      await savePack(q, c, c.produto);
      return { id: c.produto, resumo: 'Embalagem atualizada · ' + c.ean };
    }
    case 'parceiro': {
      ensure(c.tipo === 'Cliente' || c.documento.length === 14, 422, 'Informe o CNPJ do fornecedor.');
      const id = await q.insert(
        'insert into farmacia.parceiros(org_id,codigo,tipo,documento,nome,cidade,endereco,prazo,criado_por) values($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [q.org, c.codigo, c.tipo, c.documento, c.nome, c.cidade, c.endereco, c.prazo, q.uid],
      );
      return { id, resumo: c.tipo + ' cadastrado · ' + c.codigo };
    }
    case 'situacaoParceiro': {
      const res = await q.db.query(
        'update farmacia.parceiros set bloqueado=$1 where org_id=$2 and id=$3 and bloqueado<>$1',
        [c.bloqueado, q.org, c.id],
      );
      ensure(res.rowCount, 409, 'Cadastro alterado ou indisponível.');
      return { id: c.id, resumo: c.bloqueado ? 'Parceiro bloqueado' : 'Parceiro reativado' };
    }
    case 'destinatario': {
      const res = await q.db.query(
        'update farmacia.lojas set cnpj=$3,versao=versao+1 where org_id=$1 and id=$2 and cnpj is null',
        [...q.args, c.cnpj],
      );
      ensure(res.rowCount, 409, 'Esta filial já possui destinatário.');
      return { id: q.loja, resumo: 'CNPJ destinatário definido' };
    }
    case 'endereco': {
      const d = await q.one<{ codigo: string }>(
        'select codigo from farmacia.depositos where org_id=$1 and loja_id=$2 and id=$3 and ativo',
        [...q.args, c.deposito],
      );
      ensure(
        (c.minimo === null && c.maximo === null) ||
          (c.minimo !== null && c.maximo !== null && c.minimo < c.maximo),
        422,
        'Faixa de conservação inválida.',
      );
      const code = [c.zona, c.rua, c.predio, c.nivel, c.posicao].join('.');
      const empresa = await q.one<{ codigo: string }>(
        'select codigo from farmacia.empresas where org_id=$1 and id=$2',
        [q.org, q.s.current.empresaId],
      );
      const tag = [empresa.codigo, q.s.current.codigo, d.codigo, code].join('-');
      ensure(tag.length <= 120, 422, 'Etiqueta longa demais. Abrevie os códigos.');
      const id = await q.insert(
        'insert into farmacia.enderecos(org_id,deposito_id,codigo,etiqueta,zona,capacidade,minimo,maximo) values($1,$2,$3,$4,$5,$6,$7,$8)',
        [q.org, c.deposito, code, tag, c.zona, c.capacidade, c.minimo, c.maximo],
      );
      return { id, resumo: 'Endereço cadastrado · ' + tag, etiqueta: tag };
    }
    case 'compra':
      return saveOrder(q, c);
    case 'pedido': {
      const order = await q.purchase(c.id);
      const approve = c.etapa === 'Aprovar';
      ensure(
        order.versao === c.versao && order.estado === (approve ? 'Rascunho' : 'Aprovado'),
        409,
        'Etapa inválida. Atualize o pedido.',
      );
      if (approve)
        ensure(
          q.s.current.perfil === 'Administrador',
          403,
          'Somente o administrador aprova pedidos nesta etapa.',
        );
      const status = approve ? 'Aprovado' : 'Enviado';
      await q.db.query('update farmacia.compras set estado=$1,versao=versao+1 where id=$2', [status, c.id]);
      return { id: c.id, resumo: 'Pedido ' + order.numero + ' · ' + status };
    }
    case 'xml':
      return importXML(q, c);
    case 'contar':
      return count(q, c);
    case 'aceitar':
      return accept(q, c);
    case 'guardar':
      return putAway(q, c);
    default:
      return quality(q, c);
  }
}
export async function stockRun(
  actor: Identity,
  loja: string,
  key: string,
  path: string,
  body: unknown,
  requestId: string,
) {
  const parsed = stockCommand.safeParse(body);
  ensure(
    parsed.success,
    400,
    !parsed.success && parsed.error.issues[0].code === 'custom'
      ? parsed.error.issues[0].message
      : 'Confira os campos, códigos, quantidades e datas.',
  );
  const c = parsed.data;
  ensure(paths[c.acao] === path, 404, 'Operação inválida.');
  const hash = createHash('sha256').update(JSON.stringify({ loja, c })).digest('hex');
  const org = await transaction(async (db) => (await scope(db, actor, loja)).org);
  return transaction(async (db) => {
    const s = await scope(db, actor, loja);
    const canForceCount = c.acao === 'contar' && Boolean(c.forcar) && isManager(s.current.perfil);
    ensure(s.org === org && (may(s.current.perfil, c.acao) || canForceCount));
    const q = new Store(db, s),
      keys = [org, q.uid, 'estoque/' + c.acao, key];
    const [saved] = await q.rows<{ hash_payload: string; resultado: unknown }>(
      'select hash_payload,resultado from farmacia.idempotencia where org_id=$1 and criado_por=$2 and operacao=$3 and chave=$4',
      keys,
    );
    if (saved) {
      ensure(saved.hash_payload === hash, 409, 'Chave de repetição já usada com outro conteúdo.');
      return saved.resultado;
    }
    const result = await apply(q, c);
    if (!('repetida' in result)) {
      await db.query(
        `insert into farmacia.auditoria(org_id,loja_id,criado_por,grupo,resumo,motivo,alvo,request_id)
      values($1,$2,$3,'estoque',$4,$5,$6,$7)`,
        [org, loja, q.uid, result.resumo, 'motivo' in c ? c.motivo : null, result.id, requestId],
      );
    }
    await db.query(
      'insert into farmacia.idempotencia(org_id,criado_por,operacao,chave,hash_payload,resultado) values($1,$2,$3,$4,$5,$6)',
      [...keys, hash, result],
    );
    return result;
  }, org);
}
