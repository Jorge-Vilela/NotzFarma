import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { category, commandSchema, structurePath, usersPath } from '@/lib/model';
import { dashboard, ensure, identity, Problem, supa } from '@/lib/server';
import { run } from '@/lib/commands';
import { stockPath, ledgerPath, paths, invoiceTargetPath } from '@/lib/stock-model';
import { invoiceTarget } from '@/lib/receiving';
import { stockRun } from '@/lib/stock-actions';
import { ledger, viewStock } from '@/lib/stock-query';
import { posPaths, posViewPath } from '@/lib/pos-model';
import { posRun } from '@/lib/pos-actions';
import { viewPos } from '@/lib/pos-query';
import { gestaoPaths, reportsPath } from '@/lib/gestao-model';
import { gestaoRun } from '@/lib/gestao-actions';
import { viewReports } from '@/lib/gestao-query';
import { gestaoProPaths, gestaoProViewPath } from '@/lib/gestao-pro-model';
import { gestaoProRun } from '@/lib/gestao-pro-actions';
import { viewGestaoPro } from '@/lib/gestao-pro-query';
import { adminDonoPaths, adminDonoViewPath } from '@/lib/admin-dono-model';
import { adminDonoRun } from '@/lib/admin-dono-actions';
import { adminDonoView } from '@/lib/admin-dono-query';

