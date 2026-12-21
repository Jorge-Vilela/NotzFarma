-- Módulos extras Gestao Varejo: Fidelidade, Delivery/Omnichannel, Conciliação Cartões/PBM, Tributação/SPED e Cotações B2B.

-- Tributação por produto (NCM, CEST, CFOP, CST/CSOSN, ICMS, PIS/COFINS, ST)
alter table farmacia.produtos
  add column ncm text,
  add column cest text,
  add column cfop text not null default '5102',
  add column cst_csosn text not null default '102',
  add column aliquota_icms numeric(5,2) not null default 0,
  add column subst_tributaria boolean not null default false;

-- Clube de Fidelidade / Pontos de clientes
create table farmacia.fidelidade_contas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references farmacia.organizacoes,
  cpf text not null,
  nome text not null,
  telefone text,
  pontos integer not null default 0 check (pontos >= 0),
  historico jsonb not null default '[]'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (org_id, cpf)
);

-- Delivery / Omnichannel (Balcão, WhatsApp, iFood)
create table farmacia.deliveries (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  numero bigint generated always as identity,
  canal text not null check (canal in ('WhatsApp','Telefone','iFood','App')),
  cliente_nome text not null,
  telefone text not null,
  endereco text not null,
  entregador text,
  taxa_centavos integer not null default 0 check (taxa_centavos >= 0),
  valor_centavos integer not null check (valor_centavos > 0),
  meio_pagamento text not null,
  estado text not null default 'Recebido' check (estado in ('Recebido','Em separação','Saiu p/ entrega','Entregue','Cancelado')),
  observacao text,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  foreign key (org_id, loja_id) references farmacia.lojas(org_id, id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id)
);
create index deliveries_loja on farmacia.deliveries(loja_id, criado_em desc);

-- Conciliação de Cartões e PBMs
create table farmacia.conciliacoes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  tipo text not null check (tipo in ('Cartão crédito','Cartão débito','Pix','PBM','Farmácia Popular')),
  operadora text not null,
  referencia text not null,
  valor_bruto_centavos integer not null check (valor_bruto_centavos > 0),
  taxa_centavos integer not null default 0 check (taxa_centavos >= 0),
  valor_liquido_centavos integer not null check (valor_liquido_centavos >= 0),
  previsto_em date not null,
  estado text not null default 'Pendente' check (estado in ('Pendente','Conciliado','Divergente')),
  observacao text,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  foreign key (org_id, loja_id) references farmacia.lojas(org_id, id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id)
);

-- Cotações B2B de Compras (comparação entre distribuidores)
create table farmacia.cotacoes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  numero bigint generated always as identity,
  ean text not null,
  descricao text not null,
  quantidade integer not null check (quantidade > 0),
  propostas jsonb not null default '[]'::jsonb,
  vencedor_fornecedor_id uuid,
  estado text not null default 'Aberta' check (estado in ('Aberta','Fechada','Cancelada')),
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  foreign key (org_id, loja_id) references farmacia.lojas(org_id, id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id)
);

alter table farmacia.fidelidade_contas enable row level security;
alter table farmacia.deliveries enable row level security;
alter table farmacia.conciliacoes enable row level security;
alter table farmacia.cotacoes enable row level security;
