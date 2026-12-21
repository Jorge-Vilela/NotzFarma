import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Bike,
  Check,
  CircleAlert,
  Download,
  Gift,
  Plus,
  ReceiptText,
  Scale,
  Scale3d,
  X,
} from 'lucide-react';
import type { View } from '@/lib/model';
import { stockPath, type Stock } from '@/lib/stock-model';
import {
  gestaoProPaths,
  gestaoProViewPath,
  mayGestaoPro,
  type GestaoProAction,
  type GestaoProView,
} from '@/lib/gestao-pro-model';
import { api, RequestError } from './common';

export const gestaoExtraSections = {
  fidelidade: { name: 'Fidelidade / Pontos', icon: Gift },
  delivery: { name: 'Delivery / Omnichannel', icon: Bike },
  conciliacao: { name: 'Conciliação Cartões e PBM', icon: Scale },
  fiscal: { name: 'Fiscal, Tributação e SPED', icon: ReceiptText },
  cotacoes: { name: 'Cotações B2B', icon: Scale3d },
};
export type GestaoExtraSection = keyof typeof gestaoExtraSections;

function money(cents: number) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function toCents(val: string) {
  const n = Number(val.replace(',', '.').trim());
  return Number.isFinite(n) ? Math.round(n * 100) : -1;
}

