import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BadgePercent,
  CalendarClock,
  Check,
  CircleAlert,
  Download,
  FileSpreadsheet,
  Globe,
  HandCoins,
  PackageSearch,
  Plus,
  Settings,
  ShieldAlert,
  Upload,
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
  type Titulo,
} from '@/lib/gestao-pro-model';
import { api, RequestError } from './common';

export const gestaoProSections = {
  financeiro: { name: 'Financeiro (Pagar / Receber)', icon: HandCoins },
  convenios: { name: 'Convênios e PBM', icon: BadgePercent },
  dre: { name: 'DRE, Margem e Comissões', icon: FileSpreadsheet },
  validades: { name: 'Validades e Perdas', icon: CalendarClock },
  sngpc: { name: 'SNGPC (Controlados)', icon: ShieldAlert },
  encomendas: { name: 'Encomendas', icon: PackageSearch },
  rede: { name: 'Estoque na Rede', icon: Globe },
  integracoes: { name: 'Integrações, SEFAZ e CSV', icon: Settings },
};
export type GestaoProSection = keyof typeof gestaoProSections;

function money(cents: number) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function toCents(value: string) {
  const n = Number(value.replace(',', '.').trim());
  return Number.isFinite(n) ? Math.round(n * 100) : -1;
}

export default function GestaoProArea({
  view,
  section,
  done,
  expire,
}: {
  view: View;
  section: GestaoProSection;
  done: (message: string) => void;
  expire: (message?: string) => void;
}) {
  const role = view.current.perfil;
  const lojaId = view.current.id;
  const [pro, setPro] = useState<GestaoProView | null>(null);
  const [stock, setStock] = useState<Stock | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<string | null>(null);
  const [activeTitulo, setActiveTitulo] = useState<Titulo | null>(null);
  const [faixaFiltro, setFaixaFiltro] = useState('');
  const [buscaRede, setBuscaRede] = useState('');

  // Forms
  const [codigo, setCodigo] = useState('');
  const [nome, setNome] = useState('');
  const [tipoConv, setTipoConv] = useState<'Convênio' | 'PBM' | 'Farmácia Popular' | 'Crediário'>('PBM');
  const [descPct, setDescPct] = useState('10');
  const [repPct, setRepPct] = useState('30');
  const [prazo, setPrazo] = useState('30');

  const [tipoTit, setTipoTit] = useState<'Pagar' | 'Receber'>('Pagar');
  const [parceiro, setParceiro] = useState('');
  const [descricao, setDescricao] = useState('');
  const [vencimento, setVencimento] = useState('2026-12-31');
  const [valor, setValor] = useState('100.00');
  const [meioBaixa, setMeioBaixa] = useState<'Dinheiro' | 'Pix' | 'Boleto' | 'Transferência' | 'Cartão'>('Pix');
  const [motivo, setMotivo] = useState('');

  const [loteId, setLoteId] = useState('');
  const [enderecoTag, setEnderecoTag] = useState('');
  const [qtd, setQtd] = useState('1');
  const [catPerda, setCatPerda] = useState<'Vencimento' | 'Avaria' | 'Quebra' | 'Extravio'>('Vencimento');

  const [tipoSngpc, setTipoSngpc] = useState<'Entrada' | 'Saída Venda' | 'Perda' | 'Transferência'>('Saída Venda');
  const [receita, setReceita] = useState('');
  const [crm, setCrm] = useState('');
  const [docComprador, setDocComprador] = useState('');

  const [prodId, setProdId] = useState('');
  const [telefone, setTelefone] = useState('');

  const [ean, setEan] = useState('');
  const [custo, setCusto] = useState('5.00');
  const [pmc, setPmc] = useState('20.00');
  const [userId, setUserId] = useState('');
  const [comissaoPct, setComissaoPct] = useState('3');
  const [csvText, setCsvText] = useState('');
  const [cfgFiscalProv, setCfgFiscalProv] = useState<'Simulador' | 'Focus NFe' | 'ACBr' | 'TecnoSpeed'>('Simulador');
  const [cfgFiscalAmb, setCfgFiscalAmb] = useState<'Homologação' | 'Produção'>('Homologação');
  const [cfgUf, setCfgUf] = useState('RN');
  const [cfgSerie, setCfgSerie] = useState('1');
  const [cfgCsc, setCfgCsc] = useState('');
  const [cfgPixChave, setCfgPixChave] = useState('');
  const [cfgPixRec, setCfgPixRec] = useState('');
  const [cfgTef, setCfgTef] = useState<'Simulador' | 'SiTef' | 'Stone' | 'Mercado Pago'>('Simulador');
  const [cfgPbm, setCfgPbm] = useState<'Simulador' | 'Farmácia Popular' | 'Funcional' | 'e-Pharma'>('Simulador');
  const [cfgCrf, setCfgCrf] = useState('');
  const [cfgLargura, setCfgLargura] = useState<'58' | '80'>('80');
  const [cfgRedeUrl, setCfgRedeUrl] = useState('http://127.0.0.1:3000');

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
      setActiveTitulo(null);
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
        <div className="empty">Carregando {gestaoProSections[section].name.toLowerCase()}…</div>
      </section>
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (modal === 'convenio') {
      await send('convenio', {
        codigo: codigo.trim().toUpperCase(),
        nome,
        tipo: tipoConv,
        descontoPct: Number(descPct),
        repassePct: Number(repPct),
        prazoDias: Number(prazo),
      });
    } else if (modal === 'titulo') {
      await send('titulo', {
        tipo: tipoTit,
        parceiroNome: parceiro,
        descricao,
        vencimento,
        valorCentavos: toCents(valor),
      });
    } else if (modal === 'baixar' && activeTitulo) {
      await send('baixarTitulo', {
        titulo: activeTitulo.id,
        valorCentavos: toCents(valor),
        meio: meioBaixa,
        motivo,
      });
    } else if (modal === 'perda') {
      await send('perda', {
        endereco: enderecoTag || stock!.enderecos[0]?.etiqueta,
        lote: loteId || stock!.lotes[0]?.id,
        quantidade: Number(qtd),
        categoria: catPerda,
        motivo,
      });
    } else if (modal === 'sngpc') {
      await send('sngpc', {
        lote: loteId || stock!.lotes[0]?.id,
        tipo: tipoSngpc,
        quantidade: Number(qtd),
        ...(receita.trim() ? { numeroReceita: receita.trim() } : {}),
        ...(crm.trim() ? { prescritorCrm: crm.trim() } : {}),
        ...(docComprador.trim() ? { compradorDocumento: docComprador.trim() } : {}),
        observacao: motivo,
      });
    } else if (modal === 'encomenda') {
      await send('encomenda', {
        clienteNome: nome,
        telefone,
        produto: prodId || stock!.produtos[0]?.id,
        quantidade: Number(qtd),
        observacao: motivo,
      });
    } else if (modal === 'promocao') {
      await send('promocao', {
        ean: ean || stock!.embalagens[0]?.ean,
        promocaoCentavos: valor.trim() ? toCents(valor) : null,
        custoMedioCentavos: Math.max(0, toCents(custo)),
        pmcCentavos: pmc.trim() ? toCents(pmc) : null,
      });
    } else if (modal === 'comissao') {
      await send('comissaoVendedor', {
        usuarioId: userId || pro!.comissoes[0]?.usuario_id,
        comissaoPct: Number(comissaoPct),
      });
    } else if (modal === 'csv') {
      await send('importarCatalogo', { csv: csvText });
      setCsvText('');
    } else if (modal === 'integracoes') {
      await send('configIntegracoes', {
        fiscalProvedor: cfgFiscalProv,
        fiscalAmbiente: cfgFiscalAmb,
        fiscalUf: cfgUf.trim().toUpperCase(),
        fiscalSerie: Number(cfgSerie) || 1,
        fiscalCscId: cfgCsc.trim() || null,
        pixChave: cfgPixChave.trim() || null,
        pixRecebedor: cfgPixRec.trim() || null,
        tefProvedor: cfgTef,
        pbmProvedor: cfgPbm,
        sngpcCrfRt: cfgCrf.trim() || null,
        impressoraLarguraMm: cfgLargura === '58' ? 58 : 80,
        servidorRedeUrl: cfgRedeUrl.trim() || 'http://127.0.0.1:3000',
      });
    }
  }

  function exportSngpcXml() {
    const esc = (s: string | null | undefined) =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    const items = pro!.sngpc
      .map(
        (r) =>
          `    <movimento tipo="${esc(r.tipo)}" data="${esc(r.criado_em)}">\n` +
          `      <sku>${esc(r.sku)}</sku><produto>${esc(r.descricao)}</produto><lote>${esc(r.lote)}</lote><quantidade>${r.quantidade}</quantidade>\n` +
          `      <receita>${esc(r.numero_receita)}</receita><crm>${esc(r.prescritor_crm)}</crm><comprador>${esc(r.comprador_documento)}</comprador>\n` +
          `    </movimento>`,
      )
      .join('\n');
    const xml =
      `<?xml version="1.0" encoding="UTF-8"?>\n<mensagemSNGPC xmlns="urn:sngpc-schema">\n` +
      `  <cabecalho><filial>${esc(view.current.nome)}</filial><crfRT>${esc(pro!.integracoes.sngpc_crf_rt)}</crfRT><geradoEm>${new Date().toISOString()}</geradoEm></cabecalho>\n` +
      `  <movimentacoes>\n${items}\n  </movimentacoes>\n</mensagemSNGPC>\n`;
    const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sngpc-movimentacao.xml';
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportBmpoCsv() {
    const byLot = new Map<string, { sku: string; desc: string; lote: string; ent: number; sai: number; per: number }>();
    for (const r of pro!.sngpc) {
      const k = r.sku + '|' + r.lote;
      const cur = byLot.get(k) ?? { sku: r.sku, desc: r.descricao, lote: r.lote, ent: 0, sai: 0, per: 0 };
      if (r.tipo === 'Entrada') cur.ent += r.quantidade;
      else if (r.tipo === 'Perda') cur.per += r.quantidade;
      else cur.sai += r.quantidade;
      byLot.set(k, cur);
    }
    const rows = [
      'SKU;PRODUTO;LOTE;ENTRADAS;SAIDAS;PERDAS;SALDO_PERIODO',
      ...[...byLot.values()].map(
        (x) => `${x.sku};"${x.desc}";${x.lote};${x.ent};${x.sai};${x.per};${x.ent - x.sai - x.per}`,
      ),
    ].join('\n');
    const blob = new Blob(['\uFEFF' + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bmpo-controlados.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  const validadesFiltradas = faixaFiltro
    ? pro.validades.filter((v) => v.faixa === faixaFiltro)
    : pro.validades;

  const redeFiltrada = buscaRede.trim()
    ? pro.estoqueRede.filter((r) =>
        (r.sku + ' ' + r.descricao + ' ' + r.loja_nome)
          .toLowerCase()
          .includes(buscaRede.trim().toLowerCase()),
      )
    : pro.estoqueRede;

  return (
    <div>
      <div className="page-heading">
        <div>
          <h1>{gestaoProSections[section].name}</h1>
          <p>
            {view.current.empresa} · Filial {view.current.nome}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {section === 'financeiro' && mayGestaoPro(role, 'titulo') && (
            <button
              className="btn primary"
              onClick={() => {
                setTipoTit('Pagar');
                setParceiro('');
                setDescricao('');
                setValor('100.00');
                setModal('titulo');
              }}
            >
              <Plus />
              Lançar título
            </button>
          )}
          {section === 'convenios' && mayGestaoPro(role, 'convenio') && (
            <button
              className="btn primary"
              onClick={() => {
                setCodigo('FPOP');
                setNome('Farmácia Popular');
                setTipoConv('Farmácia Popular');
                setDescPct('10');
                setRepPct('40');
                setPrazo('30');
                setModal('convenio');
              }}
            >
              <Plus />
              Novo convênio / PBM
            </button>
          )}
          {section === 'dre' && (
            <>
              {mayGestaoPro(role, 'promocao') && (
                <button
                  className="btn ghost"
                  onClick={() => {
                    setEan(stock.embalagens[0]?.ean || '');
                    setValor('');
                    setCusto('5.00');
                    setPmc('25.00');
                    setModal('promocao');
                  }}
                >
                  Promoção / Custo / PMC
                </button>
              )}
              {mayGestaoPro(role, 'comissaoVendedor') && (
                <button
                  className="btn primary"
                  onClick={() => {
                    setUserId(pro.comissoes[0]?.usuario_id || '');
                    setComissaoPct('3');
                    setModal('comissao');
                  }}
                >
                  <Plus />
                  Definir % comissão
                </button>
              )}
            </>
          )}
          {section === 'validades' && mayGestaoPro(role, 'perda') && (
            <button
              className="btn primary"
              onClick={() => {
                setEnderecoTag(stock.enderecos[0]?.etiqueta || '');
                setLoteId(stock.lotes[0]?.id || '');
                setQtd('1');
                setMotivo('Baixa por vencimento');
                setModal('perda');
              }}
            >
              <Plus />
              Baixar perda / vencido
            </button>
          )}
          {section === 'sngpc' && (
            <>
              <button className="btn ghost" onClick={exportBmpoCsv}>
                <Download size={14} />
                Gerar BMPO (CSV)
              </button>
              <button className="btn ghost" onClick={exportSngpcXml}>
                <Download size={14} />
                Exportar XML SNGPC
              </button>
              {mayGestaoPro(role, 'sngpc') && (
                <button
                  className="btn primary"
                  onClick={() => {
                    setLoteId(stock.lotes[0]?.id || '');
                    setQtd('1');
                    setReceita('');
                    setCrm('');
                    setDocComprador('');
                    setMotivo('Escrituração Portaria 344');
                    setModal('sngpc');
                  }}
                >
                  <Plus />
                  Escriturar controlado
                </button>
              )}
            </>
          )}
          {section === 'integracoes' && mayGestaoPro(role, 'configIntegracoes') && (
            <>
              <button
                className="btn ghost"
                onClick={() => {
                  setCsvText(
                    'SKU;DESCRICAO;FABRICANTE;CATEGORIA;UNIDADE;EAN;EMBALAGEM;FATOR;PRECO;CUSTO;PMC;CONTROLADO\n',
                  );
                  setModal('csv');
                }}
              >
                <Upload size={14} />
                Importar CSV / CMED
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  const cfg = pro.integracoes;
                  setCfgFiscalProv(cfg.fiscal_provedor);
                  setCfgFiscalAmb(cfg.fiscal_ambiente);
                  setCfgUf(cfg.fiscal_uf);
                  setCfgSerie(String(cfg.fiscal_serie));
                  setCfgCsc(cfg.fiscal_csc_id || '');
                  setCfgPixChave(cfg.pix_chave || '');
                  setCfgPixRec(cfg.pix_recebedor || view.current.empresa);
                  setCfgTef(cfg.tef_provedor);
                  setCfgPbm(cfg.pbm_provedor);
                  setCfgCrf(cfg.sngpc_crf_rt || '');
                  setCfgLargura(String(cfg.impressora_largura_mm) as '58' | '80');
                  setCfgRedeUrl(cfg.servidor_rede_url);
                  setModal('integracoes');
                }}
              >
                <Settings size={14} />
                Editar integrações
              </button>
            </>
          )}
          {section === 'encomendas' && mayGestaoPro(role, 'encomenda') && (
            <button
              className="btn primary"
              onClick={() => {
                setNome('');
                setTelefone('');
                setProdId(stock.produtos[0]?.id || '');
                setQtd('1');
                setMotivo('Encomenda solicitada no balcão');
                setModal('encomenda');
              }}
            >
              <Plus />
              Nova encomenda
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

      {section === 'financeiro' && (
        <>
          <div className="metrics three">
            <div className="card kpi">
              <span>
                <small>Contas a pagar (aberto)</small>
                <strong>{money(pro.resumoFinanceiro.pagarAberto)}</strong>
              </span>
            </div>
            <div className="card kpi">
              <span>
                <small>Contas a receber (aberto)</small>
                <strong>{money(pro.resumoFinanceiro.receberAberto)}</strong>
              </span>
            </div>
            <div className="card kpi">
              <span>
                <small>Total liquidado</small>
                <strong>{money(pro.resumoFinanceiro.liquidado)}</strong>
              </span>
            </div>
          </div>
          <section className="card directory">
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th># / Tipo</th>
                    <th>Parceiro / Descrição</th>
                    <th>Vencimento</th>
                    <th>Valor / Pago / Aberto</th>
                    <th>Situação</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {pro.titulos.map((t) => {
                    const aberto = t.valor_centavos - t.pago_centavos;
                    return (
                      <tr key={t.id}>
                        <td>
                          <strong>#{t.numero}</strong>
                          <small>{t.tipo}</small>
                        </td>
                        <td>
                          <strong>{t.parceiro_nome}</strong>
                          <small>
                            {t.descricao} ({t.origem})
                          </small>
                        </td>
                        <td>{t.vencimento}</td>
                        <td>
                          <strong>{money(t.valor_centavos)}</strong>
                          <small>
                            Pago: {money(t.pago_centavos)} · Aberto: {money(aberto)}
                          </small>
                        </td>
                        <td>
                          <span className={'mark ' + (t.estado === 'Liquidado' ? 'good' : '')}>
                            {t.estado}
                          </span>
                        </td>
                        <td>
                          {['Aberto', 'Parcial'].includes(t.estado) && mayGestaoPro(role, 'baixarTitulo') && (
                            <button
                              className="btn ghost"
                              onClick={() => {
                                setActiveTitulo(t);
                                setValor((aberto / 100).toFixed(2));
                                setMotivo('Baixa financeira');
                                setModal('baixar');
                              }}
                            >
                              Baixar
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!pro.titulos.length && <div className="empty">Nenhum título financeiro cadastrado.</div>}
            </div>
          </section>
        </>
      )}

      {section === 'convenios' && (
        <section className="card directory">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Nome</th>
                  <th>Tipo</th>
                  <th>Desconto cliente</th>
                  <th>Repasse parceiro</th>
                  <th>Prazo</th>
                </tr>
              </thead>
              <tbody>
                {pro.convenios.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <span className="mark good">{c.codigo}</span>
                    </td>
                    <td>
                      <strong>{c.nome}</strong>
                    </td>
                    <td>{c.tipo}</td>
                    <td>{c.desconto_pct}%</td>
                    <td>{c.repasse_pct}%</td>
                    <td>{c.prazo_dias} dias</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!pro.convenios.length && <div className="empty">Nenhum convênio ou PBM cadastrado.</div>}
          </div>
        </section>
      )}

      {section === 'dre' && (
        <>
          <div className="metrics">
            <div className="card kpi">
              <span>
                <small>Faturamento líquido</small>
                <strong>{money(pro.dre.faturamentoLiquido)}</strong>
              </span>
            </div>
            <div className="card kpi">
              <span>
                <small>CMV estimado</small>
                <strong>{money(pro.dre.cmvEstimado)}</strong>
              </span>
            </div>
            <div className="card kpi">
              <span>
                <small>Margem bruta</small>
                <strong>{money(pro.dre.margemBruta)}</strong>
              </span>
            </div>
            <div className="card kpi">
              <span>
                <small>Margem %</small>
                <strong>{pro.dre.margemPct}%</strong>
              </span>
            </div>
          </div>
          <section className="card directory">
            <div className="card-heading">
              <h2>Comissões por código de vendedor</h2>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Vendedor</th>
                    <th>Cupons</th>
                    <th>Total vendido</th>
                    <th>% Comissão</th>
                    <th>Valor comissão</th>
                  </tr>
                </thead>
                <tbody>
                  {pro.comissoes.map((c) => (
                    <tr key={c.usuario_id}>
                      <td>
                        <span className="mark good">{c.vendedor_codigo}</span>
                      </td>
                      <td>
                        <strong>{c.vendedor_nome}</strong>
                      </td>
                      <td>{c.cupons}</td>
                      <td>{money(c.vendas_centavos)}</td>
                      <td>{c.comissao_pct}%</td>
                      <td>
                        <strong>{money(c.comissao_centavos)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {section === 'validades' && (
        <section className="card directory">
          <div className="tabs" style={{ flexWrap: 'wrap' }}>
            {['', 'Vencido', 'Até 30 dias', '31 a 60 dias', '61 a 90 dias', 'Acima de 90 dias'].map((f) => (
              <button key={f || 'all'} className={faixaFiltro === f ? 'on' : ''} onClick={() => setFaixaFiltro(f)}>
                {f || 'Todos os lotes'}
              </button>
            ))}
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Faixa</th>
                  <th>Produto / Lote</th>
                  <th>Endereço</th>
                  <th>Validade</th>
                  <th>Dias</th>
                  <th>Saldo físico</th>
                </tr>
              </thead>
              <tbody>
                {validadesFiltradas.map((v) => (
                  <tr key={v.lote_id + v.etiqueta}>
                    <td>
                      <span className={'mark ' + (v.faixa === 'Acima de 90 dias' ? 'good' : '')}>
                        {v.faixa}
                      </span>
                    </td>
                    <td>
                      <strong>{v.descricao}</strong>
                      <small>
                        {v.sku} · Lote {v.lote}
                      </small>
                    </td>
                    <td>{v.etiqueta}</td>
                    <td>{v.validade || 'Sem data'}</td>
                    <td>{v.dias_restantes !== null ? v.dias_restantes + ' d' : '-'}</td>
                    <td>
                      <strong>{v.fisico}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!validadesFiltradas.length && <div className="empty">Nenhum lote nesta faixa de validade.</div>}
          </div>
        </section>
      )}

      {section === 'sngpc' && (
        <section className="card directory">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Tipo</th>
                  <th>Produto / Lote</th>
                  <th>Qtd.</th>
                  <th>Receita / CRM / Comprador</th>
                  <th>Observação</th>
                </tr>
              </thead>
              <tbody>
                {pro.sngpc.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <span className="mark">{s.tipo}</span>
                    </td>
                    <td>
                      <strong>{s.descricao}</strong>
                      <small>
                        {s.sku} · Lote {s.lote}
                      </small>
                    </td>
                    <td>{s.quantidade}</td>
                    <td>
                      {s.numero_receita ? `Rec. ${s.numero_receita} · CRM ${s.prescritor_crm} · Doc ${s.comprador_documento}` : '-'}
                    </td>
                    <td>{s.observacao}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!pro.sngpc.length && (
              <div className="empty">Nenhuma escrituração SNGPC registrada nesta filial.</div>
            )}
          </div>
        </section>
      )}

      {section === 'encomendas' && (
        <section className="card directory">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Cliente / Telefone</th>
                  <th>Produto / Qtd.</th>
                  <th>Situação</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {pro.encomendas.map((en) => (
                  <tr key={en.id}>
                    <td>
                      <strong>#{en.numero}</strong>
                    </td>
                    <td>
                      <strong>{en.cliente_nome}</strong>
                      <small>{en.telefone}</small>
                    </td>
                    <td>
                      {en.quantidade}x {en.descricao} ({en.sku})
                      <small>{en.observacao}</small>
                    </td>
                    <td>
                      <span className={'mark ' + (en.estado === 'Entregue' ? 'good' : '')}>{en.estado}</span>
                    </td>
                    <td>
                      {en.estado !== 'Entregue' && en.estado !== 'Expirada' && (
                        <div className="flex gap-2">
                          <button
                            className="btn ghost"
                            disabled={busy}
                            onClick={() =>
                              send('etapaEncomenda', {
                                encomenda: en.id,
                                estado: en.estado === 'Solicitada' ? 'Disponível' : 'Entregue',
                              })
                            }
                          >
                            {en.estado === 'Solicitada' ? 'Marcar disponível' : 'Entregar'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!pro.encomendas.length && <div className="empty">Nenhuma encomenda registrada.</div>}
          </div>
        </section>
      )}

      {section === 'rede' && (
        <section className="card directory">
          <div className="filters">
            <input
              type="search"
              placeholder="Buscar produto ou filial na rede..."
              value={buscaRede}
              onChange={(e) => setBuscaRede(e.target.value)}
            />
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Filial</th>
                  <th>SKU</th>
                  <th>Produto</th>
                  <th>Disponível</th>
                </tr>
              </thead>
              <tbody>
                {redeFiltrada.map((r, i) => (
                  <tr key={r.loja_id + r.sku + i}>
                    <td>
                      <strong>{r.loja_nome}</strong>
                    </td>
                    <td>{r.sku}</td>
                    <td>{r.descricao}</td>
                    <td>
                      <span className="mark good">{r.disponivel} un</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!redeFiltrada.length && <div className="empty">Nenhum saldo disponível encontrado na rede.</div>}
          </div>
        </section>
      )}

      {section === 'integracoes' && (
        <section className="card directory">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Módulo / Integração</th>
                  <th>Configuração atual da filial</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>SEFAZ / NFC-e / NF-e</strong></td>
                  <td>
                    {pro.integracoes.fiscal_provedor} · Ambiente: <strong>{pro.integracoes.fiscal_ambiente}</strong> · UF: {pro.integracoes.fiscal_uf} · Série {pro.integracoes.fiscal_serie}
                  </td>
                </tr>
                <tr>
                  <td><strong>Pix (BACEN Copia-e-Cola)</strong></td>
                  <td>
                    Chave: <strong>{pro.integracoes.pix_chave || 'Não configurada'}</strong> · Recebedor: {pro.integracoes.pix_recebedor || '-'}
                  </td>
                </tr>
                <tr>
                  <td><strong>TEF / Maquininha</strong></td>
                  <td>{pro.integracoes.tef_provedor}</td>
                </tr>
                <tr>
                  <td><strong>PBM / Farmácia Popular</strong></td>
                  <td>{pro.integracoes.pbm_provedor}</td>
                </tr>
                <tr>
                  <td><strong>SNGPC / Responsável Técnico</strong></td>
                  <td>CRF RT: {pro.integracoes.sngpc_crf_rt || 'Não informado'}</td>
                </tr>
                <tr>
                  <td><strong>Impressora Térmica & Rede Local</strong></td>
                  <td>
                    Bobina {pro.integracoes.impressora_largura_mm}mm · Servidor dos caixas: <code>{pro.integracoes.servidor_rede_url}</code>
                  </td>
                </tr>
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
                {modal === 'convenio' && 'Cadastrar convênio / PBM'}
                {modal === 'titulo' && 'Lançar título financeiro'}
                {modal === 'baixar' && `Baixar título #${activeTitulo?.numero}`}
                {modal === 'perda' && 'Baixar perda / vencimento'}
                {modal === 'sngpc' && 'Escrituração SNGPC (Controlados)'}
                {modal === 'encomenda' && 'Registrar encomenda'}
                {modal === 'promocao' && 'Promoção, custo médio e PMC'}
                {modal === 'comissao' && 'Definir % comissão do vendedor'}
                {modal === 'csv' && 'Importar catálogo CSV / Tabela CMED'}
                {modal === 'integracoes' && 'Configurar integrações da filial'}
              </h2>
              <button type="button" className="icon-btn" onClick={() => setModal(null)}>
                <X />
              </button>
            </div>
            <div className="dialog-body">
              {modal === 'convenio' && (
                <>
                  <label className="field">
                    <span>Código</span>
                    <input value={codigo} onChange={(e) => setCodigo(e.target.value)} required />
                  </label>
                  <label className="field">
                    <span>Nome</span>
                    <input value={nome} onChange={(e) => setNome(e.target.value)} required />
                  </label>
                  <label className="field">
                    <span>Tipo</span>
                    <select value={tipoConv} onChange={(e) => setTipoConv(e.target.value as typeof tipoConv)}>
                      <option value="PBM">PBM</option>
                      <option value="Farmácia Popular">Farmácia Popular</option>
                      <option value="Convênio">Convênio</option>
                      <option value="Crediário">Crediário</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Desconto cliente (%)</span>
                    <input type="number" step="0.01" value={descPct} onChange={(e) => setDescPct(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>Repasse parceiro (%)</span>
                    <input type="number" step="0.01" value={repPct} onChange={(e) => setRepPct(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>Prazo repasse (dias)</span>
                    <input type="number" value={prazo} onChange={(e) => setPrazo(e.target.value)} />
                  </label>
                </>
              )}
              {modal === 'titulo' && (
                <>
                  <label className="field">
                    <span>Tipo</span>
                    <select value={tipoTit} onChange={(e) => setTipoTit(e.target.value as 'Pagar' | 'Receber')}>
                      <option value="Pagar">Contas a Pagar</option>
                      <option value="Receber">Contas a Receber</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Fornecedor / Parceiro</span>
                    <input value={parceiro} onChange={(e) => setParceiro(e.target.value)} required />
                  </label>
                  <label className="field">
                    <span>Descrição</span>
                    <input value={descricao} onChange={(e) => setDescricao(e.target.value)} required />
                  </label>
                  <label className="field">
                    <span>Vencimento</span>
                    <input type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} required />
                  </label>
                  <label className="field">
                    <span>Valor (R$)</span>
                    <input value={valor} onChange={(e) => setValor(e.target.value)} required />
                  </label>
                </>
              )}
              {modal === 'baixar' && (
                <>
                  <label className="field">
                    <span>Valor da baixa (R$) — aceita baixa parcial</span>
                    <input value={valor} onChange={(e) => setValor(e.target.value)} required />
                  </label>
                  <label className="field">
                    <span>Meio</span>
                    <select value={meioBaixa} onChange={(e) => setMeioBaixa(e.target.value as typeof meioBaixa)}>
                      <option value="Pix">Pix</option>
                      <option value="Dinheiro">Dinheiro</option>
                      <option value="Boleto">Boleto</option>
                      <option value="Transferência">Transferência</option>
                      <option value="Cartão">Cartão</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Motivo</span>
                    <input value={motivo} onChange={(e) => setMotivo(e.target.value)} required />
                  </label>
                </>
              )}
              {modal === 'perda' && (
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
                    <span>Categoria</span>
                    <select value={catPerda} onChange={(e) => setCatPerda(e.target.value as typeof catPerda)}>
                      <option value="Vencimento">Vencimento</option>
                      <option value="Avaria">Avaria</option>
                      <option value="Quebra">Quebra</option>
                      <option value="Extravio">Extravio</option>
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
              {modal === 'sngpc' && (
                <>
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
                    <span>Tipo de movimentação</span>
                    <select value={tipoSngpc} onChange={(e) => setTipoSngpc(e.target.value as typeof tipoSngpc)}>
                      <option value="Saída Venda">Saída Venda</option>
                      <option value="Entrada">Entrada</option>
                      <option value="Perda">Perda</option>
                      <option value="Transferência">Transferência</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Quantidade</span>
                    <input type="number" min={1} value={qtd} onChange={(e) => setQtd(e.target.value)} required />
                  </label>
                  <label className="field">
                    <span>Nº Notificação / Receita</span>
                    <input value={receita} onChange={(e) => setReceita(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>CRM / CRO Prescritor</span>
                    <input value={crm} onChange={(e) => setCrm(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>CPF / RG Comprador</span>
                    <input value={docComprador} onChange={(e) => setDocComprador(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>Observação</span>
                    <input value={motivo} onChange={(e) => setMotivo(e.target.value)} required />
                  </label>
                </>
              )}
              {modal === 'encomenda' && (
                <>
                  <label className="field">
                    <span>Cliente</span>
                    <input value={nome} onChange={(e) => setNome(e.target.value)} required />
                  </label>
                  <label className="field">
                    <span>Telefone / WhatsApp</span>
                    <input value={telefone} onChange={(e) => setTelefone(e.target.value)} required />
                  </label>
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
                    <span>Quantidade</span>
                    <input type="number" min={1} value={qtd} onChange={(e) => setQtd(e.target.value)} required />
                  </label>
                  <label className="field">
                    <span>Observação</span>
                    <input value={motivo} onChange={(e) => setMotivo(e.target.value)} required />
                  </label>
                </>
              )}
              {modal === 'promocao' && (
                <>
                  <label className="field">
                    <span>Embalagem (GTIN)</span>
                    <select value={ean} onChange={(e) => setEan(e.target.value)}>
                      {stock.embalagens.map((p) => (
                        <option key={p.ean} value={p.ean}>
                          {p.ean} · {p.embalagem}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Preço promocional (R$, deixe vazio para remover)</span>
                    <input value={valor} onChange={(e) => setValor(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>Custo médio unitário (R$)</span>
                    <input value={custo} onChange={(e) => setCusto(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>PMC — Preço Máximo ao Consumidor (R$)</span>
                    <input value={pmc} onChange={(e) => setPmc(e.target.value)} />
                  </label>
                </>
              )}
              {modal === 'comissao' && (
                <>
                  <label className="field">
                    <span>Vendedor</span>
                    <select value={userId} onChange={(e) => setUserId(e.target.value)}>
                      {pro.comissoes.map((c) => (
                        <option key={c.usuario_id} value={c.usuario_id}>
                          {c.vendedor_codigo} · {c.vendedor_nome}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Percentual de comissão (%)</span>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={100}
                      value={comissaoPct}
                      onChange={(e) => setComissaoPct(e.target.value)}
                      required
                    />
                  </label>
                </>
              )}
              {modal === 'csv' && (
                <>
                  <label className="field">
                    <span>Carregar arquivo .CSV (ou cole abaixo)</span>
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) setCsvText(await file.text());
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Conteúdo CSV (SKU;DESCRICAO;FABRICANTE;CATEGORIA;UNIDADE;EAN;EMBALAGEM;FATOR;PRECO;CUSTO;PMC;CONTROLADO)</span>
                    <textarea
                      rows={8}
                      style={{ width: '100%', fontFamily: 'monospace', fontSize: 11.5, padding: 6, border: '1px solid #8fa3b8' }}
                      value={csvText}
                      onChange={(e) => setCsvText(e.target.value)}
                      required
                    />
                  </label>
                </>
              )}
              {modal === 'integracoes' && (
                <>
                  <label className="field">
                    <span>Provedor Fiscal (NFC-e / NF-e)</span>
                    <select value={cfgFiscalProv} onChange={(e) => setCfgFiscalProv(e.target.value as typeof cfgFiscalProv)}>
                      <option value="Simulador">Simulador local</option>
                      <option value="Focus NFe">Focus NFe</option>
                      <option value="ACBr">ACBr / PlugNotas</option>
                      <option value="TecnoSpeed">TecnoSpeed</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Ambiente Fiscal</span>
                    <select value={cfgFiscalAmb} onChange={(e) => setCfgFiscalAmb(e.target.value as typeof cfgFiscalAmb)}>
                      <option value="Homologação">Homologação (testes SEFAZ)</option>
                      <option value="Produção">Produção</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>UF / Série NFC-e</span>
                    <div className="flex gap-2">
                      <input maxLength={2} style={{ width: 64 }} value={cfgUf} onChange={(e) => setCfgUf(e.target.value)} required />
                      <input type="number" min={1} value={cfgSerie} onChange={(e) => setCfgSerie(e.target.value)} required />
                    </div>
                  </label>
                  <label className="field">
                    <span>CSC ID (SEFAZ)</span>
                    <input value={cfgCsc} onChange={(e) => setCfgCsc(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>Chave Pix (gera Copia-e-Cola BACEN no PDV)</span>
                    <input placeholder="CNPJ, e-mail, celular ou chave aleatória" value={cfgPixChave} onChange={(e) => setCfgPixChave(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>Nome do recebedor Pix</span>
                    <input value={cfgPixRec} onChange={(e) => setCfgPixRec(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>Provedor TEF / Cartões</span>
                    <select value={cfgTef} onChange={(e) => setCfgTef(e.target.value as typeof cfgTef)}>
                      <option value="Simulador">Simulador</option>
                      <option value="SiTef">SiTef</option>
                      <option value="Stone">Stone</option>
                      <option value="Mercado Pago">Mercado Pago</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Portal PBM / Farmácia Popular</span>
                    <select value={cfgPbm} onChange={(e) => setCfgPbm(e.target.value as typeof cfgPbm)}>
                      <option value="Simulador">Simulador</option>
                      <option value="Farmácia Popular">Farmácia Popular (DATASUS)</option>
                      <option value="Funcional">Funcional</option>
                      <option value="e-Pharma">e-Pharma</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>CRF do Farmacêutico Responsável Técnico (SNGPC)</span>
                    <input value={cfgCrf} onChange={(e) => setCfgCrf(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>Impressora térmica</span>
                    <select value={cfgLargura} onChange={(e) => setCfgLargura(e.target.value as '58' | '80')}>
                      <option value="80">Bobina 80mm (Elgin / Epson / Bematech)</option>
                      <option value="58">Bobina 58mm</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>URL do servidor na rede local (para PCs dos caixas)</span>
                    <input value={cfgRedeUrl} onChange={(e) => setCfgRedeUrl(e.target.value)} required />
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
