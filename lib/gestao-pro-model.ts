import { z } from 'zod';
import type { Role } from './model';
import { isManager, validGTIN } from './stock-model';

export const gestaoProPaths = {
  convenio: 'gestao/convenios',
  titulo: 'gestao/financeiro',
  baixarTitulo: 'gestao/financeiro',
  sngpc: 'gestao/sngpc',
  perda: 'gestao/perdas',
  encomenda: 'gestao/encomendas',
  etapaEncomenda: 'gestao/encomendas',
  promocao: 'gestao/promocoes',
  comissaoVendedor: 'gestao/comissoes',
  configIntegracoes: 'gestao/integracoes',
  importarCatalogo: 'gestao/importar-catalogo',
  fidelidade: 'gestao/fidelidade',
  delivery: 'gestao/delivery',
  etapaDelivery: 'gestao/delivery',
  conciliacao: 'gestao/conciliacao',
  decidirConciliacao: 'gestao/conciliacao',
  tributacao: 'gestao/fiscal',
  cotacao: 'gestao/cotacoes',
  fecharCotacao: 'gestao/cotacoes',
} as const;

export const gestaoProViewPath = 'gestao/pro';

export type GestaoProAction = keyof typeof gestaoProPaths;

export function mayGestaoPro(r: Role, action: GestaoProAction) {
  if (action === 'comissaoVendedor') return r === 'Administrador';
  if (action === 'sngpc') return r === 'Farmacêutico' || isManager(r);
  if (
    action === 'encomenda' ||
    action === 'etapaEncomenda' ||
    action === 'fidelidade' ||
    action === 'delivery' ||
    action === 'etapaDelivery'
  )
    return isManager(r) || r === 'Operador';
  return isManager(r);
}

const id = z.uuid();
const txt = z.string().trim().min(1).max(120);
const memo = z.string().trim().min(3).max(400);
const code = txt.toUpperCase().regex(/^[A-Z0-9_.-]{1,24}$/);
const cents = z.int().min(1).max(100000000);
const pct = z.number().min(0).max(100);

