-- Migração dos 3 módulos completos: Admin (comissões por produto/categoria/spiff/vales, políticas, orçamento, verba),
-- Varejo/Estoque (burocracia: licenças, calibração, médicos, receitas retidas, escala/ponto, entradas manuais/bonificações/devoluções)
-- e PDV (crediário, receita na venda, bloqueio por inatividade).

-- 1. Metas mensais nos vendedores (usuários)
alter table farmacia.usuarios
  add column if not exists meta_mensal_centavos integer not null default 0,
  add column if not exists meta_itens integer not null default 0;

-- 2. Regras de comissão por produto, categoria, vendedor ou campanha (spiff)
create table if not exists farmacia.regras_comissao (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references farmacia.organizacoes(id) on delete cascade,
  loja_id uuid references farmacia.lojas(id) on delete cascade,
  nome text not null,
  escopo text not null check (escopo in ('Produto', 'Categoria', 'Vendedor', 'Spiff')),
  produto_id uuid references farmacia.produtos(id) on delete cascade,
  categoria text,
  vendedor_id uuid references farmacia.usuarios(id) on delete cascade,
  base_calculo text not null default 'Liquida' check (base_calculo in ('Liquida', 'Margem')),
  percentual numeric(6,2) not null default 0,
  valor_fixo_centavos integer not null default 0,
  faixa_80_pct numeric(6,2) not null default 0,
  faixa_100_pct numeric(6,2) not null default 0,
  inicio date,
  fim date,
  ativo boolean not null default true,
  criado_por uuid not null references farmacia.usuarios(id),
  criado_em timestamptz not null default now()
);

-- 3. Adiantamentos (vales) e fechamentos mensais de comissão
create table if not exists farmacia.vales_comissao (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references farmacia.organizacoes(id) on delete cascade,
  loja_id uuid not null references farmacia.lojas(id) on delete cascade,
  vendedor_id uuid not null references farmacia.usuarios(id) on delete cascade,
  competencia text not null, -- YYYY-MM
  tipo text not null check (tipo in ('Vale', 'Fechamento')),
  valor_centavos integer not null,
  observacao text,
  criado_por uuid not null references farmacia.usuarios(id),
  criado_em timestamptz not null default now()
);

-- 4. Políticas de permissão por perfil (configuradas pelo dono no Admin)
create table if not exists farmacia.politicas_perfil (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references farmacia.organizacoes(id) on delete cascade,
  perfil text not null,
  max_desconto_pct numeric(5,2) not null default 5,
  max_sangria_centavos integer not null default 50000,
  pode_cancelar_venda boolean not null default false,
  pode_alterar_preco boolean not null default false,
  pode_ajustar_estoque boolean not null default false,
  pode_ver_custo_margem boolean not null default false,
  bloqueio_inatividade_min integer not null default 15,
  atualizado_por uuid references farmacia.usuarios(id),
  atualizado_em timestamptz not null default now(),
  unique (org_id, perfil)
);

-- 5. Orçamento mensal por categoria de despesa e verba de compras
create table if not exists farmacia.orcamentos_mensais (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references farmacia.organizacoes(id) on delete cascade,
  loja_id uuid not null references farmacia.lojas(id) on delete cascade,
  competencia text not null, -- YYYY-MM
  tipo text not null check (tipo in ('Despesa', 'VerbaCompra')),
  categoria text not null,
  valor_orcado_centavos integer not null,
  criado_por uuid not null references farmacia.usuarios(id),
  criado_em timestamptz not null default now(),
  unique (org_id, loja_id, competencia, tipo, categoria)
);

-- 6. Burocracia: Documentos e licenças (Alvará, AFE, CRT, Bombeiros)
create table if not exists farmacia.documentos_regulatorios (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references farmacia.organizacoes(id) on delete cascade,
  loja_id uuid not null references farmacia.lojas(id) on delete cascade,
  tipo text not null, -- Alvará Sanitário, AFE, CRT Farmacêutico, Bombeiros, Outro
  numero text not null,
  orgao_emissor text,
  vencimento date not null,
  responsavel text,
  observacao text,
  criado_por uuid not null references farmacia.usuarios(id),
  criado_em timestamptz not null default now()
);

-- 7. Burocracia: Manutenção e calibração de equipamentos (geladeira, balança, etc.)
create table if not exists farmacia.equipamentos_calibracao (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references farmacia.organizacoes(id) on delete cascade,
  loja_id uuid not null references farmacia.lojas(id) on delete cascade,
  equipamento text not null,
  tipo_servico text not null, -- Calibração, Preventiva, Corretiva
  ultima_data date,
  proxima_data date not null,
  fornecedor text,
  status text not null default 'Em dia' check (status in ('Em dia', 'Agendado', 'Concluído', 'Atrasado')),
  observacao text,
  criado_por uuid not null references farmacia.usuarios(id),
  criado_em timestamptz not null default now()
);

-- 8. Cadastros de apoio: Médicos / Prescritores
create table if not exists farmacia.medicos_prescritores (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references farmacia.organizacoes(id) on delete cascade,
  nome text not null,
  crm text not null,
  uf text not null default 'SP',
  especialidade text,
  telefone text,
  criado_por uuid not null references farmacia.usuarios(id),
  criado_em timestamptz not null default now(),
  unique (org_id, crm, uf)
);

-- 9. Burocracia: Controle de receitas retidas
create table if not exists farmacia.receitas_retidas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references farmacia.organizacoes(id) on delete cascade,
  loja_id uuid not null references farmacia.lojas(id) on delete cascade,
  venda_id uuid references farmacia.vendas(id) on delete set null,
  paciente_nome text not null,
  paciente_cpf text,
  medico_nome text not null,
  medico_crm text not null,
  produto_descricao text not null,
  numero_notificacao text,
  tipo_receita text not null default 'Branca 2 vias',
  data_receita date not null default current_date,
  criado_por uuid not null references farmacia.usuarios(id),
  criado_em timestamptz not null default now()
);

-- 10. Burocracia: Escala e registro de ponto simples
create table if not exists farmacia.escalas_ponto (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references farmacia.organizacoes(id) on delete cascade,
  loja_id uuid not null references farmacia.lojas(id) on delete cascade,
  usuario_id uuid references farmacia.usuarios(id) on delete set null,
  colaborador_nome text not null,
  data_ref date not null default current_date,
  turno text not null default 'Manhã',
  entrada text,
  saida text,
  observacao text,
  criado_por uuid not null references farmacia.usuarios(id),
  criado_em timestamptz not null default now()
);

-- 11. Entradas manuais (sem XML), bonificações/brindes e devoluções ao fornecedor
create table if not exists farmacia.operacoes_estoque_avulsas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references farmacia.organizacoes(id) on delete cascade,
  loja_id uuid not null references farmacia.lojas(id) on delete cascade,
  tipo text not null check (tipo in ('EntradaManual', 'Bonificacao', 'DevolucaoFornecedor')),
  fornecedor_id uuid references farmacia.parceiros(id) on delete set null,
  produto_id uuid not null references farmacia.produtos(id) on delete cascade,
  lote_numero text not null,
  validade text,
  quantidade integer not null check (quantidade > 0),
  custo_unit_centavos integer not null default 0,
  documento_ref text,
  motivo text not null,
  criado_por uuid not null references farmacia.usuarios(id),
  criado_em timestamptz not null default now()
);

-- 12. Campos extras na venda para receita (médico/CRM/paciente) e aprovador de desconto
alter table farmacia.vendas
  add column if not exists receita_info jsonb,
  add column if not exists aprovado_por uuid references farmacia.usuarios(id);
