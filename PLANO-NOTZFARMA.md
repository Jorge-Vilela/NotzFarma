# NOTZFARMA | Revisão e plano de desenvolvimento

Proposta de 21/12/2026 para a especificação v1.0

## Por onde começar

**Recomendo começar com uma loja e duas demonstrações.** Primeiro, receber 14 caixas em dois lotes e explicar cada unidade no extrato. Depois, colocar dois terminais em disputa por esse saldo, um pedindo 9 caixas e o outro 6. Apenas um pedido pode ser atendido por inteiro. A segunda filial entra nos testes de isolamento desde o início.

O catálogo está bem organizado para iniciar a E0. As 53 fichas têm critérios de aceite, rotas distintas e correspondência com o roteiro. Todas seguem abertas. Os principais ajustes são definir a hierarquia do estoque, proteger a conferência cega e antecipar os dados e contratos exigidos pelo caixa.

### Roteiro proposto

| Etapa | Escopo | Evidência para encerrar | Ciclos |
| --- | --- | --- | --- |
| E0 · F01 a F02 | Acesso e estrutura da loja | Acesso isolado por filial e revogação imediata. | 1 a 2 |
| E1 · F03 a F14 | Compras e estoque por lote | Reimportar a nota após o aceite mantém uma única entrada. | 3 a 4 |
| E2 · F15 a F29 | Balcão, venda e caixa | Duas sessões concorrem pelo estoque e uma confirmação repetida gera uma só baixa. | 4 a 6 |
| E3 · F30 a F37 | Reposição e rede opcional | Uma transferência parcial conserva o total da rede. | 2 a 3 |
| E4 · F38 a F43 | Compras, preços e benefícios | A parcela do cliente e o repasse do parceiro fecham o valor da venda. | 2 a 4 |
| E5 · F44 a F48 | Fiscal, financeiro e sanitário | O sistema consulta um envio incerto antes de tentar novamente. | 3 a 5 |
| E6 · F49 a F53 | Indicadores e ensaio integrado | Totais conferem com os documentos e a restauração foi ensaiada. | 2 a 3 |

### O que a estimativa cobre

**16 a 24 semanas até a demonstração de E0 a E2.** A estimativa assume ciclos de duas semanas, dois desenvolvedores em tempo integral, apoio parcial de testes e revisão semanal com a loja e o farmacêutico. São 8 a 12 ciclos para o primeiro recorte e 17 a 27 para as sete etapas em sequência, com integrações simuladas.

As faixas são hipóteses de planejamento. Recalcular ao fim da E0 e após a primeira entrada completa. Migração real, contratação de provedores, homologações externas e entrada em produção ficam fora da estimativa.

---

## Seis ajustes na especificação

O catálogo descreve bem o resultado de cada operação. Os riscos aparecem quando uma ficha depende de outra, quando dois perfis acessam o mesmo documento ou quando o resultado de um envio fica incerto.

### 01 · Separar depósito de endereço

**Antes da E0 · F02, F05 e seção 5.** O cadastro prevê depósitos por loja e endereços por depósito. O modelo liga o local à loja e não explicita o nível intermediário. Adotar organização, empresa, filial, depósito e endereço, nessa ordem. Usar “loja” como sinônimo de filial. Vincular a posição ao endereço e ao lote. Testar dois depósitos com o mesmo código de corredor e rejeitar a leitura no depósito errado.

### 02 · Fechar o acesso indireto à quantidade esperada

**Antes da E1 · F07, F08 e F09.** O recebedor pode importar o XML e ver diferenças antes da própria contagem cega. Separar as permissões de importar, contar e decidir. Se o operador já viu as quantidades, atribuir a contagem a outra pessoa. Restringir também o XML, as consultas e as exportações. Sem uma segunda pessoa para rever a divergência, manter a entrada pendente.

### 03 · Tornar os aceites entre etapas verificáveis

**E0 a E2 · F02 e F12.** A inativação de depósito depende de saldos e tarefas. Criar na E0 a estrutura mínima para testar ambos e repetir com movimentação real na E1. Na E1, testar bloqueio por lote e suspensão de tarefas. O teste de bloqueio após a separação só se completa com F18 e F20 na E2. Manter essa parte de F12 aberta até lá.

