import { useEffect, useState, type ReactNode } from 'react';
import {
  Activity,
  ArrowRight,
  Boxes,
  ClipboardCheck,
  ContactRound,
  FileInput,
  MapPinned,
  PackagePlus,
  Pill,
  Plus,
  Search,
  ShoppingCart,
  Truck,
  Warehouse,
} from 'lucide-react';
import { isManager, may, stockPath, ledgerPath, type Ledger, type Stock } from '@/lib/stock-model';
import type { View } from '@/lib/model';
import { api, RequestError } from './common';
import StockEditor, { type Task } from './StockEditor';

export const sections = {
  produtos: { name: 'Produtos', icon: Pill },
  parceiros: { name: 'Clientes e fornecedores', icon: ContactRound },
  compras: { name: 'Compras', icon: ShoppingCart },
  receber: { name: 'Recebimento', icon: FileInput },
  mapa: { name: 'Endereços', icon: MapPinned },
  saldos: { name: 'Estoque', icon: Boxes },
  qualidade: { name: 'Qualidade', icon: Activity },
};
export type Section = keyof typeof sections;
type Row = ReactNode[];
function Grid({ heads, rows, hint }: { heads: string[]; rows: Row[]; hint: string }) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {heads.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, k) => (
                <td key={k} data-title={heads[k]}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && (
        <div className="empty">
          <ClipboardCheck />
          {hint}
        </div>
      )}
    </div>
  );
}
function main(label: string, extra?: string) {
  return (
    <div>
      <strong>{label}</strong>
      {extra && <small>{extra}</small>}
    </div>
  );
}
function tag(value: string, green = false) {
  return <span className={'mark ' + (green ? 'good' : '')}>{value}</span>;
}
function Column({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <small>{label}</small>
      <strong>{value.toLocaleString('pt-BR')}</strong>
    </div>
  );
}
function when(date: string, v: View) {
  return new Date(date).toLocaleString('pt-BR', {
    timeZone: v.current.fuso,
    dateStyle: 'short',
    timeStyle: 'short',
  });
}
const dateText = (date: string | null) => date?.split('-').reverse().join('/') || 'Sem validade';

