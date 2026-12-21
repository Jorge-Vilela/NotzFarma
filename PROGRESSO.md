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

## Verificações

A bateria passou nos sete testes de API e navegador. A análise estática, a verificação TypeScript e a compilação do Next.js também passaram. As instruções para repetir estão no README. As telas de login e painel foram inspecionadas em 1440 × 900 e 390 × 844. O ambiente de desenvolvimento foi reiniciado com preservação dos dados. A verificação móvel usou navegador com largura reduzida.

## Próximas entregas

- [ ] E1 · F03 a F14 · Cadastro, compras e estoque por lote
- [ ] E2 · F15 a F29 · Balcão, PDV, inventário e fechamento
- [ ] E3 · F30 a F37 · Reposição, encomendas e rede
- [ ] E4 · F38 a F43 · Compras, preços e benefícios
- [ ] E5 · F44 a F48 · Fiscal, financeiro e sanitário
- [ ] E6 · F49 a F53 · Painéis e ensaio integrado

Nenhuma publicação, migração de dados reais ou homologação externa foi feita.
