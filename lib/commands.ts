import { createHmac } from 'node:crypto';
import type { PoolClient } from 'pg';
import { category, type Command } from './model';
import { scope, ensure, Problem, supa, transaction, pool, type Identity, type Scope } from './server';

function authorize(s: Scope, c: Command) {
  const group = category(c);
  if (group === 'acesso') ensure(s.current.perfil === 'Administrador');
  else if (group === 'deposito') ensure(['Administrador', 'Gestor'].includes(s.current.perfil));
  else ensure(s.user.rede && s.current.perfil === 'Administrador');
  if ('fim' in c && c.fim && (!('ativo' in c) || c.ativo)) {
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: s.current.fuso }).format(new Date());
    ensure(c.fim >= today, 422, 'A data final já passou nesta filial.');
  }
}
type Result = { id: string; resumo: string };
async function access(
  db: PoolClient,
  s: Scope,
  c: Extract<Command, { acao: 'usuario' | 'acesso' | 'vincular' }>,
  newId?: string,
): Promise<Result> {
  const { org, user, current } = s;
  if (c.acao === 'acesso') {
    const row = (
      await db.query(
        `update farmacia.acessos a set perfil=$1,ativo=$2,fim=$3,versao=a.versao+1,atualizado_em=now()
      from farmacia.usuarios u where u.id=a.usuario_id and a.org_id=$4 and a.loja_id=$5 and a.id=$6 and a.versao=$7
      and not u.rede and u.id<>$8 returning a.id,u.nome`,
        [c.perfil, c.ativo, c.fim, org, current.id, c.id, c.versao, user.id],
      )
    ).rows[0];
    ensure(row, 409, 'Acesso protegido ou desatualizado. Atualize a lista.');
    return {
      id: row.id,
      resumo: c.ativo
        ? 'Acesso atualizado · ' + row.nome + ' · ' + c.perfil
        : 'Acesso revogado · ' + row.nome,
    };
  }
  if (c.acao === 'usuario') {
    ensure(newId, 409, 'Não foi possível criar a conta.');
    await db.query(
      'insert into farmacia.usuarios (org_id,id,email,nome,criado_por) values ($1,$2,$3,$4,$5)',
      [org, newId, c.email, c.nome, user.id],
    );
  }
  const row = (
    await db.query(`select id,nome from farmacia.usuarios where org_id=$1 and email=$2 and not rede`, [
      org,
      c.email,
    ])
  ).rows[0];
  ensure(row, 422, 'Não foi possível vincular esse e-mail à filial.');
  const { rows } = await db.query(
    `insert into farmacia.acessos (org_id,loja_id,usuario_id,perfil,fim,criado_por)
    values ($1,$2,$3,$4,$5,$6) returning id`,
    [org, current.id, row.id, c.perfil, c.fim, user.id],
  );
  return { id: rows[0].id, resumo: 'Acesso concedido a ' + row.nome + ' · ' + c.perfil };
}