function Extract({ data, view, initial }: { data: Stock; view: View; initial: string }) {
  const [result, setResult] = useState<Ledger | null>(null),
    [query, setQuery] = useState(initial),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api<Ledger>(ledgerPath + '?lojaId=' + view.current.id + '&' + query)
      .then((d) => {
        if (active) {
          setResult(d);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [query, view]);
  return (
    <>
      <form
        className="ledger-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(
            new URLSearchParams(
              new FormData(e.currentTarget) as unknown as Record<string, string>,
            ).toString(),
          );
        }}
      >
        <label>
          Produto
          <select name="sku" defaultValue={new URLSearchParams(initial).get('sku') || ''}>
            <option value="">Todos</option>
            {data.produtos.map((p) => (
              <option key={p.id} value={p.sku}>
                {p.sku} · {p.descricao}
              </option>
            ))}
          </select>
        </label>
        <label>
          Lote
          <input
            name="lote"
            defaultValue={new URLSearchParams(initial).get('lote') || ''}
            placeholder="Todos"
          />
        </label>
        <label>
          Endereço
          <select name="endereco">
            <option value="">Toda a filial</option>
            {data.enderecos.map((e) => (
              <option key={e.id}>{e.etiqueta}</option>
            ))}
          </select>
        </label>
        <label>
          De
          <input type="date" name="inicio" />
        </label>
        <label>
          Até
          <input type="date" name="fim" />
        </label>
        <button className="btn secondary">Filtrar</button>
      </form>
      {error ? (
        <p className="warning">{error}</p>
      ) : !result ? (
        <div className="empty">Consultando extrato…</div>
      ) : (
        <>
          <div className="totals">
            <Column label="Saldo inicial" value={result.inicial} />
            <Column label="Entradas" value={result.entradas} />
            <Column label="Saídas" value={result.saidas} />
            <Column label="Saldo final" value={result.final} />
          </div>
          <Grid
            heads={['Data e autor', 'Produto e lote', 'Movimento', 'Unidades', 'Variação', 'Saldo', 'Origem']}
            hint="Nenhum movimento no período."
            rows={result.itens
              .slice()
              .reverse()
              .map((m) => [
                main(when(m.quando, view), m.autor),
                main(m.descricao, m.sku + ' · ' + m.numero),
                main(m.origem || 'Entrada', '→ ' + m.destino),
                m.quantidade,
                m.variacao,
                m.saldo,
                <details key={m.id}>
                  <summary>Pedido #{m.pedido}</summary>
                  <small>Chave NF-e</small>
                  <code>{m.chave}</code>
                </details>,
              ])}
          />
        </>
      )}
    </>
  );
}
type Props = { view: View; section: Section; expire: (msg: string) => void; done: (msg: string) => void };
export default function StockArea(props: Props) {
  const [data, setData] = useState<Stock>(),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  const { view, expire } = props;
  useEffect(() => {
    let live = true;
    api<Stock>(stockPath + '?lojaId=' + view.current.id)
      .then((result) => {
        if (live) {
          setData(result);
          setError('');
        }
      })
      .catch((err) => {
        if (!live) return;
        if (err instanceof RequestError && [401, 403].includes(err.status)) expire(err.message);
        else setError(err.message);
      });
    return () => {
      live = false;
    };
  }, [view, expire, retry]);
  if (error)
    return (
      <p className="warning">
        {error}
        <button className="link" onClick={() => setRetry(retry + 1)}>
          Tentar novamente
        </button>
      </p>
    );
  if (!data) return <div className="empty">Consultando a filial…</div>;
  return <Content {...props} data={data} />;
}
function Content({ data: d, view, section, expire, done }: Props & { data: Stock }) {
  const [task, setTask] = useState<Task>(),
    [term, setTerm] = useState(''),
    [tab, setTab] = useState(0),
    [initial, setInitial] = useState('');
  const role = view.current.perfil,
    manager = isManager(role);
  const search = (...fields: unknown[]) =>
    fields.join(' ').toLocaleLowerCase().includes(term.trim().toLocaleLowerCase());
  const tabs =
    section === 'saldos'
      ? ['Por lote', 'Armazenagem', 'Extrato']
      : section === 'qualidade'
        ? ['Bloqueios', 'Conservação']
        : null;
  function jump(i: number, query = '') {
    setTab(i);
    setTerm('');
    setInitial(query);
  }
  function action(acao: Task['action'], title: string, id?: string, button = title, step?: string) {
    if (!may(role, acao) || (step === 'Aprovar' && role !== 'Administrador')) return null;
    return (
      <button className="link" onClick={() => setTask({ action: acao, id, title, step })}>
        {button}
      </button>
    );
  }
  const heads: Record<Section, Task> = {
    produtos: { action: 'produto', title: 'Novo produto' },
    parceiros: { action: 'parceiro', title: 'Novo parceiro' },
    compras: { action: 'compra', title: 'Novo pedido' },
    mapa: { action: 'endereco', title: 'Novo endereço' },
    receber: !d.cnpj
      ? { action: 'destinatario', title: 'Definir CNPJ' }
      : { action: 'xml', title: 'Importar XML' },
    saldos: { action: 'bloquear', title: 'Bloquear lote' },
    qualidade:
      tab === 1
        ? { action: 'medir', title: 'Registrar leitura' }
        : { action: 'bloquear', title: 'Bloquear lote' },
  };
  const head = heads[section];
  const rows: Row[] = [];
  let cols: string[] = [],
    hint = '',
    placeholder = '';
  const packOf = (id: string) => d.embalagens.filter((p) => p.produto_id === id);
  const stockOf = (id: string) =>
    d.saldos.filter((p) => p.produto_id === id).reduce((n, p) => n + p.fisico, 0);
  const physical = d.saldos.reduce((v, s) => v + s.fisico, 0),
    available = d.saldos.reduce((v, s) => v + s.disponivel, 0);
  switch (section) {
    case 'produtos':
      cols = ['Produto', 'Embalagens / GTIN', 'Categoria', 'Ficha', 'Físico', 'Ações'];
      placeholder = 'Buscar por nome, SKU ou EAN';
      hint = 'Cadastre o primeiro produto e sua embalagem.';
      for (const p of d.produtos) {
        const packs = packOf(p.id);
        if (search(p.sku, p.descricao, p.fabricante, p.categoria, ...packs.map((x) => x.ean)))
          rows.push([
            main(p.descricao, p.sku + ' · ' + p.fabricante),
            <div key={p.id}>
              {packs.map((x) => (
                <details key={x.ean}>
                  <summary>
                    {x.embalagem} × {x.fator} {p.unidade} · {x.ean}
                  </summary>
                  {x.historico.map((h) => (
                    <small key={h.data}>
                      {when(h.data, view)} · Fator {h.fator}
                    </small>
                  ))}
                </details>
              ))}
            </div>,
            p.categoria,
            p.ficha ? (
              <details key={p.id}>
                <summary>{p.ficha.liberado ? 'Revisada' : 'Suspensa'}</summary>
                {[
                  p.ficha.principio,
                  p.ficha.concentracao,
                  p.ficha.forma,
                  p.ficha.apresentacao,
                  p.ficha.via,
                  p.ficha.receita,
                  p.ficha.conservacao,
                  p.ficha.minimo + ' a ' + p.ficha.maximo + ' °C',
                ].map((v, i) => (
                  <small key={i}>{v}</small>
                ))}
              </details>
            ) : p.categoria === 'Medicamento' ? (
              tag('Pendente')
            ) : (
              'Dispensável'
            ),
            stockOf(p.id) + ' ' + p.unidade,
            <div key={p.id}>
              {action('embalagem', 'Adicionar ou revisar embalagem', p.id, 'Embalagem')}
              {action('ficha', 'Ficha farmacêutica', p.id, 'Revisar ficha')}
            </div>,
          ]);
      }
      break;
    case 'parceiros':
      cols = ['Código', 'Nome', 'Tipo', 'Entrega', 'Prazo mínimo', 'Situação', 'Ações'];
      placeholder = 'Buscar código, nome ou documento';
      hint = 'Cadastre um fornecedor antes do pedido.';
      for (const p of d.parceiros)
        if (search(p.codigo, p.nome, p.documento, p.tipo))
          rows.push([
            p.codigo,
            main(p.nome, p.documento),
            p.tipo,
            main(p.cidade, p.endereco),
            p.prazo + ' dias',
            tag(p.bloqueado ? 'Bloqueado' : 'Ativo', !p.bloqueado),
            action('situacaoParceiro', p.bloqueado ? 'Reativar' : 'Bloquear', p.id),
          ]);
      break;
    case 'mapa':
      cols = ['Etiqueta', 'Depósito', 'Zona', 'Ocupação', 'Faixa do local'];
      hint = 'Crie endereços de recebimento e de retaguarda para iniciar.';
      for (const l of d.enderecos)
        if (search(l.etiqueta, l.zona, l.deposito))
          rows.push([
            <code key={l.id}>{l.etiqueta}</code>,
            main(l.deposito, l.tipo),
            l.zona,
            l.ocupado + ' / ' + l.capacidade + ' un.',
            l.minimo === null ? 'Não definida' : l.minimo + ' a ' + l.maximo + ' °C',
          ]);
      break;
    case 'compras':
      cols = ['Pedido', 'Fornecedor', 'Itens e valores', 'Entrega', 'Pendente', 'Situação', 'Ações'];
      hint = 'Crie um pedido com um fornecedor e um produto cadastrados.';
      for (const o of d.compras)
        if (search(o.numero, o.fornecedor, o.estado, ...o.itens.map((i) => i.descricao)))
          rows.push([
            '#' + o.numero,
            o.fornecedor,
            <div key={o.id}>
              {o.itens.map((i) => (
                <div key={i.ean}>
                  {main(
                    i.descricao,
                    i.quantidade +
                      ' ' +
                      i.embalagem +
                      ' × R$ ' +
                      i.preco.replace('.', ',') +
                      ' · ' +
                      i.recebido +
                      ' recebidas',
                  )}
                </div>
              ))}
            </div>,
            main(dateText(o.prevista), o.prazo + ' dias'),
            o.itens.reduce((sum, i) => sum + i.quantidade - i.recebido, 0),
            tag(o.estado, o.estado === 'Recebido'),
            <div key={o.id} className="row-actions">
              {['Rascunho', 'Aprovado'].includes(o.estado) ? (
                <>
                  {action('compra', 'Editar pedido', o.id, 'Editar')}
                  {o.estado === 'Rascunho'
                    ? action('pedido', 'Aprovar pedido', o.id, 'Aprovar', 'Aprovar')
                    : action('pedido', 'Registrar envio', o.id, 'Enviar', 'Enviar')}
                </>
              ) : (
                o.estado !== 'Recebido' && d.cnpj && action('xml', 'Importar XML', o.id)
              )}
            </div>,
          ]);
      break;
    case 'receber':
      cols = ['Nota fiscal', 'Depósito', 'Situação', ...(manager ? ['Conferência'] : []), 'Ações'];
      hint = manager
        ? 'Importe o XML de um pedido enviado. A conferência é feita no perfil Operador.'
        : 'Nenhuma nota disponível para sua contagem.';
      for (const e of d.entradas)
        if (search(e.chave, e.estado, e.numero)) {
          const last = e.rodadas?.at(-1);
          rows.push([
            <details key={e.id}>
              <summary>
                …{e.chave.slice(-10)} · #{e.numero}
              </summary>
              <code>{e.chave}</code>
            </details>,
            view.depots.find((p) => p.id === e.deposito_id)?.nome,
            tag(e.estado, e.estado === 'Aceita'),
            ...(manager
              ? [
                  <details key={e.id}>
                    <summary>{e.rodadas?.length} rodada(s) · Ver diferenças</summary>
                    {e.observacoes?.map((s, i) => (
                      <p key={i}>{s}</p>
                    ))}
                    {e.itens?.map((i) => (
                      <p key={i.ean}>
                        {i.descricao} · Nota {i.quantidade} · Última contagem{' '}
                        {last
                          ? last.itens
                              .filter((r) => r.ean === i.ean)
                              .reduce((sum, r) => sum + r.quantidade, 0)
                          : '—'}
                      </p>
                    ))}
                    {e.rodadas?.map((r) => (
                      <div key={r.id}>
                        <strong>
                          {r.nome} · {r.etiqueta}
                        </strong>
                        {r.itens.map((v, i) => (
                          <small key={i}>
                            {v.ean} · {v.lote} · {dateText(v.validade)} · {v.quantidade}
                          </small>
                        ))}
                      </div>
                    ))}
                    {e.aceite && (
                      <p>
                        Aceite por linha · {e.aceite.quantidades.join(', ')} · {e.aceite.motivo}
                      </p>
                    )}
                  </details>,
                ]
              : []),
            manager
              ? e.estado === 'Aguardando aceite'
                ? action('aceitar', 'Revisar entrada', e.id, 'Revisar')
                : e.estado === 'Recontagem'
                  ? 'Outro operador'
                  : e.estado === 'Conferência'
                    ? 'Aguarda operador'
                    : '—'
              : action('contar', 'Conferência cega', e.id, 'Conferir'),
          ]);
        }
      break;
    case 'saldos':
      if (tab === 0) {
        cols = ['Produto', 'Lote e validade', 'Endereço', 'Físico', 'Disponível', 'Situação', 'Ações'];
        hint = 'Aceite uma nota conferida para ver as posições por lote.';
        for (const p of d.saldos)
          if (
            search(
              p.sku,
              p.descricao,
              p.numero,
              p.etiqueta,
              p.status,
              ...packOf(p.produto_id).map((x) => x.ean),
            )
          ) {
            const status =
              p.status !== 'Liberado'
                ? p.status
                : p.disponivel > 0
                  ? 'Disponível'
                  : d.enderecos.find((e) => e.id === p.endereco_id)?.tipo === 'Recebimento'
                    ? 'Recebimento'
                    : 'Indisponível';
            rows.push([
              main(p.descricao, p.sku),
              main(p.numero, dateText(p.validade)),
              main(p.etiqueta, p.deposito),
              p.fisico,
              <strong key={p.id}>{p.disponivel}</strong>,
              tag(status, p.disponivel > 0),
              <div key={p.id} className="row-actions">
                <button
                  className="link"
                  onClick={() => jump(2, new URLSearchParams({ sku: p.sku, lote: p.numero }).toString())}
                >
                  Extrato
                </button>
                {p.status !== 'Bloqueado' && action('bloquear', 'Bloquear lote', p.id, 'Bloquear')}
              </div>,
            ]);
          }
      } else {
        cols = ['Produto', 'Lote', 'Origem', 'Destino sugerido', 'Pendente', 'Ações'];
        hint = 'Nenhuma tarefa de armazenagem aberta.';
        for (const t of d.tarefas)
          if (search(t.descricao, t.numero, t.origem, t.sugestao, t.ean))
            rows.push([
              t.descricao,
              t.numero,
              t.origem,
              t.sugestao || '—',
              t.pendente,
              t.status === 'Liberado'
                ? action('guardar', 'Confirmar armazenagem', t.id, 'Armazenar')
                : tag(t.status),
            ]);
      }
      break;
    case 'qualidade':
      if (tab === 0) {
        cols = ['Produto e lote', 'Bloqueio', 'Registro', 'Decisão', 'Ações'];
        hint = 'Nenhum bloqueio registrado na filial.';
        for (const b of d.bloqueios) {
          const lot = d.lotes.find((l) => l.id === b.lote_id)!;
          if (search(b.motivo, lot.numero, lot.descricao))
            rows.push([
              main(lot.descricao, lot.numero),
              main(b.motivo, b.evidencia),
              main(b.nome, when(b.criado_em, view)),
              b.decisao ? main(b.decisao, b.decisor + ' · ' + when(b.decidido_em!, view)) : tag('Suspenso'),
              !b.decisao && action('liberar', 'Encerrar bloqueio', b.id, 'Avaliar'),
            ]);
        }
      } else {
        cols = ['Data', 'Endereço', 'Equipamento', 'Leitura', 'Lotes segregados'];
        hint = 'Nenhuma leitura de conservação registrada.';
        for (const l of d.leituras)
          if (search(l.equipamento, l.etiqueta))
            rows.push([when(l.medido_em, view), l.etiqueta, l.equipamento, l.leitura + ' °C', l.desvios]);
      }
  }
  return (
    <div className="stock">
      <div className="page-heading">
        <div>
          <h1>{sections[section].name}</h1>
          <p>
            {view.current.empresa} · {view.current.nome}
          </p>
        </div>
        {may(role, head.action) && (
          <button className="btn primary" onClick={() => setTask(head)}>
            <Plus />
            {head.title}
          </button>
        )}
      </div>
      {section === 'saldos' && (
        <div className="card totals">
          <Column label="Saldo físico" value={physical} />
          <Column label="Disponível" value={available} />
          <Column label="Indisponível" value={physical - available} />
          <Column label="Tarefas abertas" value={d.tarefas.length} />
        </div>
      )}
      {section === 'receber' && manager && (
        <div className="info">
          <Truck />{' '}
          {d.cnpj
            ? 'Destinatário ' +
              d.cnpj +
              ' · Importe a nota, peça a conferência ao operador e revise as quantidades.'
            : 'Defina o CNPJ da filial como administrador antes da primeira importação.'}
        </div>
      )}
      {section === 'mapa' && (
        <div className="info">
          <Warehouse />
          Leia a etiqueta completa do local. Ela identifica a unidade, o depósito e a posição.
        </div>
      )}
      <section className="card">
        {tabs && (
          <div className="stock-tabs">
            {tabs.map((t, i) => (
              <button key={t} aria-pressed={i === tab} onClick={() => jump(i)}>
                {t}
              </button>
            ))}
          </div>
        )}
        {tab === 2 ? (
          <Extract data={d} view={view} initial={initial} />
        ) : (
          <>
            <div className="filters">
              <div className="input-icon">
                <Search />
                <input
                  type="search"
                  aria-label="Buscar registros"
                  placeholder={placeholder || 'Buscar em ' + sections[section].name.toLowerCase()}
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                />
              </div>
              <small>
                {rows.length} {rows.length === 1 ? 'registro' : 'registros'}
              </small>
            </div>
            <Grid heads={cols} rows={rows} hint={term ? 'Nada encontrado. Ajuste a busca.' : hint} />
          </>
        )}
      </section>
      {task && (
        <StockEditor
          task={task}
          data={d}
          view={view}
          close={() => setTask(undefined)}
          expire={expire}
          done={(message) => {
            setTask(undefined);
            setTerm('');
            done(message);
          }}
        />
      )}
    </div>
  );
}
export function StockShortcut({ open }: { open: () => void }) {
  return (
    <button className="card shortcut" onClick={open}>
      <span className="symbol">
        <PackagePlus />
      </span>
      <span>
        <strong>Estoque por lote</strong>
        <small>Consulte saldos, tarefas e extratos da filial.</small>
      </span>
      <ArrowRight />
    </button>
  );
}
