import { createHash } from 'node:crypto';
import { ensure, scope, transaction, type Identity } from './server';
import { adminDonoCommand, adminDonoPaths, mayAdminDono, type AdminDonoAction } from './admin-dono-model';

export async function adminDonoRun(
  actor: Identity,
  loja: string,
  key: string,
  path: string,
  body: unknown,
  reqId: string,
) {
  const parsed = adminDonoCommand.safeParse(body);
  ensure(parsed.success, 400, 'Confira os campos enviados.');
  const c = parsed.data;
  ensure(adminDonoPaths[c.acao as AdminDonoAction] === path, 404, 'Operação não encontrada.');
  const hash = createHash('sha256').update(JSON.stringify(c)).digest('hex');

  return transaction(async (db) => {
    const s = await scope(db, actor, loja);
    ensure(mayAdminDono(s.current.perfil, c.acao), 403, 'Ação restrita ao perfil autorizado.');
    const org = s.org;
    const uid = s.user.id;
    const keys = [org, uid, 'admin-dono/' + c.acao, key];

    const prev = (
      await db.query<{ hash_payload: string; resultado: unknown }>(
        'select hash_payload,resultado from farmacia.idempotencia where org_id=$1 and criado_por=$2 and operacao=$3 and chave=$4',
        keys,
      )
    ).rows[0];
    if (prev) {
      ensure(prev.hash_payload === hash, 409, 'Requisição já processada com dados diferentes.');
      return prev.resultado;
    }

    let result: unknown;

    switch (c.acao) {
      case 'regraComissao': {
        const row = (
          await db.query<{ id: string }>(
            `insert into farmacia.regras_comissao
              (org_id, loja_id, nome, escopo, produto_id, categoria, vendedor_id, base_calculo,
               percentual, valor_fixo_centavos, faixa_80_pct, faixa_100_pct, inicio, fim, criado_por)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
             returning id`,
            [
              org,
              loja,
              c.nome,
              c.escopo,
              c.produtoId ?? null,
              c.categoria ?? null,
              c.vendedorId ?? null,
              c.baseCalculo,
              c.percentual,
              c.valorFixoCentavos,
              c.faixa80Pct,
              c.faixa100Pct,
              c.inicio ?? null,
              c.fim ?? null,
              uid,
            ],
          )
        ).rows[0];
        result = { id: row.id, resumo: `Regra de comissão "${c.nome}" criada.` };
        break;
      }

      case 'excluirRegraComissao': {
        await db.query('update farmacia.regras_comissao set ativo=false where org_id=$1 and id=$2', [org, c.id]);
        result = { id: c.id, resumo: 'Regra de comissão desativada.' };
        break;
      }

      case 'metaVendedor': {
        await db.query(
          'update farmacia.usuarios set meta_mensal_centavos=$1, meta_itens=$2 where org_id=$3 and id=$4',
          [c.metaMensalCentavos, c.metaItens, org, c.vendedorId],
        );
        result = { id: c.vendedorId, resumo: 'Meta mensal do vendedor atualizada.' };
        break;
      }

      case 'valeComissao': {
        const row = (
          await db.query<{ id: string }>(
            `insert into farmacia.vales_comissao
              (org_id, loja_id, vendedor_id, competencia, tipo, valor_centavos, observacao, criado_por)
             values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
            [org, loja, c.vendedorId, c.competencia, c.tipo, c.valorCentavos, c.observacao ?? null, uid],
          )
        ).rows[0];
        result = { id: row.id, resumo: `${c.tipo} de comissão registrado.` };
        break;
      }

      case 'salvarPolitica': {
        await db.query(
          `insert into farmacia.politicas_perfil
            (org_id, perfil, max_desconto_pct, max_sangria_centavos, pode_cancelar_venda,
             pode_alterar_preco, pode_ajustar_estoque, pode_ver_custo_margem, bloqueio_inatividade_min, atualizado_por, atualizado_em)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now())
           on conflict (org_id, perfil) do update set
             max_desconto_pct=excluded.max_desconto_pct,
             max_sangria_centavos=excluded.max_sangria_centavos,
             pode_cancelar_venda=excluded.pode_cancelar_venda,
             pode_alterar_preco=excluded.pode_alterar_preco,
             pode_ajustar_estoque=excluded.pode_ajustar_estoque,
             pode_ver_custo_margem=excluded.pode_ver_custo_margem,
             bloqueio_inatividade_min=excluded.bloqueio_inatividade_min,
             atualizado_por=excluded.atualizado_por,
             atualizado_em=now()`,
          [
            org,
            c.perfil,
            c.maxDescontoPct,
            c.maxSangriaCentavos,
            c.podeCancelarVenda,
            c.podeAlterarPreco,
            c.podeAjustarEstoque,
            c.podeVerCustoMargem,
            c.bloqueioInatividadeMin,
            uid,
          ],
        );
        result = { resumo: `Política do perfil ${c.perfil} salva.` };
        break;
      }

      case 'salvarOrcamento': {
        const row = (
          await db.query<{ id: string }>(
            `insert into farmacia.orcamentos_mensais
              (org_id, loja_id, competencia, tipo, categoria, valor_orcado_centavos, criado_por)
             values ($1,$2,$3,$4,$5,$6,$7)
             on conflict (org_id, loja_id, competencia, tipo, categoria) do update set
               valor_orcado_centavos=excluded.valor_orcado_centavos
             returning id`,
            [org, loja, c.competencia, c.tipo, c.categoria, c.valorOrcadoCentavos, uid],
          )
        ).rows[0];
        result = { id: row.id, resumo: `${c.tipo === 'VerbaCompra' ? 'Verba de compra' : 'Orçamento'} salvo.` };
        break;
      }

      case 'reajusteMassa': {
        const prods = (
          await db.query<{ id: string; pmc_centavos: number | null; valor_centavos: number }>(
            `select p.id, p.pmc_centavos,
                    coalesce((select pr.valor_centavos from farmacia.precos pr where pr.org_id=p.org_id and pr.loja_id=$2 and pr.produto_id=p.id order by pr.criado_em desc limit 1), 0)::int as valor_centavos
             from farmacia.produtos p
             where p.org_id=$1 and ($3::text is null or p.categoria=$3)`,
            [org, loja, c.categoria || null],
          )
        ).rows;
        let updated = 0;
        for (const p of prods) {
          if (p.valor_centavos <= 0) continue;
          let novo = Math.max(1, Math.round(p.valor_centavos * (1 + c.percentual / 100)));
          if (c.respeitarPmc && p.pmc_centavos && novo > p.pmc_centavos) {
            novo = p.pmc_centavos;
          }
          await db.query(
            `insert into farmacia.precos (org_id, loja_id, produto_id, valor_centavos, criado_por, motivo)
             values ($1,$2,$3,$4,$5,$6)`,
            [org, loja, p.id, novo, uid, `Reajuste em massa (${c.percentual}%): ${c.motivo}`],
          );
          updated++;
        }
        result = { updated, resumo: `Reajuste aplicado em ${updated} produto(s).` };
        break;
      }

      case 'documentoRegulatorio': {
        const row = (
          await db.query<{ id: string }>(
            `insert into farmacia.documentos_regulatorios
              (org_id, loja_id, tipo, numero, orgao_emissor, vencimento, responsavel, observacao, criado_por)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
            [org, loja, c.tipo, c.numero, c.orgaoEmissor ?? null, c.vencimento, c.responsavel ?? null, c.observacao ?? null, uid],
          )
        ).rows[0];
        result = { id: row.id, resumo: `Documento ${c.tipo} registrado.` };
        break;
      }

      case 'equipamentoCalibracao': {
        const row = (
          await db.query<{ id: string }>(
            `insert into farmacia.equipamentos_calibracao
              (org_id, loja_id, equipamento, tipo_servico, ultima_data, proxima_data, fornecedor, status, observacao, criado_por)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
            [org, loja, c.equipamento, c.tipoServico, c.ultimaData ?? null, c.proximaData, c.fornecedor ?? null, c.status, c.observacao ?? null, uid],
          )
        ).rows[0];
        result = { id: row.id, resumo: `Agenda de ${c.equipamento} registrada.` };
        break;
      }

      case 'medicoPrescritor': {
        const row = (
          await db.query<{ id: string }>(
            `insert into farmacia.medicos_prescritores
              (org_id, nome, crm, uf, especialidade, telefone, criado_por)
             values ($1,$2,$3,$4,$5,$6,$7)
             on conflict (org_id, crm, uf) do update set nome=excluded.nome, especialidade=excluded.especialidade, telefone=excluded.telefone
             returning id`,
            [org, c.nome, c.crm, c.uf, c.especialidade ?? null, c.telefone ?? null, uid],
          )
        ).rows[0];
        result = { id: row.id, resumo: `Médico Dr(a). ${c.nome} salvo.` };
        break;
      }

      case 'receitaRetida': {
        const row = (
          await db.query<{ id: string }>(
            `insert into farmacia.receitas_retidas
              (org_id, loja_id, paciente_nome, paciente_cpf, medico_nome, medico_crm, produto_descricao, numero_notificacao, tipo_receita, data_receita, criado_por)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
            [
              org,
              loja,
              c.pacienteNome,
              c.pacienteCpf ?? null,
              c.medicoNome,
              c.medicoCrm,
              c.produtoDescricao,
              c.numeroNotificacao ?? null,
              c.tipoReceita,
              c.dataReceita,
              uid,
            ],
          )
        ).rows[0];
        result = { id: row.id, resumo: 'Receita retida registrada.' };
        break;
      }

      case 'escalaPonto': {
        const row = (
          await db.query<{ id: string }>(
            `insert into farmacia.escalas_ponto
              (org_id, loja_id, colaborador_nome, data_ref, turno, entrada, saida, observacao, criado_por)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
            [org, loja, c.colaboradorNome, c.dataRef, c.turno, c.entrada ?? null, c.saida ?? null, c.observacao ?? null, uid],
          )
        ).rows[0];
        result = { id: row.id, resumo: `Escala/ponto de ${c.colaboradorNome} registrado.` };
        break;
      }

      case 'operacaoAvulsa': {
        // Real stock impact: EntradaManual/Bonificacao adds to Salão/Retaguarda; DevolucaoFornecedor subtracts
        const addr = (
          await db.query<{ id: string }>(
            `select e.id from farmacia.enderecos e
             join farmacia.depositos d on d.id=e.deposito_id
             where e.org_id=$1 and d.loja_id=$2 and d.ativo=true and d.tipo in ('Salão de vendas','Retaguarda','Recebimento')
             order by case d.tipo when 'Salão de vendas' then 1 when 'Retaguarda' then 2 else 3 end
             limit 1`,
            [org, loja],
          )
        ).rows[0];
        ensure(addr, 422, 'Cadastre um endereço ativo na filial antes de movimentar estoque.');

        const lot = (
          await db.query<{ id: string }>(
            `insert into farmacia.lotes (org_id, loja_id, produto_id, numero, validade)
             values ($1,$2,$3,$4,$5)
             on conflict (loja_id, produto_id, numero) do update set numero=excluded.numero
             returning id`,
            [org, loja, c.produtoId, c.loteNumero, c.validade ?? '2028-12-31'],
          )
        ).rows[0];

        if (c.tipo === 'DevolucaoFornecedor') {
          const pos = (
            await db.query<{ id: string; endereco_id: string; fisico: number }>(
              `select p.id, p.endereco_id, p.fisico from farmacia.posicoes p
               join farmacia.enderecos e on e.id=p.endereco_id
               join farmacia.depositos d on d.id=e.deposito_id
               where p.org_id=$1 and d.loja_id=$2 and p.lote_id=$3 and p.fisico >= $4
               limit 1`,
              [org, loja, lot.id, c.quantidade],
            )
          ).rows[0];
          ensure(pos, 422, 'Saldo insuficiente neste lote para devolução ao fornecedor.');
          await db.query('update farmacia.posicoes set fisico=fisico-$1 where id=$2', [c.quantidade, pos.id]);
          await db.query(
            `insert into farmacia.movimentos (org_id, loja_id, lote_id, origem_id, destino_id, quantidade, criado_por)
             values ($1,$2,$3,$4,null,$5,$6)`,
            [org, loja, lot.id, pos.endereco_id, c.quantidade, uid],
          );
        } else {
          await db.query(
            `insert into farmacia.posicoes (org_id, endereco_id, lote_id, fisico)
             values ($1,$2,$3,$4)
             on conflict (endereco_id, lote_id) do update set fisico=farmacia.posicoes.fisico+excluded.fisico`,
            [org, addr.id, lot.id, c.quantidade],
          );
          await db.query(
            `insert into farmacia.movimentos (org_id, loja_id, lote_id, origem_id, destino_id, quantidade, criado_por)
             values ($1,$2,$3,null,$4,$5,$6)`,
            [org, loja, lot.id, addr.id, c.quantidade, uid],
          );
        }

        const row = (
          await db.query<{ id: string }>(
            `insert into farmacia.operacoes_estoque_avulsas
              (org_id, loja_id, tipo, fornecedor_id, produto_id, lote_numero, validade, quantidade, custo_unit_centavos, documento_ref, motivo, criado_por)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning id`,
            [
              org,
              loja,
              c.tipo,
              c.fornecedorId ?? null,
              c.produtoId,
              c.loteNumero,
              c.validade ?? null,
              c.quantidade,
              c.custoUnitCentavos,
              c.documentoRef ?? null,
              c.motivo,
              uid,
            ],
          )
        ).rows[0];
        result = {
          id: row.id,
          resumo:
            c.tipo === 'EntradaManual'
              ? `Entrada manual de ${c.quantidade} un. lançada no estoque.`
              : c.tipo === 'Bonificacao'
                ? `Bonificação/brinde de ${c.quantidade} un. lançada no estoque.`
                : `Devolução de ${c.quantidade} un. ao fornecedor registrada.`,
        };
        break;
      }

      case 'entradaNotaCompleta': {
        const addr = (
          await db.query<{ id: string }>(
            `select e.id from farmacia.enderecos e
             join farmacia.depositos d on d.id=e.deposito_id
             where e.org_id=$1 and d.loja_id=$2 and d.ativo=true and d.tipo in ('Retaguarda','Salão de vendas')
             order by case d.tipo when 'Retaguarda' then 1 else 2 end
             limit 1`,
            [org, loja],
          )
        ).rows[0];
        ensure(addr, 422, 'Cadastre um endereço ativo (Estoque central ou Salão) nesta filial.');

        let totalUn = 0;
        for (const it of c.itens) {
          // 1. Localiza embalagem por EAN ou produto por SKU; se não existir, cria automaticamente
          let emb = (
            await db.query<{ id: string; produto_id: string }>(
              'select id, produto_id from farmacia.embalagens where org_id=$1 and ean=$2 limit 1',
              [org, it.ean],
            )
          ).rows[0];

          let produtoId = emb?.produto_id;
          if (!produtoId) {
            const bySku = (
              await db.query<{ id: string }>(
                'select id from farmacia.produtos where org_id=$1 and sku=$2 limit 1',
                [org, it.codigo],
              )
            ).rows[0];
            if (bySku) {
              produtoId = bySku.id;
            } else {
              const cat =
                it.categoria && ['Medicamento', 'Perfumaria', 'Higiene', 'Correlato'].includes(it.categoria)
                  ? it.categoria
                  : 'Medicamento';
              const created = (
                await db.query<{ id: string }>(
                  `insert into farmacia.produtos
                    (org_id, sku, descricao, fabricante, categoria, unidade, exige_lote, criado_por, custo_medio_centavos, pmc_centavos, ncm, cfop, cst_csosn)
                   values ($1,$2,$3,$4,$5,$6,true,$7,$8,$9,$10,$11,$12) returning id`,
                  [
                    org,
                    it.codigo,
                    it.descricao,
                    c.emitente,
                    cat,
                    it.unidade.toUpperCase(),
                    uid,
                    it.custoLiqCentavos,
                    it.precoVendaCentavos > 0 ? it.precoVendaCentavos : null,
                    it.ncm ?? null,
                    it.cfop ?? '5102',
                    it.cst ?? '102',
                  ],
                )
              ).rows[0];
              produtoId = created.id;
            }
          } else {
            await db.query(
              `update farmacia.produtos
               set custo_medio_centavos=case when $1 > 0 then $1 else custo_medio_centavos end,
                   ncm=coalesce($2, ncm), cfop=coalesce($3, cfop), cst_csosn=coalesce($4, cst_csosn)
               where org_id=$5 and id=$6`,
              [it.custoLiqCentavos, it.ncm ?? null, it.cfop ?? null, it.cst ?? null, org, produtoId],
            );
          }

          if (!emb) {
            emb = (
              await db.query<{ id: string; produto_id: string }>(
                `insert into farmacia.embalagens (org_id, produto_id, ean, fator, embalagem, historico)
                 values ($1,$2,$3,1,$4,'[]'::jsonb)
                 on conflict (org_id, ean) do update set produto_id=excluded.produto_id
                 returning id, produto_id`,
                [org, produtoId, it.ean, it.unidade.toUpperCase()],
              )
            ).rows[0];
          }

          // 2. Cria/atualiza lote e credita estoque físico
          const lot = (
            await db.query<{ id: string }>(
              `insert into farmacia.lotes (org_id, loja_id, produto_id, numero, validade)
               values ($1,$2,$3,$4,$5)
               on conflict (loja_id, produto_id, numero) do update set validade=coalesce(excluded.validade, farmacia.lotes.validade)
               returning id`,
              [org, loja, produtoId, it.lote, it.validade || '2028-12-31'],
            )
          ).rows[0];

          await db.query(
            `insert into farmacia.posicoes (org_id, endereco_id, lote_id, fisico)
             values ($1,$2,$3,$4)
             on conflict (endereco_id, lote_id) do update set fisico=farmacia.posicoes.fisico+excluded.fisico`,
            [org, addr.id, lot.id, it.quantidade],
          );
          await db.query(
            `insert into farmacia.movimentos (org_id, loja_id, lote_id, origem_id, destino_id, quantidade, criado_por)
             values ($1,$2,$3,null,$4,$5,$6)`,
            [org, loja, lot.id, addr.id, it.quantidade, uid],
          );

          // 3. Atualiza ou cria preço de venda ativo no PDV
          if (it.precoVendaCentavos > 0 && emb) {
            await db.query(
              'update farmacia.precos set ativo=false where org_id=$1 and loja_id=$2 and embalagem_id=$3 and ativo',
              [org, loja, emb.id],
            );
            await db.query(
              `insert into farmacia.precos (org_id, loja_id, embalagem_id, valor_centavos, ativo, criado_por, historico)
               values ($1,$2,$3,$4,true,$5,$6::jsonb)`,
              [
                org,
                loja,
                emb.id,
                it.precoVendaCentavos,
                uid,
                JSON.stringify([
                  {
                    valorCentavos: it.precoVendaCentavos,
                    motivo: `Entrada NF ${c.numeroNf} (${c.emitente})`,
                    quando: new Date().toISOString(),
                  },
                ]),
              ],
            );
          }

          await db.query(
            `insert into farmacia.operacoes_estoque_avulsas
              (org_id, loja_id, tipo, produto_id, lote_numero, validade, quantidade, custo_unit_centavos, documento_ref, motivo, criado_por)
             values ($1,$2,'EntradaManual',$3,$4,$5,$6,$7,$8,$9,$10)`,
            [
              org,
              loja,
              produtoId,
              it.lote,
              it.validade || '2028-12-31',
              it.quantidade,
              it.custoLiqCentavos,
              `NF ${c.numeroNf}${c.serieNf ? '/' + c.serieNf : ''}`,
              `Entrada NF-e ${c.numeroNf} · ${c.emitente}`,
              uid,
            ],
          );

          totalUn += it.quantidade;
        }

        result = {
          resumo: `NF ${c.numeroNf} (${c.emitente}) lançada: ${c.itens.length} item(ns), ${totalUn} un. no estoque e preços atualizados no PDV!`,
        };
        break;
      }

      case 'backupBanco': {
        const snap = {
          gerado_em: new Date().toISOString(),
          org_id: org,
          loja_id: loja,
          produtos: (await db.query('select * from farmacia.produtos where org_id=$1', [org])).rows,
          vendas: (await db.query('select * from farmacia.vendas where org_id=$1 and loja_id=$2 order by criado_em desc limit 500', [org, loja])).rows,
          regras_comissao: (await db.query('select * from farmacia.regras_comissao where org_id=$1', [org])).rows,
          politicas_perfil: (await db.query('select * from farmacia.politicas_perfil where org_id=$1', [org])).rows,
        };
        result = { resumo: 'Backup gerado com sucesso.', backup: snap };
        break;
      }
    }

    await db.query(
      'insert into farmacia.idempotencia(org_id,criado_por,operacao,chave,hash_payload,resultado) values($1,$2,$3,$4,$5,$6)',
      [...keys, hash, JSON.stringify(result)],
    );
    await db.query(
      `insert into farmacia.auditoria(org_id,loja_id,ator_id,grupo,entidade,resumo,motivo,request_id)
       values($1,$2,$3,'admin',$4,$5,$6,$7)`,
      [org, loja, uid, c.acao, (result as { resumo?: string })?.resumo ?? c.acao, null, reqId],
    );
    return result;
  });
}