### 04 · Definir o comportamento da reserva parcial

**Antes da E2 · F17, F18 e seção 4.** O campo `permitirParcial` sugere uma exceção à reserva integral. Na primeira versão, rejeitar o valor verdadeiro e devolver as faltas sem reter saldo. O atendente confirma uma nova cesta. A leitura de lote diferente interrompe a separação. A troca exige uma operação explícita que valide e realoque tudo na mesma transação.

### 05 · Antecipar preço e confirmação da venda

**Antes da E2 · F15, F20, F26, F39 e F44.** A venda precisa de preço vigente e de resultado fiscal antes das etapas do importador e da emissão. Criar uma tabela inicial por loja, com vigência e histórico, e contratos simulados de pagamento e emissão. Sem preço válido, impedir a venda. Pagamento confirmado com documento rejeitado vai para revisão, sem entrega nem nova cobrança.

### 06 · Registrar hoje o que os painéis vão medir

**Desde a E2 · F51 e F53.** A rota de vendas perdidas é de leitura e falta um comando para registrar a procura. Propor `POST /api/v1/balcao/demandas-perdidas` com loja, turno, produto, motivo e quantidade, sem identificar o paciente. Registrar também emissão da senha, início do caixa e cancelamento. Na E6, uma procura de três caixas deve contar como uma ocorrência e três unidades.

---

## E0 e E1 | Do login ao estoque

**Objetivo da primeira entrega útil.** O gerente abre o extrato, encontra a nota de origem e identifica o lote, o endereço e a disponibilidade das 14 caixas recebidas. O operador da outra filial não vê a operação.

### E0 · Primeira sequência de trabalho

| Ordem | Trabalho de desenvolvimento | Prova de aceite |
| --- | --- | --- |
| 1 · Ambiente | Preparar Git, TypeScript, Next.js e Supabase local com PostgreSQL e Auth. Versionar migrações, dados fictícios e instruções de instalação. | Uma instalação limpa recria duas organizações, lojas A e B na primeira e uma loja na segunda. |
| 2 · F02 | Modelar hierarquia, fuso, códigos por pai, endereços, posição de estoque e referência de tarefa aberta. | Saldo de uma unidade ou tarefa aberta impede inativação. Depósito vazio e livre pode ser inativado. |
| 3 · F01 | Entregar login, seletor, perfis, vigência e revogação. Validar cada ação no servidor e aplicar políticas por linha nas tabelas expostas. | Usuário de A recebe 403 ao consultar B por URL. O gerente troca de loja sem reaproveitar dados da anterior. Revogação vale na próxima requisição. |
| 4 · Comandos | Registrar ator, filial, ação, versão e requisição. Gravar efeito e resposta na mesma transação. Revalidar acesso antes de devolver uma resposta já salva. | Repetição mantém um efeito. Mesma chave com conteúdo diferente devolve 409. Tentar repetir após revogação não revela dados. |

Manter o monólito modular proposto. A interface envia comandos, o servidor confere o acesso e o banco mantém um único saldo para depósito e caixa. Um processo separado cuida de importações e integrações. Começar pela verificação do ambiente local, pois o Docker estava indisponível durante a revisão.

### E1 · Três entregas demonstráveis

**Cadastro e conservação · F03 a F05, F13 e F14.** Preservar zeros em códigos e o fator da embalagem usado na entrada. Duas caixas de 12 geram 24 unidades apenas com conversão cadastrada. Classificação pendente, validade incompleta ou desvio de conservação mantêm o item indisponível até avaliação.

**Compra e recebimento · F06 a F09.** Apresentar pedido de 100 com 70 recebidas e 30 pendentes. Em outro caso, a nota indica 50 e a contagem encontra 48. Exigir recontagem independente e aceite do supervisor. Lançar somente 48 e manter a divergência registrada.

**Armazenagem e extrato · F10 a F12.** Mover 20 das 48 para uma posição liberada e manter 28 no recebimento. Preservar os movimentos e registrar correções por estorno. Em outro cenário, aceitar 6 caixas do lote A e 8 do B. Reimportar o XML com outra chave de requisição. O extrato deve continuar com 14, sem duplicar a nota.

---