export default function GestaoExtraArea({
  view,
  section,
  done,
  expire,
}: {
  view: View;
  section: GestaoExtraSection;
  done: (msg: string) => void;
  expire: (msg?: string) => void;
}) {
  const role = view.current.perfil;
  const lojaId = view.current.id;
  const [pro, setPro] = useState<GestaoProView | null>(null);
  const [stock, setStock] = useState<Stock | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<string | null>(null);

  // Forms
  const [cpf, setCpf] = useState('');
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [opFid, setOpFid] = useState<'Acumular' | 'Resgatar'>('Acumular');
  const [pontos, setPontos] = useState('50');
  const [motivo, setMotivo] = useState('');

  const [canal, setCanal] = useState<'WhatsApp' | 'Telefone' | 'iFood' | 'App'>('WhatsApp');
  const [endereco, setEndereco] = useState('');
  const [entregador, setEntregador] = useState('');
  const [taxa, setTaxa] = useState('5.00');
  const [valor, setValor] = useState('45.00');
  const [meioPag, setMeioPag] = useState('Pix');

  const [tipoConc, setTipoConc] = useState<'Cartão crédito' | 'Cartão débito' | 'Pix' | 'PBM' | 'Farmácia Popular'>('Cartão crédito');
  const [operadora, setOperadora] = useState('Stone');
  const [referencia, setReferencia] = useState('');
  const [taxaConc, setTaxaConc] = useState('1.50');
  const [previstoEm, setPrevistoEm] = useState('2026-12-31');

  const [prodId, setProdId] = useState('');
  const [ncm, setNcm] = useState('30049099');
  const [cest, setCest] = useState('');
  const [cfop, setCfop] = useState('5102');
  const [cst, setCst] = useState('102');
  const [icms, setIcms] = useState('18');
  const [st, setSt] = useState(false);

  const [ean, setEan] = useState('');
  const [qtd, setQtd] = useState('20');
  const [forn1, setForn1] = useState('');
  const [preco1, setPreco1] = useState('8.50');
  const [prazo1, setPrazo1] = useState('5');

  const reload = useCallback(async () => {
    try {
      const [p, s] = await Promise.all([
        api<GestaoProView>(gestaoProViewPath + '?lojaId=' + lojaId),
        api<Stock>(stockPath + '?lojaId=' + lojaId),
      ]);
      setPro(p);
      setStock(s);
      setError('');
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) return expire(e.message);
      setError((e as Error).message);
    }
  }, [lojaId, expire]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api<GestaoProView>(gestaoProViewPath + '?lojaId=' + lojaId),
      api<Stock>(stockPath + '?lojaId=' + lojaId),
    ])
      .then(([p, s]) => {
        if (!alive) return;
        setPro(p);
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
  }, [lojaId, expire]);

  async function send(acao: GestaoProAction, payload: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      const res = await api<{ resumo?: string }>(
        gestaoProPaths[acao] + '?lojaId=' + lojaId,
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

  if (!pro || !stock) {
    return (
      <section className="card directory">
        <div className="empty">Carregando {gestaoExtraSections[section].name.toLowerCase()}…</div>
      </section>
    );
  }

  function exportSped() {
    const lines = [
      `|0000|018|0|01122026|31122026|${view.current.empresa}|${stock!.cnpj || '00000000000000'}||${pro!.integracoes.fiscal_uf}||`,
      ...pro!.tributacao.map(
        (t) => `|0200|${t.sku}|${t.descricao}|||UN|00|${t.ncm || '30049099'}||${t.cest || ''}|${t.aliquota_icms}|`,
      ),
      `|9999|${pro!.tributacao.length + 2}|`,
    ].join('\r\n');
    const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sped-fiscal-notzfarma.txt';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (modal === 'fidelidade') {
      await send('fidelidade', {
        cpf: cpf.replace(/\D/g, ''),
        nome,
        telefone: telefone.trim() || undefined,
        operacao: opFid,
        pontos: Number(pontos),
        motivo,
      });
    } else if (modal === 'delivery') {
      await send('delivery', {
        canal,
        clienteNome: nome,
        telefone,
        endereco,
        entregador: entregador.trim() || undefined,
        taxaCentavos: Math.max(0, toCents(taxa)),
        valorCentavos: toCents(valor),
        meioPagamento: meioPag,
        observacao: motivo.trim() || undefined,
      });
    } else if (modal === 'conciliacao') {
      await send('conciliacao', {
        tipo: tipoConc,
        operadora,
        referencia,
        valorBrutoCentavos: toCents(valor),
        taxaCentavos: Math.max(0, toCents(taxaConc)),
        previstoEm,
      });
    } else if (modal === 'tributacao') {
      await send('tributacao', {
        produto: prodId || stock!.produtos[0]?.id,
        ncm: ncm.replace(/\D/g, ''),
        cest: cest.trim() || null,
        cfop: cfop.replace(/\D/g, ''),
        cstCsosn: cst.trim(),
        aliquotaIcms: Number(icms),
        substTributaria: st,
      });
    } else if (modal === 'cotacao') {
      const suppliers = stock!.parceiros.filter((p) => p.tipo === 'Fornecedor');
      const f = suppliers.find((s) => s.id === forn1) || suppliers[0];
      if (!f) {
        setError('Cadastre ao menos um fornecedor antes de abrir cotação.');
        return;
      }
      await send('cotacao', {
        ean: ean || stock!.embalagens[0]?.ean,
        quantidade: Number(qtd),
        propostas: [
          {
            fornecedorId: f.id,
            fornecedorNome: f.nome,
            precoUnitCentavos: toCents(preco1),
            prazoDias: Number(prazo1) || 0,
          },
        ],
      });
    }
  }

  return (
    <div>
      <div className="page-heading">
        <div>
          <h1>{gestaoExtraSections[section].name}</h1>
          <p>
            {view.current.empresa} · Filial {view.current.nome}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {section === 'fidelidade' && mayGestaoPro(role, 'fidelidade') && (
            <button
              className="btn primary"
              onClick={() => {
                setCpf('');
                setNome('');
                setPontos('50');
                setMotivo('Pontuação de compra');
                setModal('fidelidade');
              }}
            >
              <Plus />
              Lançar / Resgatar pontos
            </button>
          )}
          {section === 'delivery' && mayGestaoPro(role, 'delivery') && (
            <button
              className="btn primary"
              onClick={() => {
                setNome('');
                setTelefone('');
                setEndereco('');
                setValor('45.00');
                setModal('delivery');
              }}
            >
              <Plus />
              Novo pedido Delivery
            </button>
          )}
          {section === 'conciliacao' && mayGestaoPro(role, 'conciliacao') && (
            <button
              className="btn primary"
              onClick={() => {
                setReferencia('NSU-' + String(Date.now()).slice(-5));
                setValor('100.00');
                setTaxaConc('2.50');
                setModal('conciliacao');
              }}
            >
              <Plus />
              Lançar recebível Cartão / PBM
            </button>
          )}
          {section === 'fiscal' && (
            <>
              <button className="btn ghost" onClick={exportSped}>
                <Download size={14} />
                Exportar SPED Fiscal (TXT)
              </button>
              {mayGestaoPro(role, 'tributacao') && (
                <button
                  className="btn primary"
                  onClick={() => {
                    setProdId(stock.produtos[0]?.id || '');
                    setModal('tributacao');
                  }}
                >
                  <Plus />
                  Configurar NCM / CFOP / ICMS
                </button>
              )}
            </>
          )}
          {section === 'cotacoes' && mayGestaoPro(role, 'cotacao') && (
            <button
              className="btn primary"
              onClick={() => {
                setEan(stock.embalagens[0]?.ean || '');
                const sup = stock.parceiros.find((p) => p.tipo === 'Fornecedor');
                setForn1(sup?.id || '');
                setModal('cotacao');
              }}
            >
              <Plus />
              Nova cotação B2B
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

      {section === 'fidelidade' && (
        <section className="card directory">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>CPF</th>
                  <th>Cliente</th>
                  <th>Telefone</th>
                  <th>Saldo de pontos</th>
                </tr>
              </thead>
              <tbody>
                {pro.fidelidade.map((f) => (
                  <tr key={f.id}>
                    <td>{f.cpf}</td>
                    <td><strong>{f.nome}</strong></td>
                    <td>{f.telefone || '-'}</td>
                    <td><span className="mark good">{f.pontos} pts</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!pro.fidelidade.length && <div className="empty">Nenhum cliente no clube de fidelidade ainda.</div>}
          </div>
        </section>
      )}

      {section === 'delivery' && (
        <section className="card directory">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th># / Canal</th>
                  <th>Cliente / Endereço</th>
                  <th>Valor + Taxa</th>
                  <th>Entregador</th>
                  <th>Situação</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {pro.deliveries.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <strong>#{d.numero}</strong>
                      <small>{d.canal}</small>
                    </td>
                    <td>
                      <strong>{d.cliente_nome}</strong> ({d.telefone})
                      <small>{d.endereco}</small>
                    </td>
                    <td>
                      <strong>{money(d.valor_centavos + d.taxa_centavos)}</strong>
                      <small>{d.meio_pagamento} · Taxa {money(d.taxa_centavos)}</small>
                    </td>
                    <td>{d.entregador || 'A definir'}</td>
                    <td><span className={'mark ' + (d.estado === 'Entregue' ? 'good' : '')}>{d.estado}</span></td>
                    <td>
                      {d.estado !== 'Entregue' && d.estado !== 'Cancelado' && (
                        <button
                          className="btn ghost"
                          disabled={busy}
                          onClick={() =>
                            send('etapaDelivery', {
                              delivery: d.id,
                              estado:
                                d.estado === 'Recebido'
                                  ? 'Em separação'
                                  : d.estado === 'Em separação'
                                    ? 'Saiu p/ entrega'
                                    : 'Entregue',
                            })
                          }
                        >
                          Avançar etapa
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!pro.deliveries.length && <div className="empty">Nenhum pedido de delivery registrado.</div>}
          </div>
        </section>
      )}

      {section === 'conciliacao' && (
        <section className="card directory">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Tipo / Operadora</th>
                  <th>Referência</th>
                  <th>Bruto / Taxa / Líquido</th>
                  <th>Previsão</th>
                  <th>Situação</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {pro.conciliacoes.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.operadora}</strong>
                      <small>{c.tipo}</small>
                    </td>
                    <td>{c.referencia}</td>
                    <td>
                      <strong>{money(c.valor_liquido_centavos)}</strong>
                      <small>Bruto {money(c.valor_bruto_centavos)} · Taxa {money(c.taxa_centavos)}</small>
                    </td>
                    <td>{c.previsto_em}</td>
                    <td><span className={'mark ' + (c.estado === 'Conciliado' ? 'good' : '')}>{c.estado}</span></td>
                    <td>
                      {c.estado === 'Pendente' && (
                        <div className="flex gap-1">
                          <button
                            className="btn primary"
                            disabled={busy}
                            onClick={() =>
                              send('decidirConciliacao', {
                                conciliacao: c.id,
                                estado: 'Conciliado',
                                observacao: 'Valor conferido em extrato',
                              })
                            }
                          >
                            Conciliar
                          </button>
                          <button
                            className="btn ghost"
                            disabled={busy}
                            onClick={() =>
                              send('decidirConciliacao', {
                                conciliacao: c.id,
                                estado: 'Divergente',
                                observacao: 'Taxa ou repasse divergente',
                              })
                            }
                          >
                            Divergente
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!pro.conciliacoes.length && <div className="empty">Nenhum lançamento de conciliação pendente.</div>}
          </div>
        </section>
      )}

      {section === 'fiscal' && (
        <section className="card directory">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Produto</th>
                  <th>NCM</th>
                  <th>CEST</th>
                  <th>CFOP</th>
                  <th>CST / CSOSN</th>
                  <th>ICMS %</th>
                  <th>ST</th>
                </tr>
              </thead>
              <tbody>
                {pro.tributacao.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <strong>{t.descricao}</strong>
                      <small>{t.sku}</small>
                    </td>
                    <td>{t.ncm || 'Não definido'}</td>
                    <td>{t.cest || '-'}</td>
                    <td>{t.cfop}</td>
                    <td>{t.cst_csosn}</td>
                    <td>{t.aliquota_icms}%</td>
                    <td>{t.subst_tributaria ? 'Sim (ST)' : 'Não'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {section === 'cotacoes' && (
        <section className="card directory">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Produto / EAN</th>
                  <th>Qtd</th>
                  <th>Propostas</th>
                  <th>Situação</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {pro.cotacoes.map((c) => (
                  <tr key={c.id}>
                    <td><strong>#{c.numero}</strong></td>
                    <td>
                      <strong>{c.descricao}</strong>
                      <small>{c.ean}</small>
                    </td>
                    <td>{c.quantidade}</td>
                    <td>
                      {c.propostas
                        .map((p) => `${p.fornecedorNome}: ${money(p.precoUnitCentavos)} (${p.prazoDias}d)`)
                        .join(' | ')}
                    </td>
                    <td><span className={'mark ' + (c.estado === 'Fechada' ? 'good' : '')}>{c.estado}</span></td>
                    <td>
                      {c.estado === 'Aberta' && c.propostas[0] && (
                        <button
                          className="btn primary"
                          disabled={busy}
                          onClick={() =>
                            send('fecharCotacao', {
                              cotacao: c.id,
                              fornecedorId: c.propostas[0].fornecedorId,
                            })
                          }
                        >
                          Gerar pedido vencedor
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!pro.cotacoes.length && <div className="empty">Nenhuma cotação B2B aberta.</div>}
          </div>
        </section>
      )}

      {modal && (
        <div className="backdrop">
          <form className="dialog" role="dialog" aria-modal="true" onSubmit={onSubmit}>
            <div className="dialog-head">
              <h2>
                {modal === 'fidelidade' && 'Clube de Fidelidade / Pontos'}
                {modal === 'delivery' && 'Novo Pedido Delivery / Omnichannel'}
                {modal === 'conciliacao' && 'Lançar Recebível Cartão / PBM'}
                {modal === 'tributacao' && 'Parametrização Tributária (NCM / CFOP / ICMS)'}
                {modal === 'cotacao' && 'Nova Cotação B2B'}
              </h2>
              <button type="button" className="icon-btn" onClick={() => setModal(null)}>
                <X />
              </button>
            </div>
            <div className="dialog-body">
              {modal === 'fidelidade' && (
                <>
                  <label className="field"><span>CPF (11 dígitos)</span><input value={cpf} onChange={(e) => setCpf(e.target.value)} required /></label>
                  <label className="field"><span>Nome do cliente</span><input value={nome} onChange={(e) => setNome(e.target.value)} required /></label>
                  <label className="field"><span>Telefone</span><input value={telefone} onChange={(e) => setTelefone(e.target.value)} /></label>
                  <label className="field">
                    <span>Operação</span>
                    <select value={opFid} onChange={(e) => setOpFid(e.target.value as 'Acumular' | 'Resgatar')}>
                      <option value="Acumular">Acumular pontos</option>
                      <option value="Resgatar">Resgatar pontos</option>
                    </select>
                  </label>
                  <label className="field"><span>Pontos</span><input type="number" min={1} value={pontos} onChange={(e) => setPontos(e.target.value)} required /></label>
                  <label className="field"><span>Motivo</span><input value={motivo} onChange={(e) => setMotivo(e.target.value)} required /></label>
                </>
              )}
              {modal === 'delivery' && (
                <>
                  <label className="field">
                    <span>Canal</span>
                    <select value={canal} onChange={(e) => setCanal(e.target.value as typeof canal)}>
                      <option value="WhatsApp">WhatsApp</option>
                      <option value="Telefone">Telefone</option>
                      <option value="iFood">iFood</option>
                      <option value="App">App</option>
                    </select>
                  </label>
                  <label className="field"><span>Cliente</span><input value={nome} onChange={(e) => setNome(e.target.value)} required /></label>
                  <label className="field"><span>Telefone</span><input value={telefone} onChange={(e) => setTelefone(e.target.value)} required /></label>
                  <label className="field"><span>Endereço completo</span><input value={endereco} onChange={(e) => setEndereco(e.target.value)} required /></label>
                  <label className="field"><span>Entregador / Motoboy</span><input value={entregador} onChange={(e) => setEntregador(e.target.value)} /></label>
                  <label className="field"><span>Valor produtos (R$)</span><input value={valor} onChange={(e) => setValor(e.target.value)} required /></label>
                  <label className="field"><span>Taxa entrega (R$)</span><input value={taxa} onChange={(e) => setTaxa(e.target.value)} required /></label>
                  <label className="field"><span>Meio pagamento</span><input value={meioPag} onChange={(e) => setMeioPag(e.target.value)} required /></label>
                </>
              )}
              {modal === 'conciliacao' && (
                <>
                  <label className="field">
                    <span>Tipo</span>
                    <select value={tipoConc} onChange={(e) => setTipoConc(e.target.value as typeof tipoConc)}>
                      <option value="Cartão crédito">Cartão crédito</option>
                      <option value="Cartão débito">Cartão débito</option>
                      <option value="Pix">Pix</option>
                      <option value="PBM">PBM</option>
                      <option value="Farmácia Popular">Farmácia Popular</option>
                    </select>
                  </label>
                  <label className="field"><span>Operadora / Adquirente</span><input value={operadora} onChange={(e) => setOperadora(e.target.value)} required /></label>
                  <label className="field"><span>NSU / Referência</span><input value={referencia} onChange={(e) => setReferencia(e.target.value)} required /></label>
                  <label className="field"><span>Valor bruto (R$)</span><input value={valor} onChange={(e) => setValor(e.target.value)} required /></label>
                  <label className="field"><span>Taxa / Desconto (R$)</span><input value={taxaConc} onChange={(e) => setTaxaConc(e.target.value)} required /></label>
                  <label className="field"><span>Previsão de crédito</span><input type="date" value={previstoEm} onChange={(e) => setPrevistoEm(e.target.value)} required /></label>
                </>
              )}
              {modal === 'tributacao' && (
                <>
                  <label className="field">
                    <span>Produto</span>
                    <select value={prodId} onChange={(e) => setProdId(e.target.value)}>
                      {stock.produtos.map((p) => (
                        <option key={p.id} value={p.id}>{p.sku} · {p.descricao}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field"><span>NCM (8 dígitos)</span><input value={ncm} onChange={(e) => setNcm(e.target.value)} required /></label>
                  <label className="field"><span>CEST (opcional)</span><input value={cest} onChange={(e) => setCest(e.target.value)} /></label>
                  <label className="field"><span>CFOP (4 dígitos)</span><input value={cfop} onChange={(e) => setCfop(e.target.value)} required /></label>
                  <label className="field"><span>CST / CSOSN</span><input value={cst} onChange={(e) => setCst(e.target.value)} required /></label>
                  <label className="field"><span>Alíquota ICMS (%)</span><input type="number" step="0.01" value={icms} onChange={(e) => setIcms(e.target.value)} required /></label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={st} onChange={(e) => setSt(e.target.checked)} />
                    <span>Substituição Tributária (ICMS-ST)</span>
                  </label>
                </>
              )}
              {modal === 'cotacao' && (
                <>
                  <label className="field">
                    <span>Produto / EAN</span>
                    <select value={ean} onChange={(e) => setEan(e.target.value)}>
                      {stock.embalagens.map((p) => (
                        <option key={p.ean} value={p.ean}>{p.ean} · {p.embalagem}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field"><span>Quantidade</span><input type="number" min={1} value={qtd} onChange={(e) => setQtd(e.target.value)} required /></label>
                  <label className="field">
                    <span>Fornecedor</span>
                    <select value={forn1} onChange={(e) => setForn1(e.target.value)}>
                      {stock.parceiros.filter((p) => p.tipo === 'Fornecedor').map((f) => (
                        <option key={f.id} value={f.id}>{f.nome}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field"><span>Preço unitário ofertado (R$)</span><input value={preco1} onChange={(e) => setPreco1(e.target.value)} required /></label>
                  <label className="field"><span>Prazo entrega (dias)</span><input type="number" min={0} value={prazo1} onChange={(e) => setPrazo1(e.target.value)} required /></label>
                </>
              )}
            </div>
            <div className="dialog-foot">
              <button type="button" className="btn ghost" onClick={() => setModal(null)}>Cancelar</button>
              <button type="submit" className="btn primary" disabled={busy}><Check />Confirmar</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
