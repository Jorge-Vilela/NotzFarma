import { z } from 'zod';
import type { Role } from './model';
import { isManager } from './stock-model';

export const gestaoPaths = {
  codigoVendedor: 'gestao/vendedores',
  parametroEstoque: 'gestao/faltas-parametros',
  transferir: 'wms/transferencias',
  receberTransferencia: 'wms/transferencias',
} as const;

export const reportsPath = 'gestao/relatorios';

export type GestaoAction = keyof typeof gestaoPaths;

export function mayGestao(r: Role, action: GestaoAction) {
  if (action === 'codigoVendedor') return r === 'Administrador';
  if (action === 'parametroEstoque') return isManager(r);
  if (action === 'transferir' || action === 'receberTransferencia')
    return isManager(r) || r === 'Operador';
  return false;
}

const id = z.uuid();
const txt = z.string().trim().min(1).max(120);
const memo = z.string().trim().min(3).max(400);
const code = txt.toUpperCase().regex(/^[A-Z0-9_.-]{1,24}$/);

export const gestaoCommand = z.discriminatedUnion('acao', [
  z.strictObject({
    acao: z.literal('codigoVendedor'),
    usuarioId: id,
    codigo: code,
  }),
  z.strictObject({
    acao: z.literal('parametroEstoque'),
    produto: id,
    minimo: z.int().min(0).max(1000000),
    maximo: z.int().min(0).max(1000000),
  }),
  z.strictObject({
    acao: z.literal('transferir'),
    origemEndereco: txt,
    destinoLojaId: id,
    destinoEndereco: txt,
    lote: id,
    quantidade: z.int().min(1).max(1000000),
    motivo: memo,
  }),
  z.strictObject({
    acao: z.literal('receberTransferencia'),
    transferencia: id,
    quantidade: z.int().min(1).max(1000000),
    motivo: memo.optional(),
  }),
]);

export type GestaoCommand = z.infer<typeof gestaoCommand>;

export type SellerSummary = {
  vendedor_codigo: string;
  vendedor_nome: string;
  cupons: number;
  unidades: number;
  total_centavos: number;
  ticket_medio_centavos: number;
  participacao_pct: number;
};

export type CurveClass = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'Z';

export type CurveItem = {
  produto_id: string;
  sku: string;
  descricao: string;
  categoria: string;
  curva: CurveClass;
  qtd_vendida: number;
  faturamento_centavos: number;
  participacao_pct: number;
  acumulado_pct: number;
  estoque_atual: number;
};

export type ShortageItem = {
  produto_id: string;
  sku: string;
  descricao: string;
  estoque_atual: number;
  minimo: number;
  maximo: number;
  a_caminho: number;
  demandas_perdidas: number;
  sugestao_compra: number;
  situacao: 'Zerado' | 'Abaixo do mínimo' | 'Com demanda perdida';
};

export type TransferRow = {
  id: string;
  numero: string;
  origem_loja_id: string;
  origem_loja: string;
  origem_etiqueta: string;
  destino_loja_id: string;
  destino_loja: string;
  destino_etiqueta: string;
  lote: string;
  sku: string;
  descricao: string;
  quantidade: number;
  recebido: number;
  estado: string;
  motivo: string;
  criado_em: string;
  autor: string;
};

export type NetworkLocation = {
  id: string;
  loja_id: string;
  loja_nome: string;
  etiqueta: string;
  deposito: string;
};

export type SellerUser = {
  id: string;
  nome: string;
  email: string;
  codigo_vendedor: string | null;
};

export type ReportsView = {
  resumoVendas: {
    cupons: number;
    unidades: number;
    total_centavos: number;
    ticket_medio_centavos: number;
    porMeio: { meio: string; total_centavos: number }[];
  };
  vendasPorVendedor: SellerSummary[];
  vendasGerais: {
    id: string;
    numero: string;
    vendedor_codigo: string;
    vendedor_nome: string;
    total_centavos: number;
    desconto_centavos: number;
    itens_qtd: number;
    criado_em: string;
  }[];
  curvaABCDEFZ: CurveItem[];
  resumoCurva: Record<CurveClass, { produtos: number; faturamento_centavos: number }>;
  faltas: ShortageItem[];
  falteiro: {
    sku: string;
    descricao: string;
    quantidade: number;
    registros: number;
    ultimo_registro: string;
  }[];
  transferencias: TransferRow[];
  vendedores: SellerUser[];
  enderecosRede: NetworkLocation[];
};
