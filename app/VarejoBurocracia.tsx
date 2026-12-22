'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CalendarCheck2,
  ClipboardList,
  FileCheck2,
  PackagePlus,
  Printer,
  Stethoscope,
  Users,
  Wrench,
} from 'lucide-react';
import type { View } from '@/lib/model';
import {
  adminDonoPaths,
  adminDonoViewPath,
  type AdminDonoAction,
  type AdminDonoData,
} from '@/lib/admin-dono-model';
import { api, RequestError } from './common';

export const varejoExtraSections = {
  avulsas: { title: 'Avulsas / Devolução', icon: PackagePlus },
  etiquetas: { title: 'Etiquetas EAN', icon: Printer },
  burocracia: { title: 'Burocracia / Licenças', icon: FileCheck2 },
} as const;

export type VarejoExtraSection = keyof typeof varejoExtraSections;

function money(c: number) {
  return (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export default function VarejoBurocracia({
  section,
  view,
  done,
  expire,
}: {
  section: VarejoExtraSection;
  view: View;
  done: (m: string) => void;
  expire: (m: string) => void;
}) {
  const lojaId = view.current.id;
  const [data, setData] = useState<AdminDonoData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [bTab, setBTab] = useState<'docs' | 'equip' | 'medicos' | 'receitas' | 'escala'>('docs');

  // Avulsa form
  const [avTipo, setAvTipo] = useState<'EntradaManual' | 'Bonificacao' | 'DevolucaoFornecedor'>('EntradaManual');
  const [avProd, setAvProd] = useState('');
  const [avForn, setAvForn] = useState('');
  const [avLote, setAvLote] = useState('LOTE-AV01');
  const [avVal, setAvVal] = useState('2028-12-31');
  const [avQtd, setAvQtd] = useState('10');
  const [avCusto, setAvCusto] = useState('0.00');
  const [avDoc, setAvDoc] = useState('');
  const [avMotivo, setAvMotivo] = useState('');

  // Etiquetas selection
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Burocracia forms
  const [docTipo, setDocTipo] = useState('Alvará Sanitário');
  const [docNum, setDocNum] = useState('');
  const [docOrgao, setDocOrgao] = useState('VISA Municipal');
  const [docVenc, setDocVenc] = useState('2027-12-31');
  const [docResp, setDocResp] = useState(view.user.nome);

  const [eqNome, setEqNome] = useState('Geladeira de Termolábeis 01');
  const [eqTipo, setEqTipo] = useState<'Calibração' | 'Preventiva' | 'Corretiva'>('Calibração');
  const [eqProx, setEqProx] = useState('2027-06-30');
  const [eqForn, setEqForn] = useState('');

  const [medNome, setMedNome] = useState('');
  const [medCrm, setMedCrm] = useState('');
  const [medUf, setMedUf] = useState('SP');
  const [medEsp, setMedEsp] = useState('');

  const [recPac, setRecPac] = useState('');
  const [recCpf, setRecCpf] = useState('');
  const [recMed, setRecMed] = useState('');
  const [recCrm, setRecCrm] = useState('');
  const [recProd, setRecProd] = useState('');
  const [recNotif, setRecNotif] = useState('');
  const [recTipo, setRecTipo] = useState('Branca 2 vias (Antimicrobiano)');
  const [recData, setRecData] = useState(() => new Date().toISOString().slice(0, 10));

  const [escNome, setEscNome] = useState(view.user.nome);
  const [escData, setEscData] = useState(() => new Date().toISOString().slice(0, 10));
  const [escTurno, setEscTurno] = useState('Manhã (08:00 - 16:00)');
  const [escEnt, setEscEnt] = useState('08:00');
  const [escSai, setEscSai] = useState('16:00');

  const load = useCallback(async () => {
    try {
      const res = await api<AdminDonoData>(`${adminDonoViewPath}?lojaId=${lojaId}`);
      setData(res);
      if (res.produtos.length) setAvProd((cur) => cur || res.produtos[0].id);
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
        if (res.produtos.length) setAvProd((cur) => cur || res.produtos[0].id);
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

  async function send(acao: AdminDonoAction, body: Record<string, unknown>, okMsg?: string) {
    setBusy(true);
    setError('');
    try {
      const res = await api<{ resumo?: string }>(
        `${adminDonoPaths[acao]}?lojaId=${lojaId}`,
        { acao, ...body },
        crypto.randomUUID(),
      );
      done(okMsg || res.resumo || 'Salvo com sucesso.');
      await load();
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) return expire(e.message);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function imprimirEtiquetas() {
    if (!data) return;
    const list = selectedIds.length
      ? data.produtos.filter((p) => selectedIds.includes(p.id))
      : data.produtos;
    const w = window.open('', '_blank', 'width=820,height=680');
    if (!w) return;
    const cards = list
      .map(
        (p) => `
      <div style="border:1px solid #000;padding:8px;width:190px;font-family:sans-serif;display:inline-block;margin:6px;vertical-align:top">
        <div style="font-size:11px;font-weight:700;height:28px;overflow:hidden">${p.descricao}</div>
        <div style="font-size:20px;font-weight:900;margin:6px 0">${p.preco_centavos > 0 ? money(p.preco_centavos) : 'A definir'}</div>
        <div style="font-family:monospace;font-size:11px;letter-spacing:1px">||| ${p.ean || p.sku} |||</div>
        <div style="font-size:9px;color:#444;margin-top:3px">SKU: ${p.sku} · ${view.current.nome}</div>
      </div>`,
      )
      .join('');
    w.document.write(`<html><body style="padding:12px"><h3>Etiquetas de Gôndola — ${view.current.nome}</h3>${cards}<script>window.print();</script></body></html>`);
    w.document.close();
  }

  if (!data) return <div className="empty">Carregando módulo operacional...</div>;

  return (
    <div className="stack">
      {error && <div className="warning" role="alert">{error}</div>}

      {section === 'avulsas' && (
        <>
          <section className="card">
            <h3>Entrada Manual (sem XML), Bonificação / Brinde e Devolução ao Fornecedor</h3>
            <form
              className="grid-form"
              style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}
              onSubmit={async (e: FormEvent) => {
                e.preventDefault();
                await send('operacaoAvulsa', {
                  tipo: avTipo,
                  fornecedorId: avForn || undefined,
                  produtoId: avProd,
                  loteNumero: avLote,
                  validade: avVal || undefined,
                  quantidade: Number(avQtd),
                  custoUnitCentavos: Math.round(Number(avCusto.replace(',', '.')) * 100) || 0,
                  documentoRef: avDoc || undefined,
                  motivo: avMotivo || `${avTipo} registrada no Varejo`,
                });
                setAvMotivo('');
                setAvDoc('');
              }}
            >
              <label className="field">
                <span>Tipo de Operação</span>
                <select value={avTipo} onChange={(e) => setAvTipo(e.target.value as typeof avTipo)}>
                  <option value="EntradaManual">Entrada Manual (sem XML)</option>
                  <option value="Bonificacao">Bonificação / Brinde</option>
                  <option value="DevolucaoFornecedor">Devolução ao Fornecedor</option>
                </select>
              </label>
              <label className="field">
                <span>Produto</span>
                <select value={avProd} onChange={(e) => setAvProd(e.target.value)} required>
                  {data.produtos.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.descricao} ({p.ean || p.sku})
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Fornecedor (opcional)</span>
                <select value={avForn} onChange={(e) => setAvForn(e.target.value)}>
                  <option value="">Sem fornecedor</option>
                  {data.fornecedores.map((f) => (
                    <option key={f.id} value={f.id}>{f.nome}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Lote</span>
                <input value={avLote} onChange={(e) => setAvLote(e.target.value)} required />
              </label>
              <label className="field">
                <span>Validade</span>
                <input type="date" value={avVal} onChange={(e) => setAvVal(e.target.value)} />
              </label>
              <label className="field">
                <span>Quantidade</span>
                <input type="number" min={1} value={avQtd} onChange={(e) => setAvQtd(e.target.value)} required />
              </label>
              <label className="field">
                <span>Custo Unit. (R$)</span>
                <input value={avCusto} onChange={(e) => setAvCusto(e.target.value)} />
              </label>
              <label className="field">
                <span>Nº Nota / Doc. Ref.</span>
                <input value={avDoc} onChange={(e) => setAvDoc(e.target.value)} placeholder="Opcional" />
              </label>
              <label className="field" style={{ gridColumn: '1 / -1' }}>
                <span>Motivo / Observação</span>
                <input
                  value={avMotivo}
                  onChange={(e) => setAvMotivo(e.target.value)}
                  placeholder="Ex.: Compra avulsa balcão, bonificação distribuidora, devolução por avaria..."
                  required
                />
              </label>
              <div>
                <button type="submit" className="btn primary" disabled={busy}>
                  Registrar e Movimentar Estoque
                </button>
              </div>
            </form>
          </section>

          <section className="card">
            <h3>Histórico de Operações Avulsas</h3>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Tipo</th>
                    <th>Produto</th>
                    <th>Lote / Val.</th>
                    <th>Qtd</th>
                    <th>Fornecedor</th>
                    <th>Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {data.burocracia.operacoesAvulsas.map((o) => (
                    <tr key={o.id}>
                      <td><strong>{o.tipo}</strong></td>
                      <td>{o.produto_nome}</td>
                      <td>{o.lote_numero} · {o.validade || '—'}</td>
                      <td>{o.quantidade}</td>
                      <td>{o.fornecedor_nome || '—'}</td>
                      <td>{o.motivo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!data.burocracia.operacoesAvulsas.length && (
                <div className="empty">Nenhuma operação avulsa registrada ainda.</div>
              )}
            </div>
          </section>
        </>
      )}

      {section === 'etiquetas' && (
        <section className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div>
              <h3 style={{ margin: 0 }}>Impressão de Etiquetas de Preço e Código de Barras</h3>
              <small>Selecione produtos específicos ou clique em imprimir para gerar todas as etiquetas da loja.</small>
            </div>
            <button type="button" className="btn primary" onClick={imprimirEtiquetas}>
              <Printer size={15} /> Imprimir {selectedIds.length ? `${selectedIds.length} selecionada(s)` : 'Todas as Etiquetas'}
            </button>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 36 }}>Sel.</th>
                  <th>Produto</th>
                  <th>SKU</th>
                  <th>EAN</th>
                  <th>Preço Atual</th>
                </tr>
              </thead>
              <tbody>
                {data.produtos.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(p.id)}
                        onChange={(e) =>
                          setSelectedIds((cur) =>
                            e.target.checked ? [...cur, p.id] : cur.filter((x) => x !== p.id),
                          )
                        }
                      />
                    </td>
                    <td><strong>{p.descricao}</strong></td>
                    <td>{p.sku}</td>
                    <td><code>{p.ean || '—'}</code></td>
                    <td>{p.preco_centavos > 0 ? money(p.preco_centavos) : 'Sem preço'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {section === 'burocracia' && (
        <>
          <div className="tabs">
            <button className={bTab === 'docs' ? 'on' : ''} onClick={() => setBTab('docs')}>
              <FileCheck2 size={14} /> Alvarás & Licenças ({data.burocracia.documentos.length})
            </button>
            <button className={bTab === 'equip' ? 'on' : ''} onClick={() => setBTab('equip')}>
              <Wrench size={14} /> Equipamentos & Calibração ({data.burocracia.equipamentos.length})
            </button>
            <button className={bTab === 'medicos' ? 'on' : ''} onClick={() => setBTab('medicos')}>
              <Stethoscope size={14} /> Médicos / Prescritores ({data.burocracia.medicos.length})
            </button>
            <button className={bTab === 'receitas' ? 'on' : ''} onClick={() => setBTab('receitas')}>
              <ClipboardList size={14} /> Receitas Retidas ({data.burocracia.receitas.length})
            </button>
            <button className={bTab === 'escala' ? 'on' : ''} onClick={() => setBTab('escala')}>
              <Users size={14} /> Escala & Ponto ({data.burocracia.escalas.length})
            </button>
          </div>

          {bTab === 'docs' && (
            <section className="card">
              <h3>Documentos e Licenças (Alvará Sanitário, AFE, CRT, Bombeiros)</h3>
              <form
                style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 14 }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  await send('documentoRegulatorio', {
                    tipo: docTipo,
                    numero: docNum,
                    orgaoEmissor: docOrgao,
                    vencimento: docVenc,
                    responsavel: docResp,
                  });
                  setDocNum('');
                }}
              >
                <label className="field">
                  <span>Tipo</span>
                  <select value={docTipo} onChange={(e) => setDocTipo(e.target.value)}>
                    <option>Alvará Sanitário</option>
                    <option>AFE (ANVISA)</option>
                    <option>CRT do Farmacêutico (CRF)</option>
                    <option>Licença Corpo de Bombeiros (AVCB)</option>
                    <option>Alvará de Funcionamento</option>
                  </select>
                </label>
                <label className="field">
                  <span>Número</span>
                  <input value={docNum} onChange={(e) => setDocNum(e.target.value)} required />
                </label>
                <label className="field">
                  <span>Órgão Emissor</span>
                  <input value={docOrgao} onChange={(e) => setDocOrgao(e.target.value)} />
                </label>
                <label className="field">
                  <span>Vencimento</span>
                  <input type="date" value={docVenc} onChange={(e) => setDocVenc(e.target.value)} required />
                </label>
                <label className="field">
                  <span>Responsável</span>
                  <input value={docResp} onChange={(e) => setDocResp(e.target.value)} />
                </label>
                <div style={{ alignSelf: 'end' }}>
                  <button type="submit" className="btn primary" disabled={busy}>Salvar Licença</button>
                </div>
              </form>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr><th>Tipo</th><th>Número</th><th>Órgão</th><th>Vencimento</th><th>Alerta</th></tr>
                  </thead>
                  <tbody>
                    {data.burocracia.documentos.map((d) => (
                      <tr key={d.id}>
                        <td><strong>{d.tipo}</strong></td>
                        <td>{d.numero}</td>
                        <td>{d.orgao_emissor || '—'}</td>
                        <td>{d.vencimento}</td>
                        <td>
                          <span className={'mark ' + (d.dias_restantes < 0 ? 'bad' : d.dias_restantes <= 30 ? 'warn' : 'good')}>
                            {d.dias_restantes < 0 ? `Vencido há ${Math.abs(d.dias_restantes)}d` : `Vence em ${d.dias_restantes}d`}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!data.burocracia.documentos.length && <div className="empty">Nenhuma licença cadastrada.</div>}
              </div>
            </section>
          )}

          {bTab === 'equip' && (
            <section className="card">
              <h3>Agenda de Manutenção e Calibração (Geladeiras, Balanças, Termohigrômetros)</h3>
              <form
                style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 14 }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  await send('equipamentoCalibracao', {
                    equipamento: eqNome,
                    tipoServico: eqTipo,
                    proximaData: eqProx,
                    fornecedor: eqForn || undefined,
                    status: 'Agendado',
                  });
                }}
              >
                <label className="field"><span>Equipamento</span><input value={eqNome} onChange={(e) => setEqNome(e.target.value)} required /></label>
                <label className="field">
                  <span>Serviço</span>
                  <select value={eqTipo} onChange={(e) => setEqTipo(e.target.value as typeof eqTipo)}>
                    <option value="Calibração">Calibração</option>
                    <option value="Preventiva">Preventiva</option>
                    <option value="Corretiva">Corretiva</option>
                  </select>
                </label>
                <label className="field"><span>Próxima Data</span><input type="date" value={eqProx} onChange={(e) => setEqProx(e.target.value)} required /></label>
                <label className="field"><span>Empresa / Técnico</span><input value={eqForn} onChange={(e) => setEqForn(e.target.value)} /></label>
                <div style={{ alignSelf: 'end' }}>
                  <button type="submit" className="btn primary" disabled={busy}>Agendar</button>
                </div>
              </form>
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Equipamento</th><th>Serviço</th><th>Próxima Data</th><th>Fornecedor</th><th>Status</th></tr></thead>
                  <tbody>
                    {data.burocracia.equipamentos.map((eq) => (
                      <tr key={eq.id}>
                        <td><strong>{eq.equipamento}</strong></td>
                        <td>{eq.tipo_servico}</td>
                        <td>{eq.proxima_data}</td>
                        <td>{eq.fornecedor || '—'}</td>
                        <td><span className="mark">{eq.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!data.burocracia.equipamentos.length && <div className="empty">Nenhum equipamento agendado.</div>}
              </div>
            </section>
          )}

          {bTab === 'medicos' && (
            <section className="card">
              <h3>Cadastro de Médicos / Prescritores</h3>
              <form
                style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginBottom: 14 }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  await send('medicoPrescritor', { nome: medNome, crm: medCrm, uf: medUf, especialidade: medEsp || undefined });
                  setMedNome('');
                  setMedCrm('');
                }}
              >
                <label className="field"><span>Nome do Médico</span><input value={medNome} onChange={(e) => setMedNome(e.target.value)} required /></label>
                <label className="field"><span>CRM</span><input value={medCrm} onChange={(e) => setMedCrm(e.target.value)} required /></label>
                <label className="field"><span>UF</span><input value={medUf} maxLength={2} onChange={(e) => setMedUf(e.target.value.toUpperCase())} required /></label>
                <label className="field"><span>Especialidade</span><input value={medEsp} onChange={(e) => setMedEsp(e.target.value)} /></label>
                <div style={{ alignSelf: 'end' }}>
                  <button type="submit" className="btn primary" disabled={busy}>Salvar Médico</button>
                </div>
              </form>
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Nome</th><th>CRM</th><th>UF</th><th>Especialidade</th></tr></thead>
                  <tbody>
                    {data.burocracia.medicos.map((m) => (
                      <tr key={m.id}><td><strong>{m.nome}</strong></td><td>{m.crm}</td><td>{m.uf}</td><td>{m.especialidade || '—'}</td></tr>
                    ))}
                  </tbody>
                </table>
                {!data.burocracia.medicos.length && <div className="empty">Nenhum médico cadastrado.</div>}
              </div>
            </section>
          )}

          {bTab === 'receitas' && (
            <section className="card">
              <h3>Controle de Receitas Retidas / Livro de Controlados</h3>
              <form
                style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginBottom: 14 }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  await send('receitaRetida', {
                    pacienteNome: recPac,
                    pacienteCpf: recCpf || undefined,
                    medicoNome: recMed,
                    medicoCrm: recCrm,
                    produtoDescricao: recProd,
                    numeroNotificacao: recNotif || undefined,
                    tipoReceita: recTipo,
                    dataReceita: recData,
                  });
                  setRecPac('');
                  setRecProd('');
                  setRecNotif('');
                }}
              >
                <label className="field"><span>Paciente</span><input value={recPac} onChange={(e) => setRecPac(e.target.value)} required /></label>
                <label className="field"><span>CPF Paciente</span><input value={recCpf} onChange={(e) => setRecCpf(e.target.value)} /></label>
                <label className="field"><span>Médico</span><input value={recMed} onChange={(e) => setRecMed(e.target.value)} required /></label>
                <label className="field"><span>CRM</span><input value={recCrm} onChange={(e) => setRecCrm(e.target.value)} required /></label>
                <label className="field"><span>Medicamento</span><input value={recProd} onChange={(e) => setRecProd(e.target.value)} required /></label>
                <label className="field"><span>Nº Notificação / Receita</span><input value={recNotif} onChange={(e) => setRecNotif(e.target.value)} /></label>
                <label className="field">
                  <span>Tipo de Receita</span>
                  <select value={recTipo} onChange={(e) => setRecTipo(e.target.value)}>
                    <option>Branca 2 vias (Antimicrobiano)</option>
                    <option>Azul B1 / B2 (Psicotrópico)</option>
                    <option>Amarela A (Entorpecente)</option>
                    <option>Controle Especial C1</option>
                  </select>
                </label>
                <label className="field"><span>Data</span><input type="date" value={recData} onChange={(e) => setRecData(e.target.value)} required /></label>
                <div style={{ alignSelf: 'end' }}>
                  <button type="submit" className="btn primary" disabled={busy}>Registrar Receita</button>
                </div>
              </form>
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Data</th><th>Paciente</th><th>Médico / CRM</th><th>Medicamento</th><th>Tipo / Nº</th></tr></thead>
                  <tbody>
                    {data.burocracia.receitas.map((r) => (
                      <tr key={r.id}>
                        <td>{r.data_receita}</td>
                        <td><strong>{r.paciente_nome}</strong> {r.paciente_cpf ? `(${r.paciente_cpf})` : ''}</td>
                        <td>{r.medico_nome} · CRM {r.medico_crm}</td>
                        <td>{r.produto_descricao}</td>
                        <td>{r.tipo_receita} {r.numero_notificacao ? `#${r.numero_notificacao}` : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!data.burocracia.receitas.length && <div className="empty">Nenhuma receita retida registrada.</div>}
              </div>
            </section>
          )}

          {bTab === 'escala' && (
            <section className="card">
              <h3><CalendarCheck2 size={16} /> Escala de Funcionários e Registro de Ponto</h3>
              <form
                style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 14 }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  await send('escalaPonto', {
                    colaboradorNome: escNome,
                    dataRef: escData,
                    turno: escTurno,
                    entrada: escEnt,
                    saida: escSai,
                  });
                }}
              >
                <label className="field"><span>Colaborador</span><input value={escNome} onChange={(e) => setEscNome(e.target.value)} required /></label>
                <label className="field"><span>Data</span><input type="date" value={escData} onChange={(e) => setEscData(e.target.value)} required /></label>
                <label className="field"><span>Turno</span><input value={escTurno} onChange={(e) => setEscTurno(e.target.value)} required /></label>
                <label className="field"><span>Entrada</span><input value={escEnt} onChange={(e) => setEscEnt(e.target.value)} /></label>
                <label className="field"><span>Saída</span><input value={escSai} onChange={(e) => setEscSai(e.target.value)} /></label>
                <div style={{ alignSelf: 'end' }}>
                  <button type="submit" className="btn primary" disabled={busy}>Registrar Ponto</button>
                </div>
              </form>
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Data</th><th>Colaborador</th><th>Turno</th><th>Entrada</th><th>Saída</th></tr></thead>
                  <tbody>
                    {data.burocracia.escalas.map((es) => (
                      <tr key={es.id}>
                        <td>{es.data_ref}</td>
                        <td><strong>{es.colaborador_nome}</strong></td>
                        <td>{es.turno}</td>
                        <td>{es.entrada || '—'}</td>
                        <td>{es.saida || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!data.burocracia.escalas.length && <div className="empty">Nenhum registro de escala/ponto.</div>}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
