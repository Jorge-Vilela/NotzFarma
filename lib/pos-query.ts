import { scope, transaction, type Identity } from './server';
import { Store } from './stock-query';
import type {
  CashMove,
  InventoryCount,
  LostDemand,
  PosView,
  Price,
  QueueTicket,
  Reservation,
  ReturnRecord,
  Sale,
  Shift,
} from './pos-model';

export async function viewPos(actor: Identity, loja: string): Promise<PosView> {
  return transaction(async (db) => {
    const s = await scope(db, actor, loja);
    const q = new Store(db, s);
    const isPharm = s.current.perfil === 'Farmacêutico';

    const precos = await q.rows<Price>(
      `select pr.id,pr.embalagem_id,e.ean,e.embalagem,e.fator,e.produto_id,p.sku,p.descricao,
        pr.valor_centavos,pr.inicio::text,pr.fim::text,pr.historico
       from farmacia.precos pr
       join farmacia.embalagens e on e.id=pr.embalagem_id
       join farmacia.produtos p on p.id=e.produto_id
       where pr.org_id=$1 and pr.loja_id=$2 and pr.ativo
       order by p.descricao,e.ean`,
    );

    // O alerta considera o turno inteiro, mesmo quando o histórico visível é paginado.
    const turnos = await q.rows<Shift>(
      `select t.id,t.terminal,t.operador_id,u.nome as operador,t.estado,t.abertura_centavos,
        t.fechamento,t.aberto_em::text,t.fechado_em::text,t.versao,
        case when t.estado='Aberto' and t.limite_sangria_centavos is not null then
          (select coalesce(sum(case when m.tipo='Venda' then m.valor_centavos
                                     else -m.valor_centavos end),0)
           from farmacia.movimentos_caixa m
           where m.org_id=t.org_id and m.loja_id=t.loja_id and m.turno_id=t.id
             and m.meio='Dinheiro' and m.tipo in ('Venda','Sangria','Estorno'))
          >= t.limite_sangria_centavos
        else false end as alerta_sangria
       from farmacia.turnos t join farmacia.usuarios u on u.id=t.operador_id
       where t.org_id=$1 and t.loja_id=$2
       order by t.estado asc, t.aberto_em desc limit 50`,
    );

    const movimentosCaixa = await q.rows<CashMove>(
      `select m.id,m.turno_id,m.tipo,m.meio,m.valor_centavos,m.motivo,m.criado_em::text,u.nome as autor
       from farmacia.movimentos_caixa m join farmacia.usuarios u on u.id=m.criado_por
       where m.org_id=$1 and m.loja_id=$2
       order by m.criado_em desc limit 100`,
    );

    const rawSales = await q.rows<Sale>(
      `select v.id,v.turno_id,v.numero::text,v.estado,v.itens,v.desconto_centavos,v.subtotal_centavos,
        v.total_centavos,v.prazo_minimo_dias,v.revisao_necessaria,v.revisao_estado,v.revisao_motivo,
        v.pagamentos,v.fiscal,v.versao,v.criado_em::text,u.nome as autor,
        coalesce(v.vendedor_codigo,u.codigo_vendedor) as vendedor_codigo,
        case length(v.documento_consumidor)
          when 11 then '***.***.***-' || right(v.documento_consumidor,2)
          when 14 then '**.***.***/****-' || right(v.documento_consumidor,2)
        end as documento_mascarado,
        v.tipo_operacao,v.convenio_id,v.repasse_centavos,v.troco_centavos
       from farmacia.vendas v join farmacia.usuarios u on u.id=v.criado_por
       where v.org_id=$1 and v.loja_id=$2
       order by v.numero desc limit 100`,
    );
    // F23/F24: o caixa recebe apenas a situação da revisão, preservando a justificativa clínica para o farmacêutico.
    const vendas = rawSales.map((v) => ({
      ...v,
      revisao_motivo: isPharm ? v.revisao_motivo : null,
    }));

    const reservas = await q.rows<Reservation>(
      `select r.id,r.venda_id,r.produto_id,r.ean,r.lote_id,l.numero as lote,l.validade,
        r.endereco_id,e.etiqueta,r.quantidade,r.separado,r.ativa
       from farmacia.reservas r
       join farmacia.lotes l on l.id=r.lote_id
       join farmacia.enderecos e on e.id=r.endereco_id
       where r.org_id=$1 and r.loja_id=$2 and r.ativa
       order by l.validade,r.id`,
    );

    const devolucoes = await q.rows<ReturnRecord>(
      `select d.id,d.venda_id,v.numero::text as venda_numero,l.numero as lote,e.etiqueta as destino,
        d.quantidade,d.valor_centavos,d.meio_estorno,d.motivo,d.criado_em::text,u.nome as autor
       from farmacia.devolucoes d
       join farmacia.vendas v on v.id=d.venda_id
       join farmacia.lotes l on l.id=d.lote_id
       join farmacia.enderecos e on e.id=d.destino_id
       join farmacia.usuarios u on u.id=d.criado_por
       where d.org_id=$1 and d.loja_id=$2
       order by d.criado_em desc limit 50`,
    );

    const inventarios = await q.rows<InventoryCount>(
      `select i.id,i.endereco_id,e.etiqueta,i.lote_id,l.numero as lote,p.descricao,
        i.esperado,i.contado,i.diferenca,i.estado,i.motivo,i.criado_em::text,
        u.nome as autor,ap.nome as aprovador
       from farmacia.inventarios i
       join farmacia.enderecos e on e.id=i.endereco_id
       join farmacia.lotes l on l.id=i.lote_id
       join farmacia.produtos p on p.id=l.produto_id
       join farmacia.usuarios u on u.id=i.criado_por
       left join farmacia.usuarios ap on ap.id=i.aprovado_por
       where i.org_id=$1 and i.loja_id=$2
       order by i.criado_em desc limit 100`,
    );

    const demandasPerdidas = await q.rows<LostDemand>(
      `select d.id,d.produto_id,p.sku,p.descricao,d.quantidade,d.motivo,d.criado_em::text,u.nome as autor
       from farmacia.demandas_perdidas d
       join farmacia.produtos p on p.id=d.produto_id
       join farmacia.usuarios u on u.id=d.criado_por
       where d.org_id=$1 and d.loja_id=$2
       order by d.criado_em desc limit 100`,
    );

    const atendimentos = await q.rows<QueueTicket>(
      `select id,senha,estado,emitida_em::text,inicio_caixa_em::text,encerrada_em::text
       from farmacia.atendimentos
       where org_id=$1 and loja_id=$2
       order by emitida_em desc limit 50`,
    );

    return {
      precos,
      turnos,
      movimentosCaixa,
      vendas,
      reservas,
      devolucoes,
      inventarios,
      demandasPerdidas,
      atendimentos,
    };
  });
}
