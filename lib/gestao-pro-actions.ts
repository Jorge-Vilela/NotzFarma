import { createHash } from 'node:crypto';
import { ensure, scope, transaction, type Identity } from './server';
import { Store } from './stock-query';
import { importCatalogCsv } from './integrations';
import {
  gestaoProCommand,
  gestaoProPaths,
  mayGestaoPro,
  type GestaoProCommand,
} from './gestao-pro-model';

async function applyGestaoPro(q: Store, c: GestaoProCommand) {
  switch (c.acao) {
    case 'convenio': {
      ensure(c.descontoPct + c.repassePct <= 100, 422, 'Soma de desconto e repasse não pode passar de 100%.');
      const id = await q.insert(
        `insert into farmacia.convenios(org_id,codigo,nome,tipo,desconto_pct,repasse_pct,prazo_dias,criado_por)
         values($1,$2,$3,$4,$5,$6,$7,$8)`,
        [q.org, c.codigo, c.nome, c.tipo, c.descontoPct, c.repassePct, c.prazoDias, q.uid],
      );
      return { id, resumo: 'Convênio/PBM cadastrado · ' + c.nome };
    }
    case 'titulo': {
      const id = await q.insert(
        `insert into farmacia.titulos(org_id,loja_id,tipo,parceiro_nome,descricao,vencimento,valor_centavos,criado_por)
         values($1,$2,$3,$4,$5,$6,$7,$8)`,
        [...q.args, c.tipo, c.parceiroNome, c.descricao, c.vencimento, c.valorCentavos, q.uid],
      );
      return { id, resumo: 'Título a ' + c.tipo.toLowerCase() + ' lançado · ' + c.parceiroNome };
    }
    case 'baixarTitulo': {
      const t = await q.one<{
        id: string;
        numero: string;
        valor_centavos: number;
        pago_centavos: number;
        estado: string;
        baixas: unknown[];
      }>(
        'select id,numero::text,valor_centavos,pago_centavos,estado,baixas from farmacia.titulos where org_id=$1 and loja_id=$2 and id=$3 for update',
        [...q.args, c.titulo],
      );
      ensure(['Aberto', 'Parcial'].includes(t.estado), 409, 'Título já liquidado ou cancelado.');
      const aberto = t.valor_centavos - t.pago_centavos;
      ensure(c.valorCentavos <= aberto, 422, 'Valor da baixa excede o saldo em aberto.');
      const novoPago = t.pago_centavos + c.valorCentavos;
      const novoEstado = novoPago === t.valor_centavos ? 'Liquidado' : 'Parcial';
      const baixas = [
        ...(t.baixas || []),
        { valor_centavos: c.valorCentavos, meio: c.meio, motivo: c.motivo, autor: q.uid, data: new Date().toISOString() },
      ];
      await q.db.query('update farmacia.titulos set pago_centavos=$1,estado=$2,baixas=$3 where id=$4', [
        novoPago,
        novoEstado,
        JSON.stringify(baixas),
        t.id,
      ]);
      return {
        id: t.id,
        resumo: 'Baixa financeira · Título #' + t.numero + ' (' + novoEstado + ')',
        estado: novoEstado,
        abertoCentavos: t.valor_centavos - novoPago,
      };
    }
    case 'sngpc': {
      const lot = (await q.lots()).find((l) => l.id === c.lote);
      ensure(lot, 404, 'Lote não encontrado na filial.');
      if (c.tipo === 'Saída Venda') {
        ensure(
          c.numeroReceita && c.prescritorCrm && c.compradorDocumento,
          422,
          'Saída SNGPC exige número da receita, CRM do prescritor e documento do comprador.',
        );
      }
      const id = await q.insert(
        `insert into farmacia.sngpc_escrituracao(org_id,loja_id,lote_id,tipo,quantidade,numero_receita,prescritor_crm,comprador_documento,observacao,criado_por)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          ...q.args,
          c.lote,
          c.tipo,
          c.quantidade,
          c.numeroReceita ?? null,
          c.prescritorCrm ?? null,
          c.compradorDocumento ?? null,
          c.observacao,
          q.uid,
        ],
      );
      return { id, resumo: 'Escrituração SNGPC · ' + c.tipo + ' (' + lot.numero + ')' };
    }
    case 'perda': {
      const loc = (await q.locations()).find((e) => e.etiqueta === c.endereco);
      ensure(loc, 404, 'Endereço não encontrado nesta filial.');
      const lot = (await q.lots()).find((l) => l.id === c.lote);
      ensure(lot, 404, 'Lote não encontrado.');
      const pos = await q.rows<{ id: string; fisico: number; reservado: number }>(
        'select id,fisico,reservado from farmacia.posicoes where org_id=$1 and endereco_id=$2 and lote_id=$3 for update',
        [q.org, loc.id, lot.id],
      );
      ensure(
        pos[0] && pos[0].fisico - pos[0].reservado >= c.quantidade,
        422,
        'Saldo livre insuficiente para baixar perda.',
      );
      await q.db.query('update farmacia.posicoes set fisico=fisico-$1 where id=$2', [c.quantidade, pos[0].id]);
      const id = await q.insert(
        `insert into farmacia.perdas(org_id,loja_id,endereco_id,lote_id,quantidade,categoria,motivo,criado_por)
         values($1,$2,$3,$4,$5,$6,$7,$8)`,
        [...q.args, loc.id, lot.id, c.quantidade, c.categoria, c.motivo, q.uid],
      );
      await q.db.query(
        `insert into farmacia.movimentos(org_id,loja_id,lote_id,origem_id,destino_id,quantidade,tipo,referencia,criado_por)
         values($1,$2,$3,$4,null,$5,'Perda',$6,$7)`,
        [...q.args, lot.id, loc.id, c.quantidade, 'PERDA-' + c.categoria.toUpperCase(), q.uid],
      );
      return { id, resumo: 'Perda baixada (' + c.categoria + ' · ' + c.quantidade + ' un)' };
    }
    case 'encomenda': {
      await q.one('select id from farmacia.produtos where org_id=$1 and id=$2', [q.org, c.produto]);
      const id = await q.insert(
        `insert into farmacia.encomendas(org_id,loja_id,cliente_nome,telefone,produto_id,quantidade,observacao,criado_por)
         values($1,$2,$3,$4,$5,$6,$7,$8)`,
        [...q.args, c.clienteNome, c.telefone, c.produto, c.quantidade, c.observacao, q.uid],
      );
      return { id, resumo: 'Encomenda registrada · ' + c.clienteNome };
    }
    case 'etapaEncomenda': {
      const upd = await q.db.query(
        "update farmacia.encomendas set estado=$1 where org_id=$2 and loja_id=$3 and id=$4 and estado not in ('Entregue','Expirada')",
        [c.estado, ...q.args, c.encomenda],
      );
      ensure(upd.rowCount, 409, 'Encomenda já encerrada ou não encontrada.');
      return { id: c.encomenda, resumo: 'Encomenda atualizada · ' + c.estado };
    }
    case 'promocao': {
      const pack = await q.one<{ id: string; produto_id: string }>(
        'select id,produto_id from farmacia.embalagens where org_id=$1 and ean=$2',
        [q.org, c.ean],
      );
      const updPrice = await q.db.query(
        'update farmacia.precos set promocao_centavos=$1,promocao_fim=$2 where org_id=$3 and loja_id=$4 and embalagem_id=$5 and ativo',
        [c.promocaoCentavos, c.promocaoFim ?? null, ...q.args, pack.id],
      );
      ensure(updPrice.rowCount, 404, 'Defina o preço vigente desta embalagem antes de criar promoção.');
      if (c.custoMedioCentavos !== undefined || c.pmcCentavos !== undefined || c.controlado !== undefined) {
        await q.db.query(
          `update farmacia.produtos
           set custo_medio_centavos=coalesce($1,custo_medio_centavos),
               pmc_centavos=case when $2::boolean then $3 else pmc_centavos end,
               controlado=coalesce($4,controlado)
           where org_id=$5 and id=$6`,
          [
            c.custoMedioCentavos ?? null,
            c.pmcCentavos !== undefined,
            c.pmcCentavos ?? null,
            c.controlado ?? null,
            q.org,
            pack.produto_id,
          ],
        );
      }
      return { id: pack.id, resumo: 'Promoção / custos atualizados · ' + c.ean };
    }
    case 'comissaoVendedor': {
      const upd = await q.db.query(
        'update farmacia.usuarios set comissao_pct=$1 where org_id=$2 and id=$3',
        [c.comissaoPct, q.org, c.usuarioId],
      );
      ensure(upd.rowCount, 404, 'Usuário não encontrado.');
      return { id: c.usuarioId, resumo: 'Comissão definida · ' + c.comissaoPct + '%' };
    }
    case 'configIntegracoes': {
      const row = await q.one<{ id: string }>(
        `insert into farmacia.integracoes(org_id,loja_id,fiscal_provedor,fiscal_ambiente,fiscal_uf,fiscal_serie,fiscal_csc_id,pix_chave,pix_recebedor,tef_provedor,pbm_provedor,sngpc_crf_rt,impressora_largura_mm,servidor_rede_url,atualizado_por)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         on conflict(loja_id) do update
         set fiscal_provedor=excluded.fiscal_provedor,fiscal_ambiente=excluded.fiscal_ambiente,
             fiscal_uf=excluded.fiscal_uf,fiscal_serie=excluded.fiscal_serie,fiscal_csc_id=excluded.fiscal_csc_id,
             pix_chave=excluded.pix_chave,pix_recebedor=excluded.pix_recebedor,tef_provedor=excluded.tef_provedor,
             pbm_provedor=excluded.pbm_provedor,sngpc_crf_rt=excluded.sngpc_crf_rt,
             impressora_largura_mm=excluded.impressora_largura_mm,servidor_rede_url=excluded.servidor_rede_url,
             atualizado_por=excluded.atualizado_por,atualizado_em=now()
         returning id`,
        [
          ...q.args,
          c.fiscalProvedor,
          c.fiscalAmbiente,
          c.fiscalUf.toUpperCase(),
          c.fiscalSerie,
          c.fiscalCscId ?? null,
          c.pixChave ?? null,
          c.pixRecebedor ?? null,
          c.tefProvedor,
          c.pbmProvedor,
          c.sngpcCrfRt ?? null,
          c.impressoraLarguraMm,
          c.servidorRedeUrl,
          q.uid,
        ],
      );
      return { id: row.id, resumo: 'Integrações da filial atualizadas (' + c.fiscalProvedor + ' / ' + c.fiscalAmbiente + ')' };
    }
    case 'importarCatalogo': {
      return importCatalogCsv(q, c.csv);
    }
  }
}

export async function gestaoProRun(
  actor: Identity,
  loja: string,
  key: string,
  path: string,
  body: unknown,
  requestId: string,
) {
  const parsed = gestaoProCommand.safeParse(body);
  ensure(parsed.success, 400, 'Confira os campos da operação.');
  const c = parsed.data;
  ensure(gestaoProPaths[c.acao] === path, 404, 'Operação inválida.');
  const hash = createHash('sha256').update(JSON.stringify({ loja, c })).digest('hex');
  const org = await transaction(async (db) => (await scope(db, actor, loja)).org);

  return transaction(async (db) => {
    const s = await scope(db, actor, loja);
    ensure(s.org === org && mayGestaoPro(s.current.perfil, c.acao));
    const q = new Store(db, s);
    const keys = [org, q.uid, 'gestao-pro/' + c.acao, key];
    const [saved] = await q.rows<{ hash_payload: string; resultado: unknown }>(
      'select hash_payload,resultado from farmacia.idempotencia where org_id=$1 and criado_por=$2 and operacao=$3 and chave=$4',
      keys,
    );
    if (saved) {
      ensure(saved.hash_payload === hash, 409, 'Chave de repetição já usada com outro conteúdo.');
      return saved.resultado;
    }
    const result = await applyGestaoPro(q, c);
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
