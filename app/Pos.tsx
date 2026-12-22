import { useCallback, useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  CircleAlert,
  ClipboardList,
  Plus,
  Printer,
  ShoppingBag,
  Trash2,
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

const pdvKeys = [
  ['F1', 'Bipar', 'Focar leitor de código de barras (EAN / SKU)'],
  ['F2', 'Produtos/Genéricos', 'Pesquisar produtos, genéricos e similares por nome ou princípio ativo'],
  ['F3', 'CPF Nota', 'Informar CPF / CNPJ do cliente na nota'],
  ['F4', 'Preço', 'Consultar preços e estoque'],
  ['F5', 'Canc. Item', 'Cancelar último item lançado no cupom'],
  ['F6', 'Qtd', 'Alterar quantidade do próximo item'],
  ['F7', 'Desc.', 'Aplicar desconto na venda'],
  ['F8', 'Finalizar', 'Finalizar venda e receber pagamento'],
  ['F9', 'Pré-venda', 'Salvar como pré-venda'],
  ['F10', 'Limpar/Caixa', 'Limpar cupom atual ou abrir fechamento se o cupom estiver vazio'],
  ['F12', 'Atalhos', 'Exibir este mapa de atalhos'],
] as const;

type CartLine = {
  ean: string;
  descricao: string;
  embalagem: string;
  precoCentavos: number;
  quantidade: number;
  descontoPct: number;
  descontoCentavos: number;
};

type PendingItem = {
  ean: string;
  sku: string;
  descricao: string;
  embalagem: string;
  precoCentavos: number;
  descontoAtualPct: number;
};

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
  turnoId,
  setTurnoId,
  done,
  expire,
}: {
  view: View;
  section: PosSection;
  turnoId: string;
  setTurnoId: (id: string) => void;
  done: (message: string) => void;
  expire: (message?: string) => void;
}) {
  const role = view.current.perfil;
  const lojaId = view.current.id;
  const [pos, setPos] = useState<PosView | null>(null);
  const [stock, setStock] = useState<Stock | null>(null);
  const [convenios, setConvenios] = useState<GestaoProView['convenios']>([]);
  const [integracoes, setIntegracoes] = useState<GestaoProView['integracoes'] | null>(null);
  const [productSearch, setProductSearch] = useState('');
  const [preSaleNum, setPreSaleNum] = useState('');
  const [printSale, setPrintSale] = useState<Sale | null>(null);
  const [tab, setTab] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [pendingItem, setPendingItem] = useState<PendingItem | null>(null);
  const [itemQtyModal, setItemQtyModal] = useState('1');
  const [itemExtraDescPct, setItemExtraDescPct] = useState('0');
  const [loadedPreSale, setLoadedPreSale] = useState<{ id: string; numero: string; versao: number } | null>(null);
  const [activeSale, setActiveSale] = useState<Sale | null>(null);

  // Frente de Caixa inline (multi-item + código de barras + troco ao vivo)
  const scanRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLInputElement>(null);
  const [scanInput, setScanInput] = useState('');
  const [scanQty, setScanQty] = useState('1');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cpfNota, setCpfNota] = useState('');
  const [documentoDigitado, setDocumentoDigitado] = useState('');
  const [limiteSangria, setLimiteSangria] = useState('');
  const [vendedorCodigo, setVendedorCodigo] = useState('');
  const [convenioId, setConvenioId] = useState('');
  const [desconto, setDesconto] = useState('0.00');
  const [screenLocked, setScreenLocked] = useState(false);
  const [meio1, setMeio1] = useState<'Dinheiro' | 'Pix' | 'Cartão crédito' | 'Cartão débito' | 'Crediário'>('Dinheiro');
  const [valor1, setValor1] = useState('');
  const [meio2, setMeio2] = useState<'Dinheiro' | 'Pix' | 'Cartão crédito' | 'Cartão débito' | 'Crediário'>('Pix');
  const [valor2, setValor2] = useState('');
  const [simFiscal, setSimFiscal] = useState<'aprovar' | 'rejeitar' | 'incerto'>('aprovar');
  const [atendimento, setAtendimento] = useState(1);
  const [outro, setOutro] = useState({
    cart: [] as CartLine[],
    cpfNota: '',
    vendedorCodigo: '',
    convenioId: '',
    desconto: '0.00',
    meio1: 'Dinheiro' as typeof meio1,
    valor1: '',
    meio2: 'Pix' as typeof meio2,
    valor2: '',
    simFiscal: 'aprovar' as typeof simFiscal,
    scanInput: '',
    scanQty: '1',
    preSaleNum: '',
  });

  function alternarAtendimento() {
    if (busy || modal) return;
    setOutro({
      cart,
      cpfNota,
      vendedorCodigo,
      convenioId,
      desconto,
      meio1,
      valor1,
      meio2,
      valor2,
      simFiscal,
      scanInput,
      scanQty,
      preSaleNum,
    });
    setCart(outro.cart);
    setCpfNota(outro.cpfNota);
    setVendedorCodigo(outro.vendedorCodigo);
    setConvenioId(outro.convenioId);
    setDesconto(outro.desconto);
    setMeio1(outro.meio1);
    setValor1(outro.valor1);
    setMeio2(outro.meio2);
    setValor2(outro.valor2);
    setSimFiscal(outro.simFiscal);
    setScanInput(outro.scanInput);
    setScanQty(outro.scanQty);
    setPreSaleNum(outro.preSaleNum);
    setDocumentoDigitado('');
    setActiveSale(null);
    setError('');
    setAtendimento(atendimento === 1 ? 2 : 1);
    scanRef.current?.focus();
  }

  // Outros formulários (preço, caixa, inventário, devolução, demanda)
  const [ean, setEan] = useState('');
  const [valor, setValor] = useState('');
  const [terminal, setTerminal] = useState('CX01');
  const [abertura, setAbertura] = useState('100.00');
  const [tipoCaixa, setTipoCaixa] = useState<'Sangria' | 'Suprimento'>('Sangria');
  const [motivo, setMotivo] = useState('');
  const [quantidade, setQuantidade] = useState('1');
  const [produtoId, setProdutoId] = useState('');
  const [loteId, setLoteId] = useState('');
  const [enderecoTag, setEnderecoTag] = useState('');
  const [contado, setContado] = useState('0');
  const [vendaId, setVendaId] = useState('');

  const load = useCallback(async () => {
    try {
      const [p, s, pr] = await Promise.all([
        api<PosView>(posViewPath + '?lojaId=' + lojaId),
        api<Stock>(stockPath + '?lojaId=' + lojaId),
        api<GestaoProView>(gestaoProViewPath + '?lojaId=' + lojaId),
      ]);
      setPos(p);
      setStock(s);
      setConvenios(pr.convenios || []);
      setIntegracoes(pr.integracoes || null);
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
        setIntegracoes(pr.integracoes || null);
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

  const sendRaw = useCallback(
    async (acao: PosAction, payload: Record<string, unknown>) => {
      return api<{ id: string; resumo?: string; totalCentavos?: number; trocoCentavos?: number }>(
        posPaths[acao] + '?lojaId=' + lojaId,
        { acao, ...payload },
        crypto.randomUUID(),
      );
    },
    [lojaId],
  );

  async function send(acao: PosAction, payload: Record<string, unknown>, msg?: string) {
    setBusy(true);
    setError('');
    try {
      const res = await sendRaw(acao, payload);
      if (acao === 'abrirTurno') setTurnoId(res.id);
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

  const openShifts = pos ? pos.turnos.filter((t) => t.estado === 'Aberto') : [];
  const activeShift =
    openShifts.find((t) => t.id === turnoId) ??
    openShifts.find((t) => t.operador_id === view.user.id) ??
    openShifts[0];
  const defaultShift = activeShift?.id ?? '';

  // Cálculos ao vivo do cupom inline
  const subtotalCart = cart.reduce((acc, i) => acc + i.precoCentavos * i.quantidade, 0);
  const itemDiscountSum = cart.reduce((acc, i) => acc + i.descontoCentavos, 0);
  const activeConv = convenios.find((c) => c.id === convenioId) || null;
  const manualDesc = Math.max(0, toCents(desconto || '0'));
  const descCalc = Math.min(
    subtotalCart,
    itemDiscountSum +
      (manualDesc > 0
        ? manualDesc
        : activeConv && itemDiscountSum === 0
          ? Math.round((subtotalCart * activeConv.desconto_pct) / 100)
          : 0),
  );
  const repasseCalc = activeConv
    ? Math.round(((subtotalCart - descCalc) * activeConv.repasse_pct) / 100)
    : 0;
  const totalCliente = Math.max(0, subtotalCart - descCalc - repasseCalc);
  const v1Cents = valor1.trim() ? Math.max(0, toCents(valor1)) : totalCliente;
  const v2Cents = valor2.trim() ? Math.max(0, toCents(valor2)) : 0;
  const trocoLive = meio1 === 'Dinheiro' && v1Cents + v2Cents > totalCliente ? v1Cents + v2Cents - totalCliente : 0;

  const openAddItemModal = useCallback(
    (found: PosView['precos'][number], qty: number) => {
      const baseDescPct = activeConv ? activeConv.desconto_pct : 0;
      setPendingItem({
        ean: found.ean,
        sku: found.sku,
        descricao: found.descricao,
        embalagem: found.embalagem,
        precoCentavos: found.valor_centavos,
        descontoAtualPct: baseDescPct,
      });
      setItemQtyModal(String(Math.max(1, qty)));
      setItemExtraDescPct('0');
      setError('');
      setModal('addItem');
    },
    [activeConv],
  );

  const confirmAddItem = useCallback(() => {
    if (!pendingItem) return;
    const q = Math.max(1, Number(itemQtyModal) || 1);
    const extraPct = Math.max(0, Math.min(100, Number(itemExtraDescPct.replace(',', '.')) || 0));
    const totalPct = Math.min(100, pendingItem.descontoAtualPct + extraPct);
    const gross = pendingItem.precoCentavos * q;
    const descCents = Math.round((gross * totalPct) / 100);
    setCart((prev) => {
      const idx = prev.findIndex((x) => x.ean === pendingItem.ean);
      if (idx >= 0) {
        const copy = [...prev];
        const newQty = copy[idx].quantidade + q;
        const newGross = pendingItem.precoCentavos * newQty;
        const newDesc = Math.round((newGross * totalPct) / 100);
        copy[idx] = {
          ...copy[idx],
          quantidade: newQty,
          descontoPct: totalPct,
          descontoCentavos: newDesc,
        };
        return copy;
      }
      return [
        ...prev,
        {
          ean: pendingItem.ean,
          descricao: pendingItem.descricao,
          embalagem: pendingItem.embalagem,
          precoCentavos: pendingItem.precoCentavos,
          quantidade: q,
          descontoPct: totalPct,
          descontoCentavos: descCents,
        },
      ];
    });
    setPendingItem(null);
    setModal(null);
    setScanInput('');
    setScanQty('1');
    setTimeout(() => scanRef.current?.focus(), 30);
  }, [pendingItem, itemQtyModal, itemExtraDescPct]);

  const addToCart = useCallback(
    (e?: FormEvent) => {
      e?.preventDefault();
      if (!pos) return;
      const term = scanInput.trim().toLowerCase();
      if (!term) return;
      const found =
        pos.precos.find((p) => p.ean.toLowerCase() === term || p.sku.toLowerCase() === term) ||
        pos.precos.find((p) => p.descricao.toLowerCase().includes(term));
      if (!found) {
        setError('Produto sem preço vigente ou não encontrado: ' + scanInput);
        return;
      }
      openAddItemModal(found, Math.max(1, Number(scanQty) || 1));
    },
    [pos, scanInput, scanQty, openAddItemModal],
  );

  const clearBasket = useCallback(() => {
    setCart([]);
    setLoadedPreSale(null);
    setCpfNota('');
    setDocumentoDigitado('');
    setValor1('');
    setValor2('');
    setDesconto('0.00');
    setConvenioId('');
    setScanInput('');
    setScanQty('1');
  }, []);

  async function finalizeDirect(tipoOperacao: 'Venda' | 'Pré-venda') {
    if (!defaultShift) return setError('Abra um turno de caixa antes de vender.');
    if (!cart.length) return setError('Adicione pelo menos um item ao cupom.');
    setBusy(true);
    setError('');
    try {
      const updating = loadedPreSale;
      const created = await sendRaw('cesta', {
        ...(updating ? { id: updating.id, versao: updating.versao } : {}),
        turno: defaultShift,
        tipoOperacao,
        ...(cpfNota ? { documentoConsumidor: cpfNota } : {}),
        ...(convenioId ? { convenioId } : {}),
        ...(vendedorCodigo.trim() ? { vendedorCodigo: vendedorCodigo.trim().toUpperCase() } : {}),
        descontoCentavos: descCalc,
        itens: cart.map((c) => ({ ean: c.ean, quantidade: c.quantidade })),
      });
      if (tipoOperacao === 'Pré-venda') {
        clearBasket();
        await load();
        done(updating ? `Pré-venda #${updating.numero} atualizada.` : 'Pré-venda salva com sucesso.');
        return;
      }
      const nextVersao = updating ? updating.versao + 1 : 1;
      // Venda direta em 1 clique: reserva FEFO + pagamento atômico!
      await sendRaw('reservar', { venda: created.id, versao: nextVersao });
      const totalFinal = created.totalCentavos ?? totalCliente;
      const p1 = valor1.trim() ? toCents(valor1) : totalFinal;
      const p2 = valor2.trim() ? toCents(valor2) : 0;
      const pagamentos: { meio: typeof meio1; valorCentavos: number }[] = [{ meio: meio1, valorCentavos: p1 }];
      if (p2 > 0) pagamentos.push({ meio: meio2, valorCentavos: p2 });
      const paid = await sendRaw('pagar', {
        venda: created.id,
        versao: nextVersao + 1,
        pagamentos,
        simuladoFiscal: simFiscal,
      });
      clearBasket();
      await load();
      const trocoMsg =
        paid.trocoCentavos && paid.trocoCentavos > 0 ? ` · Troco: ${money(paid.trocoCentavos)}` : '';
      done((paid.resumo || 'Venda concluída!') + trocoMsg);
      scanRef.current?.focus();
    } catch (e) {
      if (e instanceof RequestError && e.status === 401) return expire(e.message);
      setError((e as Error).message);
      await load();
    } finally {
      setBusy(false);
    }
  }

  function openCashMovement() {
    if (!activeShift || !mayPos(role, 'movimentoCaixa')) return;
    setTipoCaixa('Sangria');
    setValor('');
    setMotivo('Retirada de segurança');
    setModal('movimentoCaixa');
  }

  function openClosing() {
    if (!activeShift || !mayPos(role, 'fecharTurno')) return;
    setValor('');
    setMotivo('');
    setModal('fecharTurno');
  }

  function runShortcut(key: string) {
    if (busy || modal) return;
    if (section === 'caixa') {
      if (key === 'F6') openCashMovement();
      if (key === 'F10') openClosing();
      return;
    }
    switch (key) {
      case 'F1':
        scanRef.current?.focus();
        break;
      case 'F2':
      case 'F4':
        setProductSearch('');
        setModal(key === 'F2' ? 'buscarProduto' : 'precoRapido');
        break;
      case 'F3':
        setDocumentoDigitado(cpfNota);
        setModal('cpf');
        break;
      case 'F5':
        setCart((prev) => prev.slice(0, -1));
        break;
      case 'F6': {
        qtyRef.current?.focus();
        qtyRef.current?.select();
        break;
      }
      case 'F7':
      case 'F8':
        if (cart.length) setModal('finalizar');
        break;
      case 'F9':
        if (cart.length) void finalizeDirect('Pré-venda');
        break;
      case 'F10':
        if (cart.length || cpfNota) clearBasket();
        else openClosing();
        break;
      case 'F12':
        setModal('ajudaF12');
        break;
    }
  }

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (!pos || !stock || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (modal && e.key === 'Escape' && !busy) {
      e.preventDefault();
      setModal(null);
      return;
    }
    const handled = section === 'caixa'
      ? ['F6', 'F10'].includes(e.key) && mayPos(role, 'movimentoCaixa')
      : section === 'pdv' && mayPos(role, 'cesta') && pdvKeys.some(([key]) => key === e.key);
    if (!handled) return;
    e.preventDefault();
    if (!e.repeat) runShortcut(e.key);
  });

  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  if (!pos || !stock) {
    return (
      <section className="card directory">
        <div className="empty">Carregando módulo {posSections[section].name.toLowerCase()}…</div>
      </section>
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (modal === 'addItem') {
      confirmAddItem();
    } else if (modal === 'finalizar') {
      await finalizeDirect('Venda');
      setModal(null);
    } else if (modal === 'cpf') {
      setCpfNota(documentoDigitado.replace(/\D/g, ''));
      setModal(null);
    } else if (modal === 'buscarProduto' || modal === 'precoRapido' || modal === 'ajudaF12') {
      setModal(null);
    } else if (modal === 'preco') {
      await send('preco', { ean: ean || stock!.embalagens[0]?.ean, valorCentavos: toCents(valor) });
    } else if (modal === 'abrirTurno') {
      await send('abrirTurno', {
        terminal,
        aberturaCentavos: toCents(abertura),
        ...(limiteSangria.trim() ? { limiteSangriaCentavos: toCents(limiteSangria) } : {}),
      });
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
      }, 'Falta enviada para Compras · Falteiro do balcão.');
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
    <div className="pos-area">
      <div className="page-heading">
        <div>
          <h1>{posSections[section].name}</h1>
          <p>
            {view.current.empresa} · Filial {view.current.nome}
            {activeShift ? ` · Turno aberto: ${activeShift.terminal}` : ' · Nenhum turno aberto'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {section === 'pdv' && (
            <>
              {!openShifts.length && mayPos(role, 'abrirTurno') && (
                <button
                  className="btn primary"
                  onClick={() => {
                    setTerminal('CX01');
                    setAbertura('100.00');
                    setLimiteSangria('');
                    setModal('abrirTurno');
                  }}
                >
                  <Plus />
                  Abrir turno
                </button>
              )}
              {mayPos(role, 'preco') && (
                <button
                  className="btn ghost"
                  title="Enviar a falta ao Falteiro de Compras"
                  onClick={() => {
                    setEan(stock.embalagens[0]?.ean || '');
                    setValor('25.00');
                    setModal('preco');
                  }}
                >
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
                  Registrar falta (balcão)
                </button>
              )}
              <button
                className="btn ghost"
                onClick={() => runShortcut('F2')}
              >
                Buscar Produto [F2]
              </button>
              <button
                className={showHistory ? 'btn primary' : 'btn ghost'}
                onClick={() => setShowHistory((v) => !v)}
              >
                {showHistory ? 'Ocultar Histórico / Pré-vendas' : 'Histórico / Pré-vendas'}
              </button>
              <form
                className="flex gap-1 items-center"
                onSubmit={(e) => {
                  e.preventDefault();
                  const found = pos.vendas.find(
                    (v) => v.numero === preSaleNum.trim() && ['Rascunho', 'Reservada', 'Separada'].includes(v.estado),
                  );
                  if (!found) {
                    setError('Pré-venda #' + preSaleNum + ' não encontrada ou já encerrada.');
                    return;
                  }
                  setError('');
                  setPreSaleNum('');
                  setCart(
                    found.itens.map((it) => ({
                      ean: it.ean,
                      descricao: it.descricao,
                      embalagem: it.embalagem,
                      precoCentavos: it.preco_centavos,
                      quantidade: it.quantidade,
                      descontoPct: 0,
                      descontoCentavos: 0,
                    })),
                  );
                  if (found.vendedor_codigo) setVendedorCodigo(found.vendedor_codigo);
                  if (found.convenio_id) setConvenioId(found.convenio_id);
                  if (found.desconto_centavos > 0) setDesconto((found.desconto_centavos / 100).toFixed(2));
                  setLoadedPreSale({ id: found.id, numero: found.numero, versao: found.versao });
                  done(`Pré-venda #${found.numero} carregada no cupom.`);
                }}
              >
                <input
                  style={{ width: 115, padding: '4px 7px', fontSize: 12, border: '1px solid #8fa3b8' }}
                  placeholder="Puxar Pré-venda #"
                  value={preSaleNum}
                  onChange={(e) => setPreSaleNum(e.target.value)}
                />
                <button type="submit" className="btn ghost">
                  Puxar
                </button>
              </form>
            </>
          )}
          {section === 'caixa' && (
            <>
              {mayPos(role, 'movimentoCaixa') && openShifts.length > 0 && (
                <>
                  <button
                    className="btn ghost"
                    onClick={openCashMovement}
                  >
                    Sangria / Suprimento (F6)
                  </button>
                  <button
                    className="btn ghost"
                    onClick={openClosing}
                  >
                    Fechar turno (F10)
                  </button>
                </>
              )}
              {mayPos(role, 'abrirTurno') && (
                <button
                  className="btn primary"
                  onClick={() => {
                    setTerminal('CX01');
                    setAbertura('100.00');
                    setLimiteSangria('');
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

      {openShifts.length > 1 && (
        <label className="field">
          <span>Terminal do turno</span>
          <select value={defaultShift} onChange={(e) => setTurnoId(e.target.value)}
            disabled={busy || !!modal || cart.length > 0 || outro.cart.length > 0}>
            {openShifts.map((t) => <option key={t.id} value={t.id}>{t.terminal} · {t.operador}</option>)}
          </select>
        </label>
      )}
      {activeShift?.alerta_sangria && section !== 'inventario' && mayPos(role, 'movimentoCaixa') && (
        <div className="warning" role="alert">
          <CircleAlert />
          Limite de recebimentos em dinheiro atingido no terminal {activeShift.terminal}.
          <button className="btn ghost" disabled={busy} onClick={openCashMovement}>Registrar sangria</button>
        </div>
      )}

      {error && (
        <p role="alert" className="warning">
          <CircleAlert />
          {error}
        </p>
      )}

      {/* FRENTE DE CAIXA DIRETO NA TELA (estilo Gestao, sem abrir modal para cada item) */}
      {section === 'pdv' && mayPos(role, 'cesta') && (
        <>
          <div className="inf-pdv-banner">
            <div role="group" aria-label="Atendimentos do balcão" style={{ display: 'flex', gap: 6 }}>
              {[1, 2].map((numero) => (
                <button key={numero} type="button" className="btn ghost"
                  aria-pressed={numero === atendimento} disabled={busy || !!modal || numero === atendimento}
                  onClick={alternarAtendimento}>
                  Atendimento {numero}
                </button>
              ))}
            </div>
            <div>
              <strong>NOTZFARMA - PDV</strong>
              <span style={{ marginLeft: 10, opacity: 0.9 }}>
                {activeShift ? `Terminal ${activeShift.terminal} · Operador ${activeShift.operador}` : 'Sem turno aberto'}
                {cpfNota ? ` · CPF/CNPJ: ${cpfNota}` : ''}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                className="btn ghost"
                style={{ color: '#fff', borderColor: 'rgba(255,255,255,0.4)' }}
                onClick={() => setScreenLocked(true)}
                title="Bloquear tela do PDV"
              >
                Bloquear tela
              </button>
              <span
                className={
                  'inf-pdv-status ' + (!activeShift ? 'closed' : cart.length ? 'selling' : '')
                }
              >
                {!activeShift ? 'CAIXA FECHADO' : cart.length ? 'EM ATENDIMENTO' : 'CAIXA LIVRE'}
              </span>
            </div>
          </div>
          {screenLocked && (
            <div
              role="dialog"
              aria-label="Tela bloqueada"
              style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(13, 35, 64, 0.94)',
                zIndex: 9999,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
                gap: 14,
              }}
            >
              <h2 style={{ margin: 0 }}>NOTZFARMA - PDV BLOQUEADO</h2>
              <p style={{ opacity: 0.85, margin: 0 }}>
                Operador: {view.user.nome} · Filial {view.current.nome}
              </p>
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  setScreenLocked(false);
                  setTimeout(() => scanRef.current?.focus(), 50);
                }}
              >
                Desbloquear e voltar ao caixa
              </button>
            </div>
          )}
          <div className="pdv-grid">
          <section className="card">
            <form className="pdv-bar" onSubmit={addToCart}>
              <label className="field">
                <span>
                  Código de barras (EAN), SKU ou Produto [F1]{' '}
                  {scanInput.trim() ? '· Aperte ENTER para adicionar' : ''}
                </span>
                <input
                  ref={scanRef}
                  list="pdv-precos-list"
                  placeholder="Bipe o código de barras ou digite o produto e aperte ENTER"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                />
                <datalist id="pdv-precos-list">
                  {pos.precos.map((p) => (
                    <option key={p.ean} value={p.ean}>
                      {p.descricao} ({p.embalagem}) — {money(p.valor_centavos)}
                    </option>
                  ))}
                </datalist>
              </label>
              <label className="field">
                <span>Qtd [F6]</span>
                <input
                  ref={qtyRef}
                  type="number"
                  min={1}
                  value={scanQty}
                  onChange={(e) => setScanQty(e.target.value)}
                />
              </label>
              <button type="submit" className="btn primary" disabled={!pos.precos.length}>
                <Plus size={15} />
                Adicionar [Enter]
              </button>
            </form>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>EAN / Produto</th>
                    <th>Emb.</th>
                    <th>Qtd</th>
                    <th>Unit.</th>
                    <th>Desc.</th>
                    <th>Subtotal</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {cart.map((item, idx) => (
                    <tr key={item.ean}>
                      <td>
                        <strong>{String(idx + 1).padStart(3, '0')}</strong>
                      </td>
                      <td>
                        <strong>{item.descricao}</strong>
                        <small>{item.ean}</small>
                      </td>
                      <td>{item.embalagem}</td>
                      <td>{item.quantidade}</td>
                      <td>{money(item.precoCentavos)}</td>
                      <td>
                        {item.descontoPct > 0 ? `${item.descontoPct}% (-${money(item.descontoCentavos)})` : '0%'}
                      </td>
                      <td>
                        <strong>{money(item.precoCentavos * item.quantidade - item.descontoCentavos)}</strong>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Remover item"
                          onClick={() => setCart((prev) => prev.filter((x) => x.ean !== item.ean))}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!cart.length && (() => {
                const openPreSales = pos.vendas.filter(
                  (v) => v.tipo_operacao === 'Pré-venda' && ['Rascunho', 'Reservada', 'Separada'].includes(v.estado),
                );
                if (!openPreSales.length) {
                  return (
                    <div className="empty">
                      Cupom vazio. Bipe ou digite um produto acima e <strong>aperte ENTER</strong> para adicionar.
                    </div>
                  );
                }
                return (
                  <div style={{ padding: '10px 12px' }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: '#0a3644', marginBottom: 6 }}>
                      PRÉ-VENDAS EM ABERTO (clique para carregar no cupom ou bipe um item acima e aperte ENTER):
                    </div>
                    <div className="flex flex-col gap-1">
                      {openPreSales.map((pv) => (
                        <div
                          key={pv.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '6px 8px',
                            background: '#f3f7f8',
                            border: '1px solid #bdd0d4',
                            borderRadius: 2,
                          }}
                        >
                          <div>
                            <strong>Pré-venda #{pv.numero}</strong>
                            {pv.vendedor_codigo ? ` · Vend. ${pv.vendedor_codigo}` : ''} —{' '}
                            {pv.itens.map((i) => `${i.quantidade}x ${i.descricao}`).join(', ')}
                          </div>
                          <div className="flex items-center gap-2">
                            <strong>{money(pv.total_centavos)}</strong>
                            <button
                              type="button"
                              className="btn primary"
                              onClick={() => {
                                setCart(
                                  pv.itens.map((it) => ({
                                    ean: it.ean,
                                    descricao: it.descricao,
                                    embalagem: it.embalagem,
                                    precoCentavos: it.preco_centavos,
                                    quantidade: it.quantidade,
                                    descontoPct: 0,
                                    descontoCentavos: 0,
                                  })),
                                );
                                if (pv.vendedor_codigo) setVendedorCodigo(pv.vendedor_codigo);
                                if (pv.convenio_id) setConvenioId(pv.convenio_id);
                                if (pv.desconto_centavos > 0) setDesconto((pv.desconto_centavos / 100).toFixed(2));
                                setLoadedPreSale({ id: pv.id, numero: pv.numero, versao: pv.versao });
                              }}
                            >
                              Abrir no cupom
                            </button>
                            <button
                              type="button"
                              className="btn ghost"
                              title="Enviar orçamento por WhatsApp"
                              onClick={() => {
                                const linhas = pv.itens
                                  .map((i) => `• ${i.quantidade}x ${i.descricao} (${money(i.preco_centavos * i.quantidade)})`)
                                  .join('\n');
                                const msg = encodeURIComponent(
                                  `*Orçamento NOTZFARMA · Pré-venda #${pv.numero}*\n${linhas}\n\n*Total: ${money(pv.total_centavos)}*`,
                                );
                                window.open(`https://wa.me/?text=${msg}`, '_blank');
                              }}
                            >
                              WhatsApp
                            </button>
                            <button
                              type="button"
                              className="btn ghost"
                              disabled={busy}
                              title="Cancelar pré-venda"
                              onClick={() =>
                                send(
                                  'cancelarVenda',
                                  { venda: pv.id, versao: pv.versao, motivo: 'Pré-venda cancelada no PDV' },
                                  `Pré-venda #${pv.numero} cancelada.`,
                                )
                              }
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          </section>

          <section className="card pdv-summary">
            <div className="pdv-total-box">
              <div>
                <small>Total a pagar</small>
                <div style={{ fontSize: 11, color: '#9dc3e6' }}>
                  {cart.reduce((acc, i) => acc + i.quantidade, 0)} un · {cart.length} {cart.length === 1 ? 'item' : 'itens'}
                </div>
              </div>
              <strong>{money(totalCliente)}</strong>
            </div>

            {cpfNota && (
              <div style={{ fontSize: 12, color: '#0a3644' }}>
                CPF/CNPJ na nota: <strong>{cpfNota}</strong>
              </div>
            )}

            <button
              type="button"
              className="btn primary"
              style={{ width: '100%', padding: '12px 14px', fontSize: 14 }}
              disabled={busy || !cart.length || !openShifts.length}
              onClick={() => setModal('finalizar')}
            >
              <Check size={16} />
              Finalizar [F8]
            </button>

            <button
              type="button"
              className="btn ghost"
              style={{ width: '100%' }}
              disabled={busy || !cart.length || !openShifts.length}
              onClick={() => finalizeDirect('Pré-venda')}
            >
              Salvar Pré-venda [F9]
            </button>
          </section>
        </div>
        </>
      )}

      {section === 'pdv' && showHistory && (
        <section className="card directory">
          <div className="tabs">
            {['Histórico / Pré-vendas', 'Preços vigentes', 'Faltas no balcão e senhas'].map((label, idx) => (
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
                    <th>Cupom</th>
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
                          <strong>
                            #{v.numero} {v.tipo_operacao === 'Pré-venda' ? '(Pré-venda)' : ''}
                          </strong>
                          <small>
                            {v.vendedor_codigo ? `Vend. ${v.vendedor_codigo} · ` : ''}
                            {when(v.criado_em, view)}
                          </small>
                        </td>
                        <td>
                          {v.itens.map((i) => `${i.quantidade}x ${i.descricao} (${i.embalagem})`).join(', ')}
                          {resv.length > 0 && (
                            <small>
                              Lotes: {resv.map((r) => `${r.lote} (${r.quantidade} un)`).join(', ')}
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
                                Receber
                              </button>
                            )}
                            {v.estado === 'Concluída' && (
                              <button
                                className="btn ghost"
                                title="Imprimir cupom 80mm"
                                onClick={() => {
                                  setPrintSale(v);
                                  setTimeout(() => window.print(), 60);
                                }}
                              >
                                <Printer size={14} />
                                Cupom 80mm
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
              <div className="p-3 flex gap-2">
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
                <div className="empty">Nenhuma falta de balcão registrada.</div>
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
                            <div style={{ marginTop: 4 }}>
                              <button
                                type="button"
                                className="btn ghost"
                                onClick={() => {
                                  const w = window.open('', '_blank', 'width=420,height=600');
                                  if (!w || !t.fechamento) return;
                                  w.document.write(`<html><body style="font-family:monospace;padding:16px">
                                    <h3>REDUÇÃO Z / FECHAMENTO DE TURNO</h3>
                                    <p><strong>${view.current.empresa} · ${view.current.nome}</strong></p>
                                    <p>Terminal: ${t.terminal} · Operador: ${t.operador}</p>
                                    <hr/>
                                    <p>Abertura (Fundo de troco): ${money(t.abertura_centavos)}</p>
                                    <p>Vendas Totais: ${money(t.fechamento.vendasTotal)}</p>
                                    <p>Espécie esperado: ${money(t.fechamento.especieEsperado)}</p>
                                    <p>Pix: ${money(t.fechamento.pixTotal)}</p>
                                    <p>Diferença em espécie: ${money(t.fechamento.diferencaEspecie)}</p>
                                    <hr/>
                                    <p>Emitido em ${new Date().toLocaleString('pt-BR')}</p>
                                    <script>window.print();</script>
                                  </body></html>`);
                                  w.document.close();
                                }}
                              >
                                Imprimir Redução Z
                              </button>
                            </div>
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

      {/* Cupom Térmico 80mm (visível apenas na impressão) */}
      {printSale && (
        <div className="thermal-receipt">
          <h3>{view.current.empresa}</h3>
          <p>
            Filial {view.current.nome} · {view.current.cidade}
          </p>
          <p>----------------------------------------</p>
          <p>
            CUPOM #{printSale.numero} · {when(printSale.criado_em, view)}
          </p>
          {printSale.vendedor_codigo && <p>VENDEDOR: {printSale.vendedor_codigo}</p>}
          {printSale.documento_mascarado && <p>CPF/CNPJ CONSUMIDOR: {printSale.documento_mascarado}</p>}
          <p>----------------------------------------</p>
          {printSale.itens.map((it) => (
            <p key={it.ean}>
              {it.quantidade}x {it.descricao} — {money(it.total_centavos)}
            </p>
          ))}
          <p>----------------------------------------</p>
          <p>SUBTOTAL: {money(printSale.subtotal_centavos)}</p>
          {printSale.desconto_centavos > 0 && <p>DESCONTO: -{money(printSale.desconto_centavos)}</p>}
          {(printSale.repasse_centavos ?? 0) > 0 && <p>REPASSE PBM: -{money(printSale.repasse_centavos!)}</p>}
          <p>
            <strong>TOTAL PAGO: {money(printSale.total_centavos)}</strong>
          </p>
          {(printSale.troco_centavos ?? 0) > 0 && <p>TROCO: {money(printSale.troco_centavos!)}</p>}
          {integracoes?.pix_chave && <p>PIX: {integracoes.pix_chave}</p>}
          <p>----------------------------------------</p>
          <p>Obrigado pela preferência!</p>
        </div>
      )}

      {section === 'pdv' && mayPos(role, 'cesta') && (
        <div className="hotkey-bar">
          {pdvKeys.map(([key, label, hint]) => (
            <button key={key} type="button" disabled={busy || !!modal} title={hint} onClick={() => runShortcut(key)}>
              <kbd>{key}</kbd>{label}
            </button>
          ))}
        </div>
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
                {modal === 'pagar' && `Pagamento · Venda #${activeSale?.numero}`}
                {modal === 'demanda' && 'Registrar falta no balcão e enviar para Compras'}
                {modal === 'inventario' && 'Contagem de inventário'}
                {modal === 'devolver' && 'Registrar devolução segregada'}
                {modal === 'addItem' && 'Adicionar Item · Desconto e Valor'}
                {modal === 'finalizar' && 'Finalizar Venda · Vendedor, Desconto e Pagamento'}
                {modal === 'buscarProduto' && 'Pesquisa de Produtos e Genéricos / Similares [F2]'}
                {modal === 'cpf' && 'CPF / CNPJ na Nota [F3]'}
                {modal === 'precoRapido' && 'Consulta Rápida de Preços e Estoque [F4]'}
                {modal === 'ajudaF12' && 'Mapa de Teclas do PDV [F12]'}
              </h2>
              <button type="button" className="icon-btn" onClick={() => setModal(null)}>
                <X />
              </button>
            </div>
            <div className="dialog-body">
              {modal === 'addItem' && pendingItem && (() => {
                const q = Math.max(1, Number(itemQtyModal) || 1);
                const extra = Math.max(0, Math.min(100, Number(itemExtraDescPct.replace(',', '.')) || 0));
                const totalPct = Math.min(100, pendingItem.descontoAtualPct + extra);
                const gross = pendingItem.precoCentavos * q;
                const descCents = Math.round((gross * totalPct) / 100);
                const net = Math.max(0, gross - descCents);
                return (
                  <>
                    <div style={{ marginBottom: 8 }}>
                      <strong style={{ fontSize: 15 }}>{pendingItem.descricao}</strong>
                      <div style={{ fontSize: 12, color: '#4b656c' }}>
                        SKU {pendingItem.sku} · EAN {pendingItem.ean} · {pendingItem.embalagem} · Unitário:{' '}
                        <strong>{money(pendingItem.precoCentavos)}</strong>
                      </div>
                    </div>
                    <div className="pdv-row">
                      <label className="field">
                        <span>Quantidade</span>
                        <input
                          type="number"
                          min={1}
                          value={itemQtyModal}
                          onChange={(e) => setItemQtyModal(e.target.value)}
                          required
                        />
                      </label>
                      <label className="field">
                        <span>Desconto atual (%)</span>
                        <input value={`${pendingItem.descontoAtualPct}%`} readOnly />
                      </label>
                    </div>
                    <label className="field">
                      <span>Adicionar desconto extra (%)</span>
                      <input
                        autoFocus
                        type="number"
                        step="0.5"
                        min={0}
                        max={100}
                        value={itemExtraDescPct}
                        onChange={(e) => setItemExtraDescPct(e.target.value)}
                      />
                    </label>
                    <div className="pdv-total-box" style={{ marginTop: 8 }}>
                      <div>
                        <small>Valor final do item</small>
                        <div style={{ fontSize: 11, color: '#9dc3e6' }}>
                          Bruto {money(gross)} · Desc. {totalPct}% (-{money(descCents)})
                        </div>
                      </div>
                      <strong>{money(net)}</strong>
                    </div>
                    <p style={{ fontSize: 12, color: '#0f766e', fontWeight: 600, marginTop: 6 }}>
                      Aperte ENTER para confirmar e incluir este item no cupom.
                    </p>
                  </>
                );
              })()}
              {modal === 'finalizar' && (
                <>
                  <div className="pdv-total-box" style={{ marginBottom: 8 }}>
                    <div>
                      <small>Total a pagar</small>
                      {repasseCalc > 0 && (
                        <div style={{ fontSize: 11, color: '#86efac' }}>
                          Repasse PBM: {money(repasseCalc)}
                        </div>
                      )}
                    </div>
                    <strong>{money(totalCliente)}</strong>
                  </div>
                  <div className="pdv-row">
                    <label className="field">
                      <span>Cód. Vendedor</span>
                      <input
                        autoFocus
                        placeholder="Ex.: V001"
                        value={vendedorCodigo}
                        onChange={(e) => setVendedorCodigo(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span>Desconto (R$)</span>
                      <input ref={descRef} value={desconto} onChange={(e) => setDesconto(e.target.value)} />
                    </label>
                  </div>
                  {convenios.length > 0 && (
                    <label className="field">
                      <span>Convênio / PBM / Farmácia Popular</span>
                      <select value={convenioId} onChange={(e) => setConvenioId(e.target.value)}>
                        <option value="">Venda particular (sem convênio)</option>
                        {convenios.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nome} ({c.tipo} · Desc {c.desconto_pct}% / Rep {c.repasse_pct}%)
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="pdv-row">
                    <label className="field">
                      <span>Pagamento 1</span>
                      <select value={meio1} onChange={(e) => setMeio1(e.target.value as typeof meio1)}>
                        <option value="Dinheiro">Dinheiro</option>
                        <option value="Pix">Pix</option>
                        <option value="Cartão crédito">Cartão crédito</option>
                        <option value="Cartão débito">Cartão débito</option>
                        <option value="Crediário">Crediário / Fiado</option>
                      </select>
                    </label>
                    <label className="field">
                      <span>Valor recebido (R$)</span>
                      <input
                        placeholder={(totalCliente / 100).toFixed(2)}
                        value={valor1}
                        onChange={(e) => setValor1(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="pdv-row">
                    <label className="field">
                      <span>Pagamento 2 (opc.)</span>
                      <select value={meio2} onChange={(e) => setMeio2(e.target.value as typeof meio2)}>
                        <option value="Pix">Pix</option>
                        <option value="Dinheiro">Dinheiro</option>
                        <option value="Cartão crédito">Cartão crédito</option>
                        <option value="Cartão débito">Cartão débito</option>
                        <option value="Crediário">Crediário / Fiado</option>
                      </select>
                    </label>
                    <label className="field">
                      <span>Valor 2 (R$)</span>
                      <input placeholder="0.00" value={valor2} onChange={(e) => setValor2(e.target.value)} />
                    </label>
                  </div>
                  {trocoLive > 0 && (
                    <div className="pdv-troco">
                      <span>Troco ao cliente:</span>
                      <span>{money(trocoLive)}</span>
                    </div>
                  )}
                </>
              )}
              {modal === 'cpf' && (
                <label className="field">
                  <span>CPF ou CNPJ do consumidor na nota</span>
                  <input
                    autoFocus
                    placeholder="000.000.000-00"
                    inputMode="numeric"
                    pattern="[0-9]{11}|[0-9]{14}"
                    title="Digite 11 números para CPF ou 14 para CNPJ"
                    value={documentoDigitado}
                    onChange={(e) => setDocumentoDigitado(e.target.value.replace(/\D/g, ''))}
                  />
                </label>
              )}
              {modal === 'ajudaF12' && (
                <div className="table-scroll">
                  <table>
                    <tbody>
                      {pdvKeys.map(([key, , hint]) => (
                        <tr key={key}><td><strong>{key}</strong></td><td>{hint}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {(modal === 'buscarProduto' || modal === 'precoRapido') && (
                <>
                  <label className="field">
                    <span>Pesquisar por Nome, SKU, EAN ou Princípio Ativo (lista genéricos/similares juntos)</span>
                    <input
                      autoFocus
                      placeholder="Digite nome, código de barras ou princípio ativo..."
                      value={productSearch}
                      onChange={(e) => setProductSearch(e.target.value)}
                    />
                  </label>
                  <div className="table-scroll" style={{ maxHeight: 320, overflowY: 'auto' }}>
                    <table>
                      <thead>
                        <tr>
                          <th>Produto / Princípio Ativo</th>
                          <th>EAN</th>
                          <th>Disp.</th>
                          <th>Preço</th>
                          {modal === 'buscarProduto' && <th></th>}
                        </tr>
                      </thead>
                      <tbody>
                        {pos.precos
                          .filter((p) => {
                            const q = productSearch.trim().toLowerCase();
                            if (!q) return true;
                            const prod = stock.produtos.find((x) => x.id === p.produto_id);
                            const hay = [p.descricao, p.sku, p.ean, prod?.ficha?.principio || '']
                              .join(' ')
                              .toLowerCase();
                            return hay.includes(q);
                          })
                          .slice(0, 30)
                          .map((p) => {
                            const prod = stock.produtos.find((x) => x.id === p.produto_id);
                            const disp = stock.saldos
                              .filter((s) => s.produto_id === p.produto_id)
                              .reduce((acc, s) => acc + s.disponivel, 0);
                            return (
                              <tr key={p.ean}>
                                <td>
                                  <strong>{p.descricao}</strong>
                                  <small>
                                    {p.sku}
                                    {prod?.ficha?.principio ? ` · Princípio: ${prod.ficha.principio}` : ''}
                                  </small>
                                </td>
                                <td>{p.ean}</td>
                                <td>
                                  <span className={'mark ' + (disp > 0 ? 'good' : '')}>{disp} un</span>
                                </td>
                                <td>
                                  <strong>{money(p.valor_centavos)}</strong>
                                </td>
                                {modal === 'buscarProduto' && (
                                  <td>
                                    <button
                                      type="button"
                                      className="btn primary"
                                      onClick={() => openAddItemModal(p, 1)}
                                    >
                                      Incluir
                                    </button>
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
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
                  <label className="field">
                    <span>Alerta de sangria por recebimentos em dinheiro (R$)</span>
                    <input inputMode="decimal" placeholder="Em branco para desativar"
                      pattern="[0-9]+([,.][0-9]{1,2})?"
                      value={limiteSangria} onChange={(e) => setLimiteSangria(e.target.value)} />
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
              {modal === 'pagar' && activeSale && (
                <>
                  <p>
                    Total da venda: <strong>{money(activeSale.total_centavos)}</strong>
                  </p>
                  <label className="field">
                    <span>Meio 1</span>
                    <select value={meio1} onChange={(e) => setMeio1(e.target.value as typeof meio1)}>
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
                    <select value={meio2} onChange={(e) => setMeio2(e.target.value as typeof meio2)}>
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
