import { scope, transaction, type Identity } from './server';
import { Store } from './stock-query';
import type {
  CommissionRow,
  ConciliacaoRow,
  Convenio,
  CotacaoRow,
  DeliveryRow,
  EncomendaRow,
  ExpiryRow,
  FidelidadeRow,
  GestaoProView,
  IntegracoesConfig,
  LossRow,
  NetworkStockRow,
  SngpcRow,
  Titulo,
  TributacaoRow,
} from './gestao-pro-model';
import type { SaleItem } from './pos-model';

export async function viewGestaoPro(actor: Identity, loja: string): Promise<GestaoProView> {
  return transaction(async (db) => {
    const s = await scope(db, actor, loja);
    const q = new Store(db, s);

    const convenios = await q.rows<Convenio>(
      `select id,codigo,nome,tipo,desconto_pct::float8,repasse_pct::float8,prazo_dias,ativo
       from farmacia.convenios where org_id=$1 order by nome`,
      [q.org],
    );

    const titulos = await q.rows<Titulo>(
      `select id,numero::text,tipo,parceiro_nome,descricao,origem,vencimento::text,
        valor_centavos,pago_centavos,estado,criado_em::text
       from farmacia.titulos where org_id=$1 and loja_id=$2
       order by estado asc, vencimento asc limit 150`,
    );

    let pagarAberto = 0,
      receberAberto = 0,
      liquidado = 0;
    for (const t of titulos) {
      if (t.estado === 'Liquidado') liquidado += t.valor_centavos;
      else if (t.estado === 'Aberto' || t.estado === 'Parcial') {
        const aberto = t.valor_centavos - t.pago_centavos;
        if (t.tipo === 'Pagar') pagarAberto += aberto;
        else receberAberto += aberto;
      }
    }

    const sngpc = await q.rows<SngpcRow>(
      `select s.id,l.numero as lote,p.sku,p.descricao,s.tipo,s.quantidade,
        s.numero_receita,s.prescritor_crm,s.comprador_documento,s.observacao,
        s.criado_em::text,u.nome as autor
       from farmacia.sngpc_escrituracao s
       join farmacia.lotes l on l.id=s.lote_id
       join farmacia.produtos p on p.id=l.produto_id
       join farmacia.usuarios u on u.id=s.criado_por
       where s.org_id=$1 and s.loja_id=$2
       order by s.criado_em desc limit 150`,
    );

    const rawExp = await q.rows<{
      lote_id: string;
      lote: string;
      sku: string;
      descricao: string;
      etiqueta: string;
      validade: string | null;
      fisico: number;
    }>(
      `select l.id as lote_id,l.numero as lote,p.sku,p.descricao,e.etiqueta,l.validade,pos.fisico
       from farmacia.posicoes pos
       join farmacia.lotes l on l.id=pos.lote_id
       join farmacia.produtos p on p.id=l.produto_id
       join farmacia.enderecos e on e.id=pos.endereco_id
       where pos.org_id=$1 and l.loja_id=$2 and pos.fisico > 0
       order by l.validade asc nulls last, l.numero`,
    );
    const todayMs = Date.now();
    const validades: ExpiryRow[] = rawExp.map((r) => {
      let dias: number | null = null;
      let faixa: ExpiryRow['faixa'] = 'Acima de 90 dias';
      if (r.validade && r.validade.length === 10) {
        dias = Math.floor((Date.parse(r.validade + 'T00:00:00Z') - todayMs) / 86400000);
        if (dias <= 0) faixa = 'Vencido';
        else if (dias <= 30) faixa = 'Até 30 dias';
        else if (dias <= 60) faixa = '31 a 60 dias';
        else if (dias <= 90) faixa = '61 a 90 dias';
      }
      return { ...r, dias_restantes: dias, faixa };
    });

    const perdas = await q.rows<LossRow>(
      `select pe.id,e.etiqueta,l.numero as lote,p.sku,p.descricao,pe.quantidade,pe.categoria,
        pe.motivo,pe.criado_em::text,u.nome as autor
       from farmacia.perdas pe
       join farmacia.enderecos e on e.id=pe.endereco_id
       join farmacia.lotes l on l.id=pe.lote_id
       join farmacia.produtos p on p.id=l.produto_id
       join farmacia.usuarios u on u.id=pe.criado_por
       where pe.org_id=$1 and pe.loja_id=$2
       order by pe.criado_em desc limit 100`,
    );

    const encomendas = await q.rows<EncomendaRow>(
      `select en.id,en.numero::text,en.cliente_nome,en.telefone,p.sku,p.descricao,
        en.quantidade,en.estado,en.observacao,en.criado_em::text
       from farmacia.encomendas en
       join farmacia.produtos p on p.id=en.produto_id
       where en.org_id=$1 and en.loja_id=$2
       order by en.numero desc limit 100`,
    );

    const estoqueRede = await q.rows<NetworkStockRow>(
      `select f.id as loja_id,f.nome as loja_nome,p.sku,p.descricao,
        coalesce(sum(pos.fisico - pos.reservado),0)::int as disponivel
       from farmacia.posicoes pos
       join farmacia.lotes l on l.id=pos.lote_id
       join farmacia.lojas f on f.id=l.loja_id
       join farmacia.produtos p on p.id=l.produto_id
       join farmacia.enderecos e on e.id=pos.endereco_id
       join farmacia.depositos d on d.id=e.deposito_id
       where pos.org_id=$1 and d.tipo in ('Salão de vendas','Retaguarda') and pos.fisico > pos.reservado
       group by f.id,f.nome,p.sku,p.descricao
       order by p.descricao,f.nome`,
      [q.org],
    );

    // Comissões e DRE
    const sellers = await q.rows<{
      id: string;
      nome: string;
      codigo_vendedor: string | null;
      comissao_pct: number;
    }>(
      'select id,nome,codigo_vendedor,comissao_pct::float8 from farmacia.usuarios where org_id=$1 order by codigo_vendedor,nome',
      [q.org],
    );

    const sales = await q.rows<{
      vendedor_id: string | null;
      criado_por: string;
      subtotal_centavos: number;
      desconto_centavos: number;
      total_centavos: number;
      itens: SaleItem[];
    }>(
      `select vendedor_id,criado_por,subtotal_centavos,desconto_centavos,total_centavos,itens
       from farmacia.vendas where org_id=$1 and loja_id=$2 and estado='Concluída'`,
    );

    const returnsRow = await q.one<{ total: number }>(
      'select coalesce(sum(valor_centavos),0)::int as total from farmacia.devolucoes where org_id=$1 and loja_id=$2',
    );
    const prodCosts = await q.rows<{ id: string; custo_medio_centavos: number }>(
      'select id,custo_medio_centavos from farmacia.produtos where org_id=$1',
      [q.org],
    );
    const costMap = new Map(prodCosts.map((c) => [c.id, c.custo_medio_centavos]));

    const salesBySeller = new Map<string, { total: number; cupons: number }>();
    let faturamentoBruto = 0,
      descontos = 0,
      cmvEstimado = 0;

    for (const v of sales) {
      faturamentoBruto += v.subtotal_centavos;
      descontos += v.desconto_centavos;
      const sid = v.vendedor_id || v.criado_por;
      const cur = salesBySeller.get(sid) ?? { total: 0, cupons: 0 };
      cur.total += v.total_centavos;
      cur.cupons += 1;
      salesBySeller.set(sid, cur);
      for (const it of v.itens || []) {
        cmvEstimado += (costMap.get(it.produto_id) ?? 0) * it.unidades;
      }
    }

    const devolucoes = returnsRow.total;
    const faturamentoLiquido = Math.max(0, faturamentoBruto - descontos - devolucoes);
    const margemBruta = faturamentoLiquido - cmvEstimado;
    const margemPct = faturamentoLiquido ? Number(((margemBruta / faturamentoLiquido) * 100).toFixed(2)) : 0;

    const comissoes: CommissionRow[] = sellers.map((u) => {
      const st = salesBySeller.get(u.id) ?? { total: 0, cupons: 0 };
      return {
        usuario_id: u.id,
        vendedor_codigo: u.codigo_vendedor || 'SEM-COD',
        vendedor_nome: u.nome,
        comissao_pct: u.comissao_pct,
        vendas_centavos: st.total,
        comissao_centavos: Math.round((st.total * u.comissao_pct) / 100),
        cupons: st.cupons,
      };
    });

    const intRows = await q.rows<IntegracoesConfig>(
      `select fiscal_provedor,fiscal_ambiente,fiscal_uf,fiscal_serie,fiscal_ultimo_numero,
        fiscal_csc_id,pix_chave,pix_recebedor,tef_provedor,pbm_provedor,sngpc_crf_rt,
        impressora_largura_mm,servidor_rede_url
       from farmacia.integracoes where org_id=$1 and loja_id=$2`,
    );
    const integracoes: IntegracoesConfig = intRows[0] ?? {
      fiscal_provedor: 'Simulador',
      fiscal_ambiente: 'Homologação',
      fiscal_uf: 'RN',
      fiscal_serie: 1,
      fiscal_ultimo_numero: 0,
      fiscal_csc_id: null,
      pix_chave: null,
      pix_recebedor: s.current.empresa,
      tef_provedor: 'Simulador',
      pbm_provedor: 'Simulador',
      sngpc_crf_rt: null,
      impressora_largura_mm: 80,
      servidor_rede_url: 'http://127.0.0.1:3000',
    };

    const fidelidade = await q.rows<FidelidadeRow>(
      'select id,cpf,nome,telefone,pontos,atualizado_em::text from farmacia.fidelidade_contas where org_id=$1 order by pontos desc,nome limit 150',
      [q.org],
    );

    const deliveries = await q.rows<DeliveryRow>(
      `select id,numero::text,canal,cliente_nome,telefone,endereco,entregador,taxa_centavos,
        valor_centavos,meio_pagamento,estado,observacao,criado_em::text
       from farmacia.deliveries where org_id=$1 and loja_id=$2
       order by numero desc limit 100`,
    );

    const conciliacoes = await q.rows<ConciliacaoRow>(
      `select id,tipo,operadora,referencia,valor_bruto_centavos,taxa_centavos,valor_liquido_centavos,
        previsto_em::text,estado,observacao
       from farmacia.conciliacoes where org_id=$1 and loja_id=$2
       order by estado asc, previsto_em asc limit 150`,
    );

    const tributacao = await q.rows<TributacaoRow>(
      `select id,sku,descricao,ncm,cest,cfop,cst_csosn,aliquota_icms::float8,subst_tributaria
       from farmacia.produtos where org_id=$1 order by descricao`,
      [q.org],
    );

    const cotacoes = await q.rows<CotacaoRow>(
      `select id,numero::text,ean,descricao,quantidade,propostas,vencedor_fornecedor_id,estado,criado_em::text
       from farmacia.cotacoes where org_id=$1 and loja_id=$2
       order by numero desc limit 100`,
    );

    return {
      convenios,
      titulos,
      resumoFinanceiro: { pagarAberto, receberAberto, liquidado },
      sngpc,
      validades,
      perdas,
      encomendas,
      estoqueRede,
      comissoes,
      integracoes,
      fidelidade,
      deliveries,
      conciliacoes,
      tributacao,
      cotacoes,
      dre: {
        faturamentoBruto,
        descontos,
        devolucoes,
        faturamentoLiquido,
        cmvEstimado,
        margemBruta,
        margemPct,
      },
    };
  });
}
