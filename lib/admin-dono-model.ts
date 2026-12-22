import { z } from 'zod';
import type { Role } from './model';
import { isManager } from './stock-model';

export const adminDonoViewPath = 'admin/painel-dono';

export const adminDonoPaths = {
  regraComissao: 'admin/regra-comissao',
  excluirRegraComissao: 'admin/excluir-regra-comissao',
  metaVendedor: 'admin/meta-vendedor',
  valeComissao: 'admin/vale-comissao',
  salvarPolitica: 'admin/politica-perfil',
  salvarOrcamento: 'admin/orcamento-mensal',
  reajusteMassa: 'admin/reajuste-massa',
  documentoRegulatorio: 'varejo/documento-regulatorio',
  equipamentoCalibracao: 'varejo/equipamento-calibracao',
  medicoPrescritor: 'varejo/medico-prescritor',
  receitaRetida: 'varejo/receita-retida',
  escalaPonto: 'varejo/escala-ponto',
  operacaoAvulsa: 'varejo/operacao-avulsa',
  entradaNotaCompleta: 'varejo/entrada-nota-completa',
  backupBanco: 'admin/backup-banco',
} as const;

export type AdminDonoAction = keyof typeof adminDonoPaths;

export function mayAdminDono(r: Role, action: AdminDonoAction) {
  if (r === 'Administrador') return true;
  if (
    action === 'documentoRegulatorio' ||
    action === 'equipamentoCalibracao' ||
    action === 'medicoPrescritor' ||
    action === 'receitaRetida' ||
    action === 'escalaPonto' ||
    action === 'operacaoAvulsa' ||
    action === 'entradaNotaCompleta'
  ) {
    return isManager(r) || r === 'Farmacêutico' || r === 'Operador';
  }
  return r === 'Gestor' && action !== 'salvarPolitica' && action !== 'backupBanco';
}

const id = z.uuid();
const txt = z.string().trim().min(1).max(160);
const optTxt = z.string().trim().max(240).optional();
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const compStr = z.string().regex(/^\d{4}-\d{2}$/);

