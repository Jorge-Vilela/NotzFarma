import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  CircleAlert,
  ClipboardList,
  Plus,
  Printer,
  ShoppingBag,
  Wallet,
  X,
} from 'lucide-react';
import type { View } from '@/lib/model';
import { stockPath, type Stock } from '@/lib/stock-model';
import { gestaoProViewPath, type GestaoProView } from '@/lib/gestao-pro-model';
import {
  mayPos,
  posPaths,
  posViewPath,
  type PosAction,
  type PosView,
  type Sale,
} from '@/lib/pos-model';
import { api, RequestError } from './common';

export const posSections = {
  pdv: { name: 'Balcão e PDV', icon: ShoppingBag },
  caixa: { name: 'Caixa e turnos', icon: Wallet },
  inventario: { name: 'Inventário e devoluções', icon: ClipboardList },
};
export type PosSection = keyof typeof posSections;

function money(cents: number) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function toCents(value: string) {
  const norm = value.replace(',', '.').trim();
  const num = Number(norm);
  return Number.isFinite(num) ? Math.round(num * 100) : -1;
}

function when(date: string, v: View) {
  return new Date(date).toLocaleString('pt-BR', {
    timeZone: v.current.fuso,
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export default function PosArea({
  view,
  section,
  done,
  expire,
}: {
  view: View;
  section: PosSection;
  done: (message: string) => void;
  expire: (message?: string) => void;
}) {
  const role = view.current.perfil;
  const [pos, setPos] = useState<PosView | null>(null);
  const [stock, setStock] = useState<Stock | null>(null);
  const [convenios, setConvenios] = useState<GestaoProView['convenios']>([]);
  const [tab, setTab] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<string | null>(null);
  const [activeSale, setActiveSale] = useState<Sale | null>(null);
  const [tipoOperacao, setTipoOperacao] = useState<'Venda' | 'Pré-venda'>('Venda');
  const [convenioId, setConvenioId] = useState('');

  // Form states
  const [ean, setEan] = useState('');
  const [valor, setValor] = useState('');
  const [terminal, setTerminal] = useState('CX01');
  const [abertura, setAbertura] = useState('100.00');
  const [turnoId, setTurnoId] = useState('');
  const [tipoCaixa, setTipoCaixa] = useState<'Sangria' | 'Suprimento'>('Sangria');
  const [motivo, setMotivo] = useState('');
  const [quantidade, setQuantidade] = useState('1');
  const [desconto, setDesconto] = useState('0.00');
  const [vendedorCodigo, setVendedorCodigo] = useState('');
  const [meio1, setMeio1] = useState<'Dinheiro' | 'Pix' | 'Cartão crédito' | 'Cartão débito'>('Dinheiro');
  const [valor1, setValor1] = useState('');
  const [meio2, setMeio2] = useState<'Dinheiro' | 'Pix' | 'Cartão crédito' | 'Cartão débito'>('Pix');
  const [valor2, setValor2] = useState('');
  const [simFiscal, setSimFiscal] = useState<'aprovar' | 'rejeitar' | 'incerto'>('aprovar');
  const [produtoId, setProdutoId] = useState('');
  const [loteId, setLoteId] = useState('');
  const [enderecoTag, setEnderecoTag] = useState('');
  const [contado, setContado] = useState('0');
  const [vendaId, setVendaId] = useState('');

  const lojaId = view.current.id;
  const load = useCallback(async () => {
    try {
      const [p, s] = await Promise.all([
        api<PosView>(posViewPath + '?lojaId=' + lojaId),
        api<Stock>(stockPath + '?lojaId=' + lojaId),
      ]);
      setPos(p);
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
      api<PosView>(posViewPath + '?lojaId=' + lojaId),
      api<Stock>(stockPath + '?lojaId=' + lojaId),
      api<GestaoProView>(gestaoProViewPath + '?lojaId=' + lojaId),
    ])
      .then(([p, s, pr]) => {
        if (!alive) return;
        setPos(p);
        setStock(s);
        setConvenios(pr.convenios || []);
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

  // Atalhos de teclado estilo Gestao PDV (F2 Nova Venda, F8 Pré-venda, F6 Sangria, F10 Fechar Turno)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!pos || modal) return;
      const open = pos.turnos.find((t) => t.estado === 'Aberto');
      if (e.key === 'F2' && section === 'pdv' && open && pos.precos.length) {
        e.preventDefault();
        setTipoOperacao('Venda');
        setConvenioId('');
        setTurnoId(open.id);
        setEan(pos.precos[0].ean);
        setQuantidade('1');
        setDesconto('0.00');
        setModal('cesta');
      } else if (e.key === 'F8' && section === 'pdv' && open && pos.precos.length) {
        e.preventDefault();
        setTipoOperacao('Pré-venda');
        setConvenioId('');
        setTurnoId(open.id);
        setEan(pos.precos[0].ean);
        setQuantidade('1');
        setDesconto('0.00');
        setModal('cesta');
      } else if (e.key === 'F6' && open) {
        e.preventDefault();
        setTurnoId(open.id);
        setTipoCaixa('Sangria');
        setValor('10.00');
        setMotivo('Sangria de caixa');
        setModal('movimentoCaixa');
      } else if (e.key === 'F10' && open) {
        e.preventDefault();
        setTurnoId(open.id);
        setValor('100.00');
        setModal('fecharTurno');
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pos, modal, section]);

  async function send(acao: PosAction, payload: Record<string, unknown>, msg?: string) {
    setBusy(true);
    setError('');
    try {
      const res = await api<{ resumo?: string }>(
        posPaths[acao] + '?lojaId=' + view.current.id,
        { acao, ...payload },
        crypto.randomUUID(),
      );
      setModal(null);
      setActiveSale(null);
      setMotivo('');
      await load();
      done(msg || res.resumo || 'Operação concluída.');
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) return expire(e.message);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!pos || !stock) {
    return (
      <section className="card directory">
        <div className="empty">Carregando módulo {posSections[section].name.toLowerCase()}…</div>
      </section>
    );
  }

  const openShifts = pos.turnos.filter((t) => t.estado === 'Aberto');
  const defaultShift = turnoId || openShifts[0]?.id || '';

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (modal === 'preco') {
      await send('preco', { ean: ean || stock!.embalagens[0]?.ean, valorCentavos: toCents(valor) });
    } else if (modal === 'abrirTurno') {
      await send('abrirTurno', { terminal, aberturaCentavos: toCents(abertura) });
    } else if (modal === 'movimentoCaixa') {
      await send('movimentoCaixa', {
        turno: defaultShift,
        tipo: tipoCaixa,
        valorCentavos: toCents(valor),
        motivo,
      });
    } else if (modal === 'fecharTurno') {
      await send('fecharTurno', {
        turno: defaultShift,
        contadoEspecieCentavos: toCents(valor),
        ...(motivo.trim().length >= 3 ? { motivo } : {}),
      });
    } else if (modal === 'cesta') {
      const chosenEan = ean || pos!.precos[0]?.ean || '';
      await send('cesta', {
        turno: defaultShift,
        tipoOperacao,
        ...(convenioId ? { convenioId } : {}),
        ...(vendedorCodigo.trim() ? { vendedorCodigo: vendedorCodigo.trim().toUpperCase() } : {}),
        descontoCentavos: Math.max(0, toCents(desconto || '0')),
        itens: [{ ean: chosenEan, quantidade: Number(quantidade) }],
      });
    } else if (modal === 'pagar' && activeSale) {
      const pagamentos: { meio: typeof meio1; valorCentavos: number }[] = [
        { meio: meio1, valorCentavos: toCents(valor1) },
      ];
      if (valor2.trim() && toCents(valor2) > 0) {
        pagamentos.push({ meio: meio2, valorCentavos: toCents(valor2) });
      }
      await send('pagar', {
        venda: activeSale.id,
        versao: activeSale.versao,
        pagamentos,
        simuladoFiscal: simFiscal,
      });
    } else if (modal === 'demanda') {
      await send('demandaPerdida', {
        turno: defaultShift || null,
        produto: produtoId || stock!.produtos[0]?.id,
        quantidade: Number(quantidade),
        motivo,
      });
    } else if (modal === 'inventario') {
      await send('contarInventario', {
        endereco: enderecoTag || stock!.enderecos[0]?.etiqueta,
        lote: loteId || stock!.lotes[0]?.id,
        contado: Number(contado),
        motivo,
      });
    } else if (modal === 'devolver') {
      await send('devolver', {
        venda: vendaId || pos!.vendas.find((v) => v.estado === 'Concluída')?.id,
        turno: defaultShift,
        lote: loteId || stock!.lotes[0]?.id,
        destino:
          enderecoTag ||
          stock!.enderecos.find((x) => !['Salão de vendas', 'Retaguarda'].includes(x.tipo))?.etiqueta ||
          '',
        quantidade: Number(quantidade),
        meioEstorno: meio1,
        motivo,
      });
    }
  }

  return (
    <div>
      <div className="page-heading">
        <div>
          <h1>{posSections[section].name}</h1>
          <p>
            {view.current.empresa} · Filial {view.current.nome}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {section === 'pdv' && (
            <>
              {mayPos(role, 'preco') && (
                <button
                  className="btn ghost"
                  onClick={() => {
                    setEan(stock.embalagens[0]?.ean || '');
                    setValor('25.00');
                    setModal('preco');
                  }}
                >
                  <Plus />
                  Definir preço
                </button>
              )}
              {mayPos(role, 'demandaPerdida') && (
                <button
                  className="btn ghost"
                  onClick={() => {
                    setProdutoId(stock.produtos[0]?.id || '');
                    setQuantidade('1');
                    setMotivo('Falta em estoque');
                    setModal('demanda');
                  }}
                >
                  Demanda perdida
                </button>
              )}
              {mayPos(role, 'cesta') && (
                <>
                  <button
                    className="btn ghost"
                    disabled={!openShifts.length || !pos.precos.length}
                    onClick={() => {
                      setTipoOperacao('Pré-venda');
                      setConvenioId('');
                      setTurnoId(openShifts[0]?.id || '');
                      setEan(pos.precos[0]?.ean || '');
                      setQuantidade('1');
                      setDesconto('0.00');
                      setModal('cesta');
                    }}
                  >
                    Pré-venda (F8)
                  </button>
                  <button
                    className="btn primary"
                    disabled={!openShifts.length || !pos.precos.length}
                    onClick={() => {
                      setTipoOperacao('Venda');
                      setConvenioId('');
                      setTurnoId(openShifts[0]?.id || '');
                      setEan(pos.precos[0]?.ean || '');
                      setQuantidade('1');
                      setDesconto('0.00');
                      setModal('cesta');
                    }}
                  >
                    <Plus />
                    Nova venda (F2)
                  </button>
                </>
              )}
            </>
          )}
          {section === 'caixa' && (
            <>
              {mayPos(role, 'movimentoCaixa') && openShifts.length > 0 && (
                <>
                  <button
                    className="btn ghost"
                    onClick={() => {
                      setTurnoId(openShifts[0].id);
                      setTipoCaixa('Sangria');
                      setValor('10.00');
                      setMotivo('Retirada de segurança');
                      setModal('movimentoCaixa');
                    }}
                  >
                    Sangria / Suprimento
                  </button>
                  <button
                    className="btn ghost"
                    onClick={() => {
                      setTurnoId(openShifts[0].id);
                      setValor('100.00');
                      setMotivo('');
                      setModal('fecharTurno');
                    }}
                  >
                    Fechar turno
                  </button>
                </>
              )}
              {mayPos(role, 'abrirTurno') && (
                <button
                  className="btn primary"
                  onClick={() => {
                    setTerminal('CX01');
                    setAbertura('100.00');
                    setModal('abrirTurno');
                  }}
                >
                  <Plus />
                  Abrir turno
                </button>
              )}
            </>
          )}
          {section === 'inventario' && (
            <>
              {mayPos(role, 'devolver') && openShifts.length > 0 && (
                <button
                  className="btn ghost"
                  onClick={() => {
                    setVendaId(pos.vendas.find((v) => v.estado === 'Concluída')?.id || '');
                    setTurnoId(openShifts[0].id);
                    setLoteId(stock.lotes[0]?.id || '');
                    setEnderecoTag(
                      stock.enderecos.find((x) => !['Salão de vendas', 'Retaguarda'].includes(x.tipo))
                        ?.etiqueta || '',
                    );
                    setQuantidade('1');
                    setMotivo('Devolução do cliente');
                    setModal('devolver');
                  }}
                >
                  Registrar devolução
                </button>
              )}
              {mayPos(role, 'contarInventario') && (
                <button
                  className="btn primary"
                  onClick={() => {
                    setEnderecoTag(stock.enderecos[0]?.etiqueta || '');
                    setLoteId(stock.lotes[0]?.id || '');
                    setContado('0');
                    setMotivo('Contagem cíclica');
                    setModal('inventario');
                  }}
                >
                  <Plus />
                  Contar inventário
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="warning">
          <CircleAlert />
          {error}
        </p>
      )}

      {section === 'pdv' && (
        <section className="card directory">
          <div className="tabs">
            {['Vendas e balcão', 'Preços vigentes', 'Demandas perdidas e senhas'].map((label, idx) => (
              <button key={label} className={tab === idx ? 'on' : ''} onClick={() => setTab(idx)}>
                {label}
              </button>
            ))}
          </div>

          {tab === 0 && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Venda</th>
                    <th>Itens</th>
                    <th>Total</th>
                    <th>Revisão</th>
                    <th>Situação</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {pos.vendas.map((v) => {
                    const resv = pos.reservas.filter((r) => r.venda_id === v.id);
                    return (
                      <tr key={v.id}>
                        <td>
                          <strong>#{v.numero}</strong>
                          <small>
                            {v.vendedor_codigo ? `Vend. ${v.vendedor_codigo} · ` : ''}
                            {when(v.criado_em, view)}
                          </small>
                        </td>
                        <td>
                          {v.itens.map((i) => `${i.quantidade}x ${i.descricao} (${i.embalagem})`).join(', ')}
                          {resv.length > 0 && (
                            <small>
                              Reserva: {resv.map((r) => `${r.lote} (${r.quantidade} un)`).join(', ')}
                            </small>
                          )}
                        </td>
                        <td>
                          <strong>{money(v.total_centavos)}</strong>
                          {v.desconto_centavos > 0 && <small>Desc. {money(v.desconto_centavos)}</small>}
                          {(v.repasse_centavos ?? 0) > 0 && (
                            <small>Repasse PBM: {money(v.repasse_centavos!)}</small>
                          )}
                          {(v.troco_centavos ?? 0) > 0 && <small>Troco: {money(v.troco_centavos!)}</small>}
                        </td>
                        <td>
                          <span className={'mark ' + (v.revisao_estado === 'Aprovada' ? 'good' : '')}>
                            {v.revisao_estado}
                          </span>
                        </td>
                        <td>
                          <span className={'mark ' + (v.estado === 'Concluída' ? 'good' : '')}>
                            {v.estado}
                          </span>
                          {v.fiscal && <small>{v.fiscal.status}</small>}
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-2">
                            {v.estado === 'Rascunho' && mayPos(role, 'reservar') && (
                              <button
                                className="btn ghost"
                                disabled={busy}
                                onClick={() => send('reservar', { venda: v.id, versao: v.versao })}
                              >
                                Reservar FEFO
                              </button>
                            )}
                            {v.estado === 'Reservada' && mayPos(role, 'separar') && resv.length > 0 && (
                              <button
                                className="btn ghost"
                                disabled={busy}
                                onClick={() =>
                                  send('separar', {
                                    venda: v.id,
                                    versao: v.versao,
                                    leituras: resv.map((r) => ({
                                      endereco: r.etiqueta,
                                      ean: r.ean,
                                      lote: r.lote,
                                      quantidade: r.quantidade,
                                    })),
                                  })
                                }
                              >
                                Separar
                              </button>
                            )}
                            {v.revisao_necessaria &&
                              v.revisao_estado === 'Pendente' &&
                              mayPos(role, 'revisarVenda') && (
                                <button
                                  className="btn ghost"
                                  disabled={busy}
                                  onClick={() =>
                                    send('revisarVenda', {
                                      venda: v.id,
                                      versao: v.versao,
                                      decisao: 'Aprovar',
                                      motivo: 'Receita conferida pelo farmacêutico',
                                    })
                                  }
                                >
                                  Aprovar receita
                                </button>
                              )}
                            {['Reservada', 'Separada'].includes(v.estado) && mayPos(role, 'pagar') && (
                              <button
                                className="btn primary"
                                disabled={busy}
                                onClick={() => {
                                  setActiveSale(v);
                                  setMeio1('Dinheiro');
                                  setValor1((v.total_centavos / 100).toFixed(2));
                                  setValor2('');
                                  setSimFiscal('aprovar');
                                  setModal('pagar');
                                }}
                              >
                                Pagar
                              </button>
                            )}
                            {v.estado === 'Concluída' && (
                              <button
                                className="btn ghost"
                                title="Imprimir comprovante"
                                onClick={() => window.print()}
                              >
                                <Printer size={15} />
                                Cupom
                              </button>
                            )}
                            {v.estado === 'Pendente fiscal' && mayPos(role, 'consultarFiscal') && (
                              <button
                                className="btn primary"
                                disabled={busy}
                                onClick={() =>
                                  send('consultarFiscal', {
                                    venda: v.id,
                                    versao: v.versao,
                                    simuladoResultado: 'aprovar',
                                  })
                                }
                              >
                                Consultar protocolo
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!pos.vendas.length && <div className="empty">Nenhuma venda registrada nesta filial.</div>}
            </div>
          )}

          {tab === 1 && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Produto</th>
                    <th>GTIN / Emb.</th>
                    <th>Preço vigente</th>
                    <th>Vigência</th>
                    <th>Histórico</th>
                  </tr>
                </thead>
                <tbody>
                  {pos.precos.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.descricao}</strong>
                        <small>{p.sku}</small>
                      </td>
                      <td>
                        {p.ean} · {p.embalagem} (x{p.fator})
                      </td>
                      <td>
                        <strong>{money(p.valor_centavos)}</strong>
                      </td>
                      <td>{when(p.inicio, view)}</td>
                      <td>{p.historico.length} alteração(ões)</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!pos.precos.length && <div className="empty">Nenhum preço vigente cadastrado.</div>}
            </div>
          )}

          {tab === 2 && (
            <div className="table-scroll">
              <div className="p-4 flex gap-2">
                {mayPos(role, 'atendimento') && (
                  <button
                    className="btn ghost"
                    disabled={busy}
                    onClick={() => send('atendimento', { etapa: 'Emitir', turno: defaultShift || null })}
                  >
                    Emitir senha de atendimento
                  </button>
                )}
              </div>
              <table>
                <thead>
                  <tr>
                    <th>Produto</th>
                    <th>Qtd. perdida</th>
                    <th>Motivo</th>
                    <th>Registro</th>
                  </tr>
                </thead>
                <tbody>
                  {pos.demandasPerdidas.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <strong>{d.descricao}</strong>
                        <small>{d.sku}</small>
                      </td>
                      <td>{d.quantidade}</td>
                      <td>{d.motivo}</td>
                      <td>
                        {d.autor} · {when(d.criado_em, view)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!pos.demandasPerdidas.length && (
                <div className="empty">Nenhuma demanda perdida registrada.</div>
              )}
            </div>
          )}
        </section>
      )}

      {section === 'caixa' && (
        <section className="card directory">
          <div className="tabs">
            {['Turnos', 'Movimentos de caixa'].map((label, idx) => (
              <button key={label} className={tab === idx ? 'on' : ''} onClick={() => setTab(idx)}>
                {label}
              </button>
            ))}
          </div>
          {tab === 0 && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Terminal</th>
                    <th>Operador</th>
                    <th>Abertura</th>
                    <th>Situação</th>
                    <th>Resumo fechamento</th>
                  </tr>
                </thead>
                <tbody>
                  {pos.turnos.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <strong>{t.terminal}</strong>
                        <small>{when(t.aberto_em, view)}</small>
                      </td>
                      <td>{t.operador}</td>
                      <td>{money(t.abertura_centavos)}</td>
                      <td>
                        <span className={'mark ' + (t.estado === 'Aberto' ? 'good' : '')}>{t.estado}</span>
                      </td>
                      <td>
                        {t.fechamento ? (
                          <div>
                            <strong>Vendas: {money(t.fechamento.vendasTotal)}</strong>
                            <small>
                              Espécie: {money(t.fechamento.especieEsperado)} · Pix:{' '}
                              {money(t.fechamento.pixTotal)} · Dif.: {money(t.fechamento.diferencaEspecie)}
                            </small>
                          </div>
                        ) : (
                          'Em aberto'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!pos.turnos.length && <div className="empty">Nenhum turno aberto ou encerrado.</div>}
            </div>
          )}
          {tab === 1 && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Tipo</th>
                    <th>Meio</th>
                    <th>Valor</th>
                    <th>Motivo</th>
                    <th>Quando</th>
                  </tr>
                </thead>
                <tbody>
                  {pos.movimentosCaixa.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <strong>{m.tipo}</strong>
                      </td>
                      <td>{m.meio}</td>
                      <td>{money(m.valor_centavos)}</td>
                      <td>{m.motivo}</td>
                      <td>
                        {m.autor} · {when(m.criado_em, view)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!pos.movimentosCaixa.length && <div className="empty">Nenhum movimento de caixa.</div>}
            </div>
          )}
        </section>
      )}

      {section === 'inventario' && (
        <section className="card directory">
          <div className="tabs">
            {['Contagens e ajustes', 'Devoluções segregadas'].map((label, idx) => (
              <button key={label} className={tab === idx ? 'on' : ''} onClick={() => setTab(idx)}>
                {label}
              </button>
            ))}
          </div>
          {tab === 0 && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Endereço / Lote</th>
                    <th>Esperado</th>
                    <th>Contado</th>
                    <th>Diferença</th>
                    <th>Situação</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {pos.inventarios.map((i) => (
                    <tr key={i.id}>
                      <td>
                        <strong>
                          {i.etiqueta} · {i.lote}
                        </strong>
                        <small>{i.descricao}</small>
                      </td>
                      <td>{i.esperado}</td>
                      <td>{i.contado}</td>
                      <td>{i.diferenca >= 0 ? '+' + i.diferenca : i.diferenca}</td>
                      <td>
                        <span className={'mark ' + (i.estado === 'Aplicado' ? 'good' : '')}>{i.estado}</span>
                      </td>
                      <td>
                        {i.estado === 'Pendente' && mayPos(role, 'aprovarInventario') && (
                          <div className="flex gap-2">
                            <button
                              className="btn primary"
                              disabled={busy}
                              onClick={() =>
                                send('aprovarInventario', {
                                  inventario: i.id,
                                  aprovar: true,
                                  motivo: 'Ajuste conferido pela gestão',
                                })
                              }
                            >
                              Aprovar ajuste
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!pos.inventarios.length && <div className="empty">Nenhuma contagem de inventário.</div>}
            </div>
          )}
          {tab === 1 && (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Venda</th>
                    <th>Lote</th>
                    <th>Destino segregado</th>
                    <th>Qtd. / Estorno</th>
                    <th>Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {pos.devolucoes.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <strong>#{d.venda_numero}</strong>
                        <small>{when(d.criado_em, view)}</small>
                      </td>
                      <td>{d.lote}</td>
                      <td>{d.destino}</td>
                      <td>
                        {d.quantidade} un · {money(d.valor_centavos)} ({d.meio_estorno})
                      </td>
                      <td>{d.motivo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!pos.devolucoes.length && <div className="empty">Nenhuma devolução registrada.</div>}
            </div>
          )}
        </section>
      )}

      {modal && (
        <div className="backdrop">
          <form className="dialog" role="dialog" aria-modal="true" onSubmit={onSubmit}>
            <div className="dialog-head">
              <h2>
                {modal === 'preco' && 'Definir preço vigente'}
                {modal === 'abrirTurno' && 'Abrir turno de caixa'}
                {modal === 'movimentoCaixa' && 'Sangria ou suprimento'}
                {modal === 'fecharTurno' && 'Fechar turno de caixa'}
                {modal === 'cesta' && 'Nova venda (cesta)'}
                {modal === 'pagar' && `Pagamento · Venda #${activeSale?.numero}`}
                {modal === 'demanda' && 'Registrar demanda perdida'}
                {modal === 'inventario' && 'Contagem de inventário'}
                {modal === 'devolver' && 'Registrar devolução segregada'}
              </h2>
              <button type="button" className="icon-btn" onClick={() => setModal(null)}>
                <X />
              </button>
            </div>
            <div className="dialog-body">
              {modal === 'preco' && (
                <>
                  <label className="field">
                    <span>Embalagem (GTIN)</span>
                    <select value={ean} onChange={(e) => setEan(e.target.value)}>
                      {stock.embalagens.map((p) => (
                        <option key={p.ean} value={p.ean}>
                          {p.ean} · {p.embalagem} (x{p.fator})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Valor (R$)</span>
                    <input value={valor} onChange={(e) => setValor(e.target.value)} required />
                  </label>
                </>
              )}
              {modal === 'abrirTurno' && (
                <>
                  <label className="field">
                    <span>Terminal</span>
                    <input value={terminal} onChange={(e) => setTerminal(e.target.value)} required />
                  </label>
                  <label className="field">
                    <span>Fundo de abertura (R$)</span>
                    <input value={abertura} onChange={(e) => setAbertura(e.target.value)} required />
                  </label>
                </>
              )}
              {modal === 'movimentoCaixa' && (
                <>
                  <label className="field">
                    <span>Tipo</span>
                    <select
                      value={tipoCaixa}
                      onChange={(e) => setTipoCaixa(e.target.value as 'Sangria' | 'Suprimento')}
                    >
                      <option value="Sangria">Sangria</option>
                      <option value="Suprimento">Suprimento</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Valor (R$)</span>
                    <input value={valor} onChange={(e) => setValor(e.target.value)} required />
                  </label>
                  <label className="field">
                    <span>Motivo</span>
                    <input value={motivo} onChange={(e) => setMotivo(e.target.value)} required />
                  </label>
                </>
              )}
              {modal === 'fecharTurno' && (
                <>
                  <label className="field">
                    <span>Espécie contado (R$)</span>
                    <input value={valor} onChange={(e) => setValor(e.target.value)} required />
                  </label>
                  <label className="field">
                    <span>Observação (opcional)</span>
                    <input value={motivo} onChange={(e) => setMotivo(e.target.value)} />
                  </label>
                </>
              )}
              {modal === 'cesta' && (
                <>
                  <label className="field">
                    <span>Produto / Preço vigente</span>
                    <select value={ean} onChange={(e) => setEan(e.target.value)}>
                      {pos.precos.map((p) => (
                        <option key={p.ean} value={p.ean}>
                          {p.descricao} ({p.embalagem}) — {money(p.valor_centavos)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Quantidade</span>
                    <input
                      type="number"
                      min={1}
                      value={quantidade}
                      onChange={(e) => setQuantidade(e.target.value)}
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Tipo de operação</span>
                    <select
                      value={tipoOperacao}
                      onChange={(e) => setTipoOperacao(e.target.value as 'Venda' | 'Pré-venda')}
                    >
                      <option value="Venda">Venda direta (PDV)</option>
                      <option value="Pré-venda">Pré-venda / Orçamento de balcão</option>
                    </select>
                  </label>
                  {convenios.length > 0 && (
                    <label className="field">
                      <span>Convênio / PBM / Farmácia Popular (opcional)</span>
                      <select value={convenioId} onChange={(e) => setConvenioId(e.target.value)}>
                        <option value="">Sem convênio</option>
                        {convenios.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nome} ({c.tipo} · Desc {c.desconto_pct}% / Repasse {c.repasse_pct}%)
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="field">
                    <span>Código do vendedor (opcional, ex.: V001)</span>
                    <input
                      placeholder="Padrão: usuário logado"
                      value={vendedorCodigo}
                      onChange={(e) => setVendedorCodigo(e.target.value)}
                    />
                  </label>
                  <label className="field">
                    <span>Desconto (R$)</span>
                    <input value={desconto} onChange={(e) => setDesconto(e.target.value)} />
                  </label>
                </>
              )}
              {modal === 'pagar' && activeSale && (
                <>
                  <p>
                    Total da venda: <strong>{money(activeSale.total_centavos)}</strong>
                  </p>
                  <label className="field">
                    <span>Meio 1</span>
                    <select
                      value={meio1}
                      onChange={(e) => setMeio1(e.target.value as typeof meio1)}
                    >
                      <option value="Dinheiro">Dinheiro</option>
                      <option value="Pix">Pix</option>
                      <option value="Cartão crédito">Cartão crédito</option>
                      <option value="Cartão débito">Cartão débito</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Valor 1 (R$)</span>
                    <input value={valor1} onChange={(e) => setValor1(e.target.value)} required />
                  </label>
                  <label className="field">
                    <span>Meio 2 (opcional)</span>
                    <select
                      value={meio2}
                      onChange={(e) => setMeio2(e.target.value as typeof meio2)}
                    >
                      <option value="Pix">Pix</option>
                      <option value="Dinheiro">Dinheiro</option>
                      <option value="Cartão crédito">Cartão crédito</option>
                      <option value="Cartão débito">Cartão débito</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Valor 2 (R$, opcional)</span>
                    <input value={valor2} onChange={(e) => setValor2(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>Simulador fiscal</span>
                    <select
                      value={simFiscal}
                      onChange={(e) => setSimFiscal(e.target.value as typeof simFiscal)}
                    >
                      <option value="aprovar">Autorizar documento</option>
                      <option value="rejeitar">Simular rejeição</option>
                      <option value="incerto">Simular queda / incerto</option>
                    </select>
                  </label>
                </>
              )}
              {modal === 'demanda' && (
                <>
                  <label className="field">
                    <span>Produto</span>
                    <select value={produtoId} onChange={(e) => setProdutoId(e.target.value)}>
                      {stock.produtos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} · {p.descricao}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Quantidade procurada</span>
                    <input
                      type="number"
                      min={1}
                      value={quantidade}
                      onChange={(e) => setQuantidade(e.target.value)}
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Motivo (sem identificar paciente)</span>
                    <input value={motivo} onChange={(e) => setMotivo(e.target.value)} required />
                  </label>
                </>
              )}
              {modal === 'inventario' && (
                <>
                  <label className="field">
                    <span>Endereço</span>
                    <select value={enderecoTag} onChange={(e) => setEnderecoTag(e.target.value)}>
                      {stock.enderecos.map((e) => (
                        <option key={e.id} value={e.etiqueta}>
                          {e.etiqueta} ({e.deposito})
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
                    <span>Quantidade contada</span>
                    <input
                      type="number"
                      min={0}
                      value={contado}
                      onChange={(e) => setContado(e.target.value)}
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Motivo</span>
                    <input value={motivo} onChange={(e) => setMotivo(e.target.value)} required />
                  </label>
                </>
              )}
              {modal === 'devolver' && (
                <>
                  <label className="field">
                    <span>Venda concluída</span>
                    <select value={vendaId} onChange={(e) => setVendaId(e.target.value)}>
                      {pos.vendas
                        .filter((v) => v.estado === 'Concluída')
                        .map((v) => (
                          <option key={v.id} value={v.id}>
                            Venda #{v.numero} ({money(v.total_centavos)})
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
                    <span>Destino segregado</span>
                    <select value={enderecoTag} onChange={(e) => setEnderecoTag(e.target.value)}>
                      {stock.enderecos
                        .filter((e) => !['Salão de vendas', 'Retaguarda'].includes(e.tipo))
                        .map((e) => (
                          <option key={e.id} value={e.etiqueta}>
                            {e.etiqueta} ({e.tipo})
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Quantidade (un)</span>
                    <input
                      type="number"
                      min={1}
                      value={quantidade}
                      onChange={(e) => setQuantidade(e.target.value)}
                      required
                    />
                  </label>
                  <label className="field">
                    <span>Meio do estorno</span>
                    <select value={meio1} onChange={(e) => setMeio1(e.target.value as typeof meio1)}>
                      <option value="Dinheiro">Dinheiro</option>
                      <option value="Pix">Pix</option>
                      <option value="Cartão crédito">Cartão crédito</option>
                      <option value="Cartão débito">Cartão débito</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Motivo</span>
                    <input value={motivo} onChange={(e) => setMotivo(e.target.value)} required />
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
