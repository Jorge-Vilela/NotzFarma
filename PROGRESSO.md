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

## E2 · Entrega local em 21/12/2026

- [x] F15 a F16 · Preços vigentes por filial e cesta de vendas com invalidação de desconto
- [x] F17 a F19 · Reserva FEFO concorrente, separação por leitura e troca explícita de lote
- [x] F23 a F24 · Revisão farmacêutica privativa com invalidação ao alterar apresentação/quantidade
- [x] F20 e F26 · Pagamento multimodos, emissão fiscal simulada (autorizada/rejeitada/incerta) e baixa atômica
- [x] F21, F22, F25, F27 a F29 · Turno por terminal, sangria/suprimento, fechamento, devolução segregada, inventário e demandas perdidas

### Balcão, PDV, inventário e fechamento

Implementação na migração `supabase/migrations/20261221200000_balcao_pdv_caixa.sql`, no backend em `lib/pos-model.ts`, `lib/pos-query.ts`, `lib/pos-actions.ts`, `lib/stock-query.ts` e `app/api/v1/[...path]/route.ts`, e na interface em `app/Pos.tsx` integrada ao menu lateral de `app/Panel.tsx`.

As reservas travam posições em ordem estável (`FOR UPDATE`), priorizam FEFO e rejeitam reserva parcial (`permitirParcial: true`). A leitura divergente interrompe a separação e a troca explícita realoca na mesma transação. O bloqueio de lote após separação (complemento de F12) impede a conclusão da venda até liberação pelo `Farmacêutico`. O pagamento e a baixa de estoque/caixa ocorrem atomicamente com idempotência; rejeição fiscal move a venda para `Revisão` sem baixar estoque, envio incerto mantém `Pendente fiscal` até consulta de protocolo, e pagamento indefinido impede o fechamento do turno. Demandas perdidas são registradas em `POST /api/v1/balcao/demandas-perdidas` sem identificar paciente.

Testes em `tests/pos-scenario.ts` (executados via `tests/base.spec.ts`). Comprovam disputa concorrente de estoque (9 vs 6 em 14 caixas de dois lotes A/B com FEFO), invalidação de desconto, bloqueio pós-separação (F12), prova de caixa (R$ 100 abertura + R$ 30 Pix + R$ 20 Dinheiro - R$ 10 sangria = R$ 110 espécie, R$ 30 Pix e R$ 50 vendas), revisão farmacêutica sem vazamento clínico para o caixa, fiscal incerto/rejeitado, devolução segregada, ajuste único de inventário, bloqueio de fechamento com pagamento indefinido e conferência das novas telas no navegador.

Pendências para etapas seguintes. Integração real com TEF/Pix e emissão fiscal (NFC-e/SEFAZ) permanecem simuladas até a E5.

## Pacote Desktop estilo Gestao (4 executáveis `.exe`) · 21/12/2026

- [x] Código de vendedor por usuário e por venda, relatório de vendas gerais e vendas por código de vendedor
- [x] Transferências entre depósitos/filiais com estado `Em trânsito` → `Parcial` / `Recebida`
- [x] Faltas de estoque (zerados, abaixo do mínimo, em trânsito, demandas perdidas e sugestão de compra)
- [x] Curvas ABCDEFZ (classificação por faturamento acumulado A–F e sem giro Z)
- [x] 4 executáveis Windows (`.exe`) via Electron em `executaveis/` (`NotzFarma-PDV.exe`, `NotzFarma-Estoque.exe`, `NotzFarma-Gestao.exe`, `NotzFarma-Admin.exe`), geráveis via `npm.cmd run desktop:build`
- [x] Recursos locais em validação, incluindo atalhos de PDV (`F1`–`F10` e `F12`), busca de produtos e genéricos/similares (`F2`), CPF na nota (`F3`), consulta de preço (`F4`), puxar pré-venda pelo número, troco automático, convênios/PBM/Farmácia Popular com repasse e título automático, impressão térmica 80mm, consulta de estoque na rede, controle de validades (vencidos/30/60/90d) e perdas, SNGPC (livro de controlados + XML ANVISA + BMPO), encomendas, Financeiro (Contas a Pagar/Receber com baixa parcial), **Conciliação de Cartões e PBMs**, **Clube de Fidelidade / Pontos**, **Delivery / Omnichannel (WhatsApp/iFood)**, **Fiscal / Tributação (NCM/CEST/CFOP/CST/ICMS/ST + Exportação SPED TXT)**, **Cotações B2B de compras**, promoções/custo/PMC, comissões por vendedor, DRE/margem, exportação CSV, importação de catálogo CSV/CMED, integrações configuráveis (SEFAZ/Pix BACEN/TEF/PBM/CRF), backup automático (`npm.cmd run db:backup`), suporte a rede local (`serverUrl` + `npm.cmd run start:rede`) e ícone próprio `desktop/notzfarma.ico` nos 4 `.exe`
- [x] Remoção do primeiro sistema web (`INICIAR-NOTZFARMA.cmd`, `app/Pharmacy.tsx` e menu lateral web), mantendo exclusivamente o shell desktop ERP estilo Gestao