export const adminDonoCommand = z.discriminatedUnion('acao', [
  z.strictObject({
    acao: z.literal('regraComissao'),
    nome: txt,
    escopo: z.enum(['Produto', 'Categoria', 'Vendedor', 'Spiff']),
    produtoId: id.optional(),
    categoria: optTxt,
    vendedorId: id.optional(),
    baseCalculo: z.enum(['Liquida', 'Margem']).default('Liquida'),
    percentual: z.number().min(0).max(100),
    valorFixoCentavos: z.int().min(0).max(10000000).default(0),
    faixa80Pct: z.number().min(0).max(100).default(0),
    faixa100Pct: z.number().min(0).max(100).default(0),
    inicio: dateStr.optional(),
    fim: dateStr.optional(),
  }),
  z.strictObject({
    acao: z.literal('excluirRegraComissao'),
    id,
  }),
  z.strictObject({
    acao: z.literal('metaVendedor'),
    vendedorId: id,
    metaMensalCentavos: z.int().min(0).max(500000000),
    metaItens: z.int().min(0).max(1000000),
  }),
  z.strictObject({
    acao: z.literal('valeComissao'),
    vendedorId: id,
    competencia: compStr,
    tipo: z.enum(['Vale', 'Fechamento']),
    valorCentavos: z.int().min(1).max(50000000),
    observacao: optTxt,
  }),
  z.strictObject({
    acao: z.literal('salvarPolitica'),
    perfil: z.enum(['Administrador', 'Gestor', 'Farmacêutico', 'Operador', 'Consulta']),
    maxDescontoPct: z.number().min(0).max(100),
    maxSangriaCentavos: z.int().min(0).max(100000000),
    podeCancelarVenda: z.boolean(),
    podeAlterarPreco: z.boolean(),
    podeAjustarEstoque: z.boolean(),
    podeVerCustoMargem: z.boolean(),
    bloqueioInatividadeMin: z.int().min(0).max(240),
  }),
  z.strictObject({
    acao: z.literal('salvarOrcamento'),
    competencia: compStr,
    tipo: z.enum(['Despesa', 'VerbaCompra']),
    categoria: txt,
    valorOrcadoCentavos: z.int().min(0).max(500000000),
  }),
  z.strictObject({
    acao: z.literal('reajusteMassa'),
    categoria: optTxt,
    percentual: z.number().min(-50).max(200),
    respeitarPmc: z.boolean().default(true),
    motivo: txt,
  }),
  z.strictObject({
    acao: z.literal('documentoRegulatorio'),
    tipo: txt,
    numero: txt,
    orgaoEmissor: optTxt,
    vencimento: dateStr,
    responsavel: optTxt,
    observacao: optTxt,
  }),
  z.strictObject({
    acao: z.literal('equipamentoCalibracao'),
    equipamento: txt,
    tipoServico: z.enum(['Calibração', 'Preventiva', 'Corretiva']),
    ultimaData: dateStr.optional(),
    proximaData: dateStr,
    fornecedor: optTxt,
    status: z.enum(['Em dia', 'Agendado', 'Concluído', 'Atrasado']).default('Em dia'),
    observacao: optTxt,
  }),
  z.strictObject({
    acao: z.literal('medicoPrescritor'),
    nome: txt,
    crm: txt,
    uf: z.string().trim().length(2).toUpperCase().default('SP'),
    especialidade: optTxt,
    telefone: optTxt,
  }),
  z.strictObject({
    acao: z.literal('receitaRetida'),
    pacienteNome: txt,
    pacienteCpf: optTxt,
    medicoNome: txt,
    medicoCrm: txt,
    produtoDescricao: txt,
    numeroNotificacao: optTxt,
    tipoReceita: txt,
    dataReceita: dateStr,
  }),
  z.strictObject({
    acao: z.literal('escalaPonto'),
    colaboradorNome: txt,
    dataRef: dateStr,
    turno: txt,
    entrada: optTxt,
    saida: optTxt,
    observacao: optTxt,
  }),
  z.strictObject({
    acao: z.literal('operacaoAvulsa'),
    tipo: z.enum(['EntradaManual', 'Bonificacao', 'DevolucaoFornecedor']),
    fornecedorId: id.optional(),
    produtoId: id,
    loteNumero: txt,
    validade: dateStr.optional(),
    quantidade: z.int().min(1).max(100000),
    custoUnitCentavos: z.int().min(0).max(10000000).default(0),
    documentoRef: optTxt,
    motivo: txt,
  }),
  z.strictObject({
    acao: z.literal('entradaNotaCompleta'),
    emitente: txt,
    numeroNf: txt,
    serieNf: optTxt,
    chaveNfe: optTxt,
    itens: z
      .array(
        z.strictObject({
          codigo: txt,
          ean: z.string().trim().min(1).max(20),
          descricao: txt,
          categoria: optTxt,
          unidade: z.string().trim().min(1).max(10).default('UN'),
          quantidade: z.int().min(1).max(100000),
          lote: txt,
          validade: optTxt,
          custoLiqCentavos: z.int().min(0).max(100000000),
          precoVendaCentavos: z.int().min(0).max(100000000),
          ncm: optTxt,
          cfop: optTxt,
          cst: optTxt,
        }),
      )
      .min(1)
      .max(200),
  }),
  z.strictObject({
    acao: z.literal('backupBanco'),
  }),
]);

export type AdminDonoCommand = z.infer<typeof adminDonoCommand>;

export type RegraComissaoRow = {
  id: string;
  nome: string;
  escopo: 'Produto' | 'Categoria' | 'Vendedor' | 'Spiff';
  produto_id: string | null;
  produto_nome: string | null;
  categoria: string | null;
  vendedor_id: string | null;
  vendedor_nome: string | null;
  base_calculo: 'Liquida' | 'Margem';
  percentual: number;
  valor_fixo_centavos: number;
  faixa_80_pct: number;
  faixa_100_pct: number;
  inicio: string | null;
  fim: string | null;
  ativo: boolean;
};

