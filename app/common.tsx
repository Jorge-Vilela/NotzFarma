import { BRAND } from '@/lib/model';
export function Logo() {
  return (
    <div className="logo">
      <svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true">
        <path fill="#16bd97" d="M14 1h9a4 4 0 0 1 4 4v9L14 27H5a4 4 0 0 1-4-4v-9h13z" />
        <path fill="currentColor" d="M26 39h-9a4 4 0 0 1-4-4v-6L29 13h6a4 4 0 0 1 4 4v9H26z" />
      </svg>
      {BRAND}
    </div>
  );
}
export function Environment() {
  return (
    <span className="env">
      <i />
      Ambiente local
    </span>
  );
}
export class RequestError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(url: string, body?: object, key?: string): Promise<T> {
  const response = await fetch(
    '/api/v1/' + url,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) },
          body: JSON.stringify(body),
        }
      : { cache: 'no-store' },
  ).catch(() => null);
  if (!response) throw new RequestError(0, 'Sem conexão com o servidor. Verifique a rede e tente novamente.');
  const data = await response.json().catch(() => null);
  if (response.ok && data === null && url.startsWith('sessao')) return data as T;
  if (!response.ok || !data)
    throw new RequestError(
      response.status,
      data?.mensagem || 'Não foi possível carregar os dados. Tente novamente.',
    );
  return data;
}
