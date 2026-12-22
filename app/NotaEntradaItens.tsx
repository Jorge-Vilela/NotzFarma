'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, FileUp, Minus, Plus, Search, Tag, X } from 'lucide-react';
import type { View } from '@/lib/model';
import { adminDonoPaths } from '@/lib/admin-dono-model';
import { stockPath, type Stock } from '@/lib/stock-model';
import { api, RequestError } from './common';

type FiscalTab = 'valores' | 'fiscais' | 'icms' | 'piscofins' | 'fecop' | 'deson' | 'cbsibs';

type NotaItem = {
  seq: number;
  codigo: string;
  ean: string;
  descricao: string;
  grupoCod: string;
  grupoNome: string;
  unidade: string;
  ctrVenda: 'Livre' | 'RDC' | 'Portaria 344';
  divergenciaSt: boolean;
  qtdNf: number;
  embal: number;
  qtdPedido: number;
  freteRateado: number;
  cteRateado: number;
  lote: string;
  vctoLote: string;
  despesaRateada: number;
  prcUnitario: number;
  valorDesc: number;
  pctDesc: number;
  baseIpi: number;
  valorIpi: number;
  prcVenda: number;
  prcPromo: number;
  // Dados fiscais
  ncm: string;
  cest: string;
  cfop: string;
  cstIcms: string;
  aliqIcms: number;
  baseIcms: number;
  valorIcms: number;
  baseIcmsSt: number;
  valorIcmsSt: number;
  cstPis: string;
  aliqPis: number;
  cstCofins: string;
  aliqCofins: number;
  aliqFecop: number;
  valorFecop: number;
  icmsDeson: number;
  aliqCbs: number;
  aliqIbs: number;
};

