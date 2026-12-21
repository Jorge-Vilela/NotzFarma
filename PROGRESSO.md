# NOTZFARMA | Progresso

## E0 · Entrega local em 21/12/2026

- [x] F01 · Acessos por filial
- [x] F02 · Empresas e depósitos

### F01 · Acessos por filial

Implementação em `app/page.tsx`, `app/Panel.tsx`, `app/Editor.tsx`, `app/api/v1/[...path]/route.ts`, `lib/server.ts`, `lib/model.ts` e `lib/commands.ts`. Sessão por cookie HTTP-only validada no Supabase Auth. Vigência e perfil consultados no servidor. Criação de usuários pelo administrador e associação a filiais por e-mail. Justificativa obrigatória nas alterações de acesso.

Testes em `tests/base.spec.ts`. Credenciais incorretas, sessão ausente, logout, tentativa de acessar outra organização, URL de filial alheia, criação repetida, autorização por perfil, vigência inválida, revogação e revalidação antes de devolver uma resposta salva. A conta da filial A recebeu 403 ao consultar B. O teste de navegador confirmou criação, alteração do perfil, revogação e histórico.

Pendências para implantação real incluem recuperação de contas, gestão de credenciais administrativas, política de sessão, revisão de privilégios e processo de reconciliação de contas criadas no Auth se o vínculo SQL for interrompido. A repetição com a mesma chave recupera a conta provisionada.

### F02 · Empresas e depósitos

Implementação na migração `supabase/migrations/20261221180812_base_administrativa.sql`, no instalador `scripts/local.mjs` e na mesma interface e API de F01. A organização controla empresas, filiais e depósitos. Criação e edição respeitam a hierarquia. Alterações usam versão e registram autor, operação e horário.

Testes em `tests/base.spec.ts`. Códigos únicos por pai, repetição simultânea com um único evento, mudança de conteúdo com a mesma chave, conflito de versão, ativação e inativação, troca de filial, filtro, navegação móvel e saída. Um depósito com uma unidade permaneceu ativo. Sem saldo e com uma tarefa aberta, a operação também foi impedida. Após encerrar a tarefa, a inativação e a reativação funcionaram.

Pendência da E1. Repetir a prova de bloqueio com recebimentos e tarefas vindos da operação de estoque. Hoje o teste prepara posições e tarefas diretamente no PostgreSQL da organização de teste.

## E1 · Entrega local em 21/12/2026

- [x] F03 a F05 · Produtos, embalagens, parceiros e endereços
- [x] F06 a F09 · Pedidos de compra, importação de XML NF-e, conferência cega e aceite
- [x] F10 a F14 · Armazenagem, extrato por lote, bloqueios, ficha farmacêutica e conservação

### Cadastro, compras, recebimento e estoque por lote

Implementação na migração `supabase/migrations/20261221183659_estoque_recebimento.sql`, no backend em `lib/nfe.ts`, `lib/receiving.ts`, `lib/stock-model.ts`, `lib/stock-actions.ts`, `lib/stock-query.ts` e `app/api/v1/[...path]/route.ts`, e na interface em `app/Stock.tsx`, `app/StockEditor.tsx`, `app/stock.css` e `app/Panel.tsx`. O instalador de demonstração fica em `scripts/demo.mjs` com a nota sintética `exemplos/nota-dois-lotes.xml`.

O catálogo (produtos, embalagens com histórico de conversão e parceiros) é compartilhado na organização, enquanto compras, entradas, contagens, lotes, movimentos, ocorrências e bloqueios ficam isolados por filial. A conferência cega impede que o perfil `Operador` receba quantidades ou valores esperados pela API ou tela; divergências exigem recontagem por outra pessoa e aceite independente com justificativa. Reimportar a mesma chave NF-e mantém uma única entrada. Produtos sem ficha farmacêutica revisada, lotes com validade incompleta (mês/ano) ou desvios de temperatura permanecem indisponíveis até avaliação do perfil `Farmacêutico`.

Testes em `tests/stock-scenario.ts` (executados via `tests/base.spec.ts`). Cobrem cadastro com preservação de zeros e histórico de fator, bloqueio de fornecedor, fluxo de aprovação/edição de pedido, rejeição de XML inválido ou de outro CNPJ/filial, conferência cega e recontagem independente (50 vs 48), movimentação parcial (20 movidas / 28 no recebimento), saldo pendente de pedido (30 de 100), reimportação idempotente, bloqueio de inativação de depósito com saldo/tarefa vindos da operação real, bloqueio/liberação de lote, desvio de temperatura, produto sem ficha revisada, validade incompleta e conferência no navegador (extrato filtrado por lote, busca de parceiro e criação de produto).

Pendências para etapas seguintes. Em F12, o bloqueio de lote após separação de venda só se completa na E2 com F18 e F20. A validade informada apenas com mês e ano é preservada e bloqueada até definição de regra de liberação. Integração real com SEFAZ, assinatura digital e envio externo de pedidos continuam fora do escopo local.

## Verificações

A bateria passou nos **8 testes** de API e navegador (`npm.cmd test`), cobrindo E0 e E1. A análise estática (`npm.cmd run lint`), a verificação TypeScript (`npm.cmd run typecheck`) e a compilação de produção do Next.js (`npm.cmd run build`) também passaram. As instruções para repetir estão no README. As telas foram inspecionadas em 1440 × 900 e 390 × 844, e a demonstração da filial Centro validou 14 caixas em dois lotes (6 no salão e 8 na retaguarda) com reimportação idempotente.

## Próximas entregas

- [ ] E2 · F15 a F29 · Balcão, PDV, inventário e fechamento
- [ ] E3 · F30 a F37 · Reposição, encomendas e rede
- [ ] E4 · F38 a F43 · Compras, preços e benefícios
- [ ] E5 · F44 a F48 · Fiscal, financeiro e sanitário
- [ ] E6 · F49 a F53 · Painéis e ensaio integrado

Nenhuma publicação, migração de dados reais ou homologação externa foi feita.
