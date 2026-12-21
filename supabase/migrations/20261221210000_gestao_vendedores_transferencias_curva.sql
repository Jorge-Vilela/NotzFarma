-- E3/Gestao · Código de vendedor, vendas por vendedor, transferências entre filiais/depósitos e parâmetros de faltas/curvas ABCDEFZ.

alter table farmacia.usuarios
  add column codigo_vendedor text;
create unique index usuarios_codigo_vendedor
  on farmacia.usuarios(org_id, codigo_vendedor)
  where codigo_vendedor is not null;

-- Atribuir códigos iniciais aos usuários já cadastrados na base local.
with numerados as (
  select id, 'V' || lpad(row_number() over (partition by org_id order by criado_em, id)::text, 3, '0') as cod
  from farmacia.usuarios
  where codigo_vendedor is null
)
update farmacia.usuarios u
set codigo_vendedor = n.cod
from numerados n
where u.id = n.id;

alter table farmacia.vendas
  add column vendedor_id uuid,
  add column vendedor_codigo text,
  add foreign key (org_id, vendedor_id) references farmacia.usuarios(org_id, id);

update farmacia.vendas v
set vendedor_id = v.criado_por,
    vendedor_codigo = u.codigo_vendedor
from farmacia.usuarios u
where u.id = v.criado_por and v.vendedor_id is null;

-- Parâmetros de estoque mínimo/máximo por loja e produto para puxar faltas.
create table farmacia.parametros_estoque (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  produto_id uuid not null,
  minimo integer not null default 0 check (minimo >= 0),
  maximo integer not null default 0 check (maximo >= minimo),
  atualizado_por uuid not null,
  atualizado_em timestamptz not null default now(),
  unique (loja_id, produto_id),
  foreign key (org_id, loja_id) references farmacia.lojas(org_id, id),
  foreign key (org_id, produto_id) references farmacia.produtos(org_id, id),
  foreign key (org_id, atualizado_por) references farmacia.usuarios(org_id, id)
);

-- Transferências entre depósitos ou filiais da organização (preserva o total da rede).
create table farmacia.transferencias (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  numero bigint generated always as identity,
  origem_loja_id uuid not null,
  origem_endereco_id uuid not null,
  destino_loja_id uuid not null,
  destino_endereco_id uuid not null,
  lote_id uuid not null,
  quantidade integer not null check (quantidade > 0),
  recebido integer not null default 0 check (recebido >= 0 and recebido <= quantidade),
  estado text not null default 'Em trânsito' check (estado in ('Em trânsito','Recebida','Parcial','Cancelada')),
  motivo text not null,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  recebido_por uuid,
  recebido_em timestamptz,
  foreign key (org_id, origem_loja_id) references farmacia.lojas(org_id, id),
  foreign key (org_id, origem_endereco_id) references farmacia.enderecos(org_id, id),
  foreign key (org_id, destino_loja_id) references farmacia.lojas(org_id, id),
  foreign key (org_id, destino_endereco_id) references farmacia.enderecos(org_id, id),
  foreign key (org_id, lote_id) references farmacia.lotes(org_id, id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id),
  foreign key (org_id, recebido_por) references farmacia.usuarios(org_id, id),
  check (origem_endereco_id <> destino_endereco_id)
);
create index transferencias_origem on farmacia.transferencias(origem_loja_id, criado_em desc);
create index transferencias_destino on farmacia.transferencias(destino_loja_id, criado_em desc);

alter table farmacia.parametros_estoque enable row level security;
alter table farmacia.transferencias enable row level security;