function fmtNum(v: number, dec = 2) {
  return v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

function parseBr(s: string) {
  const n = Number(s.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function calcItem(it: NotaItem) {
  const vlrBruto = it.qtdNf * it.prcUnitario;
  const totalLiq = Math.max(0, vlrBruto - it.valorDesc + it.valorIpi + it.freteRateado + it.despesaRateada + it.cteRateado);
  const prcUniLiq = it.qtdNf > 0 ? totalLiq / (it.qtdNf * Math.max(1, it.embal)) : 0;
  const markupPct = prcUniLiq > 0 && it.prcVenda > 0 ? ((it.prcVenda - prcUniLiq) / prcUniLiq) * 100 : 0;
  return { vlrBruto, totalLiq, prcUniLiq, markupPct };
}

function emptyItem(seq: number): NotaItem {
  return {
    seq,
    codigo: `ITEM-${String(seq).padStart(3, '0')}`,
    ean: '',
    descricao: 'Novo item da nota',
    grupoCod: 'G',
    grupoNome: 'GENERICOS',
    unidade: 'CX',
    ctrVenda: 'Livre',
    divergenciaSt: false,
    qtdNf: 1,
    embal: 1,
    qtdPedido: 1,
    freteRateado: 0,
    cteRateado: 0,
    lote: `LOTE-${String(seq).padStart(2, '0')}`,
    vctoLote: '2028-12-31',
    despesaRateada: 0,
    prcUnitario: 10,
    valorDesc: 0,
    pctDesc: 0,
    baseIpi: 0,
    valorIpi: 0,
    prcVenda: 15,
    prcPromo: 0,
    ncm: '30049099',
    cest: '',
    cfop: '5102',
    cstIcms: '060',
    aliqIcms: 0,
    baseIcms: 0,
    valorIcms: 0,
    baseIcmsSt: 0,
    valorIcmsSt: 0,
    cstPis: '04',
    aliqPis: 0,
    cstCofins: '04',
    aliqCofins: 0,
    aliqFecop: 0,
    valorFecop: 0,
    icmsDeson: 0,
    aliqCbs: 0,
    aliqIbs: 0,
  };
}

function xmlTag(el: Element | Document, name: string): string {
  const found = el.getElementsByTagName(name)[0];
  return found?.textContent?.trim() || '';
}

export default function NotaEntradaItens({
  view,
  done,
  expire,
}: {
  view: View;
  done: (m: string) => void;
  expire: (m: string) => void;
}) {
  const lojaId = view.current.id;
  const fileRef = useRef<HTMLInputElement>(null);
  const [stock, setStock] = useState<Stock | null>(null);
  const [emitente, setEmitente] = useState('DISTRIBUIDORA MODELO');
  const [serieNf, setSerieNf] = useState('1');
  const [numeroNf, setNumeroNf] = useState('000001');
  const [chaveNfe, setChaveNfe] = useState('');
  const [items, setItems] = useState<NotaItem[]>([]);
  const [selIdx, setSelIdx] = useState(0);
  const [tab, setTab] = useState<FiscalTab>('valores');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [modalF4, setModalF4] = useState(false);
  const [modalF6, setModalF6] = useState(false);
  const [searchQ, setSearchQ] = useState('');

  useEffect(() => {
    let active = true;
    api<Stock>(`${stockPath}?lojaId=${lojaId}`)
      .then((res) => {
        if (!active) return;
        setStock(res);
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

  const current = items[selIdx] ?? null;
  const calc = useMemo(() => (current ? calcItem(current) : null), [current]);

  const estoqueAtual = useMemo(() => {
    if (!current || !stock) return 0;
    const emb = stock.embalagens.find((e) => e.ean === current.ean);
    const prod = emb
      ? stock.produtos.find((p) => p.id === emb.produto_id)
      : stock.produtos.find((p) => p.sku === current.codigo);
    if (!prod) return 0;
    return stock.saldos.filter((s) => s.produto_id === prod.id).reduce((acc, s) => acc + s.fisico, 0);
  }, [current, stock]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'F4') {
        e.preventDefault();
        setModalF4(true);
      } else if (e.key === 'F6') {
        e.preventDefault();
        setModalF6(true);
      } else if (e.key === 'Escape') {
        setModalF4(false);
        setModalF6(false);
      } else if (e.key === 'ArrowDown' && (e.target as HTMLElement)?.tagName !== 'INPUT') {
        setSelIdx((i) => Math.min(items.length - 1, i + 1));
      } else if (e.key === 'ArrowUp' && (e.target as HTMLElement)?.tagName !== 'INPUT') {
        setSelIdx((i) => Math.max(0, i - 1));
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items.length]);

  function updateCurrent(patch: Partial<NotaItem>) {
    setItems((prev) => prev.map((it, idx) => (idx === selIdx ? { ...it, ...patch } : it)));
  }

  async function handleXmlFile(file?: File) {
    if (!file) return;
    setError('');
    try {
      const text = await file.text();
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      if (doc.querySelector('parsererror')) {
        throw new Error('Arquivo XML inválido.');
      }
      const inf = doc.getElementsByTagName('infNFe')[0];
      const chave = (inf?.getAttribute('Id') || '').replace(/^NFe/i, '');
      const emit = doc.getElementsByTagName('emit')[0];
      const ide = doc.getElementsByTagName('ide')[0];

      setEmitente((emit ? xmlTag(emit, 'xNome') : '') || 'FORNECEDOR XML');
      setSerieNf((ide ? xmlTag(ide, 'serie') : '') || '1');
      setNumeroNf((ide ? xmlTag(ide, 'nNF') : '') || chave.slice(25, 34) || '000001');
      setChaveNfe(chave);

      const dets = Array.from(doc.getElementsByTagName('det'));
      if (!dets.length) throw new Error('Nenhum item (<det>) encontrado no XML.');

      const parsed: NotaItem[] = dets.map((det, idx) => {
        const prod = det.getElementsByTagName('prod')[0] ?? det;
        const rastro = prod.getElementsByTagName('rastro')[0];
        const med = prod.getElementsByTagName('med')[0];
        const imp = det.getElementsByTagName('imposto')[0];

        const qtd = Math.max(1, Math.round(Number(xmlTag(prod, 'qCom') || 1)));
        const vUn = Number(xmlTag(prod, 'vUnCom') || 0);
        const vDesc = Number(xmlTag(prod, 'vDesc') || 0);
        const vFrete = Number(xmlTag(prod, 'vFrete') || 0);
        const vOutro = Number(xmlTag(prod, 'vOutro') || 0);
        const vBruto = qtd * vUn;
        const pctDesc = vBruto > 0 ? Number(((vDesc / vBruto) * 100).toFixed(2)) : 0;
        const vIpi = imp ? Number(xmlTag(imp, 'vIPI') || 0) : 0;
        const bcIpi = imp ? Number(xmlTag(imp, 'vBC') || 0) : 0;
        const vLiqUn = qtd > 0 ? Math.max(0, (vBruto - vDesc + vIpi + vFrete + vOutro) / qtd) : vUn;

        const ean = xmlTag(prod, 'cEAN') || xmlTag(prod, 'cEANTrib') || '';
        const cod = xmlTag(prod, 'cProd') || `ITEM-${idx + 1}`;
        const desc = xmlTag(prod, 'xProd') || 'Produto XML';
        const pmcXml = med ? Number(xmlTag(med, 'vPMC') || 0) : 0;
        const suggestedVenda = pmcXml > 0 ? pmcXml : Number((vLiqUn * 1.45).toFixed(2));

        const descUpper = desc.toUpperCase();
        const ctrVenda: NotaItem['ctrVenda'] =
          descUpper.includes('AMOX') || descUpper.includes('AZITRO') || descUpper.includes('CEFALEX')
            ? 'RDC'
            : descUpper.includes('CLONAZ') || descUpper.includes('DIAZEP') || descUpper.includes('ALPRAZ')
              ? 'Portaria 344'
              : 'Livre';

        return {
          seq: idx + 1,
          codigo: cod,
          ean,
          descricao: desc,
          grupoCod: descUpper.includes('GEN') || descUpper.includes('NEO Q') || descUpper.includes('SANDOZ') ? 'G' : 'M',
          grupoNome: descUpper.includes('GEN') || descUpper.includes('NEO Q') || descUpper.includes('SANDOZ') ? 'GENERICOS' : 'MEDICAMENTOS',
          unidade: (xmlTag(prod, 'uCom') || 'CX').toUpperCase(),
          ctrVenda,
          divergenciaSt: false,
          qtdNf: qtd,
          embal: 1,
          qtdPedido: qtd,
          freteRateado: vFrete,
          cteRateado: 0,
          lote: (rastro ? xmlTag(rastro, 'nLote') : '') || `LOTE-${String(idx + 1).padStart(2, '0')}`,
          vctoLote: (rastro ? xmlTag(rastro, 'dVal') : '') || '2028-12-31',
          despesaRateada: vOutro,
          prcUnitario: vUn,
          valorDesc: vDesc,
          pctDesc,
          baseIpi: bcIpi,
          valorIpi: vIpi,
          prcVenda: suggestedVenda,
          prcPromo: 0,
          ncm: xmlTag(prod, 'NCM') || '30049099',
          cest: xmlTag(prod, 'CEST') || '',
          cfop: xmlTag(prod, 'CFOP') || '5102',
          cstIcms: (imp ? xmlTag(imp, 'CST') || xmlTag(imp, 'CSOSN') : '') || '060',
          aliqIcms: imp ? Number(xmlTag(imp, 'pICMS') || 0) : 0,
          baseIcms: imp ? Number(xmlTag(imp, 'vBC') || 0) : 0,
          valorIcms: imp ? Number(xmlTag(imp, 'vICMS') || 0) : 0,
          baseIcmsSt: imp ? Number(xmlTag(imp, 'vBCST') || 0) : 0,
          valorIcmsSt: imp ? Number(xmlTag(imp, 'vICMSST') || 0) : 0,
          cstPis: '04',
          aliqPis: 0,
          cstCofins: '04',
          aliqCofins: 0,
          aliqFecop: 0,
          valorFecop: 0,
          icmsDeson: imp ? Number(xmlTag(imp, 'vICMSDeson') || 0) : 0,
          aliqCbs: 0,
          aliqIbs: 0,
        };
      });

      setItems(parsed);
      setSelIdx(0);
      done(`XML carregado: ${parsed.length} item(ns) pronto(s) para conferência e entrada.`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function confirmarEntrada() {
    if (!items.length) return setError('Importe um XML ou adicione pelo menos 1 item antes de dar entrada.');
    setBusy(true);
    setError('');
    try {
      const payload = {
        acao: 'entradaNotaCompleta',
        emitente: emitente.trim() || 'FORNECEDOR',
        numeroNf: numeroNf.trim() || '000001',
        serieNf: serieNf.trim() || undefined,
        chaveNfe: chaveNfe || undefined,
        itens: items.map((it) => {
          const c = calcItem(it);
          return {
            codigo: it.codigo,
            ean: it.ean || it.codigo,
            descricao: it.descricao,
            categoria: it.grupoNome === 'PERFUMARIA' ? 'Perfumaria' : 'Medicamento',
            unidade: it.unidade,
            quantidade: Math.max(1, Math.round(it.qtdNf * Math.max(1, it.embal))),
            lote: it.lote || `LOTE-${it.seq}`,
            validade: it.vctoLote || '2028-12-31',
            custoLiqCentavos: Math.round(c.prcUniLiq * 100),
            precoVendaCentavos: Math.round(it.prcVenda * 100),
            ncm: it.ncm || undefined,
            cfop: it.cfop || undefined,
            cst: it.cstIcms || undefined,
          };
        }),
      };
      const res = await api<{ resumo?: string }>(
        `${adminDonoPaths.entradaNotaCompleta}?lojaId=${lojaId}`,
        payload,
        crypto.randomUUID(),
      );
      done(res.resumo || 'Nota lançada no estoque e preços atualizados no PDV!');
      // Refresh stock balance display
      const fresh = await api<Stock>(`${stockPath}?lojaId=${lojaId}`);
      setStock(fresh);
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) return expire(e.message);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const totalNotaLiq = items.reduce((sum, it) => sum + calcItem(it).totalLiq, 0);

  return (
    <div
      style={{
        background: '#dfe6ee',
        border: '1px solid #7d93ad',
        borderRadius: 4,
        overflow: 'hidden',
        fontSize: 12,
        color: '#10243a',
      }}
    >
      {/* Barra de título clássica ERP */}
      <div
        style={{
          background: 'linear-gradient(90deg, #1b4b7a, #2b6aa3)',
          color: '#fff',
          padding: '6px 10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontWeight: 700,
        }}
      >
        <span>Notas Fiscais de Entrada - Itens · {view.current.nome}</span>
        <span style={{ fontSize: 11, fontWeight: 500 }}>
          Total Líq. Nota: <strong>R$ {fmtNum(totalNotaLiq)}</strong>
        </span>
      </div>

      {/* Barra de ferramentas superior */}
      <div
        style={{
          background: '#edf2f7',
          borderBottom: '1px solid #b8c7d9',
          padding: '6px 10px',
          display: 'flex',
          flexWrap: 'wrap',
          gap: 6,
          alignItems: 'center',
        }}
      >
        <input
          ref={fileRef}
          type="file"
          accept=".xml,text/xml"
          style={{ display: 'none' }}
          onChange={(e) => {
            void handleXmlFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <button type="button" className="btn primary" onClick={() => fileRef.current?.click()}>
          <FileUp size={14} /> Importar XML NF-e
        </button>
        <button
          type="button"
          className="btn ghost"
          title="Adicionar item manual"
          onClick={() => {
            const next = [...items, emptyItem(items.length + 1)];
            setItems(next);
            setSelIdx(next.length - 1);
          }}
        >
          <Plus size={14} /> Novo Item
        </button>
        <button
          type="button"
          className="btn ghost"
          disabled={!current}
          title="Remover item selecionado"
          onClick={() => {
            const next = items.filter((_, i) => i !== selIdx).map((it, idx) => ({ ...it, seq: idx + 1 }));
            setItems(next);
            setSelIdx(Math.max(0, Math.min(selIdx, next.length - 1)));
          }}
        >
          <Minus size={14} /> Remover
        </button>
        <button type="button" className="btn ghost" onClick={() => setModalF4(true)}>
          <Search size={14} /> Pesquisar [F4]
        </button>
        <button type="button" className="btn ghost" onClick={() => setModalF6(true)}>
          <Tag size={14} /> Planilha de Preços [F6]
        </button>
        <div style={{ marginLeft: 'auto' }}>
          <button
            type="button"
            className="btn primary"
            style={{ background: '#0e6f56', borderColor: '#0a5340' }}
            disabled={busy || !items.length}
            onClick={confirmarEntrada}
          >
            <Check size={14} /> {busy ? 'Gravando...' : 'Dar Entrada no Estoque & Atualizar Preços'}
          </button>
        </div>
      </div>

      {error && (
        <div className="warning" role="alert" style={{ margin: 8 }}>
          {error}
        </div>
      )}

      {/* Emitente + N.F. */}
      <div style={{ padding: '8px 10px', display: 'grid', gridTemplateColumns: '1fr 70px 140px', gap: 8, borderBottom: '1px solid #c3d0df' }}>
        <label style={{ display: 'grid', gap: 2 }}>
          <span style={{ fontSize: 11, color: '#3b536e' }}>Emitente</span>
          <input
            value={emitente}
            onChange={(e) => setEmitente(e.target.value)}
            style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', fontWeight: 700, color: '#1b3f6b' }}
          />
        </label>
        <label style={{ display: 'grid', gap: 2 }}>
          <span style={{ fontSize: 11, color: '#3b536e' }}>Série</span>
          <input
            value={serieNf}
            onChange={(e) => setSerieNf(e.target.value)}
            style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', textAlign: 'center' }}
          />
        </label>
        <label style={{ display: 'grid', gap: 2 }}>
          <span style={{ fontSize: 11, color: '#3b536e' }}>N.F.</span>
          <input
            value={numeroNf}
            onChange={(e) => setNumeroNf(e.target.value)}
            style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', fontWeight: 700 }}
          />
        </label>
      </div>

      {/* Produto selecionado */}
      {current && calc ? (
        <div style={{ padding: '8px 10px' }}>
          <div style={{ border: '1px solid #b5c4d6', background: '#e9eff5', padding: 8, marginBottom: 8 }}>
            <div style={{ fontSize: 11, color: '#3b536e', marginBottom: 4 }}>Produto</div>
            <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr 140px', gap: 6, marginBottom: 6 }}>
              <input
                value={current.codigo}
                onChange={(e) => updateCurrent({ codigo: e.target.value })}
                style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', fontWeight: 700, color: '#1b3f6b' }}
              />
              <input
                value={current.descricao}
                onChange={(e) => updateCurrent({ descricao: e.target.value })}
                style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', fontWeight: 700, color: '#1b3f6b' }}
              />
              <input
                value={current.ean}
                onChange={(e) => updateCurrent({ ean: e.target.value })}
                placeholder="EAN / Cód. Barras"
                style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', fontFamily: 'monospace' }}
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '54px 1fr 130px', gap: 6, alignItems: 'center' }}>
              <input
                value={current.grupoCod}
                onChange={(e) => updateCurrent({ grupoCod: e.target.value.toUpperCase() })}
                style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', textAlign: 'center', fontWeight: 700 }}
              />
              <input
                value={current.grupoNome}
                onChange={(e) => updateCurrent({ grupoNome: e.target.value.toUpperCase() })}
                style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', color: '#1b3f6b' }}
              />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
                <span style={{ fontSize: 11, color: '#3b536e' }}>Est. Atual</span>
                <input
                  readOnly
                  value={estoqueAtual}
                  style={{ width: 62, padding: '4px 6px', border: '1px solid #8fa3b8', background: '#f5f8fb', textAlign: 'right', fontWeight: 700 }}
                />
              </div>
            </div>
          </div>

          {/* Abas Fiscais idênticas às fotos */}
          <div style={{ display: 'flex', gap: 2, borderBottom: '1px solid #9db0c7', marginBottom: 8, flexWrap: 'wrap' }}>
            {(
              [
                ['valores', 'Valores'],
                ['fiscais', 'Dados Fiscais'],
                ['icms', 'ICMS Normal e ST'],
                ['piscofins', 'Pis e Cofins'],
                ['fecop', 'Fecop'],
                ['deson', 'ICMS Deson.'],
                ['cbsibs', 'CBS/IBS'],
              ] as [FiscalTab, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                style={{
                  padding: '5px 10px',
                  border: '1px solid #9db0c7',
                  borderBottom: tab === k ? '1px solid #f4f7fa' : '1px solid #9db0c7',
                  background: tab === k ? '#f4f7fa' : '#d5e0ec',
                  fontWeight: tab === k ? 700 : 500,
                  cursor: 'pointer',
                  fontSize: 11,
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'valores' && (
            <div style={{ background: '#f4f7fa', border: '1px solid #b5c4d6', padding: 10 }}>
              <div style={{ color: '#c41e3a', fontWeight: 700, marginBottom: 8, fontSize: 12 }}>
                Item totaliza no valor da nota
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 160px', gap: 14 }}>
                {/* Esquerda: Quantidades, Lote, Descontos, IPI */}
                <div style={{ display: 'grid', gap: 8 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
                    <label style={{ display: 'grid', gap: 2 }}>
                      <span>Qtd NF</span>
                      <input
                        type="number"
                        min={1}
                        value={current.qtdNf}
                        onChange={(e) => updateCurrent({ qtdNf: Math.max(1, Number(e.target.value) || 1) })}
                        style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', textAlign: 'right' }}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 2 }}>
                      <span>Embal.</span>
                      <input
                        type="number"
                        min={1}
                        value={current.embal}
                        onChange={(e) => updateCurrent({ embal: Math.max(1, Number(e.target.value) || 1) })}
                        style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', textAlign: 'right' }}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 2 }}>
                      <span>Qtd Pedido</span>
                      <input
                        type="number"
                        min={0}
                        value={current.qtdPedido}
                        onChange={(e) => updateCurrent({ qtdPedido: Number(e.target.value) || 0 })}
                        style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', textAlign: 'right' }}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 2 }}>
                      <span>Frete Rateado</span>
                      <input
                        defaultValue={fmtNum(current.freteRateado)}
                        key={`fr-${selIdx}-${current.freteRateado}`}
                        onBlur={(e) => updateCurrent({ freteRateado: parseBr(e.target.value) })}
                        style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', textAlign: 'right' }}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 2 }}>
                      <span>CTe Rateado</span>
                      <input
                        defaultValue={fmtNum(current.cteRateado)}
                        key={`cte-${selIdx}-${current.cteRateado}`}
                        onBlur={(e) => updateCurrent({ cteRateado: parseBr(e.target.value) })}
                        style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', textAlign: 'right' }}
                      />
                    </label>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.2fr 1fr', gap: 6 }}>
                    <label style={{ display: 'grid', gap: 2 }}>
                      <span>Lote</span>
                      <input
                        value={current.lote}
                        onChange={(e) => updateCurrent({ lote: e.target.value })}
                        style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', fontWeight: 700 }}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 2 }}>
                      <span>Vcto. Lote</span>
                      <input
                        type="date"
                        value={current.vctoLote}
                        onChange={(e) => updateCurrent({ vctoLote: e.target.value })}
                        style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff' }}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 2 }}>
                      <span>Despesa Rateada</span>
                      <input
                        defaultValue={fmtNum(current.despesaRateada)}
                        key={`desp-${selIdx}-${current.despesaRateada}`}
                        onBlur={(e) => updateCurrent({ despesaRateada: parseBr(e.target.value) })}
                        style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', textAlign: 'right' }}
                      />
                    </label>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                    <label style={{ display: 'grid', gap: 2 }}>
                      <span>Prc. Unitário</span>
                      <input
                        defaultValue={fmtNum(current.prcUnitario)}
                        key={`pu-${selIdx}-${current.prcUnitario}`}
                        onBlur={(e) => {
                          const pu = parseBr(e.target.value);
                          const vd = Number(((current.qtdNf * pu * current.pctDesc) / 100).toFixed(2));
                          updateCurrent({ prcUnitario: pu, valorDesc: vd });
                        }}
                        style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', textAlign: 'right' }}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 2 }}>
                      <span>Valor Desc.</span>
                      <input
                        defaultValue={fmtNum(current.valorDesc)}
                        key={`vd-${selIdx}-${current.valorDesc}`}
                        onBlur={(e) => {
                          const vd = parseBr(e.target.value);
                          const bruto = current.qtdNf * current.prcUnitario;
                          updateCurrent({ valorDesc: vd, pctDesc: bruto > 0 ? Number(((vd / bruto) * 100).toFixed(2)) : 0 });
                        }}
                        style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', textAlign: 'right' }}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 2 }}>
                      <span>(%) Desc.</span>
                      <input
                        defaultValue={fmtNum(current.pctDesc)}
                        key={`pd-${selIdx}-${current.pctDesc}`}
                        onBlur={(e) => {
                          const pd = parseBr(e.target.value);
                          const vd = Number(((current.qtdNf * current.prcUnitario * pd) / 100).toFixed(2));
                          updateCurrent({ pctDesc: pd, valorDesc: vd });
                        }}
                        style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', textAlign: 'right' }}
                      />
                    </label>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                    <label style={{ display: 'grid', gap: 2 }}>
                      <span>Base IPI</span>
                      <input
                        defaultValue={fmtNum(current.baseIpi)}
                        key={`bipi-${selIdx}-${current.baseIpi}`}
                        onBlur={(e) => updateCurrent({ baseIpi: parseBr(e.target.value) })}
                        style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', textAlign: 'right' }}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 2 }}>
                      <span>Valor IPI</span>
                      <input
                        defaultValue={fmtNum(current.valorIpi)}
                        key={`vipi-${selIdx}-${current.valorIpi}`}
                        onBlur={(e) => updateCurrent({ valorIpi: parseBr(e.target.value) })}
                        style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#fff', textAlign: 'right' }}
                      />
                    </label>
                    <label style={{ display: 'grid', gap: 2 }}>
                      <span>Prc. Uni. Líq.</span>
                      <input
                        readOnly
                        value={fmtNum(calc.prcUniLiq)}
                        style={{ padding: '4px 6px', border: '1px solid #8fa3b8', background: '#e9eff5', textAlign: 'right', fontWeight: 700, color: '#1b3f6b' }}
                      />
                    </label>
                  </div>
                </div>

                {/* Direita: Precificação (Markup %, Prc. Venda, Prc. Promo.) */}
                <div style={{ borderLeft: '1px solid #c3d0df', paddingLeft: 12, display: 'grid', gap: 8, alignContent: 'start' }}>
                  <div style={{ color: '#c41e3a', fontWeight: 700, textAlign: 'right', fontSize: 11 }}>
                    Monit. [{calc.markupPct < 0 ? '-' : '+'}]
                  </div>
                  <label style={{ display: 'grid', gap: 2 }}>
                    <span>Markup (%)</span>
                    <input
                      readOnly
                      value={`${fmtNum(calc.markupPct)}%`}
                      style={{
                        padding: '5px 6px',
                        border: '1px solid #b88c8c',
                        background: calc.markupPct < 0 ? '#f6d6d6' : '#e6f4ea',
                        color: calc.markupPct < 0 ? '#9a1c1c' : '#0f5e39',
                        textAlign: 'right',
                        fontWeight: 700,
                      }}
                    />
                  </label>
                  <label style={{ display: 'grid', gap: 2 }}>
                    <span>Prc. Venda (PDV)</span>
                    <input
                      defaultValue={fmtNum(current.prcVenda)}
                      key={`pv-${selIdx}-${current.prcVenda}`}
                      onBlur={(e) => updateCurrent({ prcVenda: parseBr(e.target.value) })}
                      style={{
                        padding: '5px 6px',
                        border: '1px solid #8fa3b8',
                        background: '#fff7e6',
                        textAlign: 'right',
                        fontWeight: 800,
                        color: '#10243a',
                      }}
                    />
                  </label>
                  <label style={{ display: 'grid', gap: 2 }}>
                    <span>Prc. Promo.</span>
                    <input
                      defaultValue={current.prcPromo > 0 ? fmtNum(current.prcPromo) : ''}
                      key={`pp-${selIdx}-${current.prcPromo}`}
                      placeholder="0,00"
                      onBlur={(e) => updateCurrent({ prcPromo: parseBr(e.target.value) })}
                      style={{ padding: '5px 6px', border: '1px solid #8fa3b8', background: '#fff', textAlign: 'right' }}
                    />
                  </label>
                </div>
              </div>

              {/* Faixa Vlr Bruto / Total Liq. Item */}
              <div style={{ display: 'flex', gap: 18, alignItems: 'center', marginTop: 10, paddingTop: 8, borderTop: '1px solid #c3d0df' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <strong>Vlr Bruto</strong>
                  <span style={{ background: '#1e6e78', color: '#fff', padding: '3px 14px', fontWeight: 700, minWidth: 96, textAlign: 'right' }}>
                    {fmtNum(calc.vlrBruto)}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <strong>Total Liq. Item</strong>
                  <span style={{ background: '#1e6e78', color: '#fff', padding: '3px 14px', fontWeight: 700, minWidth: 96, textAlign: 'right' }}>
                    {fmtNum(calc.totalLiq)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {tab === 'fiscais' && (
            <div style={{ background: '#f4f7fa', border: '1px solid #b5c4d6', padding: 10, display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              <label style={{ display: 'grid', gap: 2 }}><span>NCM</span><input value={current.ncm} onChange={(e) => updateCurrent({ ncm: e.target.value })} /></label>
              <label style={{ display: 'grid', gap: 2 }}><span>CEST</span><input value={current.cest} onChange={(e) => updateCurrent({ cest: e.target.value })} /></label>
              <label style={{ display: 'grid', gap: 2 }}><span>CFOP</span><input value={current.cfop} onChange={(e) => updateCurrent({ cfop: e.target.value })} /></label>
              <label style={{ display: 'grid', gap: 2 }}>
                <span>Ctr. Venda</span>
                <select value={current.ctrVenda} onChange={(e) => updateCurrent({ ctrVenda: e.target.value as NotaItem['ctrVenda'] })}>
                  <option value="Livre">Livre</option>
                  <option value="RDC">RDC (Antimicrobiano)</option>
                  <option value="Portaria 344">Portaria 344 (Controlado)</option>
                </select>
              </label>
            </div>
          )}

          {tab === 'icms' && (
            <div style={{ background: '#f4f7fa', border: '1px solid #b5c4d6', padding: 10, display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
              <label style={{ display: 'grid', gap: 2 }}><span>CST / CSOSN</span><input value={current.cstIcms} onChange={(e) => updateCurrent({ cstIcms: e.target.value })} /></label>
              <label style={{ display: 'grid', gap: 2 }}><span>Alíq. ICMS (%)</span><input value={current.aliqIcms} onChange={(e) => updateCurrent({ aliqIcms: Number(e.target.value) || 0 })} /></label>
              <label style={{ display: 'grid', gap: 2 }}><span>Base ICMS</span><input value={current.baseIcms} onChange={(e) => updateCurrent({ baseIcms: Number(e.target.value) || 0 })} /></label>
              <label style={{ display: 'grid', gap: 2 }}><span>Base ICMS ST</span><input value={current.baseIcmsSt} onChange={(e) => updateCurrent({ baseIcmsSt: Number(e.target.value) || 0 })} /></label>
              <label style={{ display: 'grid', gap: 2 }}><span>Valor ICMS ST</span><input value={current.valorIcmsSt} onChange={(e) => updateCurrent({ valorIcmsSt: Number(e.target.value) || 0 })} /></label>
            </div>
          )}

          {tab === 'piscofins' && (
            <div style={{ background: '#f4f7fa', border: '1px solid #b5c4d6', padding: 10, display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              <label style={{ display: 'grid', gap: 2 }}><span>CST PIS</span><input value={current.cstPis} onChange={(e) => updateCurrent({ cstPis: e.target.value })} /></label>
              <label style={{ display: 'grid', gap: 2 }}><span>Alíq. PIS (%)</span><input value={current.aliqPis} onChange={(e) => updateCurrent({ aliqPis: Number(e.target.value) || 0 })} /></label>
              <label style={{ display: 'grid', gap: 2 }}><span>CST COFINS</span><input value={current.cstCofins} onChange={(e) => updateCurrent({ cstCofins: e.target.value })} /></label>
              <label style={{ display: 'grid', gap: 2 }}><span>Alíq. COFINS (%)</span><input value={current.aliqCofins} onChange={(e) => updateCurrent({ aliqCofins: Number(e.target.value) || 0 })} /></label>
            </div>
          )}

          {tab === 'fecop' && (
            <div style={{ background: '#f4f7fa', border: '1px solid #b5c4d6', padding: 10, display: 'grid', gridTemplateColumns: 'repeat(2, 180px)', gap: 8 }}>
              <label style={{ display: 'grid', gap: 2 }}><span>Alíq. FECOP (%)</span><input value={current.aliqFecop} onChange={(e) => updateCurrent({ aliqFecop: Number(e.target.value) || 0 })} /></label>
              <label style={{ display: 'grid', gap: 2 }}><span>Valor FECOP (R$)</span><input value={current.valorFecop} onChange={(e) => updateCurrent({ valorFecop: Number(e.target.value) || 0 })} /></label>
            </div>
          )}

          {tab === 'deson' && (
            <div style={{ background: '#f4f7fa', border: '1px solid #b5c4d6', padding: 10 }}>
              <label style={{ display: 'grid', gap: 2, maxWidth: 220 }}>
                <span>Valor ICMS Desonerado (R$)</span>
                <input value={current.icmsDeson} onChange={(e) => updateCurrent({ icmsDeson: Number(e.target.value) || 0 })} />
              </label>
            </div>
          )}

          {tab === 'cbsibs' && (
            <div style={{ background: '#f4f7fa', border: '1px solid #b5c4d6', padding: 10, display: 'grid', gridTemplateColumns: 'repeat(2, 180px)', gap: 8 }}>
              <label style={{ display: 'grid', gap: 2 }}><span>Alíq. CBS (%)</span><input value={current.aliqCbs} onChange={(e) => updateCurrent({ aliqCbs: Number(e.target.value) || 0 })} /></label>
              <label style={{ display: 'grid', gap: 2 }}><span>Alíq. IBS (%)</span><input value={current.aliqIbs} onChange={(e) => updateCurrent({ aliqIbs: Number(e.target.value) || 0 })} /></label>
            </div>
          )}
        </div>
      ) : (
        <div style={{ padding: 28, textAlign: 'center', color: '#3b536e' }}>
          Clique em <strong>Importar XML NF-e</strong> acima para carregar todos os itens da nota (lote, validade, desconto, markup e preço de venda) ou clique em <strong>Novo Item</strong>.
        </div>
      )}

      {/* Grid inferior de itens da nota */}
      <div style={{ padding: '0 10px 8px' }}>
        <div style={{ border: '1px solid #8fa3b8', background: '#fff', maxHeight: 210, overflowY: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ background: '#d7e2ee', textAlign: 'left' }}>
                <th style={{ padding: '4px 6px', width: 42 }}>Seq.</th>
                <th style={{ padding: '4px 6px', width: 90 }}>Código</th>
                <th style={{ padding: '4px 6px', width: 130 }}>Cód. Barras</th>
                <th style={{ padding: '4px 6px' }}>Descrição</th>
                <th style={{ padding: '4px 6px', width: 65, textAlign: 'right' }}>Qtde</th>
                <th style={{ padding: '4px 6px', width: 95 }}>Ctr. Venda</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, idx) => {
                const selected = idx === selIdx;
                const rowColor =
                  it.ctrVenda === 'RDC'
                    ? '#0b7a3e'
                    : it.ctrVenda === 'Portaria 344'
                      ? '#b31274'
                      : it.divergenciaSt
                        ? '#c46f00'
                        : '#10243a';
                return (
                  <tr
                    key={`${it.seq}-${it.codigo}`}
                    onClick={() => setSelIdx(idx)}
                    style={{
                      cursor: 'pointer',
                      background: selected ? '#c77c1f' : idx % 2 ? '#f7fafc' : '#fff',
                      color: selected ? '#fff' : rowColor,
                      fontWeight: selected ? 700 : 500,
                    }}
                  >
                    <td style={{ padding: '4px 6px' }}>{selected ? '▶ ' : ''}{it.seq}</td>
                    <td style={{ padding: '4px 6px' }}>{it.codigo}</td>
                    <td style={{ padding: '4px 6px', fontFamily: 'monospace' }}>{it.ean || '—'}</td>
                    <td style={{ padding: '4px 6px' }}>{it.descricao}</td>
                    <td style={{ padding: '4px 6px', textAlign: 'right' }}>{it.qtdNf}</td>
                    <td style={{ padding: '4px 6px' }}>{it.ctrVenda}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Rodapé com atalhos e legenda de cores */}
      <div
        style={{
          background: '#e5ecf4',
          borderTop: '1px solid #b5c4d6',
          padding: '6px 10px',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          fontSize: 11,
        }}
      >
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
          <span><strong>&quot;F4&quot;</strong> - Pesquisa item</span>
          <span><strong>&quot;F6&quot;</strong> - Planilha de preços</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <i style={{ width: 14, height: 5, background: '#0b7a3e', display: 'inline-block' }} /> Produtos RDC
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <i style={{ width: 14, height: 5, background: '#b31274', display: 'inline-block' }} /> Produtos Portaria 344
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <i style={{ width: 14, height: 5, background: '#c46f00', display: 'inline-block' }} /> Divergência CST (NFe x Cad.)
          </span>
        </div>
        <div>
          <strong>Qtd. Prod.:</strong> {items.length}
        </div>
      </div>

      {/* Modal F4 - Pesquisar item */}
      {modalF4 && (
        <div className="modal-backdrop" onClick={() => setModalF4(false)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
            <div className="dialog-head">
              <h2>Pesquisa de Item na Nota [F4]</h2>
              <button type="button" className="icon-btn" onClick={() => setModalF4(false)}><X /></button>
            </div>
            <div className="dialog-body">
              <input
                autoFocus
                placeholder="Digite código, EAN ou nome do produto..."
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
              />
              <div className="table-scroll" style={{ maxHeight: 260 }}>
                <table>
                  <thead><tr><th>Seq</th><th>EAN</th><th>Produto</th><th>Qtd</th></tr></thead>
                  <tbody>
                    {items
                      .map((it, idx) => ({ it, idx }))
                      .filter(({ it }) =>
                        `${it.codigo} ${it.ean} ${it.descricao}`.toLowerCase().includes(searchQ.toLowerCase()),
                      )
                      .map(({ it, idx }) => (
                        <tr
                          key={it.seq}
                          style={{ cursor: 'pointer' }}
                          onClick={() => {
                            setSelIdx(idx);
                            setModalF4(false);
                          }}
                        >
                          <td>{it.seq}</td>
                          <td><code>{it.ean}</code></td>
                          <td><strong>{it.descricao}</strong></td>
                          <td>{it.qtdNf}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal F6 - Planilha de Preços */}
      {modalF6 && (
        <div className="modal-backdrop" onClick={() => setModalF6(false)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 720 }}>
            <div className="dialog-head">
              <h2>Planilha de Preços da Nota [F6]</h2>
              <button type="button" className="icon-btn" onClick={() => setModalF6(false)}><X /></button>
            </div>
            <div className="dialog-body">
              <div className="table-scroll" style={{ maxHeight: 340 }}>
                <table>
                  <thead><tr><th>Produto</th><th>Custo Líq.</th><th>Markup %</th><th>Prc. Venda</th><th>Total Líq.</th></tr></thead>
                  <tbody>
                    {items.map((it) => {
                      const c = calcItem(it);
                      return (
                        <tr key={it.seq}>
                          <td><strong>{it.descricao}</strong></td>
                          <td>R$ {fmtNum(c.prcUniLiq)}</td>
                          <td style={{ color: c.markupPct < 0 ? '#a31b1b' : '#0b6b43', fontWeight: 700 }}>
                            {fmtNum(c.markupPct)}%
                          </td>
                          <td>R$ {fmtNum(it.prcVenda)}</td>
                          <td>R$ {fmtNum(c.totalLiq)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
