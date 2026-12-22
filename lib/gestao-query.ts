import { z } from 'zod';
import { ensure, scope, transaction, type Identity } from './server';
import { Store } from './stock-query';
import type {
  CurveClass,
  CurveItem,
  NetworkLocation,
  ReportsView,
  SellerSummary,
  SellerUser,
  ShortageItem,
  TransferRow,
} from './gestao-model';
import type { SaleItem } from './pos-model';

function classifyCurve(prevAccPct: number, faturamento: number): CurveClass {
  if (faturamento <= 0) return 'Z';
  if (prevAccPct < 50) return 'A';
  if (prevAccPct < 75) return 'B';
  if (prevAccPct < 88) return 'C';
  if (prevAccPct < 95) return 'D';
  if (prevAccPct < 99) return 'E';
  return 'F';
}

export async function viewReports(
  actor: Identity,
  loja: string,
  params: URLSearchParams,
): Promise<ReportsView> {
  return transaction(async (db) => {
    const s = await scope(db, actor, loja);
    const q = new Store(db, s);
    const from = params.get('inicio') || '';
    const to = params.get('fim') || '';
    const diaFalteiro = params.get('diaFalteiro') || '';
    ensure(!diaFalteiro || z.iso.date().safeParse(diaFalteiro).success, 400, 'Data do falteiro inválida.');
    const sellerFilter = (params.get('vendedor') || '').trim().toUpperCase();

    ensure(
      (!from || z.iso.date().safeParse(from).success) &&
        (!to || z.iso.date().safeParse(to).success) &&
        (!from || !to || from <= to),
      400,
      'Período inválido.',
    );

    const sales = await q.rows<{
      id: string;
      numero: string;
      vendedor_codigo: string | null;
      vendedor_nome: string;
      itens: SaleItem[];
      total_centavos: number;
      desconto_centavos: number;
      pagamentos: { meio: string; valorCentavos: number }[];
      criado_em: string;
    }>(
      `select v.id,v.numero::text,coalesce(v.vendedor_codigo,u.codigo_vendedor,'SEM-COD') as vendedor_codigo,
        u.nome as vendedor_nome,v.itens,v.total_centavos,v.desconto_centavos,v.pagamentos,v.criado_em::text
       from farmacia.vendas v
       join farmacia.lojas f on f.id=v.loja_id
       join farmacia.usuarios u on u.id=coalesce(v.vendedor_id,v.criado_por)
       where v.org_id=$1 and v.loja_id=$2 and v.estado='Concluída'
         and ($3='' or (v.criado_em at time zone f.fuso)::date::text >= $3)
         and ($4='' or (v.criado_em at time zone f.fuso)::date::text <= $4)
         and ($5='' or upper(coalesce(v.vendedor_codigo,u.codigo_vendedor,'')) = $5)
       order by v.criado_em desc`,
      [...q.args, from, to, sellerFilter],
    );

    let totalCentavos = 0;
    let totalUnidades = 0;
    const meioMap = new Map<string, number>();
    const sellerMap = new Map<string, { nome: string; cupons: number; unidades: number; total: number }>();
    const prodSalesMap = new Map<string, { qtd: number; fat: number }>();

    const vendasGerais = sales.map((v) => {
      totalCentavos += v.total_centavos;
      const units = (v.itens || []).reduce((acc, i) => acc + i.unidades, 0);
      totalUnidades += units;

      for (const p of v.pagamentos || []) {
        meioMap.set(p.meio, (meioMap.get(p.meio) ?? 0) + p.valorCentavos);
      }

      const cod = v.vendedor_codigo || 'SEM-COD';
      const curSeller = sellerMap.get(cod) ?? { nome: v.vendedor_nome, cupons: 0, unidades: 0, total: 0 };
      curSeller.cupons += 1;
      curSeller.unidades += units;
      curSeller.total += v.total_centavos;
      sellerMap.set(cod, curSeller);

      const subtotal = (v.itens || []).reduce((acc, i) => acc + i.total_centavos, 0) || 1;
      for (const it of v.itens || []) {
        const netItem = Math.round((it.total_centavos / subtotal) * v.total_centavos);
        const curProd = prodSalesMap.get(it.produto_id) ?? { qtd: 0, fat: 0 };
        curProd.qtd += it.unidades;
        curProd.fat += netItem;
        prodSalesMap.set(it.produto_id, curProd);
      }

      return {
        id: v.id,
        numero: v.numero,
        vendedor_codigo: cod,
        vendedor_nome: v.vendedor_nome,
        total_centavos: v.total_centavos,
        desconto_centavos: v.desconto_centavos,
        itens_qtd: units,
        criado_em: v.criado_em,
      };
    });

    const vendasPorVendedor: SellerSummary[] = [...sellerMap.entries()]
      .map(([codigo, st]) => ({
        vendedor_codigo: codigo,
        vendedor_nome: st.nome,
        cupons: st.cupons,
        unidades: st.unidades,
        total_centavos: st.total,
        ticket_medio_centavos: st.cupons ? Math.round(st.total / st.cupons) : 0,
        participacao_pct: totalCentavos ? Number(((st.total / totalCentavos) * 100).toFixed(2)) : 0,
      }))
      .sort((a, b) => b.total_centavos - a.total_centavos);

    const produtos = await q.rows<{ id: string; sku: string; descricao: string; categoria: string }>(
      'select id,sku,descricao,categoria from farmacia.produtos where org_id=$1 order by descricao',
      [q.org],
    );

    const stockByProdRows = await q.rows<{ produto_id: string; disponivel: number }>(
      `select l.produto_id, coalesce(sum(p.fisico - p.reservado),0)::int as disponivel
       from farmacia.posicoes p
       join farmacia.lotes l on l.id=p.lote_id
       join farmacia.enderecos e on e.id=p.endereco_id
       join farmacia.depositos d on d.id=e.deposito_id
       where p.org_id=$1 and l.loja_id=$2 and d.tipo in ('Salão de vendas','Retaguarda')
       group by l.produto_id`,
    );
    const stockByProd = new Map(stockByProdRows.map((r) => [r.produto_id, r.disponivel]));

    // Curvas ABCDEFZ
    const totalFatCurva = [...prodSalesMap.values()].reduce((acc, x) => acc + x.fat, 0);
    const sortedProds = [...produtos].sort((a, b) => {
      const fa = prodSalesMap.get(a.id)?.fat ?? 0;
      const fb = prodSalesMap.get(b.id)?.fat ?? 0;
      return fb !== fa ? fb - fa : a.descricao.localeCompare(b.descricao);
    });

    let accFat = 0;
    const resumoCurva: ReportsView['resumoCurva'] = {
      A: { produtos: 0, faturamento_centavos: 0 },
      B: { produtos: 0, faturamento_centavos: 0 },
      C: { produtos: 0, faturamento_centavos: 0 },
      D: { produtos: 0, faturamento_centavos: 0 },
      E: { produtos: 0, faturamento_centavos: 0 },
      F: { produtos: 0, faturamento_centavos: 0 },
      Z: { produtos: 0, faturamento_centavos: 0 },
    };

    const curvaABCDEFZ: CurveItem[] = sortedProds.map((p) => {
      const st = prodSalesMap.get(p.id) ?? { qtd: 0, fat: 0 };
      const prevAccPct = totalFatCurva ? (accFat / totalFatCurva) * 100 : 0;
      accFat += st.fat;
      const partPct = totalFatCurva ? Number(((st.fat / totalFatCurva) * 100).toFixed(2)) : 0;
      const accPct = totalFatCurva ? Number(((accFat / totalFatCurva) * 100).toFixed(2)) : 0;
      const curva = classifyCurve(prevAccPct, st.fat);
      resumoCurva[curva].produtos += 1;
      resumoCurva[curva].faturamento_centavos += st.fat;
      return {
        produto_id: p.id,
        sku: p.sku,
        descricao: p.descricao,
        categoria: p.categoria,
        curva,
        qtd_vendida: st.qtd,
        faturamento_centavos: st.fat,
        participacao_pct: partPct,
        acumulado_pct: accPct,
        estoque_atual: stockByProd.get(p.id) ?? 0,
      };
    });

    // Agrupa o dia comercial da filial sem alterar o histórico usado pela reposição.
    const falteiro = await q.rows<ReportsView['falteiro'][number]>(
      `with periodo as (
        select coalesce(nullif($3,'')::date, (now() at time zone fuso)::date) dia, fuso
        from farmacia.lojas where org_id=$1 and id=$2
      )
      select p.sku,p.descricao,sum(d.quantidade)::int quantidade,count(*)::int registros,
             max(d.criado_em)::text ultimo_registro
      from farmacia.demandas_perdidas d
      join farmacia.produtos p on p.id=d.produto_id and p.org_id=d.org_id
      cross join periodo f
      where d.org_id=$1 and d.loja_id=$2
        and d.criado_em >= (f.dia::timestamp at time zone f.fuso)
        and d.criado_em < ((f.dia+1)::timestamp at time zone f.fuso)
      group by p.id,p.sku,p.descricao order by quantidade desc,p.descricao,p.sku`,
      [...q.args, diaFalteiro],
    );

    // Faltas de estoque
    const paramRows = await q.rows<{ produto_id: string; minimo: number; maximo: number }>(
      'select produto_id,minimo,maximo from farmacia.parametros_estoque where org_id=$1 and loja_id=$2',
    );
    const paramMap = new Map(paramRows.map((r) => [r.produto_id, r]));

    const lostRows = await q.rows<{ produto_id: string; total: number }>(
      'select produto_id,coalesce(sum(quantidade),0)::int as total from farmacia.demandas_perdidas where org_id=$1 and loja_id=$2 group by produto_id',
    );
    const lostMap = new Map(lostRows.map((r) => [r.produto_id, r.total]));

    const inTransitRows = await q.rows<{ produto_id: string; total: number }>(
      `select l.produto_id, coalesce(sum(t.quantidade - t.recebido),0)::int as total
       from farmacia.transferencias t join farmacia.lotes l on l.id=t.lote_id
       where t.org_id=$1 and t.destino_loja_id=$2 and t.estado in ('Em trânsito','Parcial')
       group by l.produto_id`,
    );
    const inTransitMap = new Map(inTransitRows.map((r) => [r.produto_id, r.total]));

    const faltas: ShortageItem[] = [];
    for (const p of produtos) {
      const atual = stockByProd.get(p.id) ?? 0;
      const par = paramMap.get(p.id) ?? { minimo: 0, maximo: 0 };
      const aCaminho = inTransitMap.get(p.id) ?? 0;
      const perdidas = lostMap.get(p.id) ?? 0;
      const isZero = atual === 0;
      const isLow = par.minimo > 0 && atual < par.minimo;
      if (isZero || isLow || perdidas > 0) {
        const alvo = par.maximo > 0 ? par.maximo : Math.max(par.minimo, perdidas, 10);
        const sugestao = Math.max(0, alvo - atual - aCaminho);
        faltas.push({
          produto_id: p.id,
          sku: p.sku,
          descricao: p.descricao,
          estoque_atual: atual,
          minimo: par.minimo,
          maximo: par.maximo,
          a_caminho: aCaminho,
          demandas_perdidas: perdidas,
          sugestao_compra: sugestao,
          situacao: isZero ? 'Zerado' : isLow ? 'Abaixo do mínimo' : 'Com demanda perdida',
        });
      }
    }

    const transferencias = await q.rows<TransferRow>(
      `select t.id,t.numero::text,t.origem_loja_id,lo.nome as origem_loja,eo.etiqueta as origem_etiqueta,
        t.destino_loja_id,ld.nome as destino_loja,ed.etiqueta as destino_etiqueta,
        l.numero as lote,p.sku,p.descricao,t.quantidade,t.recebido,t.estado,t.motivo,
        t.criado_em::text,u.nome as autor
       from farmacia.transferencias t
       join farmacia.lojas lo on lo.id=t.origem_loja_id
       join farmacia.lojas ld on ld.id=t.destino_loja_id
       join farmacia.enderecos eo on eo.id=t.origem_endereco_id
       join farmacia.enderecos ed on ed.id=t.destino_endereco_id
       join farmacia.lotes l on l.id=t.lote_id
       join farmacia.produtos p on p.id=l.produto_id
       join farmacia.usuarios u on u.id=t.criado_por
       where t.org_id=$1 and (t.origem_loja_id=$2 or t.destino_loja_id=$2)
       order by t.numero desc limit 100`,
    );

    const vendedores = await q.rows<SellerUser>(
      'select id,nome,email,codigo_vendedor from farmacia.usuarios where org_id=$1 order by codigo_vendedor,nome',
      [q.org],
    );

    const enderecosRede = await q.rows<NetworkLocation>(
      `select e.id,d.loja_id,l.nome as loja_nome,e.etiqueta,d.nome as deposito
       from farmacia.enderecos e
       join farmacia.depositos d on d.id=e.deposito_id
       join farmacia.lojas l on l.id=d.loja_id
       where d.org_id=$1 and d.ativo and l.ativo and e.etiqueta is not null
         and d.tipo in ('Retaguarda', 'Salão de vendas')
       order by l.nome, case d.tipo when 'Retaguarda' then 1 else 2 end, d.nome`,
      [q.org],
    );

    return {
      resumoVendas: {
        cupons: sales.length,
        unidades: totalUnidades,
        total_centavos: totalCentavos,
        ticket_medio_centavos: sales.length ? Math.round(totalCentavos / sales.length) : 0,
        porMeio: [...meioMap.entries()].map(([meio, total_centavos]) => ({ meio, total_centavos })),
      },
      vendasPorVendedor,
      vendasGerais,
      curvaABCDEFZ,
      resumoCurva,
      falteiro,
      faltas,
      transferencias,
      vendedores,
      enderecosRede,
    };
  });
}
