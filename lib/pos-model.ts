import { z } from 'zod';
import type { Role } from './model';
import { isManager, validGTIN } from './stock-model';

export const posPaths = {
  preco: 'pdv/precos',
  abrirTurno: 'pdv/turnos',
  movimentoCaixa: 'pdv/caixa',
  fecharTurno: 'pdv/turnos',
  cesta: 'pdv/vendas',
  reservar: 'pdv/reservas',
  separar: 'pdv/separacao',
  trocarLote: 'pdv/separacao',
  revisarVenda: 'pdv/revisao-farmaceutica',
  pagar: 'pdv/pagamentos',
  consultarFiscal: 'pdv/pagamentos',
  cancelarVenda: 'pdv/vendas',
  devolver: 'pdv/devolucoes',
  contarInventario: 'wms/inventario',
  aprovarInventario: 'wms/inventario',
  demandaPerdida: 'balcao/demandas-perdidas',
  atendimento: 'balcao/atendimentos',
} as const;

export const posViewPath = 'pdv/painel';

export type PosAction = keyof typeof posPaths;

export function mayPos(r: Role, action: PosAction) {
  if (r === 'Administrador') return true;
  if (action === 'revisarVenda') return r === 'Farmacêutico';
  if (action === 'preco' || action === 'aprovarInventario') return isManager(r);
  if (r === 'Consulta' || r === 'Farmacêutico') return false;
  return isManager(r) || r === 'Operador';
}

const id = z.uuid();
const txt = z.string().trim().min(1).max(120);
const memo = z.string().trim().min(3).max(400);
const code = txt.toUpperCase().regex(/^[A-Z0-9_.-]{1,36}$/);
const ean = z.string().refine(validGTIN, 'GTIN inválido.');
const qty = z.int().min(1).max(100000);
const cents = z.int().min(1).max(100000000);
const nonNegCents = z.int().min(0).max(100000000);
const paymentMethod = z.enum(['Dinheiro', 'Pix', 'Cartão crédito', 'Cartão débito', 'Crediário']);

export const posCommand = z.discriminatedUnion('acao', [
  z.strictObject({
    acao: z.literal('preco'),
    ean,
    valorCentavos: cents,
    inicio: z.iso.datetime().optional(),
    fim: z.iso.datetime().nullable().optional(),
  }),
  z.strictObject({
    acao: z.literal('abrirTurno'),
    terminal: code,
    aberturaCentavos: nonNegCents,
    limiteSangriaCentavos: cents.optional(),
  }),
  z.strictObject({
    acao: z.literal('movimentoCaixa'),
    turno: id,
    tipo: z.enum(['Sangria', 'Suprimento']),
    valorCentavos: cents,
    motivo: memo,
  }),
  z.strictObject({
    acao: z.literal('fecharTurno'),
    turno: id,
    contadoEspecieCentavos: nonNegCents,
    motivo: memo.optional(),
  }),
  z.strictObject({
    acao: z.literal('cesta'),
    id: id.optional(),
    versao: z.int().min(1).optional(),
    turno: id,
    cliente: id.nullable().optional(),
    documentoConsumidor: z.string().regex(/^(\d{11}|\d{14})$/).nullable().optional(),
    vendedorCodigo: code.optional(),
    tipoOperacao: z.enum(['Venda', 'Pré-venda']).optional(),
    convenioId: id.nullable().optional(),
    prazoMinimoDias: z.int().min(0).max(3650).optional(),
    descontoCentavos: nonNegCents.optional(),
    itens: z
      .array(z.strictObject({ ean, quantidade: qty }))
      .min(1)
      .max(100),
  }),
  z.strictObject({
    acao: z.literal('reservar'),
    venda: id,
    versao: z.int().min(1),
    permitirParcial: z.boolean().optional(),
  }),
  z.strictObject({
    acao: z.literal('separar'),
    venda: id,
    versao: z.int().min(1),
    leituras: z
      .array(z.strictObject({ endereco: txt, ean, lote: code, quantidade: qty }))
      .min(1)
      .max(200),
  }),
  z.strictObject({
    acao: z.literal('trocarLote'),
    venda: id,
    versao: z.int().min(1),
    reserva: id,
    novoEndereco: txt,
    novoLote: code,
  }),
  z.strictObject({
    acao: z.literal('revisarVenda'),
    venda: id,
    versao: z.int().min(1),
    decisao: z.enum(['Aprovar', 'Recusar']),
    motivo: memo,
  }),
  z.strictObject({
    acao: z.literal('pagar'),
    venda: id,
    versao: z.int().min(1),
    pagamentos: z
      .array(
        z.strictObject({
          meio: paymentMethod,
          valorCentavos: cents,
          status: z.enum(['Confirmado', 'Indefinido']).optional(),
        }),
      )
      .min(1)
      .max(10),
    simuladoFiscal: z.enum(['aprovar', 'rejeitar', 'incerto']).optional(),
  }),
  z.strictObject({
    acao: z.literal('consultarFiscal'),
    venda: id,
    versao: z.int().min(1),
    simuladoResultado: z.enum(['aprovar', 'rejeitar']).optional(),
  }),
  z.strictObject({
    acao: z.literal('cancelarVenda'),
    venda: id,
    versao: z.int().min(1),
    motivo: memo,
  }),
  z.strictObject({
    acao: z.literal('devolver'),
    venda: id,
    turno: id,
    lote: id,
    destino: txt,
    quantidade: qty,
    meioEstorno: paymentMethod,
    motivo: memo,
  }),
  z.strictObject({
    acao: z.literal('contarInventario'),
    endereco: txt,
    lote: id,
    contado: z.int().min(0).max(10000000),
    motivo: memo,
  }),
  z.strictObject({
    acao: z.literal('aprovarInventario'),
    inventario: id,
    aprovar: z.boolean(),
    motivo: memo,
  }),
  z.strictObject({
    acao: z.literal('demandaPerdida'),
    turno: id.nullable().optional(),
    produto: id,
    quantidade: qty,
    motivo: memo,
  }),
  z.strictObject({
    acao: z.literal('atendimento'),
    id: id.optional(),
    turno: id.nullable().optional(),
    senha: code.optional(),
    etapa: z.enum(['Emitir', 'IniciarCaixa', 'Concluir', 'Cancelar']),
  }),
]);

