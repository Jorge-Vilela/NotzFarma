import { scope, transaction, type Identity } from './server';
import type { AdminDonoData, ExcecaoRow, OrcamentoRow, PoliticaPerfilRow, RegraComissaoRow, VendedorExtrato } from './admin-dono-model';

const DEFAULT_POLICIES: PoliticaPerfilRow[] = [
  { perfil: 'Administrador', max_desconto_pct: 100, max_sangria_centavos: 10000000, pode_cancelar_venda: true, pode_alterar_preco: true, pode_ajustar_estoque: true, pode_ver_custo_margem: true, bloqueio_inatividade_min: 0 },
  { perfil: 'Gestor', max_desconto_pct: 25, max_sangria_centavos: 200000, pode_cancelar_venda: true, pode_alterar_preco: true, pode_ajustar_estoque: true, pode_ver_custo_margem: true, bloqueio_inatividade_min: 15 },
  { perfil: 'Farmacêutico', max_desconto_pct: 10, max_sangria_centavos: 50000, pode_cancelar_venda: false, pode_alterar_preco: false, pode_ajustar_estoque: false, pode_ver_custo_margem: false, bloqueio_inatividade_min: 15 },
  { perfil: 'Operador', max_desconto_pct: 5, max_sangria_centavos: 30000, pode_cancelar_venda: false, pode_alterar_preco: false, pode_ajustar_estoque: false, pode_ver_custo_margem: false, bloqueio_inatividade_min: 10 },
  { perfil: 'Consulta', max_desconto_pct: 0, max_sangria_centavos: 0, pode_cancelar_venda: false, pode_alterar_preco: false, pode_ajustar_estoque: false, pode_ver_custo_margem: false, bloqueio_inatividade_min: 15 },
];

