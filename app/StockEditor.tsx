import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { CircleAlert, LoaderCircle, X, Plus, Trash2 } from 'lucide-react';
import { invoiceTargetPath, type InvoiceTarget, paths, type Stock, type StockCommand } from '@/lib/stock-model';
import type { View } from '@/lib/model';
import { api, RequestError } from './common';

type Action = StockCommand['acao'];
export type Task = { action: Action; id?: string; title: string; step?: string };
type Options = [string, string][];
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19);
export default function StockEditor({
  task,
  data,
  view,
  close,
  done,
  expire,
}: {
  task: Task;
  data: Stock;
  view: View;
  close: () => void;
  done: (message: string) => void;
  expire: (msg: string) => void;
}) {
  const { id, action, title } = task;
  const order = data.compras.find((o) => o.id === id);
  const invoice = data.entradas.find((o) => o.id === id);
  const round = invoice?.rodadas?.at(-1);
  const partner = data.parceiros.find((p) => p.id === id);
  const product = data.produtos.find((p) => p.id === id);
  const ficha = product?.ficha;
  const storage = data.tarefas.find((t) => t.id === id);
  const [lines, setLines] = useState(
    () => order?.itens.map((_, i) => i) ?? (action === 'contar' && invoice?.itens?.length ? invoice.itens.map((_, i) => i) : [0]),
  );
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const modal = useRef<HTMLDialogElement>(null),
    attempt = useRef({ content: '', key: '' });
  useEffect(() => {
    const d = modal.current!;
    d.showModal();
    return () => d.close();
  }, []);
  function text(label: string, name: string, value?: string | number, required = true, hint?: string) {
    return (
      <label>
        {label}
        <input name={name} required={required} maxLength={120} defaultValue={value} placeholder={hint} />
      </label>
    );
  }
  function number(
    label: string,
    name: string,
    value?: number,
    min = 1,
    step = 1,
    required = true,
    max?: number,
  ) {
    return (
      <label>
        {label}
        <input
          name={name}
          type="number"
          required={required}
          min={min}
          max={max}
          step={step}
          defaultValue={value}
        />
      </label>
    );
  }
  function select(label: string, name: string, opts: (string | string[])[], value?: string) {
    return (
      <label>
        {label}
        <select name={name} defaultValue={value} required>
          {opts.length ? (
            opts.map((row) => {
              const [k, t] = typeof row === 'string' ? [row, row] : row;
              return (
                <option key={k} value={k}>
                  {t}
                </option>
              );
            })
          ) : (
            <option value="">Sem opções disponíveis</option>
          )}
        </select>
      </label>
    );
  }
  const packOptions: Options = data.embalagens.map((p) => [
    p.ean,
    data.produtos.find((x) => x.id === p.produto_id)?.descricao +
      ' · ' +
      p.embalagem +
      ' × ' +
      p.fator +
      ' · ' +
      p.ean,
  ]);
  const active = view.depots.filter((d) => d.ativo);
  const [target, setTarget] = useState<InvoiceTarget>();
  const revision = useRef(0);
  async function identify(file?: File) {
    const version = ++revision.current;
    setTarget(undefined);
    setError('');
    if (!file) return;
    try {
      if (file.size > 1048576) throw Error('Selecione um XML de até 1 MB.');
      const result = await api<InvoiceTarget>(invoiceTargetPath, { xml: await file.text() });
      if (version === revision.current) setTarget(result);
    } catch (err) {
      if (version === revision.current) setError((err as Error).message);
    }
  }
  const reason = (
    <label>
      Justificativa
      <textarea name="motivo" required minLength={3} maxLength={400} />
    </label>
  );
  const range = (required = true) => (
    <div className="pair">
      {number('Mínima (°C)', 'minimo', ficha?.minimo, -150, 0.01, required, 200)}
      {number('Máxima (°C)', 'maximo', ficha?.maximo, -150, 0.01, required, 200)}
    </div>
  );
  const gtin = text('GTIN / EAN', 'ean', undefined, true, 'Conserve os zeros iniciais');
  const pack = (
    <>
      {gtin}
      <div className="pair">
        {text('Embalagem', 'embalagem', 'UN')}
        {number('Fator de conversão', 'fator', 1)}
      </div>
    </>
  );
  function rows() {
    const buying = action === 'compra';
    return (
      <>
        {lines.map((n, i) => {
          const item = order?.itens[n];
          const invItem = action === 'contar' ? invoice?.itens?.[n] : undefined;
          return (
            <fieldset key={n} className="stock-line">
              <div className="line-heading">
                <strong>
                  {buying ? 'Item' : 'Lote'} {i + 1}
                  {invItem?.descricao ? ` · ${invItem.descricao}` : ''}
                </strong>
                {lines.length > 1 && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Remover linha"
                    onClick={() => setLines(lines.filter((x) => x !== n))}
                  >
                    <Trash2 />
                  </button>
                )}
              </div>
              {buying
                ? select('Produto e embalagem', 'ean' + n, packOptions, item?.ean)
                : text('Leia o EAN', 'ean' + n, invItem?.ean)}
              {!buying && (
                <div className="pair">
                  {text('Lote', 'lote' + n, invItem ? `LOTE-${String(i + 1).padStart(2, '0')}` : undefined)}
                  {text('Validade', 'validade' + n, invItem ? '2028-12-31' : undefined, false, 'AAAA-MM-DD')}
                </div>
              )}
              <div className="pair">
                {number('Quantidade de embalagens', 'qtd' + n, item?.quantidade ?? invItem?.quantidade)}
                {buying &&
                  number(
                    'Preço / embalagem (R$)',
                    'preco' + n,
                    item ? Number(item.preco) : undefined,
                    0.01,
                    0.01,
                  )}
              </div>
            </fieldset>
          );
        })}
        <button type="button" className="link" onClick={() => setLines([...lines, Math.max(...lines) + 1])}>
          <Plus />
          {buying ? 'Adicionar item' : 'Adicionar lote'}
        </button>
      </>
    );
  }
  function fields() {
    switch (action) {
      case 'produto':
        return (
          <>
            {text('Descrição', 'descricao')}
            <div className="pair">
              {text('SKU', 'sku')}
              {text('Unidade de estoque', 'unidade', 'UN')}
            </div>
            {text('Fabricante', 'fabricante')}
            {select('Categoria', 'categoria', ['Higiene', 'Perfumaria', 'Medicamento', 'Outros'])}
            {pack}
            <label className="check">
              <input type="checkbox" name="exigeLote" defaultChecked /> Exigir validade do lote
            </label>
            <small>
              Medicamentos exigem validade e revisão farmacêutica. O fator define quantas unidades entram por
              embalagem.
            </small>
          </>
        );
      case 'embalagem':
        return (
          <>
            <strong>{product?.descricao}</strong>
            {pack}
            <small>
              Repetir o GTIN e a embalagem atualiza o fator. Pedidos existentes preservam a conversão
              original.
            </small>
          </>
        );
      case 'parceiro':
        return (
          <>
            <div className="pair">
              {select('Tipo', 'tipo', ['Fornecedor', 'Cliente'])}
              {text('Código', 'codigo')}
            </div>
            {text('Nome / razão social', 'nome')}
            {text('CPF ou CNPJ (só números)', 'documento')}
            {text('Cidade', 'cidade')}
            {text('Endereço de entrega', 'endereco')}
            {number('Prazo mínimo em dias', 'prazo', 0, 0)}
          </>
        );
      case 'situacaoParceiro':
        return (
          <>
            <strong>{partner?.nome}</strong>
            {reason}
          </>
        );
      case 'destinatario':
        return (
          <>
            {text('CNPJ da filial (14 dígitos)', 'cnpj')}
            <small>
              Confira antes de confirmar. Este número identifica o destinatário das notas da filial e só pode
              ser configurado uma vez pela tela.
            </small>
          </>
        );
      case 'endereco':
        return (
          <>
            {select(
              'Depósito',
              'deposito',
              active.map((d) => [d.id, d.nome + ' · ' + d.tipo]),
            )}
            {text('Zona', 'zona')}
            <div className="pair">
              {text('Rua', 'rua')}
              {text('Prédio', 'predio')}
              {text('Nível', 'nivel')}
              {text('Posição', 'posicao')}
            </div>
            {number('Capacidade em unidades', 'capacidade')}
            <small>Faixa de conservação aprovada para o local, se aplicável.</small>
            {range(false)}
          </>
        );
      case 'compra':
        return (
          <>
            {select(
              'Fornecedor',
              'fornecedor',
              data.parceiros
                .filter((p) => !p.bloqueado && p.tipo === 'Fornecedor')
                .map((p) => [p.id, p.codigo + ' · ' + p.nome]),
              order?.fornecedor_id,
            )}
            <div className="pair">
              {number('Prazo em dias', 'prazo', order?.prazo ?? 0, 0)}
              <label>
                Entrega prevista
                <input type="date" name="prevista" required defaultValue={order?.prevista} />
              </label>
            </div>
            {rows()}
            {order && <small>Alterações devolvem o pedido para aprovação.</small>}
          </>
        );
      case 'pedido':
        return (
          <>
            <strong>
              Pedido #{order?.numero} · {order?.fornecedor}
            </strong>
            {order?.itens.map((i) => (
              <div key={i.ean}>
                {i.descricao} · {i.quantidade} {i.embalagem} × R$ {i.preco.replace('.', ',')}
              </div>
            ))}
            <small>
              {task.step === 'Enviar'
                ? 'O envio é registrado somente no ambiente local. Nenhum fornecedor será contatado.'
                : 'A aprovação congela os preços deste pedido.'}
            </small>
          </>
        );
      case 'xml':
        return (
          <>
            <label>
              XML da NF-e (até 1 MB)
              <input type="file" name="arquivo" accept=".xml,application/xml,text/xml" required
                disabled={busy} onChange={(e) => void identify(e.target.files?.[0])} />
            </label>
            {target && <>
              <p><strong>{target.razao || target.unidade}</strong> · CNPJ {target.cnpj}<br />
                Unidade de entrada · {target.unidade}</p>
              {select('Pedido enviado', 'compra', target.pedidos.map((o) => [o.id, '#' + o.numero]), id)}
              {!target.pedidos.length && <p>Verifique o pedido enviado ao fornecedor nesta unidade.</p>}
              {!target.depositos.length && <p>Cadastre um endereço de recebimento na unidade destinatária.</p>}
            </>}
            <small>
              A importação compara os itens com o pedido. O estoque só muda após conferência e aceite.
            </small>
          </>
        );
      case 'contar': {
        const defaultAddr = data.enderecos.find((e) => e.deposito_id === invoice?.deposito_id && e.etiqueta)?.etiqueta;
        return (
          <>
            <div className="summary">
              Nota …{invoice?.chave.slice(-10)} · {active.find((d) => d.id === invoice?.deposito_id)?.nome}
            </div>
            {text('Leia a etiqueta do endereço', 'endereco', invoice?.itens ? defaultAddr : undefined)}
            {rows()}
            <small>
              Inclua todos os lotes. Use AAAA-MM-DD ou AAAA-MM para validade parcial. A data incompleta mantém
              o lote indisponível.
            </small>
          </>
        );
      }
      case 'aceitar':
        return (
          <>
            <div className="summary">
              Rodada de {round?.nome} · {round?.etiqueta}
            </div>
            {round?.itens.map((r, i) => {
              const p = invoice?.itens?.find((p) => p.ean === r.ean);
              const expected = data.compras
                .find((o) => o.id === invoice?.compra_id)
                ?.itens.find((o) => o.ean === r.ean);
              return (
                <fieldset key={i} className="stock-line">
                  <strong>
                    {p?.descricao} · {r.lote}
                  </strong>
                  <small>
                    Pedido pendente {expected ? expected.quantidade - expected.recebido : '—'} · Nota{' '}
                    {p?.quantidade} · Lote contado {r.quantidade}
                  </small>
                  {number('Embalagens aceitas', 'aceita' + i, r.quantidade, 0, 1, true, r.quantidade)}
                </fieldset>
              );
            })}
            {reason}
          </>
        );
      case 'guardar':
        return (
          <>
            <div className="summary">
              <strong>
                {storage?.descricao} · {storage?.pendente} un.
              </strong>
              <small>Origem · {storage?.origem}</small>
              <small>Sugestão · {storage?.sugestao || 'Cadastre uma posição compatível'}</small>
            </div>
            {text('Origem', 'origem', storage?.origem)}
            {text('EAN do produto', 'ean', storage?.ean)}
            {text('Lote', 'lote', storage?.numero)}
            {number('Quantidade em unidades', 'quantidade', storage?.pendente, 1, 1, true, storage?.pendente)}
            {text('Destino', 'destino', storage?.sugestao)}
          </>
        );
      case 'bloquear':
        return (
          <>
            <div className="summary">O lote será suspenso em todos os endereços desta filial.</div>
            {select(
              'Produto e lote',
              'lote',
              data.lotes.map((l) => [l.id, l.descricao + ' · ' + l.numero]),
              id,
            )}
            {reason}
            {text('Evidência / referência', 'evidencia')}
          </>
        );
      case 'liberar':
        return (
          <>
            <p>
              Registre a decisão profissional para encerrar este bloqueio. Outras restrições continuam em
              vigor.
            </p>
            {reason}
          </>
        );
      case 'ficha': {
        const med = product?.categoria === 'Medicamento';
        return (
          <>
            <strong>{product?.descricao}</strong>
            {text('Apresentação', 'apresentacao', ficha?.apresentacao)}
            {text('Princípio ativo', 'principio', ficha?.principio, med)}
            <div className="pair">
              {text('Concentração', 'concentracao', ficha?.concentracao, med)}
              {text('Forma', 'forma', ficha?.forma, med)}
            </div>
            {text('Via', 'via', ficha?.via, med)}
            {text('Política de receita', 'receita', ficha?.receita)}
            {text('Conservação', 'conservacao', ficha?.conservacao)}
            {range()}
            <label className="check">
              <input type="checkbox" name="liberado" defaultChecked={ficha?.liberado} /> Classificação
              revisada e venda liberada
            </label>
          </>
        );
      }
      case 'medir':
        return (
          <>
            {select(
              'Endereço',
              'endereco',
              data.enderecos
                .filter((l) => l.minimo !== null)
                .map((l) => [l.id, l.etiqueta + ' · ' + l.minimo + ' a ' + l.maximo + ' °C']),
            )}
            <label>
              Momento da leitura (horário do dispositivo)
              <input type="datetime-local" name="data" required step="1" defaultValue={today()} />
            </label>
            {number('Temperatura (°C)', 'leitura', undefined, -150, 0.01, true, 200)}
            {text('Equipamento', 'equipamento')}
            {text('Evidência', 'evidencia')}
          </>
        );
    }
  }
  async function serialize(el: HTMLFormElement) {
    const f = new FormData(el);
    const v = (n: string) => String(f.get(n) ?? '').trim();
    const base: Record<string, unknown> = { acao: action, ...Object.fromEntries(f) };
    for (const k of ['fator', 'prazo', 'capacidade', 'quantidade', 'minimo', 'maximo', 'leitura'])
      if (f.has(k)) base[k] = v(k) === '' ? null : Number(v(k));
    switch (action) {
      case 'produto':
        return { ...base, exigeLote: f.has('exigeLote') };
      case 'embalagem':
        return { ...base, produto: id };
      case 'situacaoParceiro':
        return { ...base, id, bloqueado: !partner?.bloqueado };
      case 'compra':
        return {
          acao: action,
          id,
          versao: order?.versao,
          fornecedor: v('fornecedor'),
          prevista: v('prevista'),
          prazo: Number(v('prazo')),
          itens: lines.map((n) => ({
            ean: v('ean' + n),
            quantidade: Number(v('qtd' + n)),
            preco: Number(v('preco' + n)).toFixed(2),
          })),
        };
      case 'pedido':
        return { ...base, id, versao: order?.versao, etapa: task.step };
      case 'xml': {
        const file = f.get('arquivo') as File;
        if (file.size > 1048576 || !file.name.toLowerCase().endsWith('.xml'))
          throw Error('Escolha um arquivo XML de até 1 MB.');
        return { acao: action, compra: v('compra'), deposito: target!.depositos[0].id, xml: await file.text() };
      }
      case 'contar':
        return {
          acao: action,
          entrada: id,
          endereco: v('endereco'),
          itens: lines.map((n) => ({
            ean: v('ean' + n),
            quantidade: Number(v('qtd' + n)),
            lote: v('lote' + n),
            validade: v('validade' + n),
          })),
          ...(invoice?.itens ? { forcar: true } : {}),
        };
      case 'aceitar':
        return {
          acao: action,
          entrada: id,
          rodada: round?.id,
          quantidades: round?.itens.map((_, i) => Number(v('aceita' + i))),
          motivo: v('motivo'),
        };
      case 'guardar':
        return { ...base, tarefa: id };
      case 'liberar':
        return { ...base, bloqueio: id };
      case 'ficha':
        return { ...base, produto: id, liberado: f.has('liberado') };
      case 'medir':
        return { ...base, data: new Date(v('data')).toISOString() };
      default:
        return base;
    }
  }
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = await serialize(e.currentTarget),
        content = JSON.stringify(body);
      if (content !== attempt.current.content) attempt.current = { content, key: crypto.randomUUID() };
      const response = await api<{ resumo: string }>(
        paths[action] + '?lojaId=' + (action === 'xml' ? target!.loja : view.current.id),
        body,
        attempt.current.key,
      );
      done(action === 'xml' ? response.resumo + ' · ' + target!.unidade : response.resumo);
    } catch (err) {
      if (err instanceof RequestError && err.status === 401) expire(err.message);
      else {
        setError((err as Error).message);
        requestAnimationFrame(() =>
          modal.current?.querySelector('.warning')?.scrollIntoView({ block: 'nearest' }),
        );
      }
    } finally {
      setBusy(false);
    }
  }
  function nextField(e: KeyboardEvent<HTMLFormElement>) {
    if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    const fields = [...e.currentTarget.querySelectorAll<HTMLElement>('input,select,textarea')];
    fields[fields.indexOf(e.target) + 1]?.focus();
  }
  return (
    <dialog
      ref={modal}
      className="editor stock-editor"
      aria-labelledby="stock-form-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form onSubmit={send} onKeyDown={nextField}>
        <div className="dialog-heading">
          <div>
            <small>
              {view.current.empresa} · {view.current.nome}
            </small>
            <h2 id="stock-form-title">{title}</h2>
          </div>
          <button type="button" disabled={busy} className="icon-btn" aria-label="Fechar" onClick={close}>
            <X />
          </button>
        </div>
        <div className="fields">
          {fields()}
          {error && (
            <p role="alert" className="warning">
              <CircleAlert />
              {error}
            </p>
          )}
        </div>
        <div className="actions">
          <button type="button" className="btn secondary" disabled={busy} onClick={close}>
            Cancelar
          </button>
          <button className="btn primary" disabled={busy || (action === 'xml' && (!target?.pedidos.length || !target.depositos.length))}>
            {busy ? (
              <LoaderCircle className="spin" />
            ) : action === 'contar' ? (
              'Finalizar rodada'
            ) : action === 'xml' ? (
              'Importar XML'
            ) : action === 'aceitar' ? (
              'Confirmar aceite'
            ) : (
              task.step || 'Salvar'
            )}
          </button>
        </div>
      </form>
    </dialog>
  );
}
