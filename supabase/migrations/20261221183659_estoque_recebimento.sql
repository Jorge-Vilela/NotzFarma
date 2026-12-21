-- E1. Dados de catálogo pertencem à organização. Documentos e saldos pertencem à filial.
alter table farmacia.acessos drop constraint acessos_perfil_check,
 add check (perfil in ('Administrador','Gestor','Operador','Consulta','Farmacêutico'));
alter table farmacia.lojas add column cnpj text unique check(cnpj ~ '^[0-9]{14}$');
alter table farmacia.enderecos
 add column etiqueta text,
 add column zona text not null default 'Estoque',
 add column capacidade integer not null default 100000 check(capacidade>0),
 add column minimo numeric(6,2), add column maximo numeric(6,2),
 add check ((minimo is null and maximo is null) or (minimo is not null and maximo is not null and minimo<maximo)),
 add unique(org_id,etiqueta);
create table farmacia.produtos(
 id uuid primary key default gen_random_uuid(),org_id uuid not null references farmacia.organizacoes,
 sku text not null, descricao text not null, fabricante text not null, categoria text not null, unidade text not null,
 exige_lote boolean not null, ficha jsonb, criado_por uuid not null, criado_em timestamptz default now(),
 unique(org_id,sku),unique(org_id,id),foreign key(org_id,criado_por) references farmacia.usuarios(org_id,id)
);
create table farmacia.embalagens(
 id uuid primary key default gen_random_uuid(),org_id uuid not null,produto_id uuid not null,
 ean text not null, fator integer not null check(fator>0), embalagem text not null, historico jsonb not null,
 unique(org_id,ean),foreign key(org_id,produto_id) references farmacia.produtos(org_id,id)
);
create table farmacia.parceiros(
 id uuid primary key default gen_random_uuid(),org_id uuid not null references farmacia.organizacoes,
 codigo text not null,tipo text not null check(tipo in ('Cliente','Fornecedor')),documento text not null,
 nome text not null,cidade text not null,endereco text not null,prazo integer not null check(prazo>=0),
 bloqueado boolean not null default false,criado_por uuid not null,criado_em timestamptz default now(),
 unique(org_id,id),unique(org_id,tipo,codigo),unique(org_id,tipo,documento),
 foreign key(org_id,criado_por) references farmacia.usuarios(org_id,id)
);
create table farmacia.compras(
 id uuid primary key default gen_random_uuid(),org_id uuid not null,loja_id uuid not null,
 numero bigint generated always as identity,fornecedor_id uuid not null,itens jsonb not null,
 prazo int not null,prevista date not null,estado text not null default 'Rascunho',
 versao int not null default 1,criado_por uuid not null,criado_em timestamptz not null default now(),
 unique(org_id,loja_id,id),foreign key(org_id,loja_id) references farmacia.lojas(org_id,id),
 foreign key(org_id,fornecedor_id) references farmacia.parceiros(org_id,id),
 foreign key(org_id,criado_por) references farmacia.usuarios(org_id,id)
);
create table farmacia.entradas(
 id uuid primary key default gen_random_uuid(),org_id uuid not null,loja_id uuid not null,
 compra_id uuid not null, chave text not null, itens jsonb not null, observacoes text[] not null,
 deposito_id uuid not null,estado text not null default 'Conferência',aceite jsonb,
 criado_por uuid not null,criado_em timestamptz not null default now(),
 unique(org_id,chave),unique(org_id,loja_id,id),
 foreign key(org_id,loja_id,compra_id) references farmacia.compras(org_id,loja_id,id),
 foreign key(org_id,deposito_id) references farmacia.depositos(org_id,id),
 foreign key(org_id,criado_por) references farmacia.usuarios(org_id,id)
);
create table farmacia.contagens(
 id uuid primary key default gen_random_uuid(),org_id uuid not null,loja_id uuid not null,
 entrada_id uuid not null,endereco_id uuid not null,rodada integer not null,itens jsonb not null,
 criado_por uuid not null,criado_em timestamptz default now(),
 unique(entrada_id,rodada),unique(entrada_id,criado_por),
 foreign key(org_id,loja_id,entrada_id) references farmacia.entradas(org_id,loja_id,id),
 foreign key(org_id,endereco_id) references farmacia.enderecos(org_id,id),
 foreign key(org_id,criado_por) references farmacia.usuarios(org_id,id)
);
create table farmacia.lotes(
 id uuid primary key default gen_random_uuid(),org_id uuid not null,loja_id uuid not null,
 produto_id uuid not null,numero text not null,validade text, criado_em timestamptz default now(),
 unique(org_id,id),unique(org_id,loja_id,id),unique(loja_id,produto_id,numero),
 foreign key(org_id,loja_id) references farmacia.lojas(org_id,id),
 foreign key(org_id,produto_id) references farmacia.produtos(org_id,id)
);
alter table farmacia.posicoes add foreign key(org_id,lote_id) references farmacia.lotes(org_id,id);
alter table farmacia.tarefas add column entrada_id uuid references farmacia.entradas,
 add column lote_id uuid,add column origem_id uuid,add column pendente integer check(pendente>=0),
 add foreign key(org_id,lote_id) references farmacia.lotes(org_id,id),
 add foreign key(org_id,origem_id) references farmacia.enderecos(org_id,id);