export const gestaoProCommand = z.discriminatedUnion('acao', [
  z.strictObject({
    acao: z.literal('convenio'),
    codigo: code,
    nome: txt,
    tipo: z.enum(['Convênio', 'PBM', 'Farmácia Popular', 'Crediário']),
    descontoPct: pct,
    repassePct: pct,
    prazoDias: z.int().min(0).max(365),
  }),
  z.strictObject({
    acao: z.literal('titulo'),
    tipo: z.enum(['Pagar', 'Receber']),
    parceiroNome: txt,
    descricao: txt,
    vencimento: z.iso.date(),
    valorCentavos: cents,
  }),
  z.strictObject({
    acao: z.literal('baixarTitulo'),
    titulo: id,
    valorCentavos: cents,
    meio: z.enum(['Dinheiro', 'Pix', 'Boleto', 'Transferência', 'Cartão']),
    motivo: memo,
  }),
  z.strictObject({
    acao: z.literal('sngpc'),
    lote: id,
    tipo: z.enum(['Entrada', 'Saída Venda', 'Perda', 'Transferência']),
    quantidade: z.int().min(1).max(100000),
    numeroReceita: z.string().trim().max(60).optional(),
    prescritorCrm: z.string().trim().max(40).optional(),
    compradorDocumento: z.string().trim().max(30).optional(),
    observacao: memo,
  }),
  z.strictObject({
    acao: z.literal('perda'),
    endereco: txt,
    lote: id,
    quantidade: z.int().min(1).max(1000000),
    categoria: z.enum(['Vencimento', 'Avaria', 'Quebra', 'Extravio']),
    motivo: memo,
  }),
  z.strictObject({
    acao: z.literal('encomenda'),
    clienteNome: txt,
    telefone: txt,
    produto: id,
    quantidade: z.int().min(1).max(10000),
    observacao: memo,
  }),
  z.strictObject({
    acao: z.literal('etapaEncomenda'),
    encomenda: id,
    estado: z.enum(['Pedida', 'Disponível', 'Entregue', 'Expirada']),
  }),
  z.strictObject({
    acao: z.literal('promocao'),
    ean: z.string().refine(validGTIN, 'GTIN inválido.'),
    promocaoCentavos: cents.nullable(),
    promocaoFim: z.iso.datetime().nullable().optional(),
    custoMedioCentavos: z.int().min(0).max(100000000).optional(),
    pmcCentavos: cents.nullable().optional(),
    controlado: z.boolean().optional(),
  }),
  z.strictObject({
    acao: z.literal('comissaoVendedor'),
    usuarioId: id,
    comissaoPct: pct,
  }),
  z.strictObject({
    acao: z.literal('configIntegracoes'),
    fiscalProvedor: z.enum(['Simulador', 'Focus NFe', 'ACBr', 'TecnoSpeed']),
    fiscalAmbiente: z.enum(['Homologação', 'Produção']),
    fiscalUf: z.string().trim().length(2),
    fiscalSerie: z.int().min(1).max(999),
    fiscalCscId: z.string().trim().max(40).nullable().optional(),
    pixChave: z.string().trim().max(120).nullable().optional(),
    pixRecebedor: z.string().trim().max(60).nullable().optional(),
    tefProvedor: z.enum(['Simulador', 'SiTef', 'Stone', 'Mercado Pago']),
    pbmProvedor: z.enum(['Simulador', 'Farmácia Popular', 'Funcional', 'e-Pharma']),
    sngpcCrfRt: z.string().trim().max(40).nullable().optional(),
    impressoraLarguraMm: z.union([z.literal(58), z.literal(80)]),
    servidorRedeUrl: z.string().trim().min(7).max(160),
  }),
  z.strictObject({
    acao: z.literal('importarCatalogo'),
    csv: z.string().min(10).max(524288),
  }),
  z.strictObject({
    acao: z.literal('fidelidade'),
    cpf: z.string().regex(/^\d{11}$/, 'Informe os 11 dígitos do CPF.'),
    nome: txt,
    telefone: z.string().trim().max(30).optional(),
    operacao: z.enum(['Acumular', 'Resgatar']),
    pontos: z.int().min(1).max(1000000),
    motivo: memo,
  }),
  z.strictObject({
    acao: z.literal('delivery'),
    canal: z.enum(['WhatsApp', 'Telefone', 'iFood', 'App']),
    clienteNome: txt,
    telefone: txt,
    endereco: txt,
    entregador: z.string().trim().max(80).optional(),
    taxaCentavos: z.int().min(0).max(1000000),
    valorCentavos: cents,
    meioPagamento: txt,
    observacao: z.string().trim().max(300).optional(),
  }),
  z.strictObject({
    acao: z.literal('etapaDelivery'),
    delivery: id,
    estado: z.enum(['Em separação', 'Saiu p/ entrega', 'Entregue', 'Cancelado']),
    entregador: z.string().trim().max(80).optional(),
  }),
  z.strictObject({
    acao: z.literal('conciliacao'),
    tipo: z.enum(['Cartão crédito', 'Cartão débito', 'Pix', 'PBM', 'Farmácia Popular']),
    operadora: txt,
    referencia: txt,
    valorBrutoCentavos: cents,
    taxaCentavos: z.int().min(0).max(100000000),
    previstoEm: z.iso.date(),
  }),
  z.strictObject({
    acao: z.literal('decidirConciliacao'),
    conciliacao: id,
    estado: z.enum(['Conciliado', 'Divergente']),
    observacao: memo,
  }),
  z.strictObject({
    acao: z.literal('tributacao'),
    produto: id,
    ncm: z.string().regex(/^\d{8}$/, 'NCM deve ter 8 dígitos.'),
    cest: z.string().trim().max(10).nullable().optional(),
    cfop: z.string().regex(/^\d{4}$/, 'CFOP deve ter 4 dígitos.'),
    cstCsosn: z.string().trim().min(2).max(4),
    aliquotaIcms: pct,
    substTributaria: z.boolean(),
  }),
  z.strictObject({
    acao: z.literal('cotacao'),
    ean: z.string().refine(validGTIN, 'GTIN inválido.'),
    quantidade: z.int().min(1).max(1000000),
    propostas: z
      .array(
        z.strictObject({
          fornecedorId: id,
          fornecedorNome: txt,
          precoUnitCentavos: cents,
          prazoDias: z.int().min(0).max(365),
        }),
      )
      .min(1)
      .max(20),
  }),
  z.strictObject({
    acao: z.literal('fecharCotacao'),
    cotacao: id,
    fornecedorId: id,
  }),
]);

export type GestaoProCommand = z.infer<typeof gestaoProCommand>;

export type Convenio = {
  id: string;
  codigo: string;
  nome: string;
  tipo: string;
  desconto_pct: number;
  repasse_pct: number;
  prazo_dias: number;
  ativo: boolean;
};

export type Titulo = {
  id: string;
  numero: string;
  tipo: 'Pagar' | 'Receber';
  parceiro_nome: string;
  descricao: string;
  origem: string;
  vencimento: string;
  valor_centavos: number;
  pago_centavos: number;
  estado: string;
  criado_em: string;
};

