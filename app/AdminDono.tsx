'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Award,
  Calculator,
  DatabaseBackup,
  Download,
  ShieldAlert,
  SlidersHorizontal,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { View } from '@/lib/model';
import {
  adminDonoPaths,
  adminDonoViewPath,
  type AdminDonoAction,
  type AdminDonoData,
  type PoliticaPerfilRow,
} from '@/lib/admin-dono-model';
import { api, RequestError } from './common';

export const adminDonoSections = {
  executivo: { title: 'Dashboard & Exceções', icon: TrendingUp },
  comissoes: { title: 'Comissões & Metas', icon: Award },
  politicas: { title: 'Permissões & Regras', icon: SlidersHorizontal },
  simulador: { title: 'Preços & Simulador', icon: Calculator },
  orcamento: { title: 'Orçamento & Verba', icon: Wallet },
} as const;

export type AdminDonoSection = keyof typeof adminDonoSections;

function money(c: number) {
  return (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export default function AdminDono({
  section,
  view,
  done,
  expire,
}: {
  section: AdminDonoSection;
  view: View;
  done: (m: string) => void;
  expire: (m: string) => void;
}) {
  const lojaId = view.current.id;
  const [data, setData] = useState<AdminDonoData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Nova regra de comissão (por Produto, Categoria, Vendedor ou Spiff!)
  const [rNome, setRNome] = useState('');
  const [rEscopo, setREscopo] = useState<'Produto' | 'Categoria' | 'Vendedor' | 'Spiff'>('Produto');
  const [rProdId, setRProdId] = useState('');
  const [rCat, setRCat] = useState('Medicamento');
  const [rVendId, setRVendId] = useState('');
  const [rBase, setRBase] = useState<'Liquida' | 'Margem'>('Liquida');
  const [rPct, setRPct] = useState('5');
  const [rFixo, setRFixo] = useState('0.00');
  const [rF80, setRF80] = useState('0');
  const [rF100, setRF100] = useState('0');
  const [rIni, setRIni] = useState('');
  const [rFim, setRFim] = useState('');

  // Meta vendedor & Vale
  const [mVendId, setMVendId] = useState('');
  const [mValor, setMValor] = useState('15000.00');
  const [mItens, setMItens] = useState('300');
  const [vVendId, setVVendId] = useState('');
  const [vTipo, setVTipo] = useState<'Vale' | 'Fechamento'>('Vale');
  const [vValor, setVValor] = useState('200.00');
  const [vObs, setVObs] = useState('');

  // Reajuste em massa & Simulador
  const [rejCat, setRejCat] = useState('');
  const [rejPct, setRejPct] = useState('5');
  const [rejPmc, setRejPmc] = useState(true);
  const [rejMotivo, setRejMotivo] = useState('Ajuste de tabela');
  const [simCat, setSimCat] = useState('');
  const [simBaixaPct, setSimBaixaPct] = useState(5);

  // Orçamento / Verba de compras
  const [orcTipo, setOrcTipo] = useState<'Despesa' | 'VerbaCompra'>('VerbaCompra');
  const [orcCat, setOrcCat] = useState('Compras Gerais do Mês');
  const [orcVal, setOrcVal] = useState('50000.00');

  const load = useCallback(async () => {
    try {
      const res = await api<AdminDonoData>(`${adminDonoViewPath}?lojaId=${lojaId}`);
      setData(res);
      if (res.produtos.length) setRProdId((cur) => cur || res.produtos[0].id);
      if (res.vendedores.length) {
        setMVendId((cur) => cur || res.vendedores[0].id);
        setVVendId((cur) => cur || res.vendedores[0].id);
      }
      if (res.simulacaoCategorias.length) {
        setSimCat((cur) => cur || res.simulacaoCategorias[0].categoria);
      }
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) return expire(e.message);
      setError((e as Error).message);
    }
  }, [lojaId, expire]);

  useEffect(() => {
    let active = true;
    api<AdminDonoData>(`${adminDonoViewPath}?lojaId=${lojaId}`)
      .then((res) => {
        if (!active) return;
        setData(res);
        if (res.produtos.length) setRProdId((cur) => cur || res.produtos[0].id);
        if (res.vendedores.length) {
          setMVendId((cur) => cur || res.vendedores[0].id);
          setVVendId((cur) => cur || res.vendedores[0].id);
        }
        if (res.simulacaoCategorias.length) {
          setSimCat((cur) => cur || res.simulacaoCategorias[0].categoria);
        }
      })
      .catch((e) => {
        if (!active) return;
        if (e instanceof RequestError && e.status === 401) return expire(e.message);
        setError((e as Error).message);
      });
    return () => {
      active = false;
    };
  }, [lojaId, expire]);

  async function send<T = { resumo?: string }>(acao: AdminDonoAction, body: Record<string, unknown>, okMsg?: string) {
    setBusy(true);
    setError('');
    try {
      const res = await api<T & { resumo?: string }>(
        `${adminDonoPaths[acao]}?lojaId=${lojaId}`,
        { acao, ...body },
        crypto.randomUUID(),
      );
      done(okMsg || res.resumo || 'Operação concluída.');
      await load();
      return res;
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) return expire(e.message);
      setError((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function baixarBackup() {
    const res = await send<{ backup?: unknown }>('backupBanco', {}, 'Backup do banco gerado!');
    if (!res?.backup) return;
    const blob = new Blob([JSON.stringify(res.backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `notzfarma-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportarExcecoesCsv() {
    if (!data) return;
    const rows = [
      ['Tipo', 'Quando', 'Operador', 'Valor', 'Detalhe'],
      ...data.excecoes.map((e) => [e.tipo, e.quando, e.operador, (e.valor_centavos / 100).toFixed(2), e.detalhe]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(';')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `excecoes-${data.competencia}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!data) return <div className="empty">Carregando painel exclusivo do administrador...</div>;

  return (
    <div className="stack">
      {error && <div className="warning" role="alert">{error}</div>}

      {section === 'executivo' && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <h2 style={{ margin: 0 }}>Dashboard do Dia · {view.current.nome}</h2>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn ghost" onClick={exportarExcecoesCsv}>
                <Download size={14} /> Exportar Exceções (CSV)
              </button>
              <button type="button" className="btn primary" disabled={busy} onClick={baixarBackup}>
                <DatabaseBackup size={14} /> Backup do Banco
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
            <div className="card">
              <small>Vendas Hoje</small>
              <strong style={{ fontSize: 22 }}>{data.dashboardDia.vendasHoje}</strong>
            </div>
            <div className="card">
              <small>Faturamento Hoje</small>
              <strong style={{ fontSize: 22 }}>{money(data.dashboardDia.faturamentoHojeCentavos)}</strong>
            </div>
            <div className="card">
              <small>Margem Estimada Hoje</small>
              <strong style={{ fontSize: 22, color: '#0b6b43' }}>{money(data.dashboardDia.margemHojeCentavos)}</strong>
            </div>
            <div className="card">
              <small>Ticket Médio</small>
              <strong style={{ fontSize: 22 }}>{money(data.dashboardDia.ticketMedioCentavos)}</strong>
            </div>
            <div className="card">
              <small>Desconto Médio</small>
              <strong style={{ fontSize: 22 }}>{data.dashboardDia.descontoMedioPct}%</strong>
            </div>
            <div className="card">
              <small>Itens / Venda</small>
              <strong style={{ fontSize: 22 }}>{data.dashboardDia.itensPorVenda}</strong>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 12 }}>
            <section className="card">
              <h3>Mais Vendidos (Mês)</h3>
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Produto</th><th>Qtd</th><th>Receita</th><th>Lucro</th></tr></thead>
                  <tbody>
                    {data.dashboardDia.maisVendidos.map((p) => (
                      <tr key={p.produto_id}>
                        <td><strong>{p.descricao}</strong></td>
                        <td>{p.qtd}</td>
                        <td>{money(p.receita)}</td>
                        <td>{money(p.lucro)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!data.dashboardDia.maisVendidos.length && <div className="empty">Sem vendas concluídas neste mês.</div>}
              </div>
            </section>
            <section className="card">
              <h3>Mais Lucrativos (Mês)</h3>
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Produto</th><th>Lucro</th><th>Receita</th><th>Qtd</th></tr></thead>
                  <tbody>
                    {data.dashboardDia.maisLucrativos.map((p) => (
                      <tr key={p.produto_id}>
                        <td><strong>{p.descricao}</strong></td>
                        <td style={{ color: '#0b6b43', fontWeight: 700 }}>{money(p.lucro)}</td>
                        <td>{money(p.receita)}</td>
                        <td>{p.qtd}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!data.dashboardDia.maisLucrativos.length && <div className="empty">Sem vendas concluídas neste mês.</div>}
              </div>
            </section>
          </div>

          <section className="card">
            <h3><ShieldAlert size={16} /> Relatório de Exceções (Cancelamentos, Descontos Altos e Sangrias)</h3>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Tipo</th><th>Quando</th><th>Operador</th><th>Valor</th><th>Detalhe</th></tr></thead>
                <tbody>
                  {data.excecoes.map((ex) => (
                    <tr key={ex.id}>
                      <td><span className="mark bad">{ex.tipo}</span></td>
                      <td>{new Date(ex.quando).toLocaleString('pt-BR')}</td>
                      <td>{ex.operador}</td>
                      <td><strong>{money(ex.valor_centavos)}</strong></td>
                      <td>{ex.detalhe}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!data.excecoes.length && <div className="empty">Nenhuma exceção registrada.</div>}
            </div>
          </section>
        </>
      )}

      {section === 'comissoes' && (
        <>
          <section className="card">
            <h3>Nova Regra de Comissão (por Produto/Item, Categoria, Vendedor ou Campanha Spiff)</h3>
            <form
              style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}
              onSubmit={async (e: FormEvent) => {
                e.preventDefault();
                await send('regraComissao', {
                  nome: rNome,
                  escopo: rEscopo,
                  produtoId: rEscopo === 'Produto' || rEscopo === 'Spiff' ? (rProdId || undefined) : undefined,
                  categoria: rEscopo === 'Categoria' ? rCat : undefined,
                  vendedorId: rVendId || undefined,
                  baseCalculo: rBase,
                  percentual: Number(rPct.replace(',', '.')) || 0,
                  valorFixoCentavos: Math.round(Number(rFixo.replace(',', '.')) * 100) || 0,
                  faixa80Pct: Number(rF80.replace(',', '.')) || 0,
                  faixa100Pct: Number(rF100.replace(',', '.')) || 0,
                  inicio: rIni || undefined,
                  fim: rFim || undefined,
                });
                setRNome('');
              }}
            >
              <label className="field">
                <span>Nome da Regra</span>
                <input
                  value={rNome}
                  onChange={(e) => setRNome(e.target.value)}
                  placeholder="Ex.: Comissão Dipirona 1g ou Perfumaria 8%"
                  required
                />
              </label>
              <label className="field">
                <span>Aplicar em</span>
                <select value={rEscopo} onChange={(e) => setREscopo(e.target.value as typeof rEscopo)}>
                  <option value="Produto">Produto / Item específico</option>
                  <option value="Categoria">Categoria (ex.: Perfumaria)</option>
                  <option value="Vendedor">Vendedor (faixas de meta)</option>
                  <option value="Spiff">Campanha Spiff (bônus extra)</option>
                </select>
              </label>
              {(rEscopo === 'Produto' || rEscopo === 'Spiff') && (
                <label className="field">
                  <span>Produto</span>
                  <select value={rProdId} onChange={(e) => setRProdId(e.target.value)}>
                    {data.produtos.map((p) => (
                      <option key={p.id} value={p.id}>{p.descricao}</option>
                    ))}
                  </select>
                </label>
              )}
              {rEscopo === 'Categoria' && (
                <label className="field">
                  <span>Categoria</span>
                  <select value={rCat} onChange={(e) => setRCat(e.target.value)}>
                    <option value="Medicamento">Medicamento</option>
                    <option value="Perfumaria">Perfumaria</option>
                    <option value="Higiene">Higiene</option>
                    <option value="Correlato">Correlato</option>
                  </select>
                </label>
              )}
              <label className="field">
                <span>Vendedor (vazio = todos)</span>
                <select value={rVendId} onChange={(e) => setRVendId(e.target.value)}>
                  <option value="">Todos os vendedores</option>
                  {data.vendedores.map((v) => (
                    <option key={v.id} value={v.id}>{v.nome}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Calcular sobre</span>
                <select value={rBase} onChange={(e) => setRBase(e.target.value as typeof rBase)}>
                  <option value="Liquida">Venda Líquida (após desconto)</option>
                  <option value="Margem">Margem de Lucro</option>
                </select>
              </label>
              <label className="field">
                <span>Comissão (%)</span>
                <input value={rPct} onChange={(e) => setRPct(e.target.value)} />
              </label>
              <label className="field">
                <span>Bônus Fixo / un. (R$)</span>
                <input value={rFixo} onChange={(e) => setRFixo(e.target.value)} />
              </label>
              {rEscopo === 'Vendedor' && (
                <>
                  <label className="field">
                    <span>Bônus Meta 80% (+%)</span>
                    <input value={rF80} onChange={(e) => setRF80(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>Bônus Meta 100% (+%)</span>
                    <input value={rF100} onChange={(e) => setRF100(e.target.value)} />
                  </label>
                </>
              )}
              <label className="field"><span>Início (opc.)</span><input type="date" value={rIni} onChange={(e) => setRIni(e.target.value)} /></label>
              <label className="field"><span>Fim (opc.)</span><input type="date" value={rFim} onChange={(e) => setRFim(e.target.value)} /></label>
              <div style={{ alignSelf: 'end' }}>
                <button type="submit" className="btn primary" disabled={busy}>Criar Regra</button>
              </div>
            </form>

            {data.regrasComissao.length > 0 && (
              <div className="table-scroll" style={{ marginTop: 14 }}>
                <table>
                  <thead>
                    <tr><th>Regra</th><th>Escopo</th><th>Alvo</th><th>Base</th><th>% / Fixo</th><th>Ação</th></tr>
                  </thead>
                  <tbody>
                    {data.regrasComissao.map((r) => (
                      <tr key={r.id}>
                        <td><strong>{r.nome}</strong></td>
                        <td><span className="mark">{r.escopo}</span></td>
                        <td>{r.produto_nome || r.categoria || r.vendedor_nome || 'Todos'}</td>
                        <td>{r.base_calculo}</td>
                        <td>
                          {r.percentual}% {r.valor_fixo_centavos > 0 ? `+ ${money(r.valor_fixo_centavos)}/un` : ''}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn ghost"
                            disabled={busy}
                            onClick={() => send('excluirRegraComissao', { id: r.id })}
                          >
                            Remover
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <h3>Ranking, Metas e Extrato de Comissões ({data.competencia})</h3>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Vendedor</th>
                    <th>Vendas / Itens</th>
                    <th>Ticket Médio</th>
                    <th>Venda Líq.</th>
                    <th>Meta / Ating.</th>
                    <th>Comissão</th>
                    <th>Estornos</th>
                    <th>Vales</th>
                    <th>Saldo a Pagar</th>
                  </tr>
                </thead>
                <tbody>
                  {data.vendedores.map((v) => (
                    <tr key={v.id}>
                      <td><strong>{v.nome}</strong> {v.codigo_vendedor ? `(${v.codigo_vendedor})` : ''}</td>
                      <td>{v.vendas_qtd} / {v.itens_qtd} ({v.itens_por_venda}/v)</td>
                      <td>{money(v.ticket_medio_centavos)}</td>
                      <td>{money(v.venda_liquida_centavos)}</td>
                      <td>{v.meta_mensal_centavos > 0 ? `${money(v.meta_mensal_centavos)} (${v.atingimento_pct}%)` : '—'}</td>
                      <td style={{ color: '#0b6b43', fontWeight: 700 }}>{money(v.comissao_calculada_centavos)}</td>
                      <td style={{ color: '#a31b1b' }}>{money(v.estornos_centavos)}</td>
                      <td>{money(v.vales_centavos)}</td>
                      <td><strong>{money(v.saldo_pagar_centavos)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 12 }}>
            <section className="card">
              <h3>Definir Meta Mensal do Vendedor</h3>
              <form
                style={{ display: 'grid', gap: 10 }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  await send('metaVendedor', {
                    vendedorId: mVendId,
                    metaMensalCentavos: Math.round(Number(mValor.replace(',', '.')) * 100) || 0,
                    metaItens: Number(mItens) || 0,
                  });
                }}
              >
                <label className="field">
                  <span>Vendedor</span>
                  <select value={mVendId} onChange={(e) => setMVendId(e.target.value)}>
                    {data.vendedores.map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}
                  </select>
                </label>
                <div className="pair">
                  <label className="field"><span>Meta em R$</span><input value={mValor} onChange={(e) => setMValor(e.target.value)} /></label>
                  <label className="field"><span>Meta em Itens</span><input type="number" value={mItens} onChange={(e) => setMItens(e.target.value)} /></label>
                </div>
                <button type="submit" className="btn primary" disabled={busy}>Salvar Meta</button>
              </form>
            </section>

            <section className="card">
              <h3>Lançar Adiantamento (Vale) ou Fechamento</h3>
              <form
                style={{ display: 'grid', gap: 10 }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  await send('valeComissao', {
                    vendedorId: vVendId,
                    competencia: data.competencia,
                    tipo: vTipo,
                    valorCentavos: Math.round(Number(vValor.replace(',', '.')) * 100) || 100,
                    observacao: vObs || undefined,
                  });
                  setVObs('');
                }}
              >
                <div className="pair">
                  <label className="field">
                    <span>Vendedor</span>
                    <select value={vVendId} onChange={(e) => setVVendId(e.target.value)}>
                      {data.vendedores.map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Tipo</span>
                    <select value={vTipo} onChange={(e) => setVTipo(e.target.value as typeof vTipo)}>
                      <option value="Vale">Adiantamento (Vale)</option>
                      <option value="Fechamento">Fechamento Mensal</option>
                    </select>
                  </label>
                </div>
                <div className="pair">
                  <label className="field"><span>Valor (R$)</span><input value={vValor} onChange={(e) => setVValor(e.target.value)} /></label>
                  <label className="field"><span>Observação</span><input value={vObs} onChange={(e) => setVObs(e.target.value)} /></label>
                </div>
                <button type="submit" className="btn primary" disabled={busy}>Registrar Lançamento</button>
              </form>
            </section>
          </div>
        </>
      )}

      {section === 'politicas' && (
        <section className="card">
          <h3>Políticas de Permissão e Limites por Perfil</h3>
          <p style={{ marginTop: 0, opacity: 0.8 }}>
            Defina exatamente quem pode dar desconto acima de X%, fazer sangria, cancelar venda, alterar preço, ajustar estoque ou ver custo/margem.
          </p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Perfil</th>
                  <th>Desc. Máx (%)</th>
                  <th>Sangria Máx (R$)</th>
                  <th>Cancelar</th>
                  <th>Alt. Preço</th>
                  <th>Ajust. Estoque</th>
                  <th>Ver Custo</th>
                  <th>Bloq. (min)</th>
                  <th>Salvar</th>
                </tr>
              </thead>
              <tbody>
                {data.politicas.map((pol) => (
                  <PolicyRow key={pol.perfil} pol={pol} busy={busy} onSave={(p) => send('salvarPolitica', p)} />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {section === 'simulador' && (
        <>
          <section className="card">
            <h3>Reajuste de Preço em Massa (com Proteção de PMC)</h3>
            <form
              style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}
              onSubmit={async (e) => {
                e.preventDefault();
                await send('reajusteMassa', {
                  categoria: rejCat || undefined,
                  percentual: Number(rejPct.replace(',', '.')) || 0,
                  respeitarPmc: rejPmc,
                  motivo: rejMotivo,
                });
              }}
            >
              <label className="field">
                <span>Categoria</span>
                <select value={rejCat} onChange={(e) => setRejCat(e.target.value)}>
                  <option value="">Todas as categorias</option>
                  <option value="Medicamento">Medicamento</option>
                  <option value="Perfumaria">Perfumaria</option>
                  <option value="Higiene">Higiene</option>
                  <option value="Correlato">Correlato</option>
                </select>
              </label>
              <label className="field">
                <span>Percentual (% ex.: 5 ou -10)</span>
                <input value={rejPct} onChange={(e) => setRejPct(e.target.value)} required />
              </label>
              <label className="field">
                <span>Motivo</span>
                <input value={rejMotivo} onChange={(e) => setRejMotivo(e.target.value)} required />
              </label>
              <label className="check" style={{ alignSelf: 'end', paddingBottom: 8 }}>
                <input type="checkbox" checked={rejPmc} onChange={(e) => setRejPmc(e.target.checked)} />
                Respeitar teto PMC
              </label>
              <div style={{ alignSelf: 'end' }}>
                <button type="submit" className="btn primary" disabled={busy}>Aplicar Reajuste</button>
              </div>
            </form>
          </section>

          <section className="card">
            <h3>Simulador de Impacto na Margem (&quot;Se eu baixar X% neste grupo, quanto perco?&quot;)</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 14 }}>
              <label className="field">
                <span>Categoria / Grupo</span>
                <select value={simCat} onChange={(e) => setSimCat(e.target.value)}>
                  {data.simulacaoCategorias.map((c) => (
                    <option key={c.categoria} value={c.categoria}>
                      {c.categoria} ({c.produtos} produtos)
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Simular desconto / queda de preço ({simBaixaPct}%)</span>
                <input
                  type="range"
                  min={1}
                  max={35}
                  value={simBaixaPct}
                  onChange={(e) => setSimBaixaPct(Number(e.target.value))}
                />
              </label>
            </div>
            {(() => {
              const cat = data.simulacaoCategorias.find((c) => c.categoria === simCat);
              if (!cat) return null;
              const baseRec = cat.receitaCentavos > 0 ? cat.receitaCentavos : 1000000; // R$ 10k hipotético se sem vendas
              const baseCusto = cat.receitaCentavos > 0 ? cat.custoCentavos : Math.round(baseRec * 0.65);
              const lucroAtual = baseRec - baseCusto;
              const novaRec = Math.round(baseRec * (1 - simBaixaPct / 100));
              const novoLucro = novaRec - baseCusto;
              const perdaLucro = lucroAtual - novoLucro;
              const novaMargem = novaRec > 0 ? Number(((novoLucro / novaRec) * 100).toFixed(1)) : 0;
              return (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                  <div className="card"><small>Receita Base ({cat.receitaCentavos > 0 ? 'Real' : 'Simul. R$ 10k'})</small><strong>{money(baseRec)}</strong></div>
                  <div className="card"><small>Margem Atual → Nova</small><strong>{cat.margemPct}% → {novaMargem}%</strong></div>
                  <div className="card"><small>Impacto no Lucro</small><strong style={{ color: '#a31b1b' }}>- {money(perdaLucro)}</strong></div>
                </div>
              );
            })()}
          </section>
        </>
      )}

      {section === 'orcamento' && (
        <>
          <section className="card">
            <h3>Orçamento Mensal de Despesas e Verba de Compras ({data.competencia})</h3>
            <form
              style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 14 }}
              onSubmit={async (e) => {
                e.preventDefault();
                await send('salvarOrcamento', {
                  competencia: data.competencia,
                  tipo: orcTipo,
                  categoria: orcCat,
                  valorOrcadoCentavos: Math.round(Number(orcVal.replace(',', '.')) * 100) || 0,
                });
              }}
            >
              <label className="field">
                <span>Tipo</span>
                <select value={orcTipo} onChange={(e) => setOrcTipo(e.target.value as typeof orcTipo)}>
                  <option value="VerbaCompra">Verba Mensal de Compras</option>
                  <option value="Despesa">Orçamento de Despesa</option>
                </select>
              </label>
              <label className="field">
                <span>Categoria</span>
                <input value={orcCat} onChange={(e) => setOrcCat(e.target.value)} required />
              </label>
              <label className="field">
                <span>Valor Orçado (R$)</span>
                <input value={orcVal} onChange={(e) => setOrcVal(e.target.value)} required />
              </label>
              <div style={{ alignSelf: 'end' }}>
                <button type="submit" className="btn primary" disabled={busy}>Salvar Orçamento</button>
              </div>
            </form>

            <div className="table-scroll">
              <table>
                <thead><tr><th>Tipo</th><th>Categoria</th><th>Orçado</th><th>Realizado / Comprometido</th><th>Saldo</th></tr></thead>
                <tbody>
                  {data.orcamentos.map((o) => {
                    const saldo = o.valor_orcado_centavos - o.valor_realizado_centavos;
                    return (
                      <tr key={o.id}>
                        <td><span className="mark">{o.tipo === 'VerbaCompra' ? 'Verba Compra' : 'Despesa'}</span></td>
                        <td><strong>{o.categoria}</strong></td>
                        <td>{money(o.valor_orcado_centavos)}</td>
                        <td>{money(o.valor_realizado_centavos)}</td>
                        <td style={{ color: saldo < 0 ? '#a31b1b' : '#0b6b43', fontWeight: 700 }}>{money(saldo)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!data.orcamentos.length && <div className="empty">Nenhum orçamento ou verba de compra definido para {data.competencia}.</div>}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function PolicyRow({
  pol,
  busy,
  onSave,
}: {
  pol: PoliticaPerfilRow;
  busy: boolean;
  onSave: (p: Record<string, unknown>) => void;
}) {
  const [maxDesc, setMaxDesc] = useState(String(pol.max_desconto_pct));
  const [maxSang, setMaxSang] = useState((pol.max_sangria_centavos / 100).toFixed(2));
  const [canc, setCanc] = useState(pol.pode_cancelar_venda);
  const [prec, setPrec] = useState(pol.pode_alterar_preco);
  const [est, setEst] = useState(pol.pode_ajustar_estoque);
  const [custo, setCusto] = useState(pol.pode_ver_custo_margem);
  const [lockMin, setLockMin] = useState(String(pol.bloqueio_inatividade_min));

  return (
    <tr>
      <td><strong>{pol.perfil}</strong></td>
      <td><input style={{ width: 64 }} value={maxDesc} onChange={(e) => setMaxDesc(e.target.value)} /></td>
      <td><input style={{ width: 88 }} value={maxSang} onChange={(e) => setMaxSang(e.target.value)} /></td>
      <td><input type="checkbox" checked={canc} onChange={(e) => setCanc(e.target.checked)} /></td>
      <td><input type="checkbox" checked={prec} onChange={(e) => setPrec(e.target.checked)} /></td>
      <td><input type="checkbox" checked={est} onChange={(e) => setEst(e.target.checked)} /></td>
      <td><input type="checkbox" checked={custo} onChange={(e) => setCusto(e.target.checked)} /></td>
      <td><input style={{ width: 58 }} value={lockMin} onChange={(e) => setLockMin(e.target.value)} /></td>
      <td>
        <button
          type="button"
          className="btn ghost"
          disabled={busy}
          onClick={() =>
            onSave({
              perfil: pol.perfil,
              maxDescontoPct: Number(maxDesc.replace(',', '.')) || 0,
              maxSangriaCentavos: Math.round(Number(maxSang.replace(',', '.')) * 100) || 0,
              podeCancelarVenda: canc,
              podeAlterarPreco: prec,
              podeAjustarEstoque: est,
              podeVerCustoMargem: custo,
              bloqueioInatividadeMin: Number(lockMin) || 0,
            })
          }
        >
          Salvar
        </button>
      </td>
    </tr>
  );
}