create table farmacia.movimentos(
 id uuid primary key default gen_random_uuid(),org_id uuid not null,loja_id uuid not null,
 sequencia bigint generated always as identity,
 entrada_id uuid not null,lote_id uuid not null,origem_id uuid,destino_id uuid not null,
 quantidade integer not null check(quantidade>0),criado_por uuid not null,criado_em timestamptz not null default now(),
 check(origem_id is distinct from destino_id),
 foreign key(org_id,loja_id,entrada_id) references farmacia.entradas(org_id,loja_id,id),
 foreign key(org_id,loja_id,lote_id) references farmacia.lotes(org_id,loja_id,id),
 foreign key(org_id,origem_id) references farmacia.enderecos(org_id,id),
 foreign key(org_id,destino_id) references farmacia.enderecos(org_id,id),
 foreign key(org_id,criado_por) references farmacia.usuarios(org_id,id)
);
create index mov_filial on farmacia.movimentos(loja_id,sequencia);
create table farmacia.ocorrencias(
 id uuid primary key default gen_random_uuid(),org_id uuid not null,loja_id uuid not null,
 endereco_id uuid not null,leitura numeric(6,2) not null,equipamento text not null,evidencia text not null,
 medido_em timestamptz not null, limites jsonb not null,criado_por uuid not null,criado_em timestamptz default now(),
 foreign key(org_id,loja_id) references farmacia.lojas(org_id,id),
 foreign key(org_id,endereco_id) references farmacia.enderecos(org_id,id),
 foreign key(org_id,criado_por) references farmacia.usuarios(org_id,id)
);
create table farmacia.bloqueios(
 id uuid primary key default gen_random_uuid(),org_id uuid not null,loja_id uuid not null,lote_id uuid not null,
 motivo text not null,evidencia text not null,ocorrencia_id uuid references farmacia.ocorrencias,
 decisao text,decidido_por uuid,decidido_em timestamptz,criado_por uuid not null,criado_em timestamptz default now(),
 foreign key(org_id,loja_id,lote_id) references farmacia.lotes(org_id,loja_id,id),
 foreign key(org_id,decidido_por) references farmacia.usuarios(org_id,id),
 foreign key(org_id,criado_por) references farmacia.usuarios(org_id,id)
);
create index bloqueados on farmacia.bloqueios(lote_id) where decisao is null;
alter table farmacia.produtos enable row level security;
alter table farmacia.embalagens enable row level security;
alter table farmacia.parceiros enable row level security;
alter table farmacia.compras enable row level security;
alter table farmacia.entradas enable row level security;
alter table farmacia.contagens enable row level security;
alter table farmacia.lotes enable row level security;
alter table farmacia.movimentos enable row level security;
alter table farmacia.ocorrencias enable row level security;
alter table farmacia.bloqueios enable row level security;