export type PosCommand = z.infer<typeof posCommand>;
export type PosInstruction<A extends PosCommand['acao']> = Extract<PosCommand, { acao: A }>;

export type Price = {
  id: string;
  embalagem_id: string;
  ean: string;
  embalagem: string;
  fator: number;
  produto_id: string;
  sku: string;
  descricao: string;
  valor_centavos: number;
  inicio: string;
  fim: string | null;
  historico: { valor_centavos: number; data: string; autor: string }[];
};

export type ShiftClosing = {
  especieEsperado: number;
  especieContado: number;
  diferencaEspecie: number;
  pixTotal: number;
  creditoTotal: number;
  debitoTotal: number;
  vendasTotal: number;
  suprimentosTotal: number;
  sangriasTotal: number;
  estornosTotal: number;
};

export type Shift = {
  id: string;
  terminal: string;
  operador_id: string;
  operador: string;
  estado: 'Aberto' | 'Fechado';
  abertura_centavos: number;
  alerta_sangria: boolean;
  fechamento: ShiftClosing | null;
  aberto_em: string;
  fechado_em: string | null;
  versao: number;
};

export type CashMove = {
  id: string;
  turno_id: string;
  tipo: 'Sangria' | 'Suprimento' | 'Venda' | 'Estorno';
  meio: 'Dinheiro' | 'Pix' | 'Cartão crédito' | 'Cartão débito' | 'Crediário';
  valor_centavos: number;
  motivo: string;
  criado_em: string;
  autor: string;
};

export type SaleItem = {
  ean: string;
  produto_id: string;
  sku: string;
  descricao: string;
  embalagem: string;
  fator: number;
  quantidade: number;
  unidades: number;
  preco_centavos: number;
  total_centavos: number;
  exige_revisao: boolean;
};

export type SalePayment = {
  meio: 'Dinheiro' | 'Pix' | 'Cartão crédito' | 'Cartão débito' | 'Crediário';
  valorCentavos: number;
  status: 'Confirmado' | 'Indefinido';
};

export type SaleFiscal = {
  status: 'Autorizada' | 'Rejeitada' | 'Incerto';
  protocolo: string;
  atualizadoEm: string;
};

export type Sale = {
  id: string;
  turno_id: string;
  numero: string;
  estado: string;
  itens: SaleItem[];
  desconto_centavos: number;
  subtotal_centavos: number;
  total_centavos: number;
  prazo_minimo_dias: number;
  revisao_necessaria: boolean;
  revisao_estado: string;
  revisao_motivo: string | null;
  pagamentos: SalePayment[];
  fiscal: SaleFiscal | null;
  versao: number;
  criado_em: string;
  autor: string;
  vendedor_codigo?: string | null;
  documento_mascarado: string | null;
  tipo_operacao?: string;
  convenio_id?: string | null;
  repasse_centavos?: number;
  troco_centavos?: number;
};

export type Reservation = {
  id: string;
  venda_id: string;
  produto_id: string;
  ean: string;
  lote_id: string;
  lote: string;
  validade: string | null;
  endereco_id: string;
  etiqueta: string;
  quantidade: number;
  separado: boolean;
  ativa: boolean;
};

export type ReturnRecord = {
  id: string;
  venda_id: string;
  venda_numero: string;
  lote: string;
  destino: string;
  quantidade: number;
  valor_centavos: number;
  meio_estorno: string;
  motivo: string;
  criado_em: string;
  autor: string;
};

export type InventoryCount = {
  id: string;
  endereco_id: string;
  etiqueta: string;
  lote_id: string;
  lote: string;
  descricao: string;
  esperado: number;
  contado: number;
  diferenca: number;
  estado: 'Pendente' | 'Aplicado' | 'Cancelado';
  motivo: string;
  criado_em: string;
  autor: string;
  aprovador: string | null;
};

export type LostDemand = {
  id: string;
  produto_id: string;
  sku: string;
  descricao: string;
  quantidade: number;
  motivo: string;
  criado_em: string;
  autor: string;
};

export type QueueTicket = {
  id: string;
  senha: string;
  estado: string;
  emitida_em: string;
  inicio_caixa_em: string | null;
  encerrada_em: string | null;
};

export type PosView = {
  precos: Price[];
  turnos: Shift[];
  movimentosCaixa: CashMove[];
  vendas: Sale[];
  reservas: Reservation[];
  devolucoes: ReturnRecord[];
  inventarios: InventoryCount[];
  demandasPerdidas: LostDemand[];
  atendimentos: QueueTicket[];
};
