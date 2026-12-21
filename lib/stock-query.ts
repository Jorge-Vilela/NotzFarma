import type { PoolClient } from 'pg';
import { scope, transaction, ensure, type Identity, type Scope } from './server';
import {
  isManager,
  type Stock,
  type Item,
  type Move,
  type Ledger,
  type Lot,
  type Location,
  type Purchase,
  type Invoice,
} from './stock-model';
import { z } from 'zod';

export class Store {
  constructor(
    readonly db: PoolClient,
    readonly s: Scope,
  ) {}
  get org() {
    return this.s.org;
  }
  get loja() {
    return this.s.current.id;
  }
  get uid() {
    return this.s.user.id;
  }
  get args() {
    return [this.org, this.loja];
  }
  async rows<T>(sql: string, params: unknown[] = this.args): Promise<T[]> {
    return (await this.db.query(sql, params)).rows;
  }
  async one<T>(sql: string, params: unknown[] = this.args): Promise<T> {
    const [row] = await this.rows<T>(sql, params);
    ensure(row, 404, 'Cadastro indisponível nesta filial. Atualize a página.');
    return row;
  }
  async insert(sql: string, params: unknown[]) {
    return (await this.one<{ id: string }>(sql + ' returning id', params)).id;
  }
  async locations() {
    return this
      .rows<Location>(`select e.id,e.etiqueta,e.capacidade,e.zona,e.deposito_id,d.nome deposito,d.tipo,e.minimo::float8,e.maximo::float8,
      (select coalesce(sum(p.fisico),0)::int from farmacia.posicoes p where p.endereco_id=e.id) ocupado
      from farmacia.enderecos e join farmacia.depositos d on d.id=e.deposito_id
      where d.org_id=$1 and d.loja_id=$2 and d.ativo and e.etiqueta is not null order by e.etiqueta`);
  }
  async lots() {
    return this.rows<Lot>(`select l.id,l.numero,l.validade,l.produto_id,p.sku,p.descricao,
      case when exists(select 1 from farmacia.bloqueios b where b.lote_id=l.id and b.decisao is null) then 'Bloqueado'
      when l.validade is not null and length(l.validade)<>10 then 'Validar data'
      when l.validade <= (now() at time zone f.fuso)::date::text then 'Vencido'
      when p.categoria='Medicamento' and (p.ficha is null or l.validade is null) then 'Em análise'
      when p.ficha->>'liberado'='false' then 'Venda suspensa' else 'Liberado' end status
      from farmacia.lotes l join farmacia.produtos p on p.id=l.produto_id join farmacia.lojas f on f.id=l.loja_id
      where l.org_id=$1 and l.loja_id=$2 order by l.validade,l.numero`);
  }
  async purchase(id: string) {
    return this.one<Purchase>(
      `select c.*,p.nome fornecedor from farmacia.compras c join farmacia.parceiros p on p.id=c.fornecedor_id where c.org_id=$1 and c.loja_id=$2 and c.id=$3`,
      [...this.args, id],
    );
  }
  async invoice(id: string) {
    return this.one<Required<Invoice> & { criado_por: string }>(
      `select * from farmacia.entradas where org_id=$1 and loja_id=$2 and id=$3`,
      [...this.args, id],
    );
  }
  async cnpj() {
    return (
      await this.one<{ cnpj: string | null }>('select cnpj from farmacia.lojas where org_id=$1 and id=$2')
    ).cnpj;
  }
}
export function fits(loc: Location, ficha: Stock['produtos'][number]['ficha']) {
  return (
    !ficha ||
    (loc.minimo !== null && loc.maximo !== null && loc.minimo >= ficha.minimo && loc.maximo <= ficha.maximo)
  );
}
export function availableLocation(l: Location) {
  return ['Salão de vendas', 'Retaguarda'].includes(l.tipo);
}
export async function viewStock(actor: Identity, loja: string) {
  return transaction(async (db) => {
    const s = await scope(db, actor, loja),
      q = new Store(db, s),
      manager = isManager(s.current.perfil);
    const produtos = await q.rows<Stock['produtos'][number]>(
      'select id,sku,descricao,fabricante,categoria,unidade,exige_lote,ficha from farmacia.produtos where org_id=$1 order by descricao',
      [s.org],
    );
    const embalagens = await q.rows<Stock['embalagens'][number]>(
      'select produto_id,ean,embalagem,fator,historico from farmacia.embalagens where org_id=$1 order by ean',
      [s.org],
    );
    const parceiros = manager
      ? await q.rows<Stock['parceiros'][number]>(
          'select id,nome,tipo,codigo,documento,cidade,endereco,prazo,bloqueado from farmacia.parceiros where org_id=$1 order by nome',
          [s.org],
        )
      : [];
    const compras = manager
      ? await q.rows<Purchase>(
          `select c.id,c.numero,c.fornecedor_id,c.itens,c.estado,c.versao,c.prazo,c.prevista::text,p.nome fornecedor from farmacia.compras c join farmacia.parceiros p on p.id=c.fornecedor_id where c.org_id=$1 and c.loja_id=$2 order by c.numero desc`,
        )
      : [];
    const entradas = manager
      ? await q.rows<Invoice>(`select e.id,e.compra_id,e.chave,e.estado,e.deposito_id,e.itens,e.observacoes,e.aceite,p.numero,
      (select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'itens',r.itens,'nome',u.nome,'etiqueta',a.etiqueta) order by r.rodada),'[]') from farmacia.contagens r join farmacia.usuarios u on u.id=r.criado_por join farmacia.enderecos a on a.id=r.endereco_id where r.entrada_id=e.id) as rodadas
      from farmacia.entradas e join farmacia.compras p on p.id=e.compra_id where e.org_id=$1 and e.loja_id=$2 order by e.criado_em desc`)
      : s.current.perfil === 'Operador'
        ? await q.rows<Invoice>(
            `select e.id,e.chave,e.estado,e.deposito_id,p.numero from farmacia.entradas e join farmacia.compras p on e.compra_id=p.id
      where e.org_id=$1 and e.loja_id=$2 and e.estado in ('Conferência','Recontagem') and e.criado_por<>$3 and not exists(select 1 from farmacia.contagens c where c.entrada_id=e.id and c.criado_por=$3) order by e.criado_em`,
            [...q.args, q.uid],
          )
        : [];
    const enderecos = await q.locations(),
      lotes = await q.lots();
    const pos = await q.rows<{ lote_id: string; endereco_id: string; fisico: number; reservado: number }>(
      `select p.lote_id,p.endereco_id,p.fisico,p.reservado from farmacia.posicoes p join farmacia.lotes l on l.id=p.lote_id where p.org_id=$1 and l.loja_id=$2 and p.fisico>0`,
    );
    const saldos = pos.map((p) => {
      const lot = lotes.find((l) => l.id === p.lote_id)!,
        loc = enderecos.find((e) => e.id === p.endereco_id)!;
      const ficha = produtos.find((x) => x.id === lot.produto_id)!.ficha;
      const disponivel =
        lot.status === 'Liberado' && availableLocation(loc) && fits(loc, ficha) ? p.fisico - p.reservado : 0;
      return { ...lot, ...p, etiqueta: loc.etiqueta, deposito: loc.deposito, disponivel };
    });
    const tasks = await q.rows<{ id: string; lote_id: string; origem_id: string; pendente: number }>(
      `select t.id,t.lote_id,t.origem_id,t.pendente from farmacia.tarefas t join farmacia.lotes l on l.id=t.lote_id where t.org_id=$1 and l.loja_id=$2 and t.aberta order by l.validade`,
    );
    const tarefas = tasks.map((t) => {
      const lot = lotes.find((x) => x.id === t.lote_id)!;
      const ficha = produtos.find((p) => p.id === lot.produto_id)!.ficha;
      const options = enderecos.filter(
        (e) => availableLocation(e) && e.ocupado < e.capacidade && fits(e, ficha),
      );
      const dest = options.find((e) => e.capacidade - e.ocupado >= t.pendente) ?? options[0];
      return {
        ...t,
        numero: lot.numero,
        descricao: lot.descricao,
        status: lot.status,
        origem: enderecos.find((e) => e.id === t.origem_id)!.etiqueta,
        sugestao: lot.status === 'Liberado' ? dest?.etiqueta || '' : '',
        ean: embalagens.find((p) => p.produto_id === lot.produto_id)!.ean,
      };
    });
    const bloqueios = await q.rows<Stock['bloqueios'][number]>(
      `select b.id,b.lote_id,b.motivo,b.evidencia,b.decisao,u.nome,b.criado_em,f.nome decisor,b.decidido_em from farmacia.bloqueios b join farmacia.usuarios u on b.criado_por=u.id left join farmacia.usuarios f on f.id=b.decidido_por where b.org_id=$1 and b.loja_id=$2 order by b.criado_em desc`,
    );
    const leituras = await q.rows<Stock['leituras'][number]>(
      `select o.id,o.leitura,o.medido_em,o.equipamento,e.etiqueta,(select count(*)::int from farmacia.bloqueios where ocorrencia_id=o.id) desvios from farmacia.ocorrencias o join farmacia.enderecos e on e.id=o.endereco_id where o.org_id=$1 and o.loja_id=$2 order by o.medido_em desc`,
    );
    return {
      cnpj: manager ? await q.cnpj() : null,
      produtos,
      embalagens,
      parceiros,
      compras,
      entradas,
      enderecos,
      lotes,
      saldos,
      tarefas,
      bloqueios,
      leituras,
    } satisfies Stock;
  });
}

