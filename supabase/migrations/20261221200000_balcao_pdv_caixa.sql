-- E2 · F15 a F29 · Preços, balcão, PDV, reservas FEFO, revisão farmacêutica, pagamentos, devoluções, inventário e caixa.

-- Permitir saídas (vendas, ajustes negativos) e devoluções no extrato de movimentos.
alter table farmacia.movimentos
  alter column entrada_id drop not null,
  alter column destino_id drop not null,
  add column tipo text not null default 'Entrada'
    check (tipo in ('Entrada','Transferência','Venda','Devolução','Ajuste')),
  add column referencia text;
alter table farmacia.movimentos
  add check (origem_id is not null or destino_id is not null);

-- F15 · Preços vigentes por loja e embalagem, com histórico.
create table farmacia.precos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  embalagem_id uuid not null,
  valor_centavos integer not null check (valor_centavos > 0),
  inicio timestamptz not null default now(),
  fim timestamptz,
  ativo boolean not null default true,
  historico jsonb not null default '[]'::jsonb,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  unique (org_id, loja_id, id),
  foreign key (org_id, loja_id) references farmacia.lojas(org_id, id),
  foreign key (embalagem_id) references farmacia.embalagens(id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id),
  check (fim is null or fim > inicio)
);
create index precos_vigentes on farmacia.precos(loja_id, embalagem_id) where ativo;

-- F25 / F27 / F28 · Turnos de caixa (um aberto por terminal) e movimentos de caixa (sangria/suprimento/venda/estorno).
create table farmacia.turnos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  terminal text not null,
  operador_id uuid not null,
  estado text not null default 'Aberto' check (estado in ('Aberto','Fechado')),
  abertura_centavos integer not null check (abertura_centavos >= 0),
  fechamento jsonb,
  aberto_em timestamptz not null default now(),
  fechado_em timestamptz,
  versao integer not null default 1,
  unique (org_id, loja_id, id),
  foreign key (org_id, loja_id) references farmacia.lojas(org_id, id),
  foreign key (org_id, operador_id) references farmacia.usuarios(org_id, id)
);
create unique index turno_aberto_terminal on farmacia.turnos(loja_id, terminal) where estado = 'Aberto';

create table farmacia.movimentos_caixa (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  turno_id uuid not null,
  tipo text not null check (tipo in ('Sangria','Suprimento','Venda','Estorno')),
  meio text not null check (meio in ('Dinheiro','Pix','Cartão crédito','Cartão débito')),
  valor_centavos integer not null check (valor_centavos > 0),
  motivo text not null,
  referencia uuid,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  foreign key (org_id, loja_id, turno_id) references farmacia.turnos(org_id, loja_id, id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id)
);
create index movimentos_caixa_turno on farmacia.movimentos_caixa(turno_id, criado_em);

-- F16 a F20, F23, F24, F26 · Vendas (cesta, reserva FEFO, separação, revisão farmacêutica, pagamento e emissão fiscal simulada).
create table farmacia.vendas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  turno_id uuid not null,
  numero bigint generated always as identity,
  cliente_id uuid,
  estado text not null default 'Rascunho'
    check (estado in ('Rascunho','Reservada','Separada','Pendente fiscal','Revisão','Concluída','Cancelada')),
  itens jsonb not null,
  desconto_centavos integer not null default 0 check (desconto_centavos >= 0),
  subtotal_centavos integer not null check (subtotal_centavos >= 0),
  total_centavos integer not null check (total_centavos >= 0),
  prazo_minimo_dias integer not null default 0 check (prazo_minimo_dias >= 0),
  revisao_necessaria boolean not null default false,
  revisao_estado text not null default 'Dispensada'
    check (revisao_estado in ('Dispensada','Pendente','Aprovada','Recusada')),
  revisao_por uuid,
  revisao_em timestamptz,
  revisao_motivo text,
  pagamentos jsonb not null default '[]'::jsonb,
  fiscal jsonb,
  versao integer not null default 1,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (org_id, loja_id, id),
  foreign key (org_id, loja_id, turno_id) references farmacia.turnos(org_id, loja_id, id),
  foreign key (org_id, cliente_id) references farmacia.parceiros(org_id, id),
  foreign key (org_id, revisao_por) references farmacia.usuarios(org_id, id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id)
);
create index vendas_loja on farmacia.vendas(loja_id, criado_em desc);

