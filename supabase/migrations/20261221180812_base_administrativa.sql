-- Esquema privado. Só o servidor estabelece conexões SQL. Nenhuma tabela é exposta via PostgREST.
create schema farmacia;
revoke all on schema farmacia from public, anon, authenticated;
create table farmacia.organizacoes (
  id uuid primary key default gen_random_uuid(),
  nome text not null
);
create table farmacia.usuarios (
  id uuid primary key references auth.users(id),
  org_id uuid not null references farmacia.organizacoes,
  nome text not null,
  email text unique not null,
  rede boolean not null default false,
  criado_em timestamptz not null default now(),
  criado_por uuid not null references auth.users,
  unique (org_id,id)
);
create table farmacia.empresas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references farmacia.organizacoes,
  codigo text not null,
  nome text not null,
  ativo boolean not null default true,
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  criado_por uuid not null,
  foreign key (org_id,criado_por) references farmacia.usuarios(org_id,id),
  unique (org_id,id), unique(org_id,codigo)
);
create table farmacia.lojas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  empresa_id uuid not null,
  codigo text not null,
  nome text not null,
  cidade text not null,
  fuso text not null,
  ativo boolean not null default true,
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  criado_por uuid not null,
  foreign key (org_id,criado_por) references farmacia.usuarios(org_id,id),
  foreign key (org_id,empresa_id) references farmacia.empresas(org_id,id),
  unique(org_id,id), unique(empresa_id,codigo)
);
create table farmacia.acessos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  usuario_id uuid not null,
  perfil text not null check (perfil in ('Administrador','Gestor','Operador','Consulta')),
  ativo boolean not null default true,
  fim date,
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  criado_por uuid not null,
  foreign key (org_id,loja_id) references farmacia.lojas(org_id,id),
  foreign key (org_id,usuario_id) references farmacia.usuarios(org_id,id),
  foreign key (org_id,criado_por) references farmacia.usuarios(org_id,id),
  unique(loja_id,usuario_id)
);
create index acessos_usuario on farmacia.acessos(usuario_id,loja_id);
create table farmacia.depositos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  codigo text not null,
  nome text not null,
  tipo text not null,
  ativo boolean not null default true,
  versao int not null default 1,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  criado_por uuid not null,
  foreign key (org_id,loja_id) references farmacia.lojas(org_id,id),
  foreign key (org_id,criado_por) references farmacia.usuarios(org_id,id),
  unique(org_id,id), unique(loja_id,codigo)
);

-- F02. Estrutura mínima para demonstrar a inativação antes do catálogo e dos lotes de E1.
create table farmacia.enderecos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  deposito_id uuid not null,
  codigo text not null,
  foreign key (org_id,deposito_id) references farmacia.depositos(org_id,id),
  unique(org_id,id), unique(deposito_id,codigo)
);
create table farmacia.posicoes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  endereco_id uuid not null,
  lote_id uuid not null,
  fisico integer not null check (fisico>=0),
  reservado integer not null default 0 check (reservado between 0 and fisico),
  foreign key (org_id,endereco_id) references farmacia.enderecos(org_id,id),
  unique(endereco_id,lote_id)
);
create table farmacia.tarefas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  deposito_id uuid not null,
  aberta boolean not null default true,
  foreign key (org_id,deposito_id) references farmacia.depositos(org_id,id)
);
create index tarefas_pendentes on farmacia.tarefas(deposito_id) where aberta;
create view farmacia.situacao_deposito with (security_invoker=true) as
 select d.*,
 (select coalesce(sum(p.fisico),0)::int from farmacia.enderecos e join farmacia.posicoes p on p.endereco_id=e.id where e.deposito_id=d.id) as saldo,
 (select count(*)::int from farmacia.tarefas t where t.deposito_id=d.id and t.aberta) as tarefas
 from farmacia.depositos d;

create table farmacia.auditoria (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  grupo text not null,
  resumo text not null,
  motivo text,
  alvo uuid not null,
  request_id uuid unique not null,
  foreign key (org_id,loja_id) references farmacia.lojas(org_id,id),
  foreign key (org_id,criado_por) references farmacia.usuarios(org_id,id)
);
create index auditoria_loja on farmacia.auditoria(loja_id,criado_em desc);
create table farmacia.idempotencia (
  org_id uuid not null,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  operacao text not null,
  chave uuid not null,
  hash_payload text not null,
  resultado jsonb not null,
  foreign key (org_id,criado_por) references farmacia.usuarios(org_id,id),
  primary key (org_id,criado_por,operacao,chave)
);

-- Sem políticas permissivas. O acesso é exclusivamente pelas rotas autenticadas do servidor.
alter table farmacia.organizacoes enable row level security;
alter table farmacia.usuarios enable row level security;
alter table farmacia.empresas enable row level security;
alter table farmacia.lojas enable row level security;
alter table farmacia.acessos enable row level security;
alter table farmacia.depositos enable row level security;
alter table farmacia.enderecos enable row level security;
alter table farmacia.posicoes enable row level security;
alter table farmacia.tarefas enable row level security;
alter table farmacia.auditoria enable row level security;
alter table farmacia.idempotencia enable row level security;