const names = { empresa: 'Empresa', filial: 'Filial', deposito: 'Depósito' };
const tables = { empresa: 'empresas', filial: 'lojas', deposito: 'depositos' };
async function changeStatus(
  db: PoolClient,
  s: Scope,
  c: Extract<Command, { acao: 'situacao' }>,
): Promise<Result> {
  const { org, current } = s;
  const group = c.entidade;
  if (!c.ativo) {
    ensure(
      !((group === 'empresa' && c.id === current.empresaId) || (group === 'filial' && c.id === current.id)),
      422,
      'Selecione outra filial antes de inativar a unidade atual.',
    );
    if (group === 'empresa') {
      const active = await db.query(
        'select 1 from farmacia.lojas where org_id=$1 and empresa_id=$2 and ativo',
        [org, c.id],
      );
      ensure(!active.rowCount, 422, 'Inative as filiais desta empresa primeiro.');
    } else {
      const filter = group === 'deposito' ? 'id=$2 and loja_id=$3' : 'loja_id=$2';
      const pending = await db.query(
        `select 1 from farmacia.situacao_deposito d where org_id=$1 and ${filter} and (saldo>0 or tarefas>0
           or exists(select 1 from farmacia.entradas n where n.deposito_id=d.id and n.aceite is null))`,
        group === 'deposito' ? [org, c.id, current.id] : [org, c.id],
      );
      ensure(!pending.rowCount, 422, 'Há saldo, tarefa ou nota pendente. A unidade deve permanecer ativa.');
    }
  }
  const params = [org, c.id, c.versao, c.ativo];
  const row = (
    await db.query(
      `update farmacia.${tables[group]} set ativo=$4,versao=versao+1,atualizado_em=now()
    where org_id=$1 and id=$2 and versao=$3 and ativo<>$4
    ${group === 'deposito' ? 'and loja_id=$5' : ''}
    ${group === 'filial' ? 'and empresa_id in (select id from farmacia.empresas where ativo and org_id=$1)' : ''}
    returning id,nome`,
      group === 'deposito' ? [...params, current.id] : params,
    )
  ).rows[0];
  ensure(row, 409, 'Cadastro alterado ou indisponível. Atualize a lista.');
  return {
    id: row.id,
    resumo:
      names[group] +
      (c.ativo ? ' reativad' : ' inativad') +
      (group === 'deposito' ? 'o' : 'a') +
      ' · ' +
      row.nome,
  };
}
async function apply(db: PoolClient, s: Scope, c: Command, newId?: string): Promise<Result> {
  const { org, user, current } = s;
  if (c.acao === 'usuario' || c.acao === 'vincular' || c.acao === 'acesso') return access(db, s, c, newId);
  if (c.acao === 'situacao') return changeStatus(db, s, c);
  const base = [org, c.codigo, c.nome, user.id];
  const group = category(c);
  const edit = 'id' in c;
  let id: string | undefined;
  switch (c.acao) {
    case 'empresa':
      id = (
        await db.query(
          'insert into farmacia.empresas(org_id,codigo,nome,criado_por) values($1,$2,$3,$4) returning id',
          base,
        )
      ).rows[0].id;
      break;
    case 'filial':
      id = (
        await db.query(
          `insert into farmacia.lojas(org_id,empresa_id,codigo,nome,cidade,fuso,criado_por)
        select $1,id,$2,$3,$6,$7,$4 from farmacia.empresas where org_id=$1 and id=$5 and ativo returning id`,
          [...base, c.empresaId, c.cidade, c.fuso],
        )
      ).rows[0]?.id;
      if (id)
        await db.query(
          `insert into farmacia.acessos (org_id,loja_id,usuario_id,perfil,criado_por)
        select $1,$2,id,'Administrador',$3 from farmacia.usuarios where org_id=$1 and rede`,
          [org, id, user.id],
        );
      break;
    case 'deposito':
      id = (
        await db.query(
          `insert into farmacia.depositos(org_id,codigo,nome,criado_por,loja_id,tipo) values($1,$2,$3,$4,$5,$6) returning id`,
          [...base, current.id, c.tipo],
        )
      ).rows[0].id;
      break;
    default: {
      const params = [org, c.codigo, c.nome, c.id, c.versao];
      const sql = c.acao === 'editarEmpresa' ? 'empresas' : c.acao === 'editarFilial' ? 'lojas' : 'depositos';
      const extra =
        c.acao === 'editarEmpresa' ? '' : c.acao === 'editarFilial' ? ',cidade=$6,fuso=$7' : ',tipo=$6';
      if (c.acao === 'editarFilial') params.push(c.cidade, c.fuso);
      if (c.acao === 'editarDeposito') {
        const locked = await db.query(
          `select 1 from farmacia.situacao_deposito
        where org_id=$1 and loja_id=$2 and id=$3 and tipo<>$4 and
        (saldo>0 or tarefas>0 or exists(select 1 from farmacia.entradas where deposito_id=$3 and aceite is null))`,
          [org, current.id, c.id, c.tipo],
        );
        ensure(
          !locked.rowCount,
          422,
          'Não altere o tipo de um depósito com saldo, tarefas ou notas pendentes.',
        );
        params.push(c.tipo, current.id);
      }
      id = (
        await db.query(
          `update farmacia.${sql} set codigo=$2,nome=$3,versao=versao+1,atualizado_em=now()${extra}
        where org_id=$1 and id=$4 and versao=$5 ${sql === 'depositos' ? 'and loja_id=$7' : ''} returning id`,
          params,
        )
      ).rows[0]?.id;
    }
  }
  ensure(id && group !== 'acesso', 409, 'Dados alterados ou pai indisponível. Atualize a lista.');
  return {
    id,
    resumo:
      names[group] +
      (edit ? ' atualizad' : ' cadastrad') +
      (group === 'deposito' ? 'o' : 'a') +
      ' · ' +
      c.nome,
  };
}