const session = 'nf_session';
const refreshCookie = 'nf_refresh';
const cookie = {
  httpOnly: true,
  sameSite: 'strict' as const,
  path: '/',
  secure: process.env.NOTZ_HTTPS === 'true',
};
function secondsUntilEndOfDay() {
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
  return Math.max(3600, Math.floor((end.getTime() - now.getTime()) / 1000));
}
async function route(req: NextRequest) {
  const requestId = crypto.randomUUID();
  let refreshedSession: { access_token: string; refresh_token: string; expires_in: number } | null = null;
  const json = (data: unknown, status = 200) => {
    const out = NextResponse.json(data, {
      status,
      headers: { 'Cache-Control': 'private, no-store', 'X-Request-ID': requestId },
    });
    if (refreshedSession) {
      const ttl = secondsUntilEndOfDay();
      out.cookies.set(session, refreshedSession.access_token, {
        ...cookie,
        maxAge: refreshedSession.expires_in,
      });
      out.cookies.set(refreshCookie, refreshedSession.refresh_token, {
        ...cookie,
        maxAge: ttl,
      });
    }
    return out;
  };
  const url = req.nextUrl.pathname;
  const path = url.slice('/api/v1/'.length);
  const token = req.cookies.get(session)?.value;
  const refresh = req.cookies.get(refreshCookie)?.value;
  const resolveActor = async () => {
    if (token) {
      try {
        return await identity(token);
      } catch (err) {
        if (!refresh) throw err;
      }
    }
    if (refresh) {
      const { data, error } = await supa().auth.refreshSession({ refresh_token: refresh });
      if (!error && data.session) {
        refreshedSession = data.session;
        return identity(data.session.access_token);
      }
    }
    return identity(undefined);
  };
  const loja = req.nextUrl.searchParams.get('lojaId');
  try {
    if (req.method === 'POST') {
      const origin = req.headers.get('origin');
      ensure(!origin || new URL(origin).host === req.headers.get('host'));
      ensure(
        req.headers.get('content-type')?.startsWith('application/json'),
        400,
        'Envie o conteúdo em JSON.',
      );
      const max = path === paths.xml || path === invoiceTargetPath ? 1500000 : 65536;
      ensure(Number(req.headers.get('content-length') || 0) <= max, 400, 'Requisição grande demais.');
      if (url === '/api/v1/sair') {
        if (token) await supa(true).auth.admin.signOut(token, 'local');
        const out = json({ ok: true });
        out.cookies.set(session, '', { ...cookie, maxAge: 0 });
        out.cookies.set(refreshCookie, '', { ...cookie, maxAge: 0 });
        return out;
      }
      const raw = await req.text();
      ensure(Buffer.byteLength(raw) <= max, 400, 'Requisição grande demais.');
      let body: unknown;
      try {
        body = JSON.parse(raw);
      } catch {
        throw new Problem(400, 'JSON inválido.');
      }
      if (url === '/api/v1/entrar') {
        const input = z
          .object({
            email: z.email().max(150),
            senha: z.string().min(1).max(128),
            manterDia: z.boolean().optional(),
          })
          .safeParse(body);
        ensure(input.success, 400, 'Confira o e-mail e a senha.');
        const { data, error } = await supa().auth.signInWithPassword({
          email: input.data.email,
          password: input.data.senha,
        });
        if (error?.status === 429)
          throw new Problem(429, 'Muitas tentativas. Aguarde um pouco e tente novamente.');
        if (error && (!error.status || error.status >= 500))
          throw new Problem(503, 'Serviço de login indisponível.');
        ensure(data.session, 401, 'E-mail ou senha incorretos.');
        const view = await dashboard(await identity(data.session.access_token));
        const out = json(view);
        const keepDay = input.data.manterDia !== false;
        out.cookies.set(session, data.session.access_token, { ...cookie, maxAge: data.session.expires_in });
        if (keepDay && data.session.refresh_token) {
          out.cookies.set(refreshCookie, data.session.refresh_token, {
            ...cookie,
            maxAge: secondsUntilEndOfDay(),
          });
        }
        return out;
      }
      const actor = await resolveActor();
      if (path === invoiceTargetPath) {
        const input = z.object({ xml: z.string() }).safeParse(body);
        ensure(input.success, 400, 'Selecione o XML da NF-e.');
        return json(await invoiceTarget(actor, input.data.xml));
      }
      const key = req.headers.get('Idempotency-Key');
      ensure(
        key && z.uuid().safeParse(key).success && loja && z.uuid().safeParse(loja).success,
        400,
        'Informe a filial e a chave de repetição.',
      );
      if (Object.values(paths).includes(path))
        return json(await stockRun(actor, loja, key, path, body, requestId));
      if ((Object.values(posPaths) as string[]).includes(path))
        return json(await posRun(actor, loja, key, path, body, requestId));
      if ((Object.values(gestaoPaths) as string[]).includes(path))
        return json(await gestaoRun(actor, loja, key, path, body, requestId));
      if ((Object.values(gestaoProPaths) as string[]).includes(path))
        return json(await gestaoProRun(actor, loja, key, path, body, requestId));
      if ((Object.values(adminDonoPaths) as string[]).includes(path))
        return json(await adminDonoRun(actor, loja, key, path, body, requestId));
      const cmd = commandSchema.safeParse(body);
      ensure(cmd.success, 400, 'Confira os campos, o código e o formato dos dados.');
      ensure(
        url === (category(cmd.data) === 'acesso' ? usersPath : structurePath),
        404,
        'Operação não encontrada.',
      );
      return json(await run(actor, loja, key, cmd.data, requestId));
    }
    if (
      path === stockPath ||
      path === ledgerPath ||
      path === posViewPath ||
      path === reportsPath ||
      path === gestaoProViewPath ||
      path === adminDonoViewPath
    ) {
      const actor = await resolveActor();
      ensure(loja && z.uuid().safeParse(loja).success, 400, 'Informe a filial.');
      return json(
        path === stockPath
          ? await viewStock(actor, loja)
          : path === posViewPath
            ? await viewPos(actor, loja)
            : path === reportsPath
              ? await viewReports(actor, loja, req.nextUrl.searchParams)
              : path === gestaoProViewPath
                ? await viewGestaoPro(actor, loja)
                : path === adminDonoViewPath
                  ? await adminDonoView(actor, loja)
                  : await ledger(actor, loja, req.nextUrl.searchParams),
      );
    }
    if (url === '/api/v1/sessao' && !token && !refresh) return json(null);
    ensure(
      [usersPath, structurePath, '/api/v1/painel', '/api/v1/sessao'].includes(url),
      404,
      'Consulta não encontrada.',
    );
    const view = await dashboard(await resolveActor(), loja);
    if (url === usersPath) {
      ensure(view.current.perfil === 'Administrador');
      return json({ itens: view.members, geradoEm: new Date(), proximoCursor: null });
    }
    if (url === structurePath)
      return json({ empresas: view.companies, filiais: view.branches, depositos: view.depots });
    return json(view);
  } catch (e) {
    if (e instanceof Problem) return json({ mensagem: e.message, requestId }, e.status);
    const code = (e as { code?: string })?.code;
    if (code === '23505')
      return json({ mensagem: 'Código ou vínculo já cadastrado nesta unidade.', requestId }, 409);
    console.error('Falha no servidor', requestId, code || 'dependência');
    return json({ mensagem: 'Serviço indisponível. Tente novamente.', requestId }, 503);
  }
}
export { route as GET, route as POST };