Implementação nas migrações `supabase/migrations/20261221210000_gestao_vendedores_transferencias_curva.sql` e `supabase/migrations/20261221220000_gestao_completo.sql`, backend em `lib/gestao-*.ts` e `lib/gestao-pro-*.ts`, telas em `app/Gestao.tsx`, `app/GestaoPro.tsx`, `app/Pos.tsx` e `app/Panel.tsx`, e empacotador Electron em `desktop/main.cjs` e `scripts/build-desktop.mjs`.

## Referência funcional INOVAFARMA

O INOVAFARMA é a referência principal para os quatro módulos do NOTZFARMA. Consulte as áreas de venda, compra, estoque, financeiro, gestão e fiscal no [site oficial](https://www.inovafarma.com.br/). No PDV, Atendimento 1 e Atendimento 2 permitem alternar entre dois cupons durante a sessão. Salve uma pré-venda antes de sair da tela para conservar o pedido. A tabela registra a cobertura local levantada anteriormente.

| Área | Disponível para demonstrar | Falta implementar ou validar |
| --- | --- | --- |
| Vendas | Balcão, pré-venda, reserva por validade, caixa, alerta de sangria, documento por venda, fidelidade e entregas | Sugestão de produtos agregados, recarga digital, operação externa de TEF, convênios e PBM |
| Compras | Pedidos, falteiro diário por filial, mínimos e máximos, cotações e encomendas | Compra por faceamento, geração automática de pedidos e envio real a fornecedores |
| Estoque | Lotes, endereços, inventário, validade e transferências | Atualização eletrônica de preços, importação automatizada de cadastros e projeção de reposição na rede |
| Financeiro | Títulos, baixas, comissão e conciliação local | Integração bancária, projeção de caixa e validação de repasses com operadoras |
| Fiscal | Entrada por XML e telas de tributação, exportação e controle de movimentações | Emissão autorizada, manifestação de NF-e, apuração, auditoria e validação sanitária externa |
| Gerencial | Vendas por vendedor, curva de produtos e exportação CSV | Classificações por cliente e fabricante, análise de campanhas e painéis consolidados |

### Testes do caixa e do Falteiro

- A migração `20261221234000_pdv_sangria_documento.sql` acrescenta um limite opcional por turno e documento opcional por venda. Turnos anteriores continuam com o alerta desativado.
- O cenário de caixa abre com R$ 100, recebe R$ 30 em Pix e R$ 20 em dinheiro, aciona o limite de R$ 20 e retira R$ 10. O alerta desaparece e o fechamento confere R$ 110 em espécie.
- O teste do navegador troca o terminal, confere os atalhos por tela e verifica o conteúdo do cupom no modo de impressão com um segundo documento no balcão. A impressora física ainda precisa de ensaio.
- Dois registros de falta para o mesmo produto geram uma linha com cinco unidades no Falteiro. O teste também verifica o download e a consulta de um dia sem registros.

## Verificações

A bateria passou nos **9 testes** de API e navegador (`npm.cmd test`), cobrindo E0, E1 e E2. A análise estática (`npm.cmd run lint`), a verificação TypeScript (`npm.cmd run typecheck`) e a compilação de produção do Next.js (`npm.cmd run build`) também passaram.

## Próximas entregas

- [ ] E3 · F30 a F37 · Reposição, encomendas e rede
- [ ] E4 · F38 a F43 · Compras, preços e benefícios
- [ ] E5 · F44 a F48 · Fiscal, financeiro e sanitário
- [ ] E6 · F49 a F53 · Painéis e ensaio integrado

Nenhuma publicação, migração de dados reais ou homologação externa foi feita.
