import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CircleAlert, LoaderCircle, X } from 'lucide-react';
import {
  commandSchema,
  category,
  kinds,
  roles,
  zones,
  structurePath,
  usersPath,
  type Branch,
  type Company,
  type Depot,
  type View,
  type Member,
} from '@/lib/model';
import { api, RequestError } from './common';

export type Edit =
  | { group: 'empresa'; row?: Company; toggle?: boolean }
  | { group: 'filial'; row?: Branch; toggle?: boolean }
  | { group: 'deposito'; row?: Depot; toggle?: boolean }
  | { group: 'acesso'; row?: Member; toggle?: boolean };

const names = { empresa: 'empresa', filial: 'filial', deposito: 'depósito', acesso: 'usuário' };
const plural = { empresa: 'Empresa', filial: 'Filial', deposito: 'Depósito', acesso: 'Usuário' };
export function Editor({
  edit,
  view,
  close,
  done,
  expire,
}: {
  edit: Edit;
  view: View;
  close: () => void;
  done: (text: string) => void;
  expire: (text: string) => void;
}) {
  const { row, group, toggle } = edit;
  const member = edit.group === 'acesso' ? edit.row : undefined;
  const depot = edit.group === 'deposito' ? edit.row : undefined;
  const branch = edit.group === 'filial' ? edit.row : undefined;
  const [link, setLink] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const attempt = useRef({ content: '', key: '' });
  const switching = member
    ? member.ativo
      ? 'Revogar acesso'
      : 'Reativar acesso'
    : (row?.ativo ? 'Inativar ' : 'Reativar ') + names[group];
  const title = toggle
    ? switching
    : row
      ? member
        ? 'Editar acesso'
        : 'Editar ' + names[group]
      : link
        ? 'Vincular usuário'
        : (group === 'empresa' || group === 'filial' ? 'Nova ' : 'Novo ') + names[group];
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const target = row ? { id: row.id, versao: row.versao } : {};
    const body =
      group === 'acesso'
        ? {
            acao: member ? 'acesso' : link ? 'vincular' : 'usuario',
            ...target,
            ...data,
            fim: data.fim || null,
            ...(member ? { ativo: toggle ? !member.ativo : member.ativo } : {}),
            ...(member?.ativo && toggle ? { perfil: member.perfil, fim: member.fim } : {}),
          }
        : toggle && row
          ? { acao: 'situacao', entidade: group, ...target, ativo: !row.ativo, ...data }
          : { acao: row ? 'editar' + group[0].toUpperCase() + group.slice(1) : group, ...target, ...data };
    const cmd = commandSchema.safeParse(body);
    if (!cmd.success) {
      setError('Confira os dados informados. O código deve ter até 15 caracteres, sem espaços.');
      return;
    }
    const content = JSON.stringify(body);
    if (attempt.current.content !== content) attempt.current = { content, key: crypto.randomUUID() };
    setSending(true);
    setError('');
    try {
      const path = category(cmd.data) === 'acesso' ? usersPath : structurePath;
      const result = await api<{ resumo: string }>(
        path.slice('/api/v1/'.length) + '?lojaId=' + view.current.id,
        cmd.data,
        attempt.current.key,
      );
      done(result.resumo);
    } catch (e) {
      const err = e as RequestError;
      if (err.status === 401 || err.status === 403) expire(err.message);
      else setError(err.message);
    } finally {
      setSending(false);
    }
  }
  return (
    <dialog
      className="editor"
      ref={dialog}
      aria-labelledby="edit-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!sending) close();
      }}
    >
      <form onSubmit={send}>
        <div className="dialog-heading">
          <div>
            <small>
              {group === 'empresa' ? 'Organização' : view.current.empresa + ' · ' + view.current.nome}
            </small>
            <h2 id="edit-title">{title}</h2>
          </div>
          <button type="button" className="icon-btn" aria-label="Fechar" disabled={sending} onClick={close}>
            <X />
          </button>
        </div>
        <div className="fields">
          {row && (toggle || member) && (
            <div className="summary">
              <strong>{row.nome}</strong>
              {member && <small>{member.email}</small>}
            </div>
          )}
          {group === 'acesso' ? (
            <>
              {!member && (
                <>
                  <div className="segmented">
                    {['Novo usuário', 'Vincular usuário'].map((s, i) => (
                      <button
                        key={s}
                        className={i === Number(link) ? 'chosen' : ''}
                        type="button"
                        onClick={() => {
                          setLink(!!i);
                          setError('');
                        }}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                  {!link && (
                    <label>
                      Nome completo
                      <input
                        required
                        minLength={2}
                        maxLength={80}
                        name="nome"
                        placeholder="Nome e sobrenome"
                      />
                    </label>
                  )}
                  <label>
                    E-mail
                    <input
                      type="email"
                      name="email"
                      maxLength={150}
                      autoComplete="off"
                      required
                      placeholder="nome@exemplo.com"
                    />
                  </label>
                  {!link ? (
                    <label>
                      Senha
                      <input
                        type="password"
                        autoComplete="new-password"
                        minLength={10}
                        maxLength={72}
                        required
                        name="senha"
                        placeholder="No mínimo 10 caracteres"
                      />
                    </label>
                  ) : (
                    <small>Informe o e-mail de uma conta que já pertence à organização.</small>
                  )}
                </>
              )}
              {!(toggle && member?.ativo) && (
                <>
                  <label>
                    Perfil de acesso
                    <select name="perfil" defaultValue={member?.perfil || 'Consulta'}>
                      {roles.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Válido até (opcional)
                    <input type="date" name="fim" defaultValue={member?.fim || ''} />
                  </label>
                </>
              )}
            </>
          ) : (
            !toggle && (
              <>
                {group === 'filial' && !row && (
                  <label>
                    Empresa
                    <select name="empresaId" defaultValue={view.current.empresaId}>
                      {view.companies
                        .filter((c) => c.ativo)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nome}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                <label>
                  Código
                  <input
                    name="codigo"
                    required
                    defaultValue={row && 'codigo' in row ? row.codigo : ''}
                    maxLength={15}
                    placeholder="Ex. 001"
                    pattern="[a-zA-Z0-9_\-]+"
                  />
                </label>
                <label>
                  Nome
                  <input
                    name="nome"
                    required
                    minLength={2}
                    maxLength={80}
                    defaultValue={row?.nome}
                    placeholder={plural[group]}
                  />
                </label>
                {group === 'filial' && (
                  <>
                    <label>
                      Cidade e UF
                      <input
                        name="cidade"
                        defaultValue={branch?.cidade}
                        required
                        minLength={2}
                        maxLength={70}
                        placeholder="Fortaleza, CE"
                      />
                    </label>
                    <label>
                      Fuso horário
                      <select name="fuso" defaultValue={branch?.fuso || view.current.fuso}>
                        {zones.map((z) => (
                          <option key={z}>{z}</option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                {group === 'deposito' && (
                  <label>
                    Tipo de depósito
                    <select name="tipo" defaultValue={depot?.tipo || 'Retaguarda'}>
                      {kinds.map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )
          )}
          {(toggle || member) && (
            <label>
              Justificativa
              <textarea
                name="motivo"
                minLength={3}
                required
                maxLength={200}
                placeholder="Informe o motivo da alteração"
              />
            </label>
          )}
          {error && (
            <p className="warning" role="alert">
              <CircleAlert />
              {error}
            </p>
          )}
        </div>
        <div className="actions">
          <button type="button" disabled={sending} className="btn secondary" onClick={close}>
            Cancelar
          </button>
          <button disabled={sending} className={'btn ' + (toggle && row?.ativo ? 'danger' : 'primary')}>
            {sending ? <LoaderCircle className="spin" /> : toggle ? switching : link ? 'Vincular' : 'Salvar'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