export async function ledger(actor: Identity, loja: string, params: URLSearchParams): Promise<Ledger> {
  return transaction(async (db) => {
    const s = await scope(db, actor, loja),
      q = new Store(db, s);
    const from = params.get('inicio') || '',
      to = params.get('fim') || '',
      location = params.get('endereco') || '';
    ensure(
      (!from || z.iso.date().safeParse(from).success) &&
        (!to || z.iso.date().safeParse(to).success) &&
        (!from || !to || from <= to),
      400,
      'Período inválido.',
    );
    const all = await q.rows<Move & { dia: string }>(
      `select m.id,m.criado_em as quando,(m.criado_em at time zone f.fuso)::date::text dia,
     p.sku,p.descricao,l.numero,a.etiqueta origem,coalesce(d.etiqueta,m.tipo) destino,m.quantidade,
     coalesce(n.chave,m.referencia,m.tipo) chave,u.nome autor,coalesce(c.numero::text,m.tipo) pedido
     from farmacia.movimentos m join farmacia.lojas f on f.id=m.loja_id
     left join farmacia.entradas n on m.entrada_id=n.id
     left join farmacia.compras c on c.id=n.compra_id
     join farmacia.lotes l on m.lote_id=l.id join farmacia.produtos p on p.id=l.produto_id
     join farmacia.usuarios u on u.id=m.criado_por
     left join farmacia.enderecos a on a.id=m.origem_id
     left join farmacia.enderecos d on d.id=m.destino_id
     where m.org_id=$1 and m.loja_id=$2 and ($3='' or p.sku=$3) and ($4='' or l.numero=$4)
     and ($5='' or a.etiqueta=$5 or d.etiqueta=$5) order by m.sequencia`,
      [...q.args, params.get('sku') || '', params.get('lote') || '', location],
    );
    const out: Ledger = { itens: [], inicial: 0, final: 0, entradas: 0, saidas: 0 };
    for (const m of all) {
      if (to && m.dia > to) continue;
      const isOutOnly =
        m.origem !== null && (m.destino === 'Venda' || m.destino === 'Ajuste' || m.destino === 'Perda');
      const variacao = location
        ? m.destino === location
          ? m.quantidade
          : -m.quantidade
        : isOutOnly
          ? -m.quantidade
          : m.origem
            ? 0
            : m.quantidade;
      out.final += variacao;
      if (m.dia < from) {
        out.inicial += variacao;
        continue;
      }
      if (variacao > 0) out.entradas += variacao;
      else out.saidas -= variacao;
      out.itens.push({ ...m, variacao, saldo: out.final });
    }
    return out;
  });
}
export function orderState(items: Item[]) {
  return items.every((i) => i.recebido === i.quantidade) ? 'Recebido' : 'Parcial';
}
