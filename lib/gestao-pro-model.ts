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
} as const;

export const gestaoProViewPath = 'gestao/pro';

export type GestaoProAction = keyof typeof gestaoProPaths;

export function mayGestaoPro(r: Role, action: GestaoProAction) {
  if (action === 'comissaoVendedor') return r === 'Administrador';
  if (action === 'sngpc') return r === 'Farmacêutico' || isManager(r);
  if (action === 'encomenda' || action === 'etapaEncomenda') return isManager(r) || r === 'Operador';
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