export type SngpcRow = {
  id: string;
  lote: string;
  sku: string;
  descricao: string;
  tipo: string;
  quantidade: number;
  numero_receita: string | null;
  prescritor_crm: string | null;
  comprador_documento: string | null;
  observacao: string;
  criado_em: string;
  autor: string;
};

export type ExpiryRow = {
  lote_id: string;
  lote: string;
  sku: string;
  descricao: string;
  etiqueta: string;
  validade: string | null;
  dias_restantes: number | null;
  faixa: 'Vencido' | 'Até 30 dias' | '31 a 60 dias' | '61 a 90 dias' | 'Acima de 90 dias';
  fisico: number;
};

export type LossRow = {
  id: string;
  etiqueta: string;
  lote: string;
  sku: string;
  descricao: string;
  quantidade: number;
  categoria: string;
  motivo: string;
  criado_em: string;
  autor: string;
};

export type EncomendaRow = {
  id: string;
  numero: string;
  cliente_nome: string;
  telefone: string;
  sku: string;
  descricao: string;
  quantidade: number;
  estado: string;
  observacao: string;
  criado_em: string;
};

export type NetworkStockRow = {
  loja_id: string;
  loja_nome: string;
  sku: string;
  descricao: string;
  disponivel: number;
};

export type CommissionRow = {
  usuario_id: string;
  vendedor_codigo: string;
  vendedor_nome: string;
  comissao_pct: number;
  vendas_centavos: number;
  comissao_centavos: number;
  cupons: number;
};

export type IntegracoesConfig = {
  fiscal_provedor: 'Simulador' | 'Focus NFe' | 'ACBr' | 'TecnoSpeed';
  fiscal_ambiente: 'Homologação' | 'Produção';
  fiscal_uf: string;
  fiscal_serie: number;
  fiscal_ultimo_numero: number;
  fiscal_csc_id: string | null;
  pix_chave: string | null;
  pix_recebedor: string | null;
  tef_provedor: 'Simulador' | 'SiTef' | 'Stone' | 'Mercado Pago';
  pbm_provedor: 'Simulador' | 'Farmácia Popular' | 'Funcional' | 'e-Pharma';
  sngpc_crf_rt: string | null;
  impressora_largura_mm: 58 | 80;
  servidor_rede_url: string;
};

export type FidelidadeRow = {
  id: string;
  cpf: string;
  nome: string;
  telefone: string | null;
  pontos: number;
  atualizado_em: string;
};

export type DeliveryRow = {
  id: string;
  numero: string;
  canal: string;
  cliente_nome: string;
  telefone: string;
  endereco: string;
  entregador: string | null;
  taxa_centavos: number;
  valor_centavos: number;
  meio_pagamento: string;
  estado: string;
  observacao: string | null;
  criado_em: string;
};

export type ConciliacaoRow = {
  id: string;
  tipo: string;
  operadora: string;
  referencia: string;
  valor_bruto_centavos: number;
  taxa_centavos: number;
  valor_liquido_centavos: number;
  previsto_em: string;
  estado: string;
  observacao: string | null;
};

export type TributacaoRow = {
  id: string;
  sku: string;
  descricao: string;
  ncm: string | null;
  cest: string | null;
  cfop: string;
  cst_csosn: string;
  aliquota_icms: number;
  subst_tributaria: boolean;
};

export type CotacaoRow = {
  id: string;
  numero: string;
  ean: string;
  descricao: string;
  quantidade: number;
  propostas: { fornecedorId: string; fornecedorNome: string; precoUnitCentavos: number; prazoDias: number }[];
  vencedor_fornecedor_id: string | null;
  estado: string;
  criado_em: string;
};

export type GestaoProView = {
  convenios: Convenio[];
  titulos: Titulo[];
  resumoFinanceiro: {
    pagarAberto: number;
    receberAberto: number;
    liquidado: number;
  };
  sngpc: SngpcRow[];
  validades: ExpiryRow[];
  perdas: LossRow[];
  encomendas: EncomendaRow[];
  estoqueRede: NetworkStockRow[];
  comissoes: CommissionRow[];
  integracoes: IntegracoesConfig;
  fidelidade: FidelidadeRow[];
  deliveries: DeliveryRow[];
  conciliacoes: ConciliacaoRow[];
  tributacao: TributacaoRow[];
  cotacoes: CotacaoRow[];
  dre: {
    faturamentoBruto: number;
    descontos: number;
    devolucoes: number;
    faturamentoLiquido: number;
    cmvEstimado: number;
    margemBruta: number;
    margemPct: number;
  };
};
