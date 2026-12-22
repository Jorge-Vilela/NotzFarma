import { useState, useEffect, useRef, type ReactNode } from 'react';
import {
  ArrowRight,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock3,
  History,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Menu,
  PackageOpen,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Store,
  UsersRound,
  Warehouse,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { View, Entry } from '@/lib/model';
import { Logo, Environment, api } from './common';
import { Editor, type Edit } from './Editor';
import StockArea, { sections, type Section } from './Stock';
import PosArea, { posSections, type PosSection } from './Pos';
import GestaoArea, { gestaoSections, type GestaoSection } from './Gestao';
import GestaoProArea, { gestaoProSections, type GestaoProSection } from './GestaoPro';
import GestaoExtraArea, { type GestaoExtraSection } from './GestaoExtra';
import VarejoBurocracia, { type VarejoExtraSection } from './VarejoBurocracia';
import NotaEntradaItens from './NotaEntradaItens';
import AdminDono, { type AdminDonoSection } from './AdminDono';
import { isManager } from '@/lib/stock-model';

type DesktopMode = 'all' | 'pdv' | 'varejo' | 'admin';
function detectDesktopMode(): DesktopMode {
  if (typeof window === 'undefined') return 'all';
  const app = new URLSearchParams(window.location.search).get('app');
  if (app === 'pdv' || app === 'varejo' || app === 'admin') return app;
  if (app === 'estoque' || app === 'gestao') return 'varejo';
  return 'all';
}

const pages = {
  painel: { title: 'Visão geral', icon: LayoutDashboard },
  empresa: { title: 'Empresas', icon: Building2, action: 'Nova empresa' },
  filial: { title: 'Filiais', icon: Store, action: 'Nova filial' },
  deposito: { title: 'Depósitos', icon: Warehouse, action: 'Novo depósito' },
  acesso: { title: 'Usuários e acessos', icon: UsersRound, action: 'Novo usuário' },
  historico: { title: 'Histórico', icon: History },
};
type Page = keyof typeof pages;
const list = Object.keys(pages) as Page[];
const groups = ['empresa', 'filial', 'deposito', 'acesso'] as const;
function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join('')
    .toUpperCase();
}
function Status({ active, text }: { active: boolean; text?: string }) {
  return (
    <span className={active ? 'pill' : 'pill inactive'}>
      <i />
      {text || (active ? 'Ativo' : 'Inativo')}
    </span>
  );
}
function Kpi({
  icon: Icon,
  caption,
  count,
  tint,
  onClick,
}: {
  icon: LucideIcon;
  caption: string;
  count: number;
  tint: string;
  onClick: () => void;
}) {
  return (
    <button className="card kpi" onClick={onClick}>
      <span className={'symbol ' + tint}>
        <Icon />
      </span>
      <span>
        <small>{caption}</small>
        <strong>{String(count).padStart(2, '0')}</strong>
      </span>
      <ChevronRight size={16} />
    </button>
  );
}
function dateOf(time: string, zone: string) {
  return new Date(time).toLocaleString('pt-BR', {
    timeZone: zone,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
function Timeline({ items, zone }: { items: Entry[]; zone: string }) {
  return (
    <div className="timeline">
      {items.length ? (
        items.map((item) => {
          const Icon = pages[item.grupo as Page]?.icon || Clock3;
          return (
            <div key={item.id} className="event">
              <span className="symbol">
                <Icon />
              </span>
              <div>
                <strong>{item.resumo}</strong>
                {item.motivo && <p>{item.motivo}</p>}
                <small>
                  {item.ator} · {dateOf(item.quando, zone)}
                </small>
              </div>
            </div>
          );
        })
      ) : (
        <div className="empty">Nenhuma atividade encontrada.</div>
      )}
    </div>
  );
}
function Table({ columns, children, empty }: { columns: string[]; children: ReactNode; empty: string }) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
      {empty && (
        <div className="empty">
          <PackageOpen />
          {empty}
        </div>
      )}
    </div>
  );
}
export default function Panel({
  view,
  refresh,
  clear,
}: {
  view: View;
  refresh: (id?: string) => Promise<void>;
  clear: (text?: string) => void;
}) {
  const { current, branches, companies, user, depots, members, log } = view;
  const [mode] = useState<DesktopMode>(() => detectDesktopMode());
  const [turnoId, setTurnoId] = useState('');
  const [page, setPage] = useState<Page>('painel');
  const [section, setSection] = useState<Section | null>(() => (mode === 'varejo' ? 'saldos' : null));
  const [posSection, setPosSection] = useState<PosSection | null>(() => (mode === 'pdv' ? 'pdv' : null));
  const [gestaoSection, setGestaoSection] = useState<GestaoSection | null>(null);
  const [proSection, setProSection] = useState<GestaoProSection | null>(null);
  const [extraSection, setExtraSection] = useState<GestaoExtraSection | null>(null);
  const [varejoSection, setVarejoSection] = useState<VarejoExtraSection | 'nfeItens' | null>(null);
  const [adminSection, setAdminSection] = useState<AdminDonoSection | null>(() =>
    mode === 'admin' ? 'executivo' : null,
  );
  const proList = (Object.keys(gestaoProSections) as GestaoProSection[]).filter((s) =>
    mode === 'all'
      ? true
      : mode === 'pdv'
        ? s === 'rede' || s === 'encomendas'
        : mode === 'varejo'
          ? s === 'validades' || s === 'sngpc' || s === 'encomendas' || s === 'rede'
          : mode === 'admin'
            ? s === 'financeiro' || s === 'convenios' || s === 'dre' || s === 'integracoes'
            : false,
  );
  const posList = (Object.keys(posSections) as PosSection[]).filter((s) =>
    mode === 'all'
      ? true
      : mode === 'pdv'
        ? s === 'pdv' || s === 'caixa'
        : mode === 'varejo'
          ? s === 'inventario'
          : false,
  );
  const gestaoList = (Object.keys(gestaoSections) as GestaoSection[]).filter((s) =>
    mode === 'all'
      ? true
      : mode === 'varejo'
        ? s === 'transferencias' || s === 'faltas' || s === 'falteiro'
        : mode === 'admin'
          ? s === 'vendas' || s === 'curva' || s === 'vendedores'
          : false,
  );
  const inventory = (Object.keys(sections) as Section[]).filter((s) => {
    const permOk =
      s === 'compras' || s === 'parceiros'
        ? isManager(current.perfil)
        : s === 'receber'
          ? isManager(current.perfil) || current.perfil === 'Operador'
          : true;
    if (!permOk) return false;
    if (mode === 'all' || mode === 'varejo' || mode === 'admin') return true;
    return false;
  });
  const [edit, setEdit] = useState<Edit | null>(null);
  const [search, setSearch] = useState('');
  const [sidebar, setSidebar] = useState(false);
  const [dropdown, setDropdown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');
  const quick = useRef<HTMLDivElement>(null);
  const isAdmin = current.perfil === 'Administrador';
  const canManage = isAdmin || current.perfil === 'Gestor';
  const actions = { empresa: user.rede, filial: user.rede, deposito: canManage, acesso: isAdmin };
  const activeStores = branches.filter((b) => b.ativo);
  const date = new Date().toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: current.fuso,
  });
  const currentPage = page === 'acesso' && !isAdmin ? 'painel' : page;
  const home = currentPage === 'painel';
  const allowed = list.filter((p) => {
    if (p === 'acesso' && !isAdmin) return false;
    if (mode === 'all' || mode === 'admin') return true;
    return p === 'painel';
  });
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    function outside(e: MouseEvent) {
      if (!quick.current?.contains(e.target as Node)) setDropdown(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setSidebar(false);
        setDropdown(false);
      }
    }
    document.addEventListener('click', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('click', outside);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  function go(p: Page) {
    setSection(null);
    setPosSection(null);
    setGestaoSection(null);
    setProSection(null);
    setExtraSection(null);
    setVarejoSection(null);
    setAdminSection(null);
    setPage(p);
    setSearch('');
    setSidebar(false);
    setDropdown(false);
    window.scrollTo({ top: 0 });
  }
  async function update(id = current.id) {
    setBusy(true);
    setProblem('');
    setDropdown(false);
    try {
      await refresh(id);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    try {
      await api('sair', {});
      clear();
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function create(group: Edit['group']) {
    setDropdown(false);
    setEdit({ group });
  }
  function editButtons(item: Edit) {
    const r = item.row!;
    if (!actions[item.group] || ('usuarioId' in r && (r.rede || r.usuarioId === user.id)))
      return (
        <td>
          <span className="muted">Protegido</span>
        </td>
      );
    return (
      <td>
        <div className="edit-btns">
          <button
            aria-label={'Editar ' + r.nome}
            title="Editar"
            className="icon-btn"
            onClick={() => setEdit(item)}
          >
            <Pencil />
          </button>
          <button
            aria-label={(r.ativo ? 'Inativar ' : 'Reativar ') + r.nome}
            title={r.ativo ? 'Inativar' : 'Reativar'}
            className="icon-btn"
            onClick={() => setEdit({ ...item, toggle: true })}
          >
            <Power />
          </button>
        </div>
      </td>
    );
  }
  const matches = (...values: string[]) =>
    values.join(' ').toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR').trim());
  const filtered = {
    empresa: companies.filter((c) => matches(c.nome, c.codigo)),
    filial: branches.filter((b) => matches(b.nome, b.cidade, b.empresa, b.codigo)),
    deposito: depots.filter((d) => matches(d.nome, d.codigo, d.tipo)),
    acesso: members.filter((m) => matches(m.nome, m.email, m.perfil)),
    historico: log.filter((l) => matches(l.resumo, l.motivo || '', l.ator)),
  };
  const noRows =
    home || filtered[currentPage].length
      ? ''
      : search
        ? 'Nada encontrado. Tente outro termo.'
        : 'Nenhum registro nesta filial.';
  const actionHeader = (enabled: boolean) => (enabled ? ['Ações'] : []);
  const directory = () => {
    switch (currentPage) {
      case 'empresa':
        return (
          <Table
            columns={['Código', 'Razão social / Nome', 'Situação', ...actionHeader(user.rede)]}
            empty={noRows}
          >
            {filtered.empresa.map((c) => (
              <tr key={c.id}>
                <td>{c.codigo}</td>
                <td>
                  <strong>{c.nome}</strong>
                </td>
                <td>
                  <Status active={c.ativo} text={c.ativo ? 'Ativa' : 'Inativa'} />
                </td>
                {user.rede && editButtons({ group: 'empresa', row: c })}
              </tr>
            ))}
          </Table>
        );
      case 'filial':
        return (
          <Table
            columns={[
              'Código',
              'Filial',
              'Empresa',
              'Cidade',
              'Fuso horário',
              'Situação',
              ...actionHeader(user.rede),
            ]}
            empty={noRows}
          >
            {filtered.filial.map((b) => (
              <tr key={b.id}>
                <td>{b.codigo}</td>
                <td>
                  <strong>{b.nome}</strong>
                </td>
                <td>{b.empresa}</td>
                <td>{b.cidade}</td>
                <td>{b.fuso}</td>
                <td>
                  <Status active={b.ativo} text={b.ativo ? 'Ativa' : 'Inativa'} />
                </td>
                {user.rede && editButtons({ group: 'filial', row: b })}
              </tr>
            ))}
          </Table>
        );
      case 'acesso':
        return (
          <Table columns={['Usuário', 'Perfil', 'Válido até', 'Situação', 'Ações']} empty={noRows}>
            {filtered.acesso.map((m) => (
              <tr key={m.id}>
                <td>
                  <div className="flex items-center gap-3">
                    <span className="avatar">{initials(m.nome)}</span>
                    <div>
                      <strong>{m.nome}</strong>
                      <small>{m.email}</small>
                    </div>
                  </div>
                </td>
                <td>{m.perfil}</td>
                <td>{m.fim ? m.fim.split('-').reverse().join('/') : 'Sem prazo'}</td>
                <td>
                  <Status
                    active={m.ativo && !m.expirado}
                    text={!m.ativo ? 'Revogado' : m.expirado ? 'Vencido' : 'Ativo'}
                  />
                </td>
                {editButtons({ group: 'acesso', row: m })}
              </tr>
            ))}
          </Table>
        );
      case 'deposito':
        return (
          <Table
            columns={[
              'Código',
              'Depósito',
              'Tipo',
              'Saldo físico',
              'Tarefas abertas',
              'Situação',
              ...actionHeader(canManage),
            ]}
            empty={noRows}
          >
            {filtered.deposito.map((d) => (
              <tr key={d.id}>
                <td>{d.codigo}</td>
                <td>
                  <strong>{d.nome}</strong>
                </td>
                <td>{d.tipo}</td>
                <td>{d.saldo}</td>
                <td>{d.tarefas}</td>
                <td>
                  <Status active={d.ativo} />
                </td>
                {canManage && editButtons({ group: 'deposito', row: d })}
              </tr>
            ))}
          </Table>
        );
      case 'historico':
        return <Timeline items={filtered.historico} zone={current.fuso} />;
    }
  };
  const activeDepots = depots.filter((d) => d.ativo);
  const totalMembers = members.filter((m) => m.ativo && !m.expirado).length;
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const isDesktop = true;
  const isPdvApp = mode === 'pdv';
  const isVarejoApp = mode === 'varejo';
  const isAdminApp = mode === 'admin';
  const openTarget = (target: {
    page?: Page;
    stock?: Section;
    pos?: PosSection;
    gestao?: GestaoSection;
    pro?: GestaoProSection;
    extra?: GestaoExtraSection;
    varejo?: VarejoExtraSection | 'nfeItens';
    admin?: AdminDonoSection;
  }) => {
    setOpenMenu(null);
    setSection(target.stock ?? null);
    setPosSection(target.pos ?? null);
    setGestaoSection(target.gestao ?? null);
    setProSection(target.pro ?? null);
    setExtraSection(target.extra ?? null);
    setVarejoSection(target.varejo ?? null);
    setAdminSection(target.admin ?? null);
    setPage(target.page ?? 'painel');
    setSearch('');
    setSidebar(false);
    setDropdown(false);
    window.scrollTo({ top: 0 });
  };
  const gestaoMenus: {
    label: string;
    items: { label: string; run: () => void; show?: boolean }[];
  }[] = [
    {
      label: 'Cadastros',
      items: [
        { label: 'Produtos e Embalagens (EAN)', run: () => openTarget({ stock: 'produtos' }) },
        { label: 'Clientes e Fornecedores', run: () => openTarget({ stock: 'parceiros' }), show: canManage },
        { label: 'Convênios / PBM / Farmácia Popular', run: () => openTarget({ pro: 'convenios' }) },
        { label: 'Clube de Fidelidade / Pontos', run: () => openTarget({ extra: 'fidelidade' }) },
        { label: 'Empresas', run: () => openTarget({ page: 'empresa' }) },
        { label: 'Filiais', run: () => openTarget({ page: 'filial' }) },
        { label: 'Depósitos', run: () => openTarget({ page: 'deposito' }) },
        { label: 'Endereços do Depósito', run: () => openTarget({ stock: 'mapa' }) },
        { label: 'Usuários e Permissões', run: () => openTarget({ page: 'acesso' }), show: isAdmin },
        { label: 'Códigos de Vendedor', run: () => openTarget({ gestao: 'vendedores' }) },
      ],
    },
    {
      label: 'Movimentações',
      items: [
        { label: 'Frente de Caixa / PDV', run: () => openTarget({ pos: 'pdv' }) },
        { label: 'Caixa e Turnos (Sangria/Fechamento)', run: () => openTarget({ pos: 'caixa' }) },
        { label: 'Entrada de Notas (Importar XML)', show: inventory.includes('receber'), run: () => openTarget({ stock: 'receber' }) },
        { label: 'Pedidos de Compra', run: () => openTarget({ stock: 'compras' }), show: canManage },
        { label: 'Transferências entre Filiais/Depósitos', run: () => openTarget({ gestao: 'transferencias' }) },
        { label: 'Balanço / Inventário e Devoluções', run: () => openTarget({ pos: 'inventario' }) },
        { label: 'Encomendas de Clientes', run: () => openTarget({ pro: 'encomendas' }) },
        { label: 'Delivery / Omnichannel (WhatsApp / iFood)', run: () => openTarget({ extra: 'delivery' }) },
      ],
    },
    {
      label: 'Estoque',
      items: [
        { label: 'Estoque por Lote e Extrato (Kardex)', run: () => openTarget({ stock: 'saldos' }) },
        { label: 'Faltas de Estoque (Ponto de Pedido)', run: () => openTarget({ gestao: 'faltas' }) },
        { label: 'Controle de Validades e Perdas', run: () => openTarget({ pro: 'validades' }) },
        { label: 'Consulta Estoque na Rede', run: () => openTarget({ pro: 'rede' }) },
        { label: 'SNGPC (Livro de Controlados)', run: () => openTarget({ pro: 'sngpc' }) },
        { label: 'Qualidade, Temperatura e Bloqueios', run: () => openTarget({ stock: 'qualidade' }) },
      ],
    },
    {
      label: 'Compras',
      items: [
        { label: 'Pedidos de Compra', run: () => openTarget({ stock: 'compras' }), show: canManage },
        { label: 'Cotações B2B (Fornecedores)', run: () => openTarget({ extra: 'cotacoes' }), show: canManage },
        { label: 'Entrada de Notas (Importar XML NF-e)', show: inventory.includes('receber'), run: () => openTarget({ stock: 'receber' }) },
        { label: 'Faltas / Sugestão de Compra', run: () => openTarget({ gestao: 'faltas' }) },
        { label: 'Falteiro do balcão', run: () => openTarget({ gestao: 'falteiro' }) },
      ],
    },
    {
      label: 'Financeiro',
      items: [
        { label: 'Contas a Pagar e a Receber', run: () => openTarget({ pro: 'financeiro' }) },
        { label: 'Conciliação de Cartões e PBMs', run: () => openTarget({ extra: 'conciliacao' }) },
        { label: 'DRE, Margem, Promoções e Comissões', run: () => openTarget({ pro: 'dre' }) },
        { label: 'Convênios e Repasses PBM', run: () => openTarget({ pro: 'convenios' }) },
      ],
    },
    {
      label: 'Fiscal & SNGPC',
      items: [
        { label: 'Fiscal, Tributação (NCM/CFOP/ICMS) e SPED', run: () => openTarget({ extra: 'fiscal' }) },
        { label: 'SNGPC / Livro de Controlados e BMPO', run: () => openTarget({ pro: 'sngpc' }) },
        { label: 'Configuração SEFAZ / NFC-e / Pix / TEF', run: () => openTarget({ pro: 'integracoes' }) },
        { label: 'Qualidade, Temperatura e Bloqueios', run: () => openTarget({ stock: 'qualidade' }) },
      ],
    },
    {
      label: 'Relatórios',
      items: [
        { label: 'Vendas Gerais e por Código de Vendedor', run: () => openTarget({ gestao: 'vendas' }) },
        { label: 'Curvas ABCDEFZ (Giro / Sem Giro)', run: () => openTarget({ gestao: 'curva' }) },
        { label: 'Faltas e Demandas Perdidas', run: () => openTarget({ gestao: 'faltas' }) },
        { label: 'Histórico / Auditoria da Filial', run: () => openTarget({ page: 'historico' }) },
      ],
    },
    {
      label: 'Sistema',
      items: [
        { label: 'Visão Geral da Filial', run: () => openTarget({ page: 'painel' }) },
        { label: 'Integrações (SEFAZ, Pix, TEF, PBM) e Importar CSV', run: () => openTarget({ pro: 'integracoes' }) },
        { label: 'Atualizar Dados', run: () => { setOpenMenu(null); void update(); } },
        { label: 'Sair da Conta', run: () => { setOpenMenu(null); void logout(); } },
      ],
    },
  ];
  const quickToolbar = isPdvApp
    ? [
        { label: 'Balcão e PDV', active: posSection === 'pdv', run: () => openTarget({ pos: 'pdv' }) },
        { label: 'Caixa e turnos', active: posSection === 'caixa', run: () => openTarget({ pos: 'caixa' }) },
        { label: 'Delivery', active: extraSection === 'delivery', run: () => openTarget({ extra: 'delivery' }) },
        { label: 'Fidelidade', active: extraSection === 'fidelidade', run: () => openTarget({ extra: 'fidelidade' }) },
        { label: 'Estoque na Rede', active: proSection === 'rede', run: () => openTarget({ pro: 'rede' }) },
        { label: 'Encomendas', active: proSection === 'encomendas', run: () => openTarget({ pro: 'encomendas' }) },
      ]
    : isVarejoApp
      ? [
          { label: 'Entrada NF-e (Itens)', active: varejoSection === 'nfeItens', run: () => openTarget({ varejo: 'nfeItens' }) },
          { label: 'Estoque', active: section === 'saldos', run: () => openTarget({ stock: 'saldos' }) },
          { label: 'Notas XML', active: section === 'receber', run: () => openTarget({ stock: 'receber' }) },
          { label: 'Compras', active: section === 'compras', run: () => openTarget({ stock: 'compras' }) },
          { label: 'Produtos', active: section === 'produtos', run: () => openTarget({ stock: 'produtos' }) },
          { label: 'Parceiros', active: section === 'parceiros', run: () => openTarget({ stock: 'parceiros' }) },
          { label: 'Avulsas / Devolução', active: varejoSection === 'avulsas', run: () => openTarget({ varejo: 'avulsas' }) },
          { label: 'Etiquetas EAN', active: varejoSection === 'etiquetas', run: () => openTarget({ varejo: 'etiquetas' }) },
          { label: 'Burocracia / Licenças', active: varejoSection === 'burocracia', run: () => openTarget({ varejo: 'burocracia' }) },
          { label: 'Inventário', active: posSection === 'inventario', run: () => openTarget({ pos: 'inventario' }) },
          { label: 'Transferências', active: gestaoSection === 'transferencias', run: () => openTarget({ gestao: 'transferencias' }) },
          { label: 'Validades & Perdas', active: proSection === 'validades', run: () => openTarget({ pro: 'validades' }) },
          { label: 'Faltas', active: gestaoSection === 'faltas', run: () => openTarget({ gestao: 'faltas' }) },
          { label: 'Falteiro', active: gestaoSection === 'falteiro', run: () => openTarget({ gestao: 'falteiro' }) },
          { label: 'Cotações B2B', active: extraSection === 'cotacoes', run: () => openTarget({ extra: 'cotacoes' }) },
          { label: 'SNGPC', active: proSection === 'sngpc', run: () => openTarget({ pro: 'sngpc' }) },
        ]
      : isAdminApp
        ? [
            { label: 'Dashboard & Exceções', active: adminSection === 'executivo', run: () => openTarget({ admin: 'executivo' }) },
            { label: 'Comissões & Metas', active: adminSection === 'comissoes', run: () => openTarget({ admin: 'comissoes' }) },
            { label: 'Permissões & Regras', active: adminSection === 'politicas', run: () => openTarget({ admin: 'politicas' }) },
            { label: 'Preços & Simulador', active: adminSection === 'simulador', run: () => openTarget({ admin: 'simulador' }) },
            { label: 'Orçamento & Verba', active: adminSection === 'orcamento', run: () => openTarget({ admin: 'orcamento' }) },
            { label: 'Vendas / Vendedor', active: gestaoSection === 'vendas', run: () => openTarget({ gestao: 'vendas' }) },
            { label: 'Curvas ABCDEFZ', active: gestaoSection === 'curva', run: () => openTarget({ gestao: 'curva' }) },
            { label: 'Financeiro', active: proSection === 'financeiro', run: () => openTarget({ pro: 'financeiro' }) },
            { label: 'Conciliação', active: extraSection === 'conciliacao', run: () => openTarget({ extra: 'conciliacao' }) },
            { label: 'Convênios / PBM', active: proSection === 'convenios', run: () => openTarget({ pro: 'convenios' }) },
            { label: 'DRE & Margem', active: proSection === 'dre', run: () => openTarget({ pro: 'dre' }) },
            { label: 'Fiscal / SPED', active: extraSection === 'fiscal', run: () => openTarget({ extra: 'fiscal' }) },
            { label: 'Usuários', active: !adminSection && !section && !posSection && !gestaoSection && !proSection && !extraSection && page === 'acesso', run: () => openTarget({ page: 'acesso' }) },
            { label: 'Integrações / CSV', active: proSection === 'integracoes', run: () => openTarget({ pro: 'integracoes' }) },
            { label: 'Auditoria', active: !adminSection && !section && !posSection && !gestaoSection && !proSection && !extraSection && page === 'historico', run: () => openTarget({ page: 'historico' }) },
          ]
        : [
            { label: 'Balcão e PDV', active: posSection === 'pdv', run: () => openTarget({ pos: 'pdv' }) },
            { label: 'Caixa e turnos', active: posSection === 'caixa', run: () => openTarget({ pos: 'caixa' }) },
            { label: 'Produtos', active: section === 'produtos', run: () => openTarget({ stock: 'produtos' }) },
            { label: 'Clientes e fornecedores', active: section === 'parceiros', run: () => openTarget({ stock: 'parceiros' }) },
            { label: 'Estoque', active: section === 'saldos', run: () => openTarget({ stock: 'saldos' }) },
            { label: 'Notas XML', active: section === 'receber', run: () => openTarget({ stock: 'receber' }) },
            { label: 'Avulsas / Devolução', active: varejoSection === 'avulsas', run: () => openTarget({ varejo: 'avulsas' }) },
            { label: 'Burocracia', active: varejoSection === 'burocracia', run: () => openTarget({ varejo: 'burocracia' }) },
            { label: 'Comissões & Metas', active: adminSection === 'comissoes', run: () => openTarget({ admin: 'comissoes' }) },
            { label: 'Transferências', active: gestaoSection === 'transferencias', run: () => openTarget({ gestao: 'transferencias' }) },
            { label: 'Faltas', active: gestaoSection === 'faltas', run: () => openTarget({ gestao: 'faltas' }) },
            { label: 'Inventário e devoluções', active: posSection === 'inventario', run: () => openTarget({ pos: 'inventario' }) },
            { label: 'Vendas / Vendedor', active: gestaoSection === 'vendas', run: () => openTarget({ gestao: 'vendas' }) },
            { label: 'Curvas ABCDEFZ', active: gestaoSection === 'curva', run: () => openTarget({ gestao: 'curva' }) },
            { label: 'Financeiro', active: proSection === 'financeiro', run: () => openTarget({ pro: 'financeiro' }) },
            { label: 'SNGPC', active: proSection === 'sngpc', run: () => openTarget({ pro: 'sngpc' }) },
            { label: 'Integrações / CSV', active: proSection === 'integracoes', run: () => openTarget({ pro: 'integracoes' }) },
          ];
  return (
    <div className={'workspace' + (isDesktop ? ' desktop-erp' : '')}>
      {!isDesktop && sidebar && (
        <button className="shade" aria-label="Fechar menu" onClick={() => setSidebar(false)} />
      )}
      {!isDesktop && (
      <aside className={sidebar ? 'side show' : 'side'}>
        <Logo />
        <nav aria-label="Navegação principal">
          {allowed.map((p) => {
            const Icon = pages[p].icon;
            return (
              <div key={p}>
                {(p === 'painel' || p === 'empresa' || p === 'historico') && (
                  <h3>{p === 'painel' ? 'Principal' : p === 'empresa' ? 'Cadastros' : 'Administração'}</h3>
                )}
                <button
                  onClick={() => go(p)}
                  aria-current={
                    !section && !posSection && !gestaoSection && !proSection && currentPage === p
                      ? 'page'
                      : undefined
                  }
                >
                  <Icon />
                  {pages[p].title}
                </button>
                {p === 'painel' && (
                  <>
                    {inventory.length > 0 && (
                      <>
                        <h3>Operação</h3>
                        {inventory.map((s) => {
                          const LinkIcon = sections[s].icon;
                          return (
                            <button
                              key={s}
                              aria-current={section === s ? 'page' : undefined}
                              onClick={() => {
                                go('painel');
                                setSection(s);
                              }}
                            >
                              <LinkIcon />
                              {sections[s].name}
                            </button>
                          );
                        })}
                      </>
                    )}
                    {posList.length > 0 && (
                      <>
                        <h3>Balcão e PDV</h3>
                        {posList.map((ps) => {
                          const PosIcon = posSections[ps].icon;
                          return (
                            <button
                              key={ps}
                              aria-current={posSection === ps ? 'page' : undefined}
                              onClick={() => {
                                go('painel');
                                setPosSection(ps);
                              }}
                            >
                              <PosIcon />
                              {posSections[ps].name}
                            </button>
                          );
                        })}
                      </>
                    )}
                    {gestaoList.length > 0 && (
                      <>
                        <h3>Gestão e Relatórios</h3>
                        {gestaoList.map((is) => {
                          const InfIcon = gestaoSections[is].icon;
                          return (
                            <button
                              key={is}
                              aria-current={gestaoSection === is ? 'page' : undefined}
                              onClick={() => {
                                go('painel');
                                setGestaoSection(is);
                              }}
                            >
                              <InfIcon />
                              {gestaoSections[is].name}
                            </button>
                          );
                        })}
                      </>
                    )}
                    {proList.length > 0 && (
                      <>
                        <h3>Financeiro, SNGPC e Rede</h3>
                        {proList.map((ps) => {
                          const ProIcon = gestaoProSections[ps].icon;
                          return (
                            <button
                              key={ps}
                              aria-current={proSection === ps ? 'page' : undefined}
                              onClick={() => {
                                go('painel');
                                setProSection(ps);
                              }}
                            >
                              <ProIcon />
                              {gestaoProSections[ps].name}
                            </button>
                          );
                        })}
                      </>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </nav>
        <div className="side-end">
          <Environment />
          <button onClick={logout}>
            <LogOut />
            Sair da conta
          </button>
        </div>
      </aside>
      )}
      <div className="panel">
        {isDesktop && (
          <div className="inf-menubar" onMouseLeave={() => setOpenMenu(null)}>
            <div className="inf-menus">
              {!isPdvApp &&
                gestaoMenus.map((m) => (
                  <div key={m.label} className="inf-menu-item">
                    <button
                      type="button"
                      className={openMenu === m.label ? 'open' : ''}
                      onClick={() => setOpenMenu(openMenu === m.label ? null : m.label)}
                      onMouseEnter={() => {
                        if (openMenu) setOpenMenu(m.label);
                      }}
                    >
                      {m.label}
                    </button>
                    {openMenu === m.label && (
                      <div className="inf-menu-drop">
                        {m.items
                          .filter((it) => it.show !== false)
                          .map((it) => (
                            <button key={it.label} type="button" onClick={it.run}>
                              {it.label}
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                ))}
              {isPdvApp && (
                <div className="inf-menu-item">
                  <button type="button" onClick={logout}>
                    Sair / Trocar Operador
                  </button>
                </div>
              )}
            </div>
            <div className="inf-toolbar">
              {quickToolbar.filter((b) => b.label !== 'Notas XML' || inventory.includes('receber')).map((b) => (
                <button
                  key={b.label}
                  type="button"
                  className={b.active ? 'on' : ''}
                  onClick={b.run}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>
        )}
        <header className="top">
          <button className="mobile-menu icon-btn" aria-label="Abrir menu" onClick={() => setSidebar(true)}>
            <Menu />
          </button>
          <div className="branch-select">
            <span className="symbol">
              <Store />
            </span>
            <div>
              <small>{current.empresa}</small>
              <strong>Filial {current.nome}</strong>
            </div>
            <ChevronDown size={16} />
            <select
              aria-label="Empresa e filial"
              value={current.id}
              disabled={busy}
              onChange={(e) => update(e.target.value)}
            >
              {activeStores.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.empresa} · {b.nome} ({b.codigo})
                </option>
              ))}
            </select>
          </div>
          <div className="top-tools">
            <button
              className="icon-btn"
              aria-label="Atualizar dados"
              title="Atualizar dados"
              onClick={() => update()}
              disabled={busy}
            >
              <RefreshCw className={busy ? 'spin' : ''} />
            </button>
            <div className="profile">
              <span className="avatar">{initials(user.nome)}</span>
              <div>
                <strong>{user.nome}</strong>
                <small>{current.perfil}</small>
              </div>
            </div>
          </div>
        </header>
        <main className="content">
          {problem && (
            <p role="alert" className="warning">
              <CircleAlert />
              {problem}
              <button className="ml-auto underline" onClick={() => update()}>
                Tentar novamente
              </button>
            </p>
          )}
          {isAdminApp && !canManage ? (
            <section className="card" style={{ maxWidth: 520, margin: '48px auto', textAlign: 'center' }}>
              <h2>Acesso restrito ao Administrador / Gerente</h2>
              <p>O aplicativo <strong>NOTZFARMA - ADMIN</strong> é exclusivo do dono e gerente da farmácia.</p>
              <button type="button" className="btn primary" onClick={() => logout()}>
                Trocar usuário
              </button>
            </section>
          ) : adminSection ? (
            <AdminDono
              key={adminSection + current.id}
              section={adminSection}
              view={view}
              expire={clear}
              done={(msg) => setNotice(msg)}
            />
          ) : varejoSection === 'nfeItens' ? (
            <NotaEntradaItens
              key={'nfeItens-' + current.id}
              view={view}
              expire={clear}
              done={(msg) => setNotice(msg)}
            />
          ) : varejoSection ? (
            <VarejoBurocracia
              key={varejoSection + current.id}
              section={varejoSection}
              view={view}
              expire={clear}
              done={(msg) => setNotice(msg)}
            />
          ) : extraSection ? (
            <GestaoExtraArea
              key={extraSection + current.perfil}
              view={view}
              section={extraSection}
              expire={clear}
              done={(msg) => {
                setNotice(msg);
                update();
              }}
            />
          ) : proSection ? (
            <GestaoProArea
              key={proSection + current.perfil}
              view={view}
              section={proSection}
              expire={clear}
              done={(msg) => {
                setNotice(msg);
                update();
              }}
            />
          ) : gestaoSection ? (
            <GestaoArea
              key={gestaoSection + current.perfil}
              view={view}
              section={gestaoSection}
              expire={clear}
              done={(msg) => {
                setNotice(msg);
                update();
              }}
            />
          ) : posSection ? (
            <PosArea
              key={posSection + current.perfil}
              turnoId={turnoId}
              setTurnoId={setTurnoId}
              view={view}
              section={posSection}
              expire={clear}
              done={(msg) => {
                setNotice(msg);
                update();
              }}
            />
          ) : section && inventory.includes(section) ? (
            <StockArea
              key={section + current.perfil}
              view={view}
              section={section}
              expire={clear}
              done={(msg) => {
                setNotice(msg);
                update();
              }}
            />
          ) : (
            <>
              <div className="page-heading">
                <div>
                  <h1>{pages[currentPage].title}</h1>
                  {home ? (
                    <p>
                      <CalendarDays />
                      {date} <span>·</span> {current.cidade}
                    </p>
                  ) : (
                    <p>
                      {currentPage === 'historico'
                        ? 'Últimas 100 alterações na filial'
                        : currentPage === 'empresa' || currentPage === 'filial'
                          ? 'Unidades disponíveis para a sua conta'
                          : current.empresa + ' · ' + current.nome}
                    </p>
                  )}
                </div>
                {home && canManage ? (
                  <div className="quick" ref={quick}>
                    <button
                      className="btn primary"
                      onClick={() => setDropdown(!dropdown)}
                      aria-expanded={dropdown}
                    >
                      <Plus />
                      Novo cadastro
                      <ChevronDown size={15} />
                    </button>
                    {dropdown && (
                      <div className="dropdown">
                        {groups
                          .filter((g) => actions[g])
                          .map((g) => {
                            const Icon = pages[g].icon;
                            return (
                              <button onClick={() => create(g)} key={g}>
                                <Icon />
                                {pages[g].action}
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>
                ) : (
                  currentPage !== 'painel' &&
                  currentPage !== 'historico' &&
                  actions[currentPage] && (
                    <button className="btn primary" onClick={() => create(currentPage)}>
                      <Plus />
                      {pages[currentPage].action}
                    </button>
                  )
                )}
              </div>
              {home ? (
                <div>
                  <div className={'metrics ' + (!isAdmin ? 'three' : '')}>
                    <Kpi
                      icon={Building2}
                      tint="blue"
                      count={companies.filter((c) => c.ativo).length}
                      caption="Empresas ativas"
                      onClick={() => go('empresa')}
                    />
                    <Kpi
                      icon={Store}
                      tint="mint"
                      count={activeStores.length}
                      caption="Filiais ativas"
                      onClick={() => go('filial')}
                    />
                    <Kpi
                      icon={Warehouse}
                      tint="orange"
                      count={activeDepots.length}
                      caption="Depósitos ativos"
                      onClick={() => go('deposito')}
                    />
                    {isAdmin && (
                      <Kpi
                        icon={UsersRound}
                        tint="violet"
                        count={totalMembers}
                        caption="Usuários ativos"
                        onClick={() => go('acesso')}
                      />
                    )}
                  </div>
                  <div>
                    <section className="card">
                      <div className="card-heading">
                        <h2>Atividade recente</h2>
                        <button className="link" onClick={() => go('historico')}>
                          Histórico
                          <ArrowRight />
                        </button>
                      </div>
                      <Timeline items={log.slice(0, 5)} zone={current.fuso} />
                    </section>
                  </div>
                  <div className="scope-note">
                    <ShieldCheck /> {current.perfil} · {current.empresa} · Filial {current.nome}
                  </div>
                </div>
              ) : (
                <section className="card directory">
                  <div className="filters">
                    <div className="input-icon">
                      <Search />
                      <input
                        type="search"
                        aria-label="Buscar"
                        placeholder={'Buscar em ' + pages[currentPage].title.toLowerCase()}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    </div>
                    <small>
                      {filtered[currentPage].length}{' '}
                      {filtered[currentPage].length === 1 ? 'registro' : 'registros'}
                    </small>
                  </div>
                  {directory()}
                </section>
              )}
            </>
          )}
        </main>
      </div>
      {notice && (
        <div className="toast" role="status">
          <Check />
          {notice}
          <button className="icon-btn" aria-label="Fechar aviso" onClick={() => setNotice('')}>
            <X />
          </button>
        </div>
      )}
      {edit && (
        <Editor
          edit={edit}
          view={view}
          close={() => setEdit(null)}
          done={(message) => {
            setEdit(null);
            setSearch('');
            setNotice(message);
            update();
          }}
          expire={clear}
        />
      )}
      {busy && (
        <div className="busy">
          <LoaderCircle className="spin" />
          Atualizando…
        </div>
      )}
    </div>
  );
}
