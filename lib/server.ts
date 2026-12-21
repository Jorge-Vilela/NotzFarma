import { createClient } from '@supabase/supabase-js';
import { Pool, type PoolClient } from 'pg';
import type { View, Branch } from './model';

const globalDB = globalThis as typeof globalThis & { notzPool?: Pool };
export const pool = (globalDB.notzPool ??= new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 8,
  connectionTimeoutMillis: 4000,
  statement_timeout: 8000,
}));
export const supa = (admin = false) =>
  createClient(process.env.SUPABASE_URL!, (admin ? process.env.SUPABASE_SECRET : process.env.SUPABASE_KEY)!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function ensure(
  condition: unknown,
  status = 403,
  message = 'Você não tem acesso a esta operação.',
): asserts condition {
  if (!condition) throw new Problem(status, message);
}
export type Identity = { uid: string; sid: string };
export async function identity(token?: string): Promise<Identity> {
  ensure(token, 401, 'Entre novamente para continuar.');
  const { data, error } = await supa().auth.getUser(token);
  ensure(!error && data.user, 401, 'Sessão encerrada. Entre novamente.');
  const sid = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).session_id;
  ensure(sid, 401, 'Sessão inválida.');
  return { uid: data.user.id, sid };
}
export type Scope = Pick<View, 'user' | 'branches' | 'current'> & { org: string };

export async function scope(db: PoolClient, actor: Identity, requested?: string | null): Promise<Scope> {
  const person = (
    await db.query(
      `select u.id,u.nome,u.email,u.rede,u.org_id
    from farmacia.usuarios u join auth.sessions s on s.user_id=u.id
    where s.id=$1 and u.id=$2`,
      [actor.sid, actor.uid],
    )
  ).rows[0];
  ensure(person, 403, 'Esta conta não possui acesso ativo.');
  const { org_id: org, ...user } = person;
  const branches = (
    await db.query<Branch>(
      `select l.id,l.codigo,l.nome,l.cidade,l.fuso,l.versao,l.ativo,
      e.id as "empresaId",e.nome as empresa,a.perfil
    from farmacia.acessos a join farmacia.lojas l on l.id=a.loja_id join farmacia.empresas e on l.empresa_id=e.id
    where a.org_id=$1 and a.usuario_id=$2 and a.ativo and e.ativo
    and (a.fim is null or a.fim >= (now() at time zone l.fuso)::date)
    and (l.ativo or $3)
    order by e.codigo,l.codigo`,
      [org, user.id, user.rede],
    )
  ).rows;
  const current = branches.find((b) => b.ativo && (!requested || b.id === requested));
  ensure(current, 403, 'Sem acesso a esta filial. Verifique as permissões com o administrador.');
  return { org, user, branches, current };
}
export async function transaction<T>(fn: (client: PoolClient) => Promise<T>, writeOrg?: string): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query(writeOrg ? 'begin' : 'begin isolation level repeatable read read only');
    if (writeOrg)
      await client.query('select id from farmacia.organizacoes where id=$1 for update', [writeOrg]);
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
export async function dashboard(actor: Identity, loja?: string | null): Promise<View> {
  return transaction(async (db) => {
    const { org, user, current, branches } = await scope(db, actor, loja);
    const params = [org, current.id];
    const admin = current.perfil === 'Administrador';
    const companies = (
      await db.query(
        `select id,codigo,nome,ativo,versao from farmacia.empresas
      where org_id=$1 and ($2 or id=any($3::uuid[])) order by codigo`,
        [org, user.rede, branches.map((b) => b.empresaId)],
      )
    ).rows;
    const depots = (
      await db.query(
        `select id,codigo,nome,tipo,ativo,versao,saldo,tarefas
      from farmacia.situacao_deposito where org_id=$1 and loja_id=$2 order by ativo desc,codigo`,
        params,
      )
    ).rows;
    const members = admin
      ? (
          await db.query(
            `select a.id,u.id as "usuarioId",u.email,u.nome,u.rede,a.perfil,a.versao,a.ativo,a.fim::text,
      coalesce(a.fim < (now() at time zone l.fuso)::date,false) as expirado
      from farmacia.acessos a join farmacia.usuarios u on u.id=a.usuario_id join farmacia.lojas l on l.id=a.loja_id
      where a.org_id=$1 and a.loja_id=$2 order by a.ativo desc,u.nome`,
            params,
          )
        ).rows
      : [];
    const log = (
      await db.query(
        `select a.id,u.nome as ator,a.grupo,a.resumo,a.criado_em as quando,a.motivo
      from farmacia.auditoria a join farmacia.usuarios u on u.id=a.criado_por
      where a.org_id=$1 and a.loja_id=$2 and ($3 or a.grupo <> 'acesso')
      order by a.criado_em desc,a.id desc limit 100`,
        [...params, admin],
      )
    ).rows;
    return { user, branches, current, companies, depots, members, log };
  });
}
