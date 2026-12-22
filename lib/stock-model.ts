import { z } from 'zod';
import type { Role } from './model';

export const paths = {
  produto: 'gestao/produtos-e-embalagens',
  embalagem: 'gestao/produtos-e-embalagens',
  parceiro: 'gestao/clientes-e-fornecedores',
  situacaoParceiro: 'gestao/clientes-e-fornecedores',
  endereco: 'wms/mapa-do-deposito',
  destinatario: 'gestao/destinatario',
  compra: 'gestao/pedido-de-compra',
  pedido: 'gestao/pedido-de-compra',
  xml: 'gestao/importar-xml',
  contar: 'wms/conferencia-cega',
  aceitar: 'wms/aceite-de-entrada',
  guardar: 'wms/armazenagem',
  bloquear: 'gestao/bloqueio-e-rastreio',
  liberar: 'gestao/bloqueio-e-rastreio',
  ficha: 'gestao/ficha-farmaceutica',
  medir: 'wms/conservacao-e-ocorrencias',
};
export const stockPath = 'gestao/estoque';
export const invoiceTargetPath = 'gestao/destino-nfe';
export type InvoiceTarget = {
  loja: string;
  unidade: string;
  cnpj: string;
  razao: string;
  pedidos: { id: string; numero: string }[];
  depositos: { id: string; nome: string }[];
};
export const ledgerPath = 'gestao/extrato-de-estoque';
export const isManager = (r: Role) => r === 'Administrador' || r === 'Gestor';
export function may(r: Role, action: keyof typeof paths) {
  if (r === 'Administrador') return true;
  if (action === 'contar') return r === 'Operador';
  if (action === 'medir' || action === 'liberar' || action === 'ficha') return r === 'Farmacêutico';
  if ((action === 'guardar' && r === 'Operador') || (action === 'bloquear' && r === 'Farmacêutico'))
    return true;
  if (action === 'destinatario') return false;
  return isManager(r);
}
export function validGTIN(s: string) {
  if (!/^(?:\d{8}|\d{12,14})$/.test(s) || /^0+$/.test(s)) return false;
  return [...s].reverse().reduce((sum, n, i) => sum + Number(n) * (i % 2 ? 3 : 1), 0) % 10 === 0;
}
const id = z.uuid(),
  txt = z.string().trim().min(1).max(120),
  memo = z.string().trim().min(3).max(400);
const code = txt.toUpperCase().regex(/^[A-Z0-9_.-]{1,36}$/),
  units = z.int().min(1).max(10000000);
