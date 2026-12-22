import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Check,
  CircleAlert,
  Download,
  Plus,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import type { View } from '@/lib/model';
import { stockPath, type Stock } from '@/lib/stock-model';
import {
  gestaoPaths,
  mayGestao,
  reportsPath,
  type CurveClass,
  type GestaoAction,
  type ReportsView,
} from '@/lib/gestao-model';
import { api, RequestError } from './common';

export const gestaoSections = {
  vendas: { name: 'Vendas e vendedores', icon: TrendingUp },
  curva: { name: 'Curvas ABCDEFZ', icon: BarChart3 },
  faltas: { name: 'Faltas de estoque', icon: AlertTriangle },
  falteiro: { name: 'Falteiro do balcão', icon: AlertTriangle },
  transferencias: { name: 'Transferências', icon: ArrowLeftRight },
  vendedores: { name: 'Códigos de vendedor', icon: UserCheck },
};
export type GestaoSection = keyof typeof gestaoSections;

const CURVES: CurveClass[] = ['A', 'B', 'C', 'D', 'E', 'F', 'Z'];

function money(cents: number) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function when(date: string, v: View) {
  return new Date(date).toLocaleString('pt-BR', {
    timeZone: v.current.fuso,
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

function downloadCSV(filename: string, headers: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const prefix = typeof v === 'string' && /^\s*[=+@-]/.test(v) ? "'" : '';
    return '"' + prefix + String(v).replace(/"/g, '""') + '"';
  };
  const csv = [headers.map(esc).join(';'), ...rows.map((r) => r.map(esc).join(';'))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function GestaoArea({
  view,
  section,
  done,
  expire,
}: {
  view: View;
  section: GestaoSection;
  done: (message: string) => void;
  expire: (message?: string) => void;
}) {
  const role = view.current.perfil;
  const lojaId = view.current.id;
  const [rep, setRep] = useState<ReportsView | null>(null);
  const [stock, setStock] = useState<Stock | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [inicio, setInicio] = useState('');
  const [diaFalteiro, setDiaFalteiro] = useState(() =>
    new Date().toLocaleDateString('sv-SE', { timeZone: view.current.fuso }),
  );
  const [diaCarregado, setDiaCarregado] = useState('');
  const [atualizacao, setAtualizacao] = useState(0);
  const [fim, setFim] = useState('');
  const [vendedorFiltro, setVendedorFiltro] = useState('');
  const [curvaFiltro, setCurvaFiltro] = useState<string>('');
  const [modal, setModal] = useState<'transferir' | 'parametro' | 'vendedor' | null>(null);

  // Form states
  const [origemEnd, setOrigemEnd] = useState('');
  const [destLoja, setDestLoja] = useState('');
  const [destEnd, setDestEnd] = useState('');
  const [loteId, setLoteId] = useState('');
  const [qtd, setQtd] = useState('1');
  const [motivo, setMotivo] = useState('');
  const [prodId, setProdId] = useState('');
  const [minimo, setMinimo] = useState('10');
  const [maximo, setMaximo] = useState('30');
  const [userId, setUserId] = useState('');
  const [codVend, setCodVend] = useState('');

  const buildQuery = useCallback(() => {
    const qs = new URLSearchParams({ lojaId });
    if (inicio) qs.set('inicio', inicio);
    if (fim) qs.set('fim', fim);
    if (section === 'falteiro') qs.set('diaFalteiro', diaFalteiro);
    if (vendedorFiltro.trim()) qs.set('vendedor', vendedorFiltro.trim());
    return qs.toString();
  }, [lojaId, inicio, fim, vendedorFiltro, section, diaFalteiro]);

  const reload = useCallback(async () => {
    try {
      const [r, s] = await Promise.all([
        api<ReportsView>(reportsPath + '?' + buildQuery()),
        api<Stock>(stockPath + '?lojaId=' + lojaId),
      ]);
      setRep(r);
      setStock(s);
      setError('');
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) return expire(e.message);
      setError((e as Error).message);
    }
  }, [buildQuery, lojaId, expire]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api<ReportsView>(reportsPath + '?' + buildQuery()),
      api<Stock>(stockPath + '?lojaId=' + lojaId),
    ])
      .then(([r, s]) => {
        if (!alive) return;
        setRep(r);
        setDiaCarregado(diaFalteiro);
        setStock(s);
        setError('');
      })
      .catch((e: unknown) => {
        if (!alive) return;
        if (e instanceof RequestError && e.status === 401) return expire(e.message);
        setError((e as Error).message);
      });
    return () => {
      alive = false;
    };
  }, [buildQuery, lojaId, expire, diaFalteiro, atualizacao]);

  async function send(acao: GestaoAction, payload: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      const res = await api<{ resumo?: string }>(
        gestaoPaths[acao] + '?lojaId=' + lojaId,
        { acao, ...payload },
        crypto.randomUUID(),
      );
      setModal(null);
      setMotivo('');
      await reload();
      done(res.resumo || 'Operação concluída.');
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) return expire(e.message);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!rep || !stock) {
    return (
      <section className="card directory">
        <div className="empty">Carregando {gestaoSections[section].name.toLowerCase()}…</div>
      </section>
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (modal === 'transferir') {
      const target = rep!.enderecosRede.find((x) => x.etiqueta === destEnd);
      await send('transferir', {
        origemEndereco: origemEnd || stock!.enderecos[0]?.etiqueta,
        destinoLojaId: target?.loja_id || destLoja || lojaId,
        destinoEndereco: destEnd || rep!.enderecosRede[0]?.etiqueta,
        lote: loteId || stock!.lotes[0]?.id,
        quantidade: Number(qtd),
        motivo,
      });
    } else if (modal === 'parametro') {
      await send('parametroEstoque', {
        produto: prodId || stock!.produtos[0]?.id,
        minimo: Number(minimo),
        maximo: Number(maximo),
      });
    } else if (modal === 'vendedor') {
      await send('codigoVendedor', {
        usuarioId: userId || rep!.vendedores[0]?.id,
        codigo: codVend.trim().toUpperCase(),
      });
    }
  }

  const curveRows = curvaFiltro
    ? rep.curvaABCDEFZ.filter((c) => c.curva === curvaFiltro)
    : rep.curvaABCDEFZ;

  return (
    <div>
      <div className="page-heading">
        <div>
          <h1>{gestaoSections[section].name}</h1>
          <p>
            {view.current.empresa} · Filial {view.current.nome}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {section === 'curva' && (
            <button
              className="btn ghost"
              onClick={() =>
                downloadCSV(
                  'curvas-abcdefz.csv',
                  ['Curva', 'SKU', 'Produto', 'Qtd', 'Faturamento', '% Part', '% Acum', 'Estoque'],
                  curveRows.map((c) => [
                    c.curva,
                    c.sku,
                    c.descricao,
                    c.qtd_vendida,
                    (c.faturamento_centavos / 100).toFixed(2),
                    c.participacao_pct,
                    c.acumulado_pct,
                    c.estoque_atual,
                  ]),
                )
              }
            >
              <Download size={15} />
              Exportar CSV
            </button>
          )}
          {section === 'vendas' && (
            <button
              className="btn ghost"
              onClick={() =>
                downloadCSV(
                  'vendas-vendedores.csv',
                  ['Codigo', 'Vendedor', 'Cupons', 'Unidades', 'Total', 'Ticket Medio', '% Part'],
                  rep.vendasPorVendedor.map((v) => [
                    v.vendedor_codigo,
                    v.vendedor_nome,
                    v.cupons,
                    v.unidades,
                    (v.total_centavos / 100).toFixed(2),
                    (v.ticket_medio_centavos / 100).toFixed(2),
                    v.participacao_pct,
                  ]),
                )
              }
            >
              <Download size={15} />
              Exportar CSV
            </button>
          )}
          {section === 'falteiro' && (
            <button className="btn ghost"
              disabled={diaCarregado !== diaFalteiro || !rep.falteiro.length}
              onClick={() => downloadCSV(
                'falteiro-' + diaFalteiro + '.csv',
                ['Filial', 'Dia', 'SKU', 'Produto', 'Registros', 'Unidades', 'Última falta'],
                rep.falteiro.map((f) => [
                  view.current.nome, diaFalteiro, f.sku, f.descricao, f.registros,
                  f.quantidade, when(f.ultimo_registro, view),
                ]),
              )}
            >
              <Download size={15} />
              Exportar CSV
            </button>
          )}
          {section === 'faltas' && (
            <button
              className="btn ghost"
              onClick={() =>
                downloadCSV(
                  'faltas-estoque.csv',
                  ['SKU', 'Produto', 'Situacao', 'Estoque', 'Minimo', 'Maximo', 'Em Transito', 'Perdidas', 'Sugestao'],
                  rep.faltas.map((f) => [
                    f.sku,
                    f.descricao,
                    f.situacao,
                    f.estoque_atual,
                    f.minimo,
                    f.maximo,
                    f.a_caminho,
                    f.demandas_perdidas,
                    f.sugestao_compra,
                  ]),
                )
              }
            >
              <Download size={15} />
              Exportar CSV
            </button>
          )}
          {section === 'faltas' && mayGestao(role, 'parametroEstoque') && (
            <button
              className="btn primary"
              onClick={() => {
                setProdId(stock.produtos[0]?.id || '');
                setMinimo('10');
                setMaximo('30');
                setModal('parametro');
              }}
            >
              <Plus />
              Definir mínimo / máximo
            </button>
          )}
          {section === 'transferencias' && mayGestao(role, 'transferir') && (
            <button
              className="btn primary"
              onClick={() => {
                const firstSrc =
                  stock.enderecos.find((e) => e.tipo === 'Retaguarda')?.etiqueta ||
                  stock.enderecos.find((e) => e.tipo !== 'Recebimento' && e.tipo !== 'Quarentena')?.etiqueta ||
                  stock.enderecos[0]?.etiqueta ||
                  '';
                const firstDst = rep.enderecosRede.find((x) => x.etiqueta !== firstSrc) || rep.enderecosRede[0];
                setOrigemEnd(firstSrc);
                setDestLoja(firstDst?.loja_id || lojaId);
                setDestEnd(firstDst?.etiqueta || '');
                setLoteId(stock.lotes[0]?.id || '');
                setQtd('1');
                setMotivo('Transferência entre unidades');
                setModal('transferir');
              }}
            >
              <Plus />
              Nova transferência
            </button>
          )}
          {section === 'vendedores' && mayGestao(role, 'codigoVendedor') && (
            <button
              className="btn primary"
              onClick={() => {
                setUserId(rep.vendedores[0]?.id || '');
                setCodVend(rep.vendedores[0]?.codigo_vendedor || 'V001');
                setModal('vendedor');
              }}
            >
              <Plus />
              Definir código de vendedor
            </button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="warning">
          <CircleAlert />
          {error}
        </p>
      )}

      {(section === 'vendas' || section === 'curva') && (
        <section className="card directory" style={{ marginBottom: 16 }}>
          <div className="filters" style={{ flexWrap: 'wrap', gap: 12 }}>
            <label className="field" style={{ minWidth: 150 }}>
              <span>Início</span>
              <input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
            </label>
            <label className="field" style={{ minWidth: 150 }}>
              <span>Fim</span>
              <input type="date" value={fim} onChange={(e) => setFim(e.target.value)} />
            </label>
            {section === 'vendas' && (
              <label className="field" style={{ minWidth: 180 }}>
                <span>Código do vendedor</span>
                <input
                  placeholder="Ex.: V001"
                  value={vendedorFiltro}
                  onChange={(e) => setVendedorFiltro(e.target.value)}
                />
              </label>
            )}
            <button className="btn ghost" onClick={() => reload()} disabled={busy}>
              Atualizar relatório
            </button>
          </div>
        </section>
      )}

      {section === 'vendas' && (
        <>
          <div className="metrics">
            <div className="card kpi">
              <span>
                <small>Faturamento geral</small>
                <strong>{money(rep.resumoVendas.total_centavos)}</strong>
              </span>
            </div>
            <div className="card kpi">
              <span>
                <small>Cupons concluídos</small>
                <strong>{rep.resumoVendas.cupons}</strong>
              </span>
            </div>
            <div className="card kpi">
              <span>
                <small>Unidades vendidas</small>
                <strong>{rep.resumoVendas.unidades}</strong>
              </span>
            </div>
            <div className="card kpi">
              <span>
                <small>Ticket médio</small>
                <strong>{money(rep.resumoVendas.ticket_medio_centavos)}</strong>
              </span>
            </div>
          </div>

          <section className="card directory" style={{ marginBottom: 16 }}>
            <div className="card-heading">
              <h2>Vendas por código de vendedor</h2>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Vendedor</th>
                    <th>Cupons</th>
                    <th>Unidades</th>
                    <th>Total vendido</th>
                    <th>Ticket médio</th>
                    <th>Participação</th>
                  </tr>
                </thead>
                <tbody>
                  {rep.vendasPorVendedor.map((v) => (
                    <tr key={v.vendedor_codigo}>
                      <td>
                        <span className="mark good">{v.vendedor_codigo}</span>
                      </td>
                      <td>
                        <strong>{v.vendedor_nome}</strong>
                      </td>
                      <td>{v.cupons}</td>
                      <td>{v.unidades}</td>
                      <td>
                        <strong>{money(v.total_centavos)}</strong>
                      </td>
                      <td>{money(v.ticket_medio_centavos)}</td>
                      <td>{v.participacao_pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rep.vendasPorVendedor.length && (
                <div className="empty">Nenhuma venda concluída no período selecionado.</div>
              )}
            </div>
          </section>

          <section className="card directory">
            <div className="card-heading">
              <h2>Vendas gerais (detalhado)</h2>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Cupom</th>
                    <th>Código vendedor</th>
                    <th>Vendedor</th>
                    <th>Unidades</th>
                    <th>Desconto</th>
                    <th>Total</th>
                    <th>Data/Hora</th>
                  </tr>
                </thead>
                <tbody>
                  {rep.vendasGerais.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <strong>#{v.numero}</strong>
                      </td>
                      <td>
                        <span className="mark">{v.vendedor_codigo}</span>
                      </td>
                      <td>{v.vendedor_nome}</td>
                      <td>{v.itens_qtd}</td>
                      <td>{money(v.desconto_centavos)}</td>
                      <td>
                        <strong>{money(v.total_centavos)}</strong>
                      </td>
                      <td>{when(v.criado_em, view)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rep.vendasGerais.length && <div className="empty">Sem cupons no período.</div>}
            </div>
          </section>
        </>
      )}

      {section === 'curva' && (
        <section className="card directory">
          <div className="tabs" style={{ flexWrap: 'wrap' }}>
            <button className={curvaFiltro === '' ? 'on' : ''} onClick={() => setCurvaFiltro('')}>
              Todas ({rep.curvaABCDEFZ.length})
            </button>
            {CURVES.map((c) => (
              <button key={c} className={curvaFiltro === c ? 'on' : ''} onClick={() => setCurvaFiltro(c)}>
                Curva {c} ({rep.resumoCurva[c].produtos})
              </button>
            ))}
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Curva</th>
                  <th>Produto</th>
                  <th>Qtd. vendida</th>
                  <th>Faturamento</th>
                  <th>% Part.</th>
                  <th>% Acum.</th>
                  <th>Estoque atual</th>
                </tr>
              </thead>
              <tbody>
                {curveRows.map((c) => (
                  <tr key={c.produto_id}>
                    <td>
                      <span className={'mark ' + (['A', 'B', 'C'].includes(c.curva) ? 'good' : '')}>
                        {c.curva}
                      </span>
                    </td>
                    <td>
                      <strong>{c.descricao}</strong>
                      <small>
                        {c.sku} · {c.categoria}
                      </small>
                    </td>
                    <td>{c.qtd_vendida}</td>
                    <td>
                      <strong>{money(c.faturamento_centavos)}</strong>
                    </td>
                    <td>{c.participacao_pct}%</td>
                    <td>{c.acumulado_pct}%</td>
                    <td>{c.estoque_atual}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!curveRows.length && <div className="empty">Nenhum produto nesta faixa de curva.</div>}
          </div>
        </section>
      )}

      {section === 'falteiro' && (
        <section className="card directory">
          <div className="filters">
            <label className="field">
              <span>Dia das faltas</span>
              <input type="date" value={diaFalteiro}
                onChange={(e) => { if (e.target.value) setDiaFalteiro(e.target.value); }} />
            </label>
            <button className="btn ghost" onClick={() => setAtualizacao((n) => n + 1)}>
              Atualizar relatório
            </button>
          </div>
          {diaCarregado !== diaFalteiro ? (
            <div className="empty">{error ? 'Dia indisponível.' : 'Buscando faltas…'}</div>
          ) : rep.falteiro.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr><th>Produto</th><th>Registros</th><th>Unidades solicitadas</th><th>Última falta</th></tr>
                </thead>
                <tbody>
                  {rep.falteiro.map((f) => (
                    <tr key={f.sku}>
                      <td><strong>{f.descricao}</strong><small>{f.sku}</small></td>
                      <td>{f.registros}</td>
                      <td><strong>{f.quantidade} un</strong></td>
                      <td>{when(f.ultimo_registro, view)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty">Nenhuma falta registrada no balcão desta filial no dia selecionado.</div>
          )}
        </section>
      )}

      {section === 'faltas' && (
        <section className="card directory">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Produto</th>
                  <th>Situação</th>
                  <th>Estoque atual</th>
                  <th>Mín / Máx</th>
                  <th>Em trânsito</th>
                  <th>Demandas perdidas</th>
                  <th>Sugestão de compra</th>
                </tr>
              </thead>
              <tbody>
                {rep.faltas.map((f) => (
                  <tr key={f.produto_id}>
                    <td>
                      <strong>{f.descricao}</strong>
                      <small>{f.sku}</small>
                    </td>
                    <td>
                      <span className="mark">{f.situacao}</span>
                    </td>
                    <td>
                      <strong>{f.estoque_atual}</strong>
                    </td>
                    <td>
                      {f.minimo} / {f.maximo}
                    </td>
                    <td>{f.a_caminho}</td>
                    <td>{f.demandas_perdidas}</td>
                    <td>
                      <strong>{f.sugestao_compra} un</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!rep.faltas.length && (
              <div className="empty">Nenhuma falta de estoque identificada nesta filial.</div>
            )}
          </div>
        </section>
      )}

      {section === 'transferencias' && (
        <section className="card directory">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Produto / Lote</th>
                  <th>Origem</th>
                  <th>Destino</th>
                  <th>Qtd. (Rec/Env)</th>
                  <th>Situação</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {rep.transferencias.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <strong>#{t.numero}</strong>
                      <small>{when(t.criado_em, view)}</small>
                    </td>
                    <td>
                      <strong>{t.descricao}</strong>
                      <small>
                        {t.sku} · Lote {t.lote}
                      </small>
                    </td>
                    <td>
                      {t.origem_loja}
                      <small>{t.origem_etiqueta}</small>
                    </td>
                    <td>
                      {t.destino_loja}
                      <small>{t.destino_etiqueta}</small>
                    </td>
                    <td>
                      {t.recebido} / {t.quantidade}
                    </td>
                    <td>
                      <span className={'mark ' + (t.estado === 'Recebida' ? 'good' : '')}>{t.estado}</span>
                    </td>
                    <td>
                      {t.destino_loja_id === lojaId &&
                        ['Em trânsito', 'Parcial'].includes(t.estado) &&
                        mayGestao(role, 'receberTransferencia') && (
                          <button
                            className="btn primary"
                            disabled={busy}
                            onClick={() =>
                              send('receberTransferencia', {
                                transferencia: t.id,
                                quantidade: t.quantidade - t.recebido,
                                motivo: 'Recebimento conferido no destino',
                              })
                            }
                          >
                            Receber ({t.quantidade - t.recebido})
                          </button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!rep.transferencias.length && (
              <div className="empty">Nenhuma transferência registrada para esta filial.</div>
            )}
          </div>
        </section>
      )}

      {section === 'vendedores' && (
        <section className="card directory">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Código do vendedor</th>
                  <th>Nome</th>
                  <th>E-mail</th>
                </tr>
              </thead>
              <tbody>
                {rep.vendedores.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <span className="mark good">{u.codigo_vendedor || 'Sem código'}</span>
                    </td>
                    <td>
                      <strong>{u.nome}</strong>
                    </td>
                    <td>{u.email}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {modal && (
        <div className="backdrop">
          <form className="dialog" role="dialog" aria-modal="true" onSubmit={onSubmit}>
            <div className="dialog-head">
              <h2>
                {modal === 'transferir' && 'Nova transferência'}
                {modal === 'parametro' && 'Parâmetros de falta (Mín / Máx)'}
                {modal === 'vendedor' && 'Definir código de vendedor'}
              </h2>
              <button type="button" className="icon-btn" onClick={() => setModal(null)}>
                <X />
              </button>
            </div>
            <div className="dialog-body">
              {modal === 'transferir' && (
                <>
                  <label className="field">
                    <span>Endereço de origem</span>
                    <select value={origemEnd} onChange={(e) => setOrigemEnd(e.target.value)}>
                      {stock.enderecos
                        .filter((e) => e.tipo !== 'Recebimento' && e.tipo !== 'Quarentena')
                        .map((e) => (
                          <option key={e.id} value={e.etiqueta}>
                            {view.current.nome} - {e.deposito}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Lote</span>
                    <select value={loteId} onChange={(e) => setLoteId(e.target.value)}>
                      {stock.lotes.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.numero} · {l.descricao}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Endereço de destino (mesma filial ou outra filial)</span>
                    <select
                      value={destEnd}
                      onChange={(e) => {
                        setDestEnd(e.target.value);
                        const found = rep.enderecosRede.find((x) => x.etiqueta === e.target.value);
                        if (found) setDestLoja(found.loja_id);
                      }}
                    >
                      {rep.enderecosRede.map((e) => (
                        <option key={e.id} value={e.etiqueta}>
                          {e.loja_nome} - {e.deposito}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Quantidade</span>
                    <input type="number" min={1} value={qtd} onChange={(e) => setQtd(e.target.value)} required />
                  </label>
                  <label className="field">
                    <span>Motivo</span>
                    <input value={motivo} onChange={(e) => setMotivo(e.target.value)} required />
                  </label>
                </>
              )}
              {modal === 'parametro' && (
                <>
                  <label className="field">
                    <span>Produto</span>
                    <select value={prodId} onChange={(e) => setProdId(e.target.value)}>
                      {stock.produtos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} · {p.descricao}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Estoque mínimo</span>
                    <input
                      type="number"
                      min={0}
                      value={minimo}
                      onChange={(e) => setMinimo(e.target.value)}
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Estoque máximo</span>
                    <input
                      type="number"
                      min={0}
                      value={maximo}
                      onChange={(e) => setMaximo(e.target.value)}
                      required
                    />
                  </label>
                </>
              )}
              {modal === 'vendedor' && (
                <>
                  <label className="field">
                    <span>Usuário</span>
                    <select value={userId} onChange={(e) => setUserId(e.target.value)}>
                      {rep.vendedores.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.nome} ({u.email})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Código de vendedor (ex.: V001)</span>
                    <input value={codVend} onChange={(e) => setCodVend(e.target.value)} required />
                  </label>
                </>
              )}
            </div>
            <div className="dialog-foot">
              <button type="button" className="btn ghost" onClick={() => setModal(null)}>
                Cancelar
              </button>
              <button type="submit" className="btn primary" disabled={busy}>
                <Check />
                Confirmar
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