export async function adminDonoView(actor: Identity, lojaId?: string): Promise<AdminDonoData> {
  return transaction(async (db) => {
    const s = await scope(db, actor, lojaId);
    const org = s.org;
    const loja = s.current.id;
    const competencia = new Date().toISOString().slice(0, 7);

    // Products + latest price + EAN
    const produtos = (
      await db.query<{
        id: string;
        sku: string;
        descricao: string;
        categoria: string;
        ean: string;
        preco_centavos: number;
        custo_centavos: number;
        pmc_centavos: number | null;
      }>(
        `select p.id, p.sku, p.descricao, p.categoria,
                coalesce((select e.ean from farmacia.embalagens e where e.produto_id=p.id limit 1), '') as ean,
                coalesce((select pr.valor_centavos from farmacia.precos pr where pr.org_id=p.org_id and pr.loja_id=$2 and pr.produto_id=p.id order by pr.criado_em desc limit 1), 0)::int as preco_centavos,
                coalesce(p.custo_medio_centavos, 0)::int as custo_centavos,
                p.pmc_centavos::int as pmc_centavos
         from farmacia.produtos p
         where p.org_id=$1
         order by p.descricao`,
        [org, loja],
      )
    ).rows;
    const prodMap = new Map(produtos.map((p) => [p.id, p]));

    const fornecedores = (
      await db.query<{ id: string; nome: string; documento: string }>(
        `select id, nome, documento from farmacia.parceiros where org_id=$1 and papel='Fornecedor' order by nome`,
        [org],
      )
    ).rows;

    // Commission rules
    const regrasRaw = (
      await db.query<{
        id: string;
        nome: string;
        escopo: 'Produto' | 'Categoria' | 'Vendedor' | 'Spiff';
        produto_id: string | null;
        produto_nome: string | null;
        categoria: string | null;
        vendedor_id: string | null;
        vendedor_nome: string | null;
        base_calculo: 'Liquida' | 'Margem';
        percentual: string;
        valor_fixo_centavos: number;
        faixa_80_pct: string;
        faixa_100_pct: string;
        inicio: string | null;
        fim: string | null;
        ativo: boolean;
      }>(
        `select r.id, r.nome, r.escopo, r.produto_id, p.descricao as produto_nome,
                r.categoria, r.vendedor_id, u.nome as vendedor_nome, r.base_calculo,
                r.percentual::text, r.valor_fixo_centavos, r.faixa_80_pct::text, r.faixa_100_pct::text,
                r.inicio::text, r.fim::text, r.ativo
         from farmacia.regras_comissao r
         left join farmacia.produtos p on p.id=r.produto_id
         left join farmacia.usuarios u on u.id=r.vendedor_id
         where r.org_id=$1 and r.ativo=true
         order by r.criado_em desc`,
        [org],
      )
    ).rows;

    const regrasComissao: RegraComissaoRow[] = regrasRaw.map((r) => ({
      ...r,
      percentual: Number(r.percentual),
      faixa_80_pct: Number(r.faixa_80_pct),
      faixa_100_pct: Number(r.faixa_100_pct),
    }));

    // Sellers
    const users = (
      await db.query<{
        id: string;
        nome: string;
        codigo_vendedor: string | null;
        comissao_pct: string;
        meta_mensal_centavos: number;
        meta_itens: number;
      }>(
        `select id, nome, codigo_vendedor, coalesce(comissao_pct, 0)::text as comissao_pct,
                coalesce(meta_mensal_centavos, 0)::int as meta_mensal_centavos,
                coalesce(meta_itens, 0)::int as meta_itens
         from farmacia.usuarios
         where org_id=$1 and ativo=true
         order by nome`,
        [org],
      )
    ).rows;

    // Sales for current month (Concluída and Cancelada)
    const monthSales = (
      await db.query<{
        id: string;
        vendedor_id: string | null;
        criado_por: string;
        estado: string;
        subtotal_centavos: number;
        desconto_centavos: number;
        total_centavos: number;
        itens: { produto_id?: string; descricao?: string; quantidade?: number; preco_centavos?: number; subtotal_centavos?: number }[];
        criado_em: string;
        is_today: boolean;
      }>(
        `select id, vendedor_id, criado_por, estado, subtotal_centavos, desconto_centavos, total_centavos, itens,
                criado_em::text, (criado_em::date = current_date) as is_today
         from farmacia.vendas
         where org_id=$1 and loja_id=$2 and to_char(criado_em, 'YYYY-MM') = $3
           and estado in ('Concluída', 'Cancelada')`,
        [org, loja, competencia],
      )
    ).rows;

    // Vales for current month
    const vales = (
      await db.query<{
        id: string;
        vendedor_id: string;
        vendedor_nome: string;
        competencia: string;
        tipo: string;
        valor_centavos: number;
        observacao: string | null;
        criado_em: string;
      }>(
        `select v.id, v.vendedor_id, u.nome as vendedor_nome, v.competencia, v.tipo, v.valor_centavos,
                v.observacao, v.criado_em::text
         from farmacia.vales_comissao v
         join farmacia.usuarios u on u.id=v.vendedor_id
         where v.org_id=$1 and v.loja_id=$2
         order by v.criado_em desc limit 100`,
        [org, loja],
      )
    ).rows;

    // Compute per-seller commission & metrics + dashboardDia + simulacaoCategorias
    const todayStats = { vendas: 0, fat: 0, margem: 0, sub: 0, desc: 0, itens: 0 };
    const prodAgg = new Map<string, { produto_id: string; descricao: string; qtd: number; receita: number; lucro: number }>();
    const catAgg = new Map<string, { categoria: string; produtos: Set<string>; receitaCentavos: number; custoCentavos: number }>();

    for (const p of produtos) {
      if (!catAgg.has(p.categoria)) {
        catAgg.set(p.categoria, { categoria: p.categoria, produtos: new Set(), receitaCentavos: 0, custoCentavos: 0 });
      }
      catAgg.get(p.categoria)!.produtos.add(p.id);
    }

    const sellerStats = new Map<string, { vendas: number; itens: number; liq: number; margem: number; com: number; estorno: number }>();
    for (const u of users) sellerStats.set(u.id, { vendas: 0, itens: 0, liq: 0, margem: 0, com: 0, estorno: 0 });

    const todayStr = new Date().toISOString().slice(0, 10);

    for (const v of monthSales) {
      const sid = v.vendedor_id ?? v.criado_por;
      const st = sellerStats.get(sid);
      const userObj = users.find((u) => u.id === sid);
      const defaultPct = userObj ? Number(userObj.comissao_pct) : 0;
      const items = Array.isArray(v.itens) ? v.itens : [];
      const ratio = v.subtotal_centavos > 0 ? v.total_centavos / v.subtotal_centavos : 1;

      let saleMargem = 0;
      let saleCom = 0;
      let saleItens = 0;

      for (const it of items) {
        const qty = Number(it.quantidade || 0);
        const rawSub = Number(it.subtotal_centavos ?? (it.preco_centavos || 0) * qty);
        const liqItem = Math.round(rawSub * ratio);
        const prod = it.produto_id ? prodMap.get(it.produto_id) : undefined;
        const custoItem = (prod?.custo_centavos ?? 0) * qty;
        const margemItem = Math.max(0, liqItem - custoItem);
        saleMargem += margemItem;
        saleItens += qty;

        // Match commission rules: priority Spiff/Produto > Categoria > Vendedor > defaultPct
        const activeRules = regrasComissao.filter(
          (r) => (!r.inicio || r.inicio <= todayStr) && (!r.fim || r.fim >= todayStr),
        );
        const spiffs = activeRules.filter(
          (r) => r.escopo === 'Spiff' && (!r.produto_id || r.produto_id === it.produto_id) && (!r.vendedor_id || r.vendedor_id === sid),
        );
        const prodRule = activeRules.find(
          (r) => r.escopo === 'Produto' && r.produto_id === it.produto_id && (!r.vendedor_id || r.vendedor_id === sid),
        );
        const catRule = activeRules.find(
          (r) => r.escopo === 'Categoria' && prod && r.categoria === prod.categoria && (!r.vendedor_id || r.vendedor_id === sid),
        );
        const vendRule = activeRules.find((r) => r.escopo === 'Vendedor' && r.vendedor_id === sid);
        const chosen = prodRule ?? catRule ?? vendRule;

        if (chosen) {
          const base = chosen.base_calculo === 'Margem' ? margemItem : liqItem;
          saleCom += Math.round((base * chosen.percentual) / 100) + chosen.valor_fixo_centavos * qty;
        } else {
          saleCom += Math.round((liqItem * defaultPct) / 100);
        }
        for (const sp of spiffs) {
          const base = sp.base_calculo === 'Margem' ? margemItem : liqItem;
          saleCom += Math.round((base * sp.percentual) / 100) + sp.valor_fixo_centavos * qty;
        }

        if (v.estado === 'Concluída' && it.produto_id) {
          const prev = prodAgg.get(it.produto_id) ?? {
            produto_id: it.produto_id,
            descricao: it.descricao || prod?.descricao || 'Produto',
            qtd: 0,
            receita: 0,
            lucro: 0,
          };
          prev.qtd += qty;
          prev.receita += liqItem;
          prev.lucro += margemItem;
          prodAgg.set(it.produto_id, prev);

          const catKey = prod?.categoria ?? 'Outros';
          if (!catAgg.has(catKey)) {
            catAgg.set(catKey, { categoria: catKey, produtos: new Set(), receitaCentavos: 0, custoCentavos: 0 });
          }
          const ca = catAgg.get(catKey)!;
          ca.receitaCentavos += liqItem;
          ca.custoCentavos += custoItem;
        }
      }

      if (v.estado === 'Concluída') {
        if (st) {
          st.vendas += 1;
          st.itens += saleItens;
          st.liq += v.total_centavos;
          st.margem += saleMargem;
          st.com += saleCom;
        }
        if (v.is_today) {
          todayStats.vendas += 1;
          todayStats.fat += v.total_centavos;
          todayStats.margem += saleMargem;
          todayStats.sub += v.subtotal_centavos;
          todayStats.desc += v.desconto_centavos;
          todayStats.itens += saleItens;
        }
      } else if (v.estado === 'Cancelada' && st) {
        st.estorno += saleCom;
      }
    }

    const vendedores: VendedorExtrato[] = users.map((u) => {
      const st = sellerStats.get(u.id)!;
      const atingimento = u.meta_mensal_centavos > 0 ? Math.round((st.liq / u.meta_mensal_centavos) * 100) : 0;
      // Apply tier bonus if vendor has a Vendedor rule with faixa_80_pct / faixa_100_pct
      const vendRule = regrasComissao.find((r) => r.escopo === 'Vendedor' && r.vendedor_id === u.id);
      let comFinal = st.com;
      if (vendRule) {
        if (atingimento >= 100 && vendRule.faixa_100_pct > 0) {
          comFinal += Math.round((st.liq * vendRule.faixa_100_pct) / 100);
        } else if (atingimento >= 80 && vendRule.faixa_80_pct > 0) {
          comFinal += Math.round((st.liq * vendRule.faixa_80_pct) / 100);
        }
      }
      const valesUser = vales
        .filter((vl) => vl.vendedor_id === u.id && vl.competencia === competencia && vl.tipo === 'Vale')
        .reduce((acc, vl) => acc + vl.valor_centavos, 0);
      return {
        id: u.id,
        nome: u.nome,
        codigo_vendedor: u.codigo_vendedor,
        comissao_padrao_pct: Number(u.comissao_pct),
        meta_mensal_centavos: u.meta_mensal_centavos,
        meta_itens: u.meta_itens,
        vendas_qtd: st.vendas,
        itens_qtd: st.itens,
        venda_liquida_centavos: st.liq,
        margem_centavos: st.margem,
        ticket_medio_centavos: st.vendas > 0 ? Math.round(st.liq / st.vendas) : 0,
        itens_por_venda: st.vendas > 0 ? Number((st.itens / st.vendas).toFixed(1)) : 0,
        atingimento_pct: atingimento,
        comissao_calculada_centavos: comFinal,
        estornos_centavos: st.estorno,
        vales_centavos: valesUser,
        saldo_pagar_centavos: Math.max(0, comFinal - valesUser),
      };
    });

    // Policies
    const savedPolicies = (
      await db.query<PoliticaPerfilRow & { max_desconto_pct: string }>(
        `select perfil, max_desconto_pct::text, max_sangria_centavos, pode_cancelar_venda,
                pode_alterar_preco, pode_ajustar_estoque, pode_ver_custo_margem, bloqueio_inatividade_min
         from farmacia.politicas_perfil where org_id=$1`,
        [org],
      )
    ).rows;
    const polMap = new Map(savedPolicies.map((p) => [p.perfil, { ...p, max_desconto_pct: Number(p.max_desconto_pct) }]));
    const politicas = DEFAULT_POLICIES.map((def) => polMap.get(def.perfil) ?? def);

    // Budgets & Purchase Cap
    const orcsRaw = (
      await db.query<{
        id: string;
        competencia: string;
        tipo: 'Despesa' | 'VerbaCompra';
        categoria: string;
        valor_orcado_centavos: number;
      }>(
        `select id, competencia, tipo, categoria, valor_orcado_centavos
         from farmacia.orcamentos_mensais
         where org_id=$1 and loja_id=$2 and competencia=$3
         order by tipo, categoria`,
        [org, loja, competencia],
      )
    ).rows;

    const despesasMes = (
      await db.query<{ categoria: string; total: string }>(
        `select coalesce(categoria, 'Geral') as categoria, coalesce(sum(valor_centavos), 0)::text as total
         from farmacia.titulos
         where org_id=$1 and loja_id=$2 and tipo='Pagar' and to_char(vencimento, 'YYYY-MM')=$3
         group by categoria`,
        [org, loja, competencia],
      )
    ).rows;
    const despMap = new Map(despesasMes.map((d) => [d.categoria.toLowerCase(), Number(d.total)]));

    const comprasMesRows = (
      await db.query<{ itens: { quantidade?: number; preco?: string }[] }>(
        `select itens from farmacia.compras
         where org_id=$1 and loja_id=$2 and to_char(criado_em, 'YYYY-MM')=$3 and estado <> 'Cancelado'`,
        [org, loja, competencia],
      )
    ).rows;
    const comprometidoCompras = comprasMesRows.reduce(
      (sum, row) =>
        sum +
        (Array.isArray(row.itens)
          ? row.itens.reduce((s2, it) => s2 + Math.round(Number(it.preco || 0) * 100) * Number(it.quantidade || 0), 0)
          : 0),
      0,
    );

    const orcamentos: OrcamentoRow[] = orcsRaw.map((o) => ({
      ...o,
      valor_realizado_centavos:
        o.tipo === 'VerbaCompra' ? comprometidoCompras : (despMap.get(o.categoria.toLowerCase()) ?? 0),
    }));

    // Exceptions report: cancellations, high discounts (>5%), sangrias, inventory adjustments
    const excecoes: ExcecaoRow[] = [];
    const cancelsAndDisc = (
      await db.query<{
        id: string;
        numero: number;
        estado: string;
        subtotal_centavos: number;
        desconto_centavos: number;
        total_centavos: number;
        operador: string;
        criado_em: string;
      }>(
        `select v.id, v.numero, v.estado, v.subtotal_centavos, v.desconto_centavos, v.total_centavos,
                u.nome as operador, v.criado_em::text
         from farmacia.vendas v
         join farmacia.usuarios u on u.id=v.criado_por
         where v.org_id=$1 and v.loja_id=$2
           and (v.estado='Cancelada' or (v.subtotal_centavos > 0 and v.desconto_centavos * 20 > v.subtotal_centavos))
         order by v.criado_em desc limit 40`,
        [org, loja],
      )
    ).rows;
    for (const r of cancelsAndDisc) {
      const pct = r.subtotal_centavos > 0 ? Math.round((r.desconto_centavos / r.subtotal_centavos) * 100) : 0;
      excecoes.push({
        id: r.id,
        tipo: r.estado === 'Cancelada' ? 'Cancelamento' : 'Desconto alto',
        quando: r.criado_em,
        operador: r.operador,
        valor_centavos: r.estado === 'Cancelada' ? r.total_centavos : r.desconto_centavos,
        detalhe: r.estado === 'Cancelada' ? `Venda #${r.numero} cancelada` : `Venda #${r.numero} com ${pct}% de desconto`,
      });
    }

    const sangrias = (
      await db.query<{ id: string; valor_centavos: number; motivo: string; operador: string; criado_em: string }>(
        `select m.id, m.valor_centavos, m.motivo, u.nome as operador, m.criado_em::text
         from farmacia.caixa_movimentos m
         join farmacia.usuarios u on u.id=m.criado_por
         where m.org_id=$1 and m.loja_id=$2 and m.tipo='Sangria'
         order by m.criado_em desc limit 20`,
        [org, loja],
      )
    ).rows;
    for (const sg of sangrias) {
      excecoes.push({
        id: sg.id,
        tipo: 'Sangria',
        quando: sg.criado_em,
        operador: sg.operador,
        valor_centavos: sg.valor_centavos,
        detalhe: sg.motivo,
      });
    }
    excecoes.sort((a, b) => (a.quando < b.quando ? 1 : -1));

    // Bureaucracy tables
    const documentos = (
      await db.query<{
        id: string;
        tipo: string;
        numero: string;
        orgao_emissor: string | null;
        vencimento: string;
        responsavel: string | null;
        observacao: string | null;
        dias_restantes: number;
      }>(
        `select id, tipo, numero, orgao_emissor, vencimento::text, responsavel, observacao,
                (vencimento - current_date)::int as dias_restantes
         from farmacia.documentos_regulatorios
         where org_id=$1 and loja_id=$2
         order by vencimento asc`,
        [org, loja],
      )
    ).rows;

    const equipamentos = (
      await db.query<{
        id: string;
        equipamento: string;
        tipo_servico: string;
        ultima_data: string | null;
        proxima_data: string;
        fornecedor: string | null;
        status: string;
        observacao: string | null;
      }>(
        `select id, equipamento, tipo_servico, ultima_data::text, proxima_data::text, fornecedor, status, observacao
         from farmacia.equipamentos_calibracao
         where org_id=$1 and loja_id=$2
         order by proxima_data asc`,
        [org, loja],
      )
    ).rows;

    const medicos = (
      await db.query<{
        id: string;
        nome: string;
        crm: string;
        uf: string;
        especialidade: string | null;
        telefone: string | null;
      }>(
        `select id, nome, crm, uf, especialidade, telefone
         from farmacia.medicos_prescritores
         where org_id=$1
         order by nome`,
        [org],
      )
    ).rows;

    const receitas = (
      await db.query<{
        id: string;
        paciente_nome: string;
        paciente_cpf: string | null;
        medico_nome: string;
        medico_crm: string;
        produto_descricao: string;
        numero_notificacao: string | null;
        tipo_receita: string;
        data_receita: string;
      }>(
        `select id, paciente_nome, paciente_cpf, medico_nome, medico_crm, produto_descricao,
                numero_notificacao, tipo_receita, data_receita::text
         from farmacia.receitas_retidas
         where org_id=$1 and loja_id=$2
         order by data_receita desc limit 100`,
        [org, loja],
      )
    ).rows;

    const escalas = (
      await db.query<{
        id: string;
        colaborador_nome: string;
        data_ref: string;
        turno: string;
        entrada: string | null;
        saida: string | null;
        observacao: string | null;
      }>(
        `select id, colaborador_nome, data_ref::text, turno, entrada, saida, observacao
         from farmacia.escalas_ponto
         where org_id=$1 and loja_id=$2
         order by data_ref desc, criado_em desc limit 100`,
        [org, loja],
      )
    ).rows;

    const operacoesAvulsas = (
      await db.query<{
        id: string;
        tipo: string;
        fornecedor_nome: string | null;
        produto_nome: string;
        lote_numero: string;
        validade: string | null;
        quantidade: number;
        custo_unit_centavos: number;
        documento_ref: string | null;
        motivo: string;
        criado_em: string;
      }>(
        `select o.id, o.tipo, f.nome as fornecedor_nome, p.descricao as produto_nome,
                o.lote_numero, o.validade, o.quantidade, o.custo_unit_centavos,
                o.documento_ref, o.motivo, o.criado_em::text
         from farmacia.operacoes_estoque_avulsas o
         join farmacia.produtos p on p.id=o.produto_id
         left join farmacia.parceiros f on f.id=o.fornecedor_id
         where o.org_id=$1 and o.loja_id=$2
         order by o.criado_em desc limit 100`,
        [org, loja],
      )
    ).rows;

    const prodArr = [...prodAgg.values()];
    const simulacaoCategorias = [...catAgg.values()].map((c) => ({
      categoria: c.categoria,
      produtos: c.produtos.size,
      receitaCentavos: c.receitaCentavos,
      custoCentavos: c.custoCentavos,
      margemPct:
        c.receitaCentavos > 0
          ? Number((((c.receitaCentavos - c.custoCentavos) / c.receitaCentavos) * 100).toFixed(1))
          : 35,
    }));

    return {
      competencia,
      dashboardDia: {
        vendasHoje: todayStats.vendas,
        faturamentoHojeCentavos: todayStats.fat,
        margemHojeCentavos: todayStats.margem,
        ticketMedioCentavos: todayStats.vendas > 0 ? Math.round(todayStats.fat / todayStats.vendas) : 0,
        descontoMedioPct: todayStats.sub > 0 ? Number(((todayStats.desc / todayStats.sub) * 100).toFixed(1)) : 0,
        itensPorVenda: todayStats.vendas > 0 ? Number((todayStats.itens / todayStats.vendas).toFixed(1)) : 0,
        maisVendidos: [...prodArr].sort((a, b) => b.qtd - a.qtd).slice(0, 8),
        maisLucrativos: [...prodArr].sort((a, b) => b.lucro - a.lucro).slice(0, 8),
      },
      vendedores,
      regrasComissao,
      vales: vales.map((v) => ({
        id: v.id,
        vendedor_nome: v.vendedor_nome,
        competencia: v.competencia,
        tipo: v.tipo,
        valor_centavos: v.valor_centavos,
        observacao: v.observacao,
        criado_em: v.criado_em,
      })),
      politicas,
      orcamentos,
      excecoes,
      simulacaoCategorias,
      burocracia: {
        documentos,
        equipamentos,
        medicos,
        receitas,
        escalas,
        operacoesAvulsas,
      },
      produtos,
      fornecedores,
    };
  });
}