## E2 | Do balcão ao fechamento

**Objetivo da demonstração interna.** Uma venda passa por preço, reserva, revisão quando exigida, pagamento e verificação fiscal simulada. O banco registra a saída uma única vez, inclusive após interrupção de rede.

### Ordem de construção

| Entrega | Fichas | Resultado esperado |
| --- | --- | --- |
| Turno e cesta | F25, F15, F16 | Um turno por terminal. Exibir apresentações distintas, guardar o preço aplicado e invalidar o desconto se a quantidade mudar. |
| Reserva e retirada | F17 a F19 | Priorizar o lote elegível que vence antes. Validar prazo do cliente, leitura de endereço e lote. Mover físico e reserva juntos. |
| Revisão | F23 e F24 | Bloquear categoria sem configuração. Só o farmacêutico autorizado decide. Alterar a apresentação invalida a decisão. O caixa recebe apenas a situação. |
| Pagamento e baixa | F26 e F20 | Confirmar os meios simulados, conferir turno, versão, lote e liberações. Gravar baixa, caixa, auditoria e evento pendente em uma transação. |
| Exceções e fechamento | F21, F22, F27 a F29 | Segregar devoluções, aplicar ajuste aprovado uma vez e conciliar estornos. Conferir sangria e suprimento. Pagamento indefinido impede o fechamento definitivo. |

### Prova de estoque em duas sessões

Usar duas conexões ao PostgreSQL e lotes A e B que vencem em 40 e 90 dias. Travar as posições em ordem estável e reler o saldo antes de reservar. Testar a sequência abaixo e repetir com pedidos simultâneos, invertendo a ordem de chegada.

| Momento | Físico | Reservado | Disponível |
| --- | --- | --- | --- |
| Entrada liberada de 6 A e 8 B | 14 | 0 | 14 |
| Caixa 1 reserva 9, sendo 6 A e 3 B | 14 | 9 | 5 |
| Caixa 2 tenta reservar 6 e recebe recusa | 14 | 9 | 5 |
| Caixa 1 conclui e repete a confirmação | 5 | 0 | 5 |

Se o pedido de 6 vencer a disputa, o de 9 falha integralmente e sobram 8 disponíveis. Em qualquer ordem, as duas reservas nunca podem ser aprovadas juntas. Repetir com bloqueio do lote após separação para concluir o teste de F12.

### Prova de caixa e recuperação

Abrir com R$ 100, vender R$ 50, receber R$ 30 por Pix simulado e R$ 20 em dinheiro. Repetir a confirmação e retirar R$ 10. O fechamento deve mostrar **R$ 110 em espécie, R$ 30 em Pix e R$ 50 em vendas**. Simular queda após autorização fiscal. Ao retomar, consultar o protocolo e concluir uma única vez.

---

## E3 a E6 | Ampliação por necessidade

**A loja pode seguir sozinha.** A ordem abaixo preserva a numeração original. Se a operação tiver uma única filial, priorizar a reposição local e as validações dos serviços que ela vai usar. A parte de rede pode esperar até existir demanda.

### E3 · Reposição, encomendas e rede

**F30 a F32.** Testar prateleira abaixo do mínimo com 4 unidades, 6 a caminho e máximo de 20. Sugerir 10. Na ronda, segregar vencidos sem perder o registro físico. Uma encomenda não paga que expirou libera a reserva com justificativa.

**F33 a F37.** Ativar políticas, cotações, redistribuição e transferências apenas nas filiais participantes. Começar pela mesma empresa. Para 12 enviadas e 10 recebidas, comprovar 9 disponíveis, 1 em quarentena e 2 em trânsito. A transferência preserva o total da rede e não gera receita.

### E4 · Compras e condições comerciais

**F38 a F41.** Mostrar a memória do ponto de pedido. Com demanda diária de 5, prazo de 4 dias e segurança de 8, o resultado é 28. Pré-visualizar preços antes de publicar, recusar EAN ambíguo e testar campanha expirada. Uma resposta repetida do fornecedor gera uma única compra.

**F42 e F43.** Definir o vínculo entre benefício, venda e recebível antes de desenvolver F46. Em uma venda de R$ 40 com benefício de R$ 15, o cliente paga R$ 25 e há R$ 15 a conciliar. Testar também abandono, cancelamento parcial e limite de crédito. Usar parceiros simulados.

