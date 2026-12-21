import { createHash } from 'node:crypto';
import { ensure, scope, transaction, type Identity } from './server';
import { Store } from './stock-query';
import { gestaoCommand, gestaoPaths, mayGestao, type GestaoCommand } from './gestao-model';

async function applyGestao(q: Store, c: GestaoCommand) {
  switch (c.acao) {
    case 'codigoVendedor': {
      const upd = await q.db.query(
        'update farmacia.usuarios set codigo_vendedor=$1 where org_id=$2 and id=$3',
        [c.codigo, q.org, c.usuarioId],
      );
      ensure(upd.rowCount, 404, 'Usuário não encontrado na organização.');
      return { id: c.usuarioId, resumo: 'Código de vendedor definido · ' + c.codigo };
    }
    case 'parametroEstoque': {
      ensure(c.maximo >= c.minimo, 422, 'Estoque máximo deve ser maior ou igual ao mínimo.');
      await q.one('select id from farmacia.produtos where org_id=$1 and id=$2', [q.org, c.produto]);
      const row = await q.one<{ id: string }>(
        `insert into farmacia.parametros_estoque(org_id,loja_id,produto_id,minimo,maximo,atualizado_por)
         values($1,$2,$3,$4,$5,$6)
         on conflict(loja_id,produto_id) do update
         set minimo=excluded.minimo,maximo=excluded.maximo,atualizado_por=excluded.atualizado_por,atualizado_em=now()
         returning id`,
        [...q.args, c.produto, c.minimo, c.maximo, q.uid],
      );
      return { id: row.id, resumo: 'Parâmetros de falta atualizados (mín ' + c.minimo + ' / máx ' + c.maximo + ')' };
    }
    case 'transferir': {
      const srcLoc = (await q.locations()).find((e) => e.etiqueta === c.origemEndereco);
      ensure(srcLoc, 404, 'Endereço de origem não encontrado nesta filial.');
      const destLoc = await q.one<{ id: string; loja_id: string; etiqueta: string }>(
        `select e.id,d.loja_id,e.etiqueta from farmacia.enderecos e
         join farmacia.depositos d on d.id=e.deposito_id
         where d.org_id=$1 and d.loja_id=$2 and e.etiqueta=$3 and d.ativo`,
        [q.org, c.destinoLojaId, c.destinoEndereco],
      );
      ensure(destLoc.id !== srcLoc.id, 422, 'Origem e destino devem ser diferentes.');

      const lot = (await q.lots()).find((l) => l.id === c.lote);
      ensure(lot && lot.status === 'Liberado', 422, 'Lote indisponível ou bloqueado para transferência.');

      const pos = await q.rows<{ id: string; fisico: number; reservado: number }>(
        'select id,fisico,reservado from farmacia.posicoes where org_id=$1 and endereco_id=$2 and lote_id=$3 for update',
        [q.org, srcLoc.id, lot.id],
      );
      ensure(
        pos[0] && pos[0].fisico - pos[0].reservado >= c.quantidade,
        422,
        'Saldo disponível insuficiente no endereço de origem.',
      );

      await q.db.query('update farmacia.posicoes set fisico=fisico-$1 where id=$2', [c.quantidade, pos[0].id]);
      const id = await q.insert(
        `insert into farmacia.transferencias(org_id,origem_loja_id,origem_endereco_id,destino_loja_id,destino_endereco_id,lote_id,quantidade,motivo,criado_por)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [q.org, q.loja, srcLoc.id, c.destinoLojaId, destLoc.id, lot.id, c.quantidade, c.motivo, q.uid],
      );
      await q.db.query(
        `insert into farmacia.movimentos(org_id,loja_id,lote_id,origem_id,destino_id,quantidade,tipo,referencia,criado_por)
         values($1,$2,$3,$4,null,$5,'Transferência',$6,$7)`,
        [...q.args, lot.id, srcLoc.id, c.quantidade, 'TRF-OUT-' + id.slice(0, 8), q.uid],
      );
      return { id, resumo: 'Transferência enviada (' + c.quantidade + ' un · ' + lot.numero + ')' };
    }
    case 'receberTransferencia': {
      const trf = await q.one<{
        id: string;
        numero: string;
        destino_loja_id: string;
        destino_endereco_id: string;
        lote_id: string;
        quantidade: number;
        recebido: number;
        estado: string;
      }>(
        `select id,numero::text,destino_loja_id,destino_endereco_id,lote_id,quantidade,recebido,estado
         from farmacia.transferencias where org_id=$1 and destino_loja_id=$2 and id=$3 for update`,
        [...q.args, c.transferencia],
      );
      ensure(['Em trânsito', 'Parcial'].includes(trf.estado), 409, 'Transferência já encerrada.');
      const pending = trf.quantidade - trf.recebido;
      ensure(c.quantidade <= pending, 422, 'Quantidade recebida excede o saldo em trânsito (' + pending + ').');

      // Garantir que o lote existe na filial de destino (se transferência for entre filiais diferentes).
      const srcLot = await q.one<{ produto_id: string; numero: string; validade: string | null }>(
        'select produto_id,numero,validade from farmacia.lotes where org_id=$1 and id=$2',
        [q.org, trf.lote_id],
      );
      const destLot = await q.one<{ id: string }>(
        `insert into farmacia.lotes(org_id,loja_id,produto_id,numero,validade)
         values($1,$2,$3,$4,$5)
         on conflict(loja_id,produto_id,numero) do update set validade=coalesce(farmacia.lotes.validade,excluded.validade)
         returning id`,
        [...q.args, srcLot.produto_id, srcLot.numero, srcLot.validade],
      );

      await q.db.query(
        `insert into farmacia.posicoes(org_id,endereco_id,lote_id,fisico) values($1,$2,$3,$4)
         on conflict(endereco_id,lote_id) do update set fisico=farmacia.posicoes.fisico+excluded.fisico`,
        [q.org, trf.destino_endereco_id, destLot.id, c.quantidade],
      );
      await q.db.query(
        `insert into farmacia.movimentos(org_id,loja_id,lote_id,origem_id,destino_id,quantidade,tipo,referencia,criado_por)
         values($1,$2,$3,null,$4,$5,'Transferência',$6,$7)`,
        [...q.args, destLot.id, trf.destino_endereco_id, c.quantidade, 'TRF-IN-' + trf.numero, q.uid],
      );

      const totalRec = trf.recebido + c.quantidade;
      const nextState = totalRec === trf.quantidade ? 'Recebida' : 'Parcial';
      await q.db.query(
        'update farmacia.transferencias set recebido=$1,estado=$2,recebido_por=$3,recebido_em=now() where id=$4',
        [totalRec, nextState, q.uid, trf.id],
      );
      return {
        id: trf.id,
        resumo: 'Transferência #' + trf.numero + ' · ' + nextState + ' (' + totalRec + '/' + trf.quantidade + ')',
        estado: nextState,
      };
    }
  }
}

export async function gestaoRun(
  actor: Identity,
  loja: string,
  key: string,
  path: string,
  body: unknown,
  requestId: string,
) {
  const parsed = gestaoCommand.safeParse(body);
  ensure(parsed.success, 400, 'Confira os campos informados.');
  const c = parsed.data;
  ensure(gestaoPaths[c.acao] === path, 404, 'Operação inválida.');
  const hash = createHash('sha256').update(JSON.stringify({ loja, c })).digest('hex');
  const org = await transaction(async (db) => (await scope(db, actor, loja)).org);

  return transaction(async (db) => {
    const s = await scope(db, actor, loja);
    ensure(s.org === org && mayGestao(s.current.perfil, c.acao));
    const q = new Store(db, s);
    const keys = [org, q.uid, 'gestao/' + c.acao, key];
    const [saved] = await q.rows<{ hash_payload: string; resultado: unknown }>(
      'select hash_payload,resultado from farmacia.idempotencia where org_id=$1 and criado_por=$2 and operacao=$3 and chave=$4',
      keys,
    );
    if (saved) {
      ensure(saved.hash_payload === hash, 409, 'Chave de repetição já usada com outro conteúdo.');
      return saved.resultado;
    }
    const result = await applyGestao(q, c);
    await db.query(
      `insert into farmacia.auditoria(org_id,loja_id,criado_por,grupo,resumo,motivo,alvo,request_id)
       values($1,$2,$3,'gestao',$4,$5,$6,$7)`,
      [org, loja, q.uid, result.resumo, 'motivo' in c ? (c.motivo ?? null) : null, result.id, requestId],
    );
    await db.query(
      'insert into farmacia.idempotencia(org_id,criado_por,operacao,chave,hash_payload,resultado) values($1,$2,$3,$4,$5,$6)',
      [...keys, hash, result],
    );
    return result;
  }, org);
}