const temp = z.number().min(-150).max(200).multipleOf(0.01);
const pack = {
  ean: z.string().refine(validGTIN, 'GTIN inválido. Confira os dígitos e os zeros iniciais.'),
  fator: z.int().min(1).max(100000),
  embalagem: code,
};
const line = z.strictObject({
  ean: pack.ean,
  quantidade: units,
  preco: z
    .string()
    .regex(/^\d{1,8}\.\d{2}$/)
    .refine((v) => Number(v) > 0),
});
const reading = z.strictObject({
  ean: pack.ean,
  lote: code,
  validade: z.union([z.iso.date(), z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), z.literal('')]),
  quantidade: units,
});
const fine = z.string().trim().max(200);
export const stockCommand = z.discriminatedUnion('acao', [
  z.strictObject({
    acao: z.literal('produto'),
    sku: code,
    descricao: txt,
    fabricante: txt,
    categoria: z.enum(['Higiene', 'Perfumaria', 'Medicamento', 'Outros']),
    unidade: code,
    exigeLote: z.boolean(),
    ...pack,
  }),
  z.strictObject({ acao: z.literal('embalagem'), produto: id, ...pack }),
  z.strictObject({
    acao: z.literal('parceiro'),
    tipo: z.enum(['Cliente', 'Fornecedor']),
    codigo: code,
    documento: z.string().regex(/^(\d{11}|\d{14})$/),
    nome: txt,
    cidade: txt,
    endereco: txt,
    prazo: z.int().min(0).max(3650),
  }),
  z.strictObject({ acao: z.literal('situacaoParceiro'), id, bloqueado: z.boolean(), motivo: memo }),
  z.strictObject({ acao: z.literal('destinatario'), cnpj: z.string().regex(/^\d{14}$/) }),
  z.strictObject({
    acao: z.literal('endereco'),
    deposito: id,
    zona: code,
    rua: code,
    predio: code,
    nivel: code,
    posicao: code,
    capacidade: units,
    minimo: temp.nullable(),
    maximo: temp.nullable(),
  }),
  z.strictObject({
    acao: z.literal('compra'),
    id: id.optional(),
    versao: units.optional(),
    fornecedor: id,
    itens: z.array(line).min(1).max(100),
    prazo: z.int().min(0).max(3650),
    prevista: z.iso.date(),
  }),
  z.strictObject({ acao: z.literal('pedido'), id, versao: units, etapa: z.enum(['Aprovar', 'Enviar']) }),
  z.strictObject({ acao: z.literal('xml'), compra: id, deposito: id, xml: z.string().min(1).max(1048576) }),
  z.strictObject({
    acao: z.literal('contar'),
    entrada: id,
    endereco: txt,
    itens: z.array(reading).min(1).max(300),
    forcar: z.boolean().optional(),
  }),
  z.strictObject({
    acao: z.literal('aceitar'),
    entrada: id,
    rodada: id,
    quantidades: z.array(z.int().min(0).max(10000000)).min(1).max(300),
    motivo: memo,
  }),
  z.strictObject({
    acao: z.literal('guardar'),
    tarefa: id,
    origem: txt,
    destino: txt,
    ean: pack.ean,
    lote: code,
    quantidade: units,
  }),
  z.strictObject({ acao: z.literal('bloquear'), lote: id, motivo: memo, evidencia: txt }),
  z.strictObject({ acao: z.literal('liberar'), bloqueio: id, motivo: memo }),
  z.strictObject({
    acao: z.literal('ficha'),
    produto: id,
    principio: fine,
    concentracao: fine,
    forma: fine,
    apresentacao: txt,
    via: fine,
    receita: txt,
    conservacao: txt,
    minimo: temp,
    maximo: temp,
    liberado: z.boolean(),
  }),
  z.strictObject({
    acao: z.literal('medir'),
    endereco: id,
    leitura: temp,
    equipamento: txt,
    evidencia: txt,
    data: z.iso.datetime(),
  }),
]);
export type StockCommand = z.infer<typeof stockCommand>;
export type Instruction<A extends StockCommand['acao']> = Extract<StockCommand, { acao: A }>;
export type Pack = {
  ean: string;
  produto_id: string;
  fator: number;
  embalagem: string;
  historico: { fator: number; data: string }[];
};
export type Product = {
  id: string;
  sku: string;
  descricao: string;
  fabricante: string;
  categoria: string;
  unidade: string;
  exige_lote: boolean;
  ficha: Instruction<'ficha'> | null;
};
export type Partner = Omit<Instruction<'parceiro'>, 'acao'> & { id: string; bloqueado: boolean };
export type Location = {
  id: string;
  deposito_id: string;
  deposito: string;
  tipo: string;
  etiqueta: string;
  zona: string;
  capacidade: number;
  ocupado: number;
  minimo: number | null;
  maximo: number | null;
};
export type Item = Instruction<'compra'>['itens'][number] &
  Pick<Pack, 'produto_id' | 'fator' | 'embalagem'> & { recebido: number; descricao: string };
export type Purchase = {
  id: string;
  numero: string;
  fornecedor_id: string;
  itens: Item[];
  prazo: number;
  prevista: string;
  estado: string;
  versao: number;
  fornecedor: string;
};
export type InputLot = Instruction<'contar'>['itens'][number];
export type Invoice = {
  id: string;
  compra_id: string;
  chave: string;
  estado: string;
  deposito_id: string;
  numero: string;
  itens?: Item[];
  observacoes?: string[];
  aceite?: { quantidades: number[]; motivo: string };
  rodadas?: { id: string; itens: InputLot[]; nome: string; etiqueta: string }[];
};
export type Lot = {
  id: string;
  produto_id: string;
  numero: string;
  validade: string | null;
  status: string;
  sku: string;
  descricao: string;
};
export type Balance = Lot & {
  endereco_id: string;
  etiqueta: string;
  fisico: number;
  disponivel: number;
  deposito: string;
};
export type Move = {
  id: string;
  quando: string;
  sku: string;
  descricao: string;
  numero: string;
  origem: string | null;
  destino: string;
  quantidade: number;
  chave: string;
  autor: string;
  pedido: string;
  saldo: number;
  variacao: number;
};
export type Ledger = { itens: Move[]; inicial: number; final: number; entradas: number; saidas: number };
export type Stock = {
  cnpj: string | null;
  produtos: Product[];
  embalagens: Pack[];
  parceiros: Partner[];
  enderecos: Location[];
  compras: Purchase[];
  entradas: Invoice[];
  saldos: Balance[];
  lotes: Lot[];
  tarefas: {
    id: string;
    pendente: number;
    origem: string;
    numero: string;
    descricao: string;
    status: string;
    sugestao: string;
    ean: string;
  }[];
  bloqueios: {
    id: string;
    lote_id: string;
    motivo: string;
    evidencia: string;
    decisao: string | null;
    decisor: string | null;
    decidido_em: string | null;
    nome: string;
    criado_em: string;
  }[];
  leituras: {
    id: string;
    etiqueta: string;
    leitura: string;
    medido_em: string;
    equipamento: string;
    desvios: number;
  }[];
};
