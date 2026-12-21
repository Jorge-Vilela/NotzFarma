-- Pacote Gestao Completo: Convênios/PBM, Pré-venda, Troco, Comissões, Financeiro (Pagar/Receber), SNGPC (Controlados), Perdas/Validades, Encomendas e Promoções/PMC.

alter table farmacia.usuarios
  add column comissao_pct numeric(5,2) not null default 0 check (comissao_pct >= 0 and comissao_pct <= 100);

alter table farmacia.produtos
  add column controlado boolean not null default false,
  add column pmc_centavos integer check (pmc_centavos is null or pmc_centavos > 0),
  add column custo_medio_centavos integer not null default 0 check (custo_medio_centavos >= 0);

alter table farmacia.precos
  add column promocao_centavos integer check (promocao_centavos is null or promocao_centavos > 0),
  add column promocao_fim timestamptz;

create table farmacia.convenios (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references farmacia.organizacoes,
  codigo text not null,
  nome text not null,
  tipo text not null check (tipo in ('Convênio','PBM','Farmácia Popular','Crediário')),
  desconto_pct numeric(5,2) not null default 0 check (desconto_pct >= 0 and desconto_pct <= 100),
  repasse_pct numeric(5,2) not null default 0 check (repasse_pct >= 0 and repasse_pct <= 100),
  prazo_dias integer not null default 30 check (prazo_dias >= 0),
  ativo boolean not null default true,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  unique (org_id, codigo),
  unique (org_id, id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id)
);

alter table farmacia.vendas
  add column tipo_operacao text not null default 'Venda' check (tipo_operacao in ('Venda','Pré-venda')),
  add column convenio_id uuid,
  add column repasse_centavos integer not null default 0 check (repasse_centavos >= 0),
  add column troco_centavos integer not null default 0 check (troco_centavos >= 0),
  add column receita_sngpc jsonb,
  add foreign key (org_id, convenio_id) references farmacia.convenios(org_id, id);

-- Financeiro: Contas a Pagar e Contas a Receber (F46/F47)
create table farmacia.titulos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  numero bigint generated always as identity,
  tipo text not null check (tipo in ('Pagar','Receber')),
  parceiro_nome text not null,
  descricao text not null,
  origem text not null default 'Manual',
  vencimento date not null,
  valor_centavos integer not null check (valor_centavos > 0),
  pago_centavos integer not null default 0 check (pago_centavos >= 0 and pago_centavos <= valor_centavos),
  estado text not null default 'Aberto' check (estado in ('Aberto','Parcial','Liquidado','Cancelado')),
  baixas jsonb not null default '[]'::jsonb,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  foreign key (org_id, loja_id) references farmacia.lojas(org_id, id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id)
);
create index titulos_loja on farmacia.titulos(loja_id, vencimento);

-- SNGPC / Livro de Controlados (Portaria 344 / RDC 20 - F48)
create table farmacia.sngpc_escrituracao (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  lote_id uuid not null,
  tipo text not null check (tipo in ('Entrada','Saída Venda','Perda','Transferência')),
  quantidade integer not null check (quantidade > 0),
  numero_receita text,
  prescritor_crm text,
  comprador_documento text,
  observacao text not null,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  foreign key (org_id, loja_id) references farmacia.lojas(org_id, id),
  foreign key (org_id, loja_id, lote_id) references farmacia.lotes(org_id, loja_id, id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id)
);
create index sngpc_loja on farmacia.sngpc_escrituracao(loja_id, criado_em desc);

-- Perdas e baixas por vencimento/avaria (F31)
create table farmacia.perdas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  endereco_id uuid not null,
  lote_id uuid not null,
  quantidade integer not null check (quantidade > 0),
  categoria text not null check (categoria in ('Vencimento','Avaria','Quebra','Extravio')),
  motivo text not null,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  foreign key (org_id, loja_id) references farmacia.lojas(org_id, id),
  foreign key (org_id, endereco_id) references farmacia.enderecos(org_id, id),
  foreign key (org_id, loja_id, lote_id) references farmacia.lotes(org_id, loja_id, id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id)
);

-- Encomendas de clientes (F32)
create table farmacia.encomendas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  numero bigint generated always as identity,
  cliente_nome text not null,
  telefone text not null,
  produto_id uuid not null,
  quantidade integer not null check (quantidade > 0),
  estado text not null default 'Solicitada' check (estado in ('Solicitada','Pedida','Disponível','Entregue','Expirada')),
  observacao text not null,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  foreign key (org_id, loja_id) references farmacia.lojas(org_id, id),
  foreign key (org_id, produto_id) references farmacia.produtos(org_id, id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id)
);

-- Permitir tipo 'Perda' em farmacia.movimentos
alter table farmacia.movimentos drop constraint if exists movimentos_tipo_check;
alter table farmacia.movimentos
  add constraint movimentos_tipo_check
  check (tipo in ('Entrada','Transferência','Venda','Devolução','Ajuste','Perda'));

alter table farmacia.convenios enable row level security;
alter table farmacia.titulos enable row level security;
alter table farmacia.sngpc_escrituracao enable row level security;
alter table farmacia.perdas enable row level security;
alter table farmacia.encomendas enable row level security;