-- F17 / F18 / F19 · Reservas de estoque por venda, endereço e lote.
create table farmacia.reservas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  venda_id uuid not null,
  produto_id uuid not null,
  ean text not null,
  lote_id uuid not null,
  endereco_id uuid not null,
  quantidade integer not null check (quantidade > 0),
  separado boolean not null default false,
  ativa boolean not null default true,
  criado_em timestamptz not null default now(),
  foreign key (org_id, loja_id, venda_id) references farmacia.vendas(org_id, loja_id, id),
  foreign key (org_id, produto_id) references farmacia.produtos(org_id, id),
  foreign key (org_id, loja_id, lote_id) references farmacia.lotes(org_id, loja_id, id),
  foreign key (org_id, endereco_id) references farmacia.enderecos(org_id, id)
);
create index reservas_venda on farmacia.reservas(venda_id) where ativa;

-- F21 · Devoluções segregadas e estornos conciliáveis.
create table farmacia.devolucoes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  venda_id uuid not null,
  turno_id uuid not null,
  lote_id uuid not null,
  destino_id uuid not null,
  quantidade integer not null check (quantidade > 0),
  valor_centavos integer not null check (valor_centavos > 0),
  meio_estorno text not null check (meio_estorno in ('Dinheiro','Pix','Cartão crédito','Cartão débito')),
  motivo text not null,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  foreign key (org_id, loja_id, venda_id) references farmacia.vendas(org_id, loja_id, id),
  foreign key (org_id, loja_id, turno_id) references farmacia.turnos(org_id, loja_id, id),
  foreign key (org_id, loja_id, lote_id) references farmacia.lotes(org_id, loja_id, id),
  foreign key (org_id, destino_id) references farmacia.enderecos(org_id, id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id)
);

-- F22 · Inventário e ajustes aprovados aplicados uma única vez.
create table farmacia.inventarios (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  endereco_id uuid not null,
  lote_id uuid not null,
  esperado integer not null check (esperado >= 0),
  contado integer not null check (contado >= 0),
  diferenca integer not null,
  estado text not null default 'Pendente' check (estado in ('Pendente','Aplicado','Cancelado')),
  motivo text not null,
  aprovado_por uuid,
  aprovado_em timestamptz,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  foreign key (org_id, loja_id) references farmacia.lojas(org_id, id),
  foreign key (org_id, endereco_id) references farmacia.enderecos(org_id, id),
  foreign key (org_id, loja_id, lote_id) references farmacia.lotes(org_id, loja_id, id),
  foreign key (org_id, aprovado_por) references farmacia.usuarios(org_id, id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id)
);

-- Ajuste 06 (F51 / F53) · Demandas perdidas e eventos de atendimento (sem identificar paciente).
create table farmacia.demandas_perdidas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  turno_id uuid,
  produto_id uuid not null,
  quantidade integer not null check (quantidade > 0),
  motivo text not null,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  foreign key (org_id, loja_id) references farmacia.lojas(org_id, id),
  foreign key (org_id, loja_id, turno_id) references farmacia.turnos(org_id, loja_id, id),
  foreign key (org_id, produto_id) references farmacia.produtos(org_id, id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id)
);

create table farmacia.atendimentos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  turno_id uuid,
  senha text not null,
  estado text not null default 'Emitida' check (estado in ('Emitida','Em caixa','Concluída','Cancelada')),
  emitida_em timestamptz not null default now(),
  inicio_caixa_em timestamptz,
  encerrada_em timestamptz,
  criado_por uuid not null,
  foreign key (org_id, loja_id) references farmacia.lojas(org_id, id),
  foreign key (org_id, loja_id, turno_id) references farmacia.turnos(org_id, loja_id, id),
  foreign key (org_id, criado_por) references farmacia.usuarios(org_id, id)
);

-- RLS habilitado em todas as novas tabelas.
alter table farmacia.precos enable row level security;
alter table farmacia.turnos enable row level security;
alter table farmacia.movimentos_caixa enable row level security;
alter table farmacia.vendas enable row level security;
alter table farmacia.reservas enable row level security;
alter table farmacia.devolucoes enable row level security;
alter table farmacia.inventarios enable row level security;
alter table farmacia.demandas_perdidas enable row level security;
alter table farmacia.atendimentos enable row level security;
