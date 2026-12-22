'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  ChevronRight,
  CircleAlert,
  CircleHelp,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  X,
} from 'lucide-react';
import { type View } from '@/lib/model';
import Panel from './Panel';

import { Logo, Environment, api, RequestError } from './common';

function Login({ onLogin, notice }: { onLogin: (data: View) => void; notice: string }) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(notice);
  const [keepDay, setKeepDay] = useState(true);
  const [savedEmail, setSavedEmail] = useState(() =>
    typeof window !== 'undefined' ? localStorage.getItem('nf_last_email') || '' : '',
  );
  const help = useRef<HTMLDialogElement>(null);
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get('email') || '').trim();
    const senha = String(form.get('senha') || '');
    setBusy(true);
    setError('');
    try {
      const data = await api<View>('entrar', { email, senha, manterDia: keepDay });
      if (keepDay && email) localStorage.setItem('nf_last_email', email);
      else localStorage.removeItem('nf_last_email');
      onLogin(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <section className="login-side">
        <div className="login-brand">
          <Logo />
        </div>
        <form className="login-form" onSubmit={login}>
          <h1>Boas-vindas!</h1>
          <p>Acesse sua conta para continuar.</p>
          <label htmlFor="email">E-mail</label>
          <div className="input-icon">
            <Mail />
            <input
              id="email"
              type="email"
              required
              name="email"
              value={savedEmail}
              onChange={(e) => setSavedEmail(e.target.value)}
              placeholder="seu@email.com"
              autoComplete="username"
              maxLength={150}
            />
          </div>
          <label htmlFor="senha">Senha</label>
          <div className="input-icon">
            <LockKeyhole />
            <input
              id="senha"
              name="senha"
              type={visible ? 'text' : 'password'}
              placeholder="Digite sua senha"
              required
              autoComplete="current-password"
            />
            <button
              type="button"
              className="icon-btn"
              onClick={() => setVisible(!visible)}
              aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
            >
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              margin: '4px 0 6px',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={keepDay}
              onChange={(e) => setKeepDay(e.target.checked)}
            />
            <span>Manter conectado até o fim do dia nos 4 aplicativos</span>
          </label>
          {error && (
            <p className="warning" role="alert">
              <CircleAlert />
              {error}
            </p>
          )}
          <button className="btn primary login-btn" disabled={busy}>
            {busy ? (
              <>
                <LoaderCircle className="spin" />
                Entrando…
              </>
            ) : (
              <>
                Entrar <ArrowRight />
              </>
            )}
          </button>
          <button className="help" type="button" onClick={() => help.current?.showModal()}>
            <CircleHelp />
            Preciso de ajuda para entrar
          </button>
        </form>
        <footer>
          <Environment />
          <span>Versão Desktop 1.0</span>
        </footer>
      </section>
      <dialog aria-labelledby="help-title" ref={help}>
        <div className="dialog-heading">
          <h2 id="help-title">Ajuda para entrar</h2>
          <button className="icon-btn" aria-label="Fechar" onClick={() => help.current?.close()}>
            <X />
          </button>
        </div>
        <div className="help-body">
          Use o e-mail e a senha fornecidos pelo administrador da sua filial. Se seu acesso estiver vencido ou
          revogado, peça ao administrador para revisar a vigência em <strong>Usuários e acessos</strong>.
          <p>Para a conta de demonstração local, consulte as instruções no README do projeto.</p>
          <button className="btn secondary" onClick={() => help.current?.close()}>
            Voltar ao login
            <ChevronRight />
          </button>
        </div>
      </dialog>
    </main>
  );
}

export default function Home() {
  const [view, setView] = useState<View | null>(null);
  const [notice, setNotice] = useState('');
  const [checking, setChecking] = useState(true);
  const sequence = useRef(0);
  const clear = useCallback((msg = '') => {
    ++sequence.current;
    sessionStorage.removeItem('filial');
    setView(null);
    setNotice(msg);
  }, []);
  const open = useCallback((data: View) => {
    sessionStorage.setItem('filial', data.current.id);
    setView(data);
    setNotice('');
  }, []);
  const load = useCallback(
    async (id?: string) => {
      const ticket = ++sequence.current;
      try {
        const v = await api<View>('painel' + (id ? '?lojaId=' + encodeURIComponent(id) : ''));
        if (sequence.current === ticket) open(v);
      } catch (e) {
        if (sequence.current === ticket) {
          const error = e as RequestError;
          if (error.status === 401 || error.status === 403) clear(error.status === 401 ? '' : error.message);
          else throw error;
        }
      }
    },
    [clear, open],
  );
  useEffect(() => {
    const saved = sessionStorage.getItem('filial');
    let mounted = true;
    api<View | null>('sessao' + (saved ? '?lojaId=' + encodeURIComponent(saved) : ''))
      .then((data) => {
        if (mounted && data) open(data);
      })
      .catch((e) => {
        if (mounted) clear(e.message);
      })
      .finally(() => {
        if (mounted) setChecking(false);
      });
    const refresh = () => {
      if (document.visibilityState === 'visible' && sessionStorage.getItem('filial'))
        load(sessionStorage.getItem('filial')!).catch(() => {});
    };
    document.addEventListener('visibilitychange', refresh);
    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load, open, clear]);
  if (checking)
    return (
      <div className="loading">
        <Logo />
        <LoaderCircle className="spin" />
      </div>
    );
  if (!view) return <Login onLogin={open} notice={notice} />;
  return <Panel key={view.user.id + view.current.id} view={view} refresh={load} clear={clear} />;
}