### E5 · Fiscal, financeiro e sanitário

**F44, F45 e F48.** Exercitar emissão, rejeição, escrituração e consulta de protocolo em ambiente local. Se a resposta for incerta, manter a operação pendente e consultar antes de reenviar. Divergências impedem encerrar o período. Guardar evidências por documento e versão do leiaute.

**F46 e F47.** Gerar parcelas vinculadas à origem. Ao baixar R$ 40 de R$ 100, manter R$ 60 em aberto. Importar o mesmo lançamento bancário duas vezes e comprovar um único registro. Encaminhar correspondências ambíguas à tesouraria.

### E6 · Painéis e ensaio integrado

**F49 a F53.** Conferir os painéis executivo, estoque, atendimento, rede e vendas perdidas com os documentos de origem. Agregar pagamentos e itens separadamente. Uma venda com dois itens e três pagamentos conta como um cupom. O filtro de filial deve mudar total, gráfico e exportação juntos.

Capturar custo e quantidade por lote desde a E1, além dos eventos de atendimento desde a E2. Validar a margem com devoluções, separar lotes vencidos dos que vencem hoje e excluir senhas canceladas da mediana. Repetir os sete cenários da seção 8 em ambiente isolado e registrar o que ainda depende de terceiros.

---

## Decisões e critérios de liberação

**Uma demonstração local valida o fluxo interno.** Para uma operação real, cada integração usada pela loja precisa de evidência própria. As decisões abaixo têm responsáveis sugeridos e devem ficar registradas com data, escopo e versão.

### Decisões que mudam o planejamento

| Quando | Quem participa | Decisão a registrar |
| --- | --- | --- |
| Na E0 | Gestor e equipe técnica | Loja piloto, filiais, perfis, pessoas por turno, volume diário, terminais, leitores, impressoras e conexão disponível. |
| Antes da E1 | Estoque, compras e farmacêutico | Conversões autorizadas, validade com mês e ano, prazo mínimo, zonas, temperatura, alçadas e segunda pessoa para divergências. |
| Antes da E2 | Gerência, caixa e farmacêutico | Origem de preços, limites de desconto, validade da reserva, revisão, devoluções, troco e tratamento de cobrança incerta. |
| Desde a E0 | Fiscal, contabilidade e parceiros | Identificar UF, documentos aplicáveis, provedores, contratos, ambientes de teste e responsáveis por homologação. Estimar essas dependências separadamente. |
| Antes do piloto | Operação, tecnologia e responsável técnico | Política de acesso e retenção, sistemas de origem, corte da migração, responsáveis por incidentes, restauração e autorização de abertura. |

### Verificações para aprovar uma entrega

**A cada ficha.** Registrar ID, arquivos, testes, resultado e pendências. Cobrir sucesso, falha, acesso negado e repetição dos comandos. Executar análise estática, tipos, testes e compilação. Verificar uso por teclado, coletor, troca de loja e perda de conexão. Sem rede, preservar a referência e consultar o servidor ao retornar.

**Antes do piloto.** Medir com 10 terminais e 30 mil produtos fictícios. As metas propostas para 95% das buscas e reservas são, respectivamente, menos de 500 ms e menos de 1 segundo, excluídos os serviços externos. Validar em restauração isolada as metas negociáveis de até 15 minutos de perda e duas horas de retomada.

**Antes da abertura.** Ensaiar a migração sem sobrepor saldo inicial e histórico. Conciliar quantidades por lote, pagamentos e documentos. Uma divergência crítica interrompe a virada. Após vendas reais, reconciliar antes de qualquer retorno. Bloquear simuladores em produção e obter o aceite operacional, fiscal e técnico do escopo efetivamente utilizado.

### Base da revisão

FARMACIA.md v1.0, seções 1 a 9, e Farmacia-Codex.zip, com AGENTS.md, PROMPTS.md e PROGRESSO.md. A especificação é idêntica nas duas cópias. A pasta inicial continha somente o README. Esta revisão documental não incluiu implementação, ensaio de carga, migração, homologação externa ou parecer regulatório.
