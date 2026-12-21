-- Configurações de integrações reais por filial (SEFAZ/NFC-e, Pix/TEF, PBM, SNGPC e impressora térmica 80mm).

create table farmacia.integracoes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loja_id uuid not null,
  fiscal_provedor text not null default 'Simulador' check (fiscal_provedor in ('Simulador','Focus NFe','ACBr','TecnoSpeed')),
  fiscal_ambiente text not null default 'Homologação' check (fiscal_ambiente in ('Homologação','Produção')),
  fiscal_uf text not null default 'RN',
  fiscal_serie integer not null default 1 check (fiscal_serie >= 1),
  fiscal_ultimo_numero integer not null default 0 check (fiscal_ultimo_numero >= 0),
  fiscal_csc_id text,
  pix_chave text,
  pix_recebedor text,
  tef_provedor text not null default 'Simulador' check (tef_provedor in ('Simulador','SiTef','Stone','Mercado Pago')),
  pbm_provedor text not null default 'Simulador' check (pbm_provedor in ('Simulador','Farmácia Popular','Funcional','e-Pharma')),
  sngpc_crf_rt text,
  impressora_largura_mm integer not null default 80 check (impressora_largura_mm in (58, 80)),
  servidor_rede_url text not null default 'http://127.0.0.1:3000',
  atualizado_por uuid not null,
  atualizado_em timestamptz not null default now(),
  unique (loja_id),
  foreign key (org_id, loja_id) references farmacia.lojas(org_id, id),
  foreign key (org_id, atualizado_por) references farmacia.usuarios(org_id, id)
);

alter table farmacia.integracoes enable row level security;
