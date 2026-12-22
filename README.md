# NOTZFARMA

Sistema local de gestão para farmácias, com 3 aplicativos Windows dedicados: **NOTZFARMA - PDV** (balconista e caixa), **NOTZFARMA - VAREJO** (operação de varejo, estoque e burocracia) e **NOTZFARMA - ADMIN** (exclusivo do dono e gerente). Consulte o [plano](PLANO-NOTZFARMA.md) e a [matriz funcional do NOTZFARMA](PROGRESSO.md#matriz-funcional-do-notzfarma).

## Começar no Windows

Inicie o Docker Desktop. Na pasta do projeto, execute `npm.cmd run db:start`, `npm.cmd run build` e `npm.cmd start`. Mantenha a janela do servidor aberta. Se for a primeira instalação, consulte **Ambiente reproduzível** para instalar as dependências. Repita a compilação após alterações no código.

Abra o atalho **NOTZFARMA - PDV** ou **NOTZFARMA - VAREJO** em `executaveis`. Para testar a mesma interface no navegador local, acesse o [PDV](http://127.0.0.1:3000/?app=pdv) ou a [gestão da loja](http://127.0.0.1:3000/).

O administrador local usa `jorge@notzfarma.test`. O instalador gera uma senha aleatória e mostra o valor na primeira preparação. Para trocar a senha dessa conta local, execute `npm.cmd run db:start -- --nova-senha` no PowerShell. A nova senha aparece somente no terminal.

**Use dados fictícios em uma rede confiável.** A página web escuta em 127.0.0.1. Nesta instalação, o Docker Desktop publicou o Supabase nas portas 54321 e 54322 em todas as interfaces, mesmo com a preferência por loopback na rede do projeto. O alcance externo depende da configuração da máquina e da rede. Não exponha essas portas à internet. Encerre os serviços quando terminar.

## Da venda às compras

- Em **Caixa e turnos → Abrir turno**, informe o fundo e, se desejar, o limite de alerta de sangria. O limite vale para aquele turno. Sem valor, o alerta fica desativado. O cálculo soma vendas em dinheiro após troco e desconta sangrias e estornos em dinheiro. O fundo, os suprimentos, os cartões e o Pix ficam fora do cálculo. A retirada exige confirmação.
- Em **Balcão e PDV**, F2 busca produtos e F3 informa o CPF ou CNPJ numérico da venda. F6 altera a quantidade e F12 lista os atalhos. Em **Caixa e turnos**, F6 abre o movimento de caixa e F10 abre o fechamento. O histórico e o cupom mostram o documento mascarado. A validação verifica o comprimento.
- Em **Balcão e PDV → Registrar falta (balcão)**, confirme produto, quantidade e motivo. Em **Varejo → Compras → Falteiro do balcão**, escolha a data da filial e consulte ou exporte o total solicitado por produto. Registrar uma falta não cria um pedido de compra.

## Roteiro de demonstração

1. Entre como administrador. A Farmácia Horizonte tem as filiais Centro e Aldeota, ambas com dados fictícios. Os totais de empresas e filiais refletem as unidades acessíveis. Depósitos, usuários e histórico correspondem à filial selecionada.
2. Use o seletor superior para trocar a filial. O painel recarrega e os filtros anteriores são descartados.
3. Em **Novo cadastro**, crie uma empresa e depois uma filial dela. A primeira conta de administração da rede recebe acesso à unidade criada. Selecione a nova filial antes de cadastrar seus depósitos.
4. Em **Usuários e acessos**, crie um usuário com senha ou vincule o e-mail de uma conta existente na organização. Defina o perfil e, se necessário, o último dia de vigência. A data considera o fuso da filial. O botão de energia revoga ou reativa o vínculo. Informe o motivo e confira o histórico.
5. Entre com o novo usuário em uma janela privativa para testar o acesso. Uma revogação passa a valer na próxima requisição. A sessão dura uma hora. Para sair antes disso, use **Sair da conta**.

## Estoque e compras

Na filial **Centro**, abra **Estoque → Por lote**. A demonstração usa o produto HIG-001, sabonete neutro de 90 g. O lote A tem seis caixas no salão e o lote B tem oito na retaguarda. Abra **Extrato** para conferir os quatro movimentos. As transferências internas têm variação zero para a filial. Filtre por endereço para ver as entradas e saídas de cada posição.

Para repetir a importação, selecione **Recebimento → Importar XML**, o pedido da Distribuidora Modelo e o depósito de recebimento. Use [a nota sintética da demonstração](exemplos/nota-dois-lotes.xml). O sistema identifica a chave repetida e mantém o saldo. O número do pedido pode variar entre instalações.

### Receber uma nova compra

1. O administrador informa o CNPJ da filial em **Recebimento**. Em **Depósitos**, cria as áreas de recebimento e de retaguarda ou venda. Em **Endereços**, cadastra as posições físicas, cada uma com sua capacidade em unidades. Copie as etiquetas das posições para testar no navegador.
2. Em **Produtos**, cadastre o SKU e uma embalagem com GTIN válido. Cada fator expressa a quantidade de unidades de estoque por embalagem comercial. Alterações preservam o histórico. Em **Clientes e fornecedores**, cadastre o fornecedor da nota, com CNPJ.
3. Em **Compras**, monte o pedido. O administrador aprova e a equipe registra o envio local. Editar um pedido aprovado o devolve ao rascunho. Recebimentos parciais mantêm o restante pendente.
4. Em **Recebimento**, importe o XML. Confira as diferenças em **Ver diferenças**. O documento é provisório e ainda não altera o saldo.
5. Em uma sessão de **Operador**, selecione **Recebimento → Conferir**. Leia a etiqueta de origem, informe o EAN, o lote, a validade e a quantidade por embalagem. Inclua todos os lotes e finalize a rodada. Se a quantidade divergir, outra pessoa com perfil Operador faz a recontagem. O administrador pode criar essas contas em **Usuários e acessos**.
6. Um administrador ou gestor independente revisa a nota e registra a quantidade aceita de cada linha, com justificativa. Somente as embalagens aceitas são convertidas em saldo físico no recebimento.
7. Em **Estoque → Armazenagem**, leia a origem, o EAN, o lote, a quantidade em unidades e a etiqueta de destino. O sistema verifica capacidade, restrições e conservação. Para movimentação parcial, a tarefa fica aberta pelo restante.
8. Em **Qualidade**, confira bloqueios e registros de conservação. A decisão do farmacêutico sobre um bloqueio não remove outras restrições. Uma leitura normal posterior não libera o lote por conta própria.

### Perfis

| Perfil | Permissões |
| --- | --- |
| Administrador de rede da demonstração | Administra empresas e filiais da organização e possui perfil Administrador nas suas filiais. |
| Administrador | Administra acessos, estrutura, estoque e compras. Define o CNPJ destinatário e aprova compras. |
| Gestor | Gerencia depósitos, catálogo, parceiros, pedidos, importação, aceite, armazenagem e bloqueios. |
| Operador | Faz a conferência cega e a armazenagem. Não recebe os totais esperados da nota ou do pedido. |
| Farmacêutico | Revisa fichas farmacêuticas, registra medições, bloqueia lotes e registra decisões de liberação. |
| Consulta | Visualiza a estrutura, o catálogo e o estoque. |

O cadastro público está desativado. O histórico exibe até 100 eventos da unidade de trabalho. Os eventos de acesso ficam visíveis apenas ao administrador. As tabelas administrativas usam o esquema privado `farmacia`. O navegador acessa a API do Next.js, que valida sessão, filial e ação no servidor antes de consultar o banco.

## Ambiente reproduzível

Validação local com Node.js 24, npm 11, Docker Desktop com contêineres Linux e PostgreSQL 17 via Supabase CLI. As dependências estão fixadas no arquivo de bloqueio. As portas 3000, 54321 e 54322 precisam estar disponíveis. A instalação inicial baixa pacotes e imagens Docker.

```powershell
npm.cmd ci
npm.cmd run db:start
npm.cmd run dev
```

O comando de banco aplica as migrações pendentes, configura `.env.local` com chaves locais de servidor e prepara duas organizações fictícias em uma base nova. Repetir a preparação preserva os cadastros. Não versione ou compartilhe esse arquivo. Para reproduzir do zero sem alterar a instalação existente, use uma cópia em um ambiente Docker limpo e execute os três comandos acima.

Para encerrar, use Ctrl+C na janela do servidor e `npm.cmd run db:stop` no diretório do projeto. Esse comando conserva os dados locais. Para iniciar a versão compilada, execute `npm.cmd run build` com o servidor parado e depois `npm.cmd start`.

### Verificação

Com o banco preparado, use os comandos abaixo. O Playwright reutiliza o servidor em 127.0.0.1 ou inicia um temporário. A bateria cria e remove sua própria organização de teste e usa apenas os serviços locais.

```powershell
npx.cmd playwright install chromium --only-shell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

### Limites

O catálogo, as embalagens, as fichas de produtos e os parceiros são compartilhados na organização. Documentos, saldos, medições e bloqueios são separados por filial. O perfil Farmacêutico é uma permissão fictícia de teste. Nenhuma decisão profissional foi homologada.

O importador local aceita XML UTF-8 de NF-e com até 1 MB e até 100 linhas. Compara CNPJ, chave, unidade comercial, GTIN, preço e quantidade inteira com um pedido. Não valida assinatura, protocolo ou regularidade fiscal. Conversões ambíguas, arquivos sem GTIN ou divergências cadastrais exigem revisão. A validade somente com mês e ano é preservada, mas precisa de tratamento futuro para liberação. A segregação por bloqueio é lógica e não substitui a retirada física pela equipe.

Para preparar a amostra em uma instalação local nova, com o servidor iniciado e a filial Centro intacta, forneça a senha local do administrador na variável temporária `NOTZ_DEMO_PASSWORD` e execute `node scripts/demo.mjs`. A primeira execução cria um operador de conferência com senha aleatória exibida no terminal. Após a preparação, executar de novo testa a reimportação da nota. Remova a variável da sessão após o uso.

O envio ao fornecedor é um estado interno. Balcão, vendas, caixa e devoluções funcionam em demonstração. Os pagamentos e a autorização fiscal no fluxo local são simulados. A impressão térmica gera um cupom de demonstração. Use somente dados fictícios.