// Não manter uma trava SQL durante a chamada ao Auth. Uma conta sem vínculo não acessa dados.
// O identificador privado permite retomar uma criação interrompida sem tomar outra conta.
async function provision(c: Extract<Command, { acao: 'usuario' }>, provisionId: string) {
  const { data, error } = await supa(true).auth.admin.createUser({
    email: c.email,
    password: c.senha,
    email_confirm: true,
    app_metadata: { provisionId },
  });
  if (data?.user) return data.user.id;
  if (error?.status === 422 || error?.status === 400) {
    throw new Problem(409, 'Confira a senha e o e-mail. Para uma conta existente, use Vincular usuário.');
  }
  throw new Problem(503, 'Autenticação indisponível. Repita o envio.');
}
export async function run(actor: Identity, loja: string, key: string, c: Command, requestId: string) {
  const hash = createHmac('sha256', process.env.SUPABASE_SECRET!)
    .update(JSON.stringify({ loja, c }))
    .digest('hex');
  const action = c.acao;
  const provisionId = createHmac('sha256', process.env.SUPABASE_SECRET!)
    .update(actor.uid + key + hash)
    .digest('hex');
  async function check(db: PoolClient) {
    const s = await scope(db, actor, loja);
    authorize(s, c);
    const args = [s.org, s.user.id, action, key];
    const prior = (
      await db.query(
        `select resultado,hash_payload from farmacia.idempotencia where org_id=$1 and criado_por=$2 and operacao=$3 and chave=$4`,
        args,
      )
    ).rows[0];
    ensure(!prior || prior.hash_payload === hash, 409, 'Chave reutilizada para outro conteúdo.');
    return { s, args, saved: prior?.resultado as Result | undefined };
  }
  const before = await transaction(check);
  if (before.saved) return before.saved;
  let newId: string | undefined;
  if (c.acao === 'usuario') {
    const existing = async () =>
      (
        await pool.query(
          "select id from auth.users where email=$1 and raw_app_meta_data->>'provisionId'=$2",
          [c.email, provisionId],
        )
      ).rows[0]?.id;
    newId = await existing();
    if (!newId) {
      try {
        newId = await provision(c, provisionId);
      } catch (error) {
        newId = await existing();
        if (!newId) throw error;
      }
    }
  }
  return transaction(async (db) => {
    const { s, args, saved } = await check(db);
    if (saved) return saved;
    const result = await apply(db, s, c, newId);
    await db.query(
      `insert into farmacia.auditoria(org_id,loja_id,criado_por,grupo,resumo,motivo,alvo,request_id)
      values($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        s.org,
        loja,
        s.user.id,
        category(c),
        result.resumo,
        'motivo' in c ? c.motivo : null,
        result.id,
        requestId,
      ],
    );
    await db.query(
      'insert into farmacia.idempotencia(org_id,criado_por,operacao,chave,hash_payload,resultado) values ($1,$2,$3,$4,$5,$6)',
      [...args, hash, result],
    );
    return result;
  }, before.s.org);
}