export type VendedorExtrato = {
  id: string;
  nome: string;
  codigo_vendedor: string | null;
  comissao_padrao_pct: number;
  meta_mensal_centavos: number;
  meta_itens: number;
  vendas_qtd: number;
  itens_qtd: number;
  venda_liquida_centavos: number;
  margem_centavos: number;
  ticket_medio_centavos: number;
  itens_por_venda: number;
  atingimento_pct: number;
  comissao_calculada_centavos: number;
  estornos_centavos: number;
  vales_centavos: number;
  saldo_pagar_centavos: number;
};

export type PoliticaPerfilRow = {
  perfil: string;
  max_desconto_pct: number;
  max_sangria_centavos: number;
  pode_cancelar_venda: boolean;
  pode_alterar_preco: boolean;
  pode_ajustar_estoque: boolean;
  pode_ver_custo_margem: boolean;
  bloqueio_inatividade_min: number;
};

export type OrcamentoRow = {
  id: string;
  competencia: string;
  tipo: 'Despesa' | 'VerbaCompra';
  categoria: string;
  valor_orcado_centavos: number;
  valor_realizado_centavos: number;
};

export type ExcecaoRow = {
  id: string;
  tipo: string;
  quando: string;
  operador: string;
  valor_centavos: number;
  detalhe: string;
};

export type AdminDonoData = {
  competencia: string;
  dashboardDia: {
    vendasHoje: number;
    faturamentoHojeCentavos: number;
    margemHojeCentavos: number;
    ticketMedioCentavos: number;
    descontoMedioPct: number;
    itensPorVenda: number;
    maisVendidos: { produto_id: string; descricao: string; qtd: number; receita: number; lucro: number }[];
    maisLucrativos: { produto_id: string; descricao: string; qtd: number; receita: number; lucro: number }[];
  };
  vendedores: VendedorExtrato[];
  regrasComissao: RegraComissaoRow[];
  vales: {
    id: string;
    vendedor_nome: string;
    competencia: string;
    tipo: string;
    valor_centavos: number;
    observacao: string | null;
    criado_em: string;
  }[];
  politicas: PoliticaPerfilRow[];
  orcamentos: OrcamentoRow[];
  excecoes: ExcecaoRow[];
  simulacaoCategorias: {
    categoria: string;
    produtos: number;
    receitaCentavos: number;
    custoCentavos: number;
    margemPct: number;
  }[];
  burocracia: {
    documentos: {
      id: string;
      tipo: string;
      numero: string;
      orgao_emissor: string | null;
      vencimento: string;
      responsavel: string | null;
      observacao: string | null;
      dias_restantes: number;
    }[];
    equipamentos: {
      id: string;
      equipamento: string;
      tipo_servico: string;
      ultima_data: string | null;
      proxima_data: string;
      fornecedor: string | null;
      status: string;
      observacao: string | null;
    }[];
    medicos: {
      id: string;
      nome: string;
      crm: string;
      uf: string;
      especialidade: string | null;
      telefone: string | null;
    }[];
    receitas: {
      id: string;
      paciente_nome: string;
      paciente_cpf: string | null;
      medico_nome: string;
      medico_crm: string;
      produto_descricao: string;
      numero_notificacao: string | null;
      tipo_receita: string;
      data_receita: string;
    }[];
    escalas: {
      id: string;
      colaborador_nome: string;
      data_ref: string;
      turno: string;
      entrada: string | null;
      saida: string | null;
      observacao: string | null;
    }[];
    operacoesAvulsas: {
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
    }[];
  };
  produtos: { id: string; sku: string; descricao: string; categoria: string; ean: string; preco_centavos: number; custo_centavos: number; pmc_centavos: number | null }[];
  fornecedores: { id: string; nome: string; documento: string }[];
};
