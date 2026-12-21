import { z } from 'zod';

export const BRAND = 'NOTZFARMA';
export const roles = ['Administrador', 'Gestor', 'Operador', 'Consulta', 'Farmacêutico'] as const;
export const kinds = [
  'Salão de vendas',
  'Retaguarda',
  'Recebimento',
  'Quarentena',
  'Devolução',
  'Retirada',
] as const;
export const zones = [
  'America/Fortaleza',
  'America/Sao_Paulo',
  'America/Manaus',
  'America/Belem',
  'America/Recife',
  'America/Bahia',
  'America/Cuiaba',
  'America/Campo_Grande',
  'America/Rio_Branco',
  'America/Noronha',
] as const;
export const structurePath = '/api/v1/base/empresas-e-depositos';
export const usersPath = '/api/v1/base/acessos-por-filial';
const id = z.uuid();
const target = { id, versao: z.int().positive() };
const info = {
  codigo: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{1,15}$/),
  nome: z.string().trim().min(2).max(80),
};
const branch = { ...info, cidade: z.string().trim().min(2).max(70), fuso: z.enum(zones) };
const warehouse = { ...info, tipo: z.enum(kinds) };
const access = { perfil: z.enum(roles), fim: z.iso.date().nullable() };
const email = z.email().max(150).toLowerCase();
export const commandSchema = z.discriminatedUnion('acao', [
  z.strictObject({ acao: z.literal('empresa'), ...info }),
  z.strictObject({ acao: z.literal('filial'), empresaId: id, ...branch }),
  z.strictObject({ acao: z.literal('deposito'), ...warehouse }),
  z.strictObject({ acao: z.literal('editarEmpresa'), ...target, ...info }),
  z.strictObject({ acao: z.literal('editarFilial'), ...target, ...branch }),
  z.strictObject({ acao: z.literal('editarDeposito'), ...target, ...warehouse }),
  z.strictObject({
    acao: z.literal('situacao'),
    ...target,
    entidade: z.enum(['empresa', 'filial', 'deposito']),
    ativo: z.boolean(),
    motivo: z.string().trim().min(3).max(200),
  }),
  z.strictObject({
    acao: z.literal('usuario'),
    nome: info.nome,
    email,
    senha: z.string().min(10).max(72),
    ...access,
  }),
  z.strictObject({ acao: z.literal('vincular'), email, ...access }),
  z.strictObject({
    acao: z.literal('acesso'),
    ...target,
    ...access,
    ativo: z.boolean(),
    motivo: z.string().trim().min(3).max(200),
  }),
]);
export type Command = z.infer<typeof commandSchema>;
export function category(c: Command) {
  if (c.acao === 'usuario' || c.acao === 'vincular' || c.acao === 'acesso') return 'acesso';
  if (c.acao === 'situacao') return c.entidade;
  if (c.acao === 'deposito' || c.acao === 'editarDeposito') return 'deposito';
  if (c.acao === 'filial' || c.acao === 'editarFilial') return 'filial';
  return 'empresa';
}
export type Role = (typeof roles)[number];
export type Common = { id: string; nome: string; ativo: boolean; versao: number };
export type Company = Common & { codigo: string };
export type Branch = Company & {
  empresaId: string;
  empresa: string;
  cidade: string;
  fuso: string;
  perfil: Role;
};
export type Depot = Company & { tipo: string; saldo: number; tarefas: number };
export type Member = Common & {
  usuarioId: string;
  email: string;
  perfil: Role;
  fim: string | null;
  expirado: boolean;
  rede: boolean;
};
export type Entry = {
  id: string;
  ator: string;
  resumo: string;
  motivo: string | null;
  quando: string;
  grupo: string;
};
export type View = {
  user: { id: string; nome: string; email: string; rede: boolean };
  current: Branch;
  branches: Branch[];
  companies: Company[];
  depots: Depot[];
  members: Member[];
  log: Entry[];
};
