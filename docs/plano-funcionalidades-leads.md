# Plano — funcionalidades de Leads

> **Ponto de retomada — 13/12/2026.** F1, F2a, F2b, Grid/Kanban e ficha/fluxos
> abrangidos pela validação manual foram aceitos pela usuária. Grid e Kanban
> exibem status somente leitura e cards/registros abrem a ficha; alterações e
> modal de qualificação/conversão são acessados pela régua. D4 e D12 foram aprovadas;
> as regras estão em §3.2.
> A **ficha do Lead** foi implementada; D2/D3/D6/D13 foram aprovadas, mas a
> usuária confirmou manualmente o comportamento da ficha e fluxos: régua/status,
> modal de qualificação, criação/listagem de tarefas e comportamento visual dos
> modais. Esse aceite não cobre itens não mencionados. Em confirmação posterior,
> a usuária informou que uma conversão bem-sucedida funcionou como esperado:
> nome obrigatório, valor/horas opcionais, campos restantes vazios/padrão e
> navegação para `/oportunidades` (D9/D11). Também foram confirmadas as regras
> de cancelamento, validação e prevenção de duplicidade em §3.5 e §4; isso não
> equivale a aceite manual desses cenários.
> Em confirmação posterior (13/12/2026), a usuária converteu manualmente um Lead
> com origem `Outro` e confirmou `Outro — detalhe` no campo Empresa; também
> confirmou que o job remoto do GitHub Actions passou. Não há run ID nem data
> exata registrados. D10 e a validação remota ficam confirmadas nesses limites.
> O quadro da §5 registra
> o que foi entregue. A §3 e os critérios da §4 descrevem o escopo desejado, inclusive o que falta.

## 1. Objetivo

Evoluir o fluxo de Leads para permitir cadastro e acompanhamento de potenciais
clientes em uma grade/Kanban, com alteração visível de status, histórico e tempo
em cada fase, tarefas e comunicação contextualizadas, e conversão para
oportunidade. A operação deve manter a empresa e o contato criados na conversão
corretamente associados à oportunidade.

Este plano não presume autenticação, integração com serviços de mensagens,
notificações ou integração da régua com o pipeline de oportunidades.

## 2. Estado atual verificado

| Área | Comportamento atual no código |
|---|---|
| Cadastro | `src/components/lead-form.tsx` tem dados da empresa, contato opcional, qualificação comercial e Comunicação. Não há campo Proprietário. Existem listas de referência editáveis para setor, segmento, cidade, país, cargo e origem. |
| Listagem | `src/components/leads-view.tsx` alterna Grid/Kanban, com busca e filtros. Grid inicia selecionada; ambas exibem status somente leitura e abrem a ficha pelo registro. A preferência não é persistida. |
| Status | O seletor segue `src/lib/lead-status.ts`. Desqualificar exige motivo; `Qualificado` só é gravado pela conversão. |
| Histórico e duração | `GET /api/leads/{id}/history` alimenta a régua e o histórico de passagens na ficha. |
| Tarefas | A ficha cria e lista tarefas por `GET /api/tasks?lead_id=…` e `POST /api/tasks`. A tela geral também permite editar, concluir e cancelar. |
| Comunicação | O formulário grava texto de histórico, tipo de interação e data/hora da próxima interação. Isso não envia e-mail/WhatsApp e não cria automaticamente uma tarefa. |
| Conversão | `POST /api/leads/{id}/convert` aceita Lead ativo não qualificado, inclusive `Desqualificado`, respeitadas as pré-condições de contato. Cria empresa, contato e oportunidade, promove o Lead e registra o histórico na mesma transação, preservando o motivo anterior quando aplicável. A oportunidade criada pelo modal recebe apenas nome, valor e horas; demais campos ficam vazios/padrão, sem cópia implícita da qualificação do Lead. |
| Interface de conversão | A régua da ficha abre o modal ao escolher `Qualificado`, com nome da oportunidade, valor e horas, preservando o contrato e o destino `/oportunidades`. Grid e Kanban têm status somente leitura. |
| Usuário atual | Não foi encontrado mecanismo de autenticação ou identidade atual confiável que permita atribuir Proprietário automaticamente. |

O schema ativo usa as tabelas `leads`, `companies`, `contacts`, `opportunities`
e `tasks`. A terminologia `clients` usada em partes da especificação de domínio
é histórica e não deve ser interpretada como confirmação de que esse é o nome
físico atualmente usado.

## 3. Escopo funcional desejado

### 3.1 Cadastro e edição do Lead

Manter o cadastro de Lead separado do cadastro de empresa/contato: o Lead é a
prospecção ainda não convertida. O formulário deve preservar os agrupamentos e
campos funcionais já descritos em `docs/especificacao-dominio-lead.md`:

- **Empresa:** razão social, nome fantasia, CNPJ, setor, segmento, faixa de
  faturamento, faixa de funcionários, endereço, site, descrição e origem.
- **Contato:** nome, sobrenome, e-mail, telefone, cargo e endereço quando
  diferente do endereço da empresa. O contato pode estar ausente no cadastro,
  mas a conversão exige nome e e-mail válido, conforme a especificação de domínio.
- **Qualificação comercial:** solução desejada, dor identificada, prioridade,
  previsão de prazo, budget e itens BANT.
- **Comunicação:** histórico, tipo/canal da interação e próxima data/hora.
- **Proprietário (adiado):** identificar a pessoa responsável somente quando
  houver usuários e identidade confiável; não inferir usuário nem aceitar
  identidade livre/fictícia.

Obrigatoriedades, opções e validações de domínio seguem a especificação separada.
Proprietário/Responsável permanecem adiados até existir identidade confiável;
não se implementa atribuição por texto livre ou fictício.

### 3.2 Grid/Kanban

Evoluir a listagem atual com as apresentações Grid e Kanban. Os campos e
comportamentos abaixo são requisitos; permanecem abertas apenas as decisões de
apresentação e ordenação explicitadas em §8.

- **Grid:** apresentar nome fantasia, contato, última atualização, status e
  Proprietário/responsável. O nome da empresa deve ser clicável para abrir a
   ficha. A linha também abre a edição por clique/toque, sem interferir no
   dropdown de status; o link da empresa permanece acessível por teclado.
   Por ajuste solicitado pelo usuário, não há botão de lápis redundante na Grid.
- **Kanban:** organizar as colunas pelos seis status definidos na especificação:
  `Novo`, `Em contato`, `Qualificando`, `Qualificado`, `Reunião agendada` e
  `Desqualificado`. Cada card deve apresentar empresa, contato, data do último
  contato e data da reunião.
- No Kanban, ordenar cronologicamente pela data da reunião/atividade, da mais
  antiga para a mais distante, conforme a decisão D12 registrada abaixo;
  não inventar data nem substituir ausência por uma ordem cronológica fictícia.
- Permitir busca e filtros para encontrar leads e acompanhar seus status.
- Por ajuste posterior solicitado pelo usuário, Grid e Kanban exibem status
  somente leitura: a pessoa abre a ficha para alterá-lo pela régua.
- Incluir `Qualificado` como opção acionável na régua da ficha: ao escolhê-la,
  abrir o modal de conversão, em vez de gravar o status diretamente.
- Ao escolher `Desqualificado`, solicitar e registrar um motivo da lista exata
  da especificação atual: `Orçamento`, `Prazo`, `Sem Resposta`, `Fechado com o
  Concorrente`, `Optou por Solução Interna`, `Sem Capacidade de Entrega` ou
  `Dados Inválidos`. Não permitir concluir essa transição sem motivo.
- Grid e Kanban são alternáveis, com Grid inicial e filtros compartilhados,
  conforme D4; manter os campos requeridos para cada apresentação.
- Preservar estados de carregamento, vazio e erro, contagem, navegação por
  teclado e nomes acessíveis, conforme `docs/padrao-visual.md`.

**D4 e D12 aprovadas nesta entrega:**

- Grid inicial, alternância com Kanban e filtros compartilhados; sem persistir
  preferência. Por ajuste solicitado pelo usuário, Kanban mantém as seis colunas
  lado a lado, com largura legível e rolagem horizontal dentro do quadro em
  qualquer largura de tela; o quadro recebe foco por teclado.
- `next_activity_at`: menor `scheduled_at` das tarefas `Agendada` vinculadas
  explicitamente ao contexto `lead`, incluindo atrasadas.
- `meeting_at`: menor `scheduled_at` das tarefas `Agendada` dos tipos `Reunião`
  ou legado `compromisso`, também incluindo atrasadas.
- Concluídas/canceladas e tarefas de outros contextos não entram no resumo.
  Comunicação (`next_interaction_date/time`) não serve como fallback.
- Dentro de cada status, ordenar pelo menor instante entre atividade e reunião,
  crescente; sem data ao final. Desempatar por nome fantasia (razão social como
  fallback), em português, e depois ID.
- Exibir instantes no fuso `America/Sao_Paulo`. Não converter os campos civis
  da Comunicação nem inventar hora para eles.
- Último contato aparece como **Não registrado**: não há instante estruturado
  que comprove contato realizado. Não inferir de `updated_at`, `contact_history`
  nem de `scheduled_at` de tarefa concluída; capturá-lo fica fora desta etapa.
- Proprietário segue adiado e aparece como **Não disponível**, sem pessoa fictícia.
- Na Grid e no Kanban há apenas texto de status. A régua da ficha oferece
  transições permitidas e a solicitação `Qualificado`. Lead já qualificado é
  terminal. Desqualificação abre diálogo com motivo obrigatório; conversão
  abre modal sem mudar o status antecipadamente.

A referência visual fornecida mostra uma grade/listagem e dropdowns; o pedido
posterior de status somente leitura nas duas vistas prevalece. `Qualificado`
permanece disponível na régua da ficha para iniciar a conversão. A
especificação de domínio lista os seis estados e sete motivos de desqualificação
acima; a interface deve seguir esses valores.

### 3.3 Status, régua e histórico de duração

- Disponibilizar alteração de status pela régua horizontal segmentada no topo
  do formulário de Lead, não pelas vistas da listagem.
- D2/D3 aprovadas: seis status na ordem do Kanban. Contar viradas de data em
  São Paulo, até a saída ou hoje (mesmo dia = 0), parando na conversão.
  Somar reentradas, detalhar cada passagem e exibir “—” sem registro.
  Indicar histórico parcial sem estimar períodos anteriores.
- Usar o histórico ordenado já persistido pela F1 como base para a duração por
  fase; os eventos não identificam um autor autenticado.
- Mostrar o histórico e os tempos na interface sem depender somente de cor.
- Manter a associação temporal correta: em conversões de fuso, datas civis não
  devem ser tratadas como instantes.

**Qualificado:** pode ser escolhido a partir de qualquer status atual, inclusive
`Desqualificado`, pela régua no topo do
formulário. A escolha abre o modal de conversão; o status só é persistido após
sucesso. Cancelar restaura exatamente o status anterior e, quando aplicável, o
motivo de desqualificação anterior. Em conversão bem-sucedida a partir de
`Desqualificado`, o motivo permanece como histórico do Lead. Se o schema exigir
limpar o campo que representa o motivo no estado ativo, capturar/persistir o
motivo no histórico antes dessa limpeza, na mesma transação da conversão. A
representação física desse histórico é uma decisão técnica, não uma pendência
sobre a regra funcional.

### 3.4 Tarefas e Comunicação

- Na seção **Comunicação** da ficha do Lead, oferecer o botão **Criar Tarefa**.
  A criação deve permitir:
  - Empresa exibida com o nome da empresa do Lead e travada para edição;
  - assunto e descrição multilinha;
  - responsável preenchido automaticamente e editável. Esse preenchimento
    depende de uma identidade atual confiável, que o sistema ainda não possui;
    até existir, não presumir usuário nem atribuir uma pessoa fictícia;
  - tipo entre `Tarefa`, `Ligar`, `Reunião`, `Almoço`, `Visita` e `WhatsApp`,
    cada opção acompanhada de ícone;
  - data e hora da próxima interação e duração;
  - ações **Salvar** e **Cancelar** para concluir ou abandonar a criação.
- A criação deve ser explícita: preencher a próxima interação da Comunicação
  não cria nem atualiza tarefa automaticamente, salvo decisão futura em
  contrário. Distinguir a ação **Cancelar** do formulário de criação (descarta
  a criação não salva) da ação de cancelar uma tarefa já existente (altera o
  estado da tarefa).
- No formulário do Lead, mostrar as tarefas abaixo do **Histórico de Contato**,
  em ordem das mais recentes para as mais antigas e em uma área com rolagem.
  Também incluir essas tarefas na listagem geral de tarefas. D13 aprovada:
  na ficha, usar criação decrescente e desempatar por ID decrescente.
- Exibir os mesmos estados da tela geral: `Agendada`, `Atrasada`, `Concluída` e
  `Cancelada`. A regra de atraso e a unidade da duração estão definidas (D14 e D16).
- Preservar a distinção entre atividade futura (tarefa) e registro de contato
  passado (histórico/comunicação), evitando duplicar a agenda e o histórico.
- Usar o contexto `lead` já disponível antes da conversão, sem criar conta ou
  contato. Após converter, manter o vínculo original sem duplicação (D6 aprovada).
- Nesta etapa, “Comunicação” refere-se aos campos e registros internos do CRM.
  Envio real de e-mail/WhatsApp, sincronização externa e notificações não estão
  especificados nem são comportamento existente.

### 3.5 Conversão para oportunidade

Quando o usuário escolher `Qualificado`, abrir um **modal com o formulário de
criação da oportunidade**; não manter uma ação de conversão no rodapé da ficha.
O formulário deve solicitar os dados de oportunidade necessários ao contrato
existente e permitir correção de validação sem descartar o que foi preenchido.
**D9 aprovada (13/12/2026):** manter o modal atual, sem expandir campos: nome
da oportunidade obrigatório; valor e horas opcionais. Empresa e contato são
gerados a partir do Lead persistido; demais campos da oportunidade ficam vazios
ou com os padrões (`BRL`, `Em andamento`, data de abertura). **D11 aprovada:**
após sucesso, ir à listagem `/oportunidades`. A usuária confirmou que uma
conversão bem-sucedida funcionou como esperado com esses campos e destino.
Também confirmou as regras a seguir; essa confirmação define o comportamento,
mas não constitui aceite manual de cada cenário:

Comportamento requerido:

1. Permitir escolher `Qualificado` a partir de qualquer status atual, inclusive
   `Desqualificado`, pela régua no topo do formulário;
   abrir o modal como consequência dessa escolha.
2. Não persistir `Qualificado` nem criar empresa, contato ou oportunidade antes
   de a conversão ser confirmada com sucesso.
3. Em **cancelamento**, fechar o modal, restaurar exatamente o status anterior
   e, se a origem era `Desqualificado`, preservar também o motivo anterior; não
   deixar registros parciais.
4. Em **erro de validação**, manter o modal aberto e os valores digitados para
   correção; mostrar erros de campo junto aos controles, conforme o padrão
   visual, e preservar os demais valores.
5. Em **sucesso**, criar empresa, contato e oportunidade, associá-los
   corretamente e manter o Lead em `Qualificado`.
6. Executar a criação e a atualização do Lead atomicamente; em falha, fazer
   rollback para que não sobrem empresa, contato, oportunidade ou status
   parcialmente gravados.
7. Evitar conversão duplicada se houver envio repetido ou conflito de estado.

**Regras confirmadas para esses cenários:** cancelar fecha o modal e restaura
status e motivo anteriores sem persistir registros ou transição parcial; erro
de validação mantém modal e valores, com erros junto aos campos; reenvio ou
conflito de estado não cria segunda conversão. Em caso de origem
`Desqualificado`, o motivo permanece no histórico quando a conversão tem sucesso.

O repositório atual já converte em transação, cria empresa antes do contato e
oportunidade, e usa as FKs para assegurar a associação empresa/contato. A
interface usa o modal; a API aceita as origens previstas. As tarefas ficam no
Lead. Não presumir envio ou cópia adicional da Comunicação.

## 4. Critérios de aceitação

1. A ficha cria e edita os campos de escopo acordados; Proprietário fica adiado
   até haver usuários e identidade confiável, sem atribuição livre ou fictícia.
2. A Grid apresenta nome fantasia, contato, última atualização, status e
    Proprietário/responsável; a linha abre a ficha por mouse/toque e o link da
    empresa permite edição por teclado, sem botão de lápis redundante.
3. O Kanban tem colunas para os seis status da especificação e cards com empresa,
   contato, data do último contato e data da reunião. A ordenação aprovada segue
   a regra cronológica da reunião/atividade, da mais antiga para a mais distante,
   incluindo tratamento definido para datas ausentes ou conflitantes.
4. Grid e Kanban apenas exibem status; mudanças são acessíveis pela régua do topo da ficha.
   Selecionar `Desqualificado` requer um motivo dentre os sete valores da
   especificação, e o motivo é preservado conforme o domínio.
5. O usuário consegue consultar o histórico de mudanças e dias por fase, com
   regras de cálculo explicitadas e sem distorções de fuso.
6. **Criar Tarefa** na Comunicação abre o formulário com empresa do Lead travada,
   assunto, descrição multilinha, responsável editável com preenchimento
   automático somente quando houver identidade confiável, tipos e ícones
   especificados, data/hora e duração. Salvar cria a tarefa; cancelar a criação
   não deixa registro.
7. As tarefas do Lead aparecem abaixo do Histórico de Contato, mais recentes
   primeiro e com rolagem, e também na listagem geral. Tarefas existentes podem
   ser concluídas, editadas ou canceladas; cancelar uma tarefa existente não é
   tratado como cancelar a criação.
8. Estados Agendada/Atrasada/Concluída e regra de atraso são cobertos; a regra
   temporal acordada não altera a distinção entre tarefa futura e histórico de
   contato passado.
9. A associação Lead–tarefa e o comportamento na conversão preservam vínculos
   válidos sem criar empresa/contato antes da conversão, salvo decisão de domínio
   explícita. A Comunicação não cria envios externos nem tarefas implicitamente.
10. Escolher `Qualificado` a partir de qualquer status atual, inclusive
   `Desqualificado`, pela régua abre o modal do
   formulário de oportunidade.
11. Cancelar fecha o modal e restaura exatamente o status anterior; se era
   `Desqualificado`, preserva também o motivo anterior, sem persistir partes da
   conversão.
12. Erros de validação mantêm o modal, valores preenchidos e contexto para
   correção, com mensagem textual associada aos campos.
13. Sucesso cria oportunidade associada à empresa e ao contato corretos e deixa
   o Lead `Qualificado`; tentativas repetidas não criam duplicatas.
14. Se a conversão partir de `Desqualificado`, o motivo permanece como histórico
   do Lead após o sucesso. Se for necessário limpar o motivo do estado ativo por
   restrição do schema, seu snapshot é persistido no histórico antes da limpeza,
   atomicamente com a conversão.
15. A implementação segue `docs/padrao-visual.md`, inclusive responsividade,
    carregamento/vazio/erro, acessibilidade e padrão de erro nos campos.
16. Testes automatizados cobrem, além dos fluxos existentes, grid/Kanban,
    seleção de motivo e transições de status; criar/salvar/cancelar tarefa,
    edição/conclusão/cancelamento de tarefa existente, listagem na ficha e geral,
    ordenações e casos-limite de data/estado; também conversão, erros e
    cancelamento, conforme `AGENTS.md`.

## 5. Acompanhamento da implementação

| Etapa | Situação | Entrega ou pendência |
|---|---|---|
| F1 — Histórico de status | Concluída | Schema e migrations SQLite 008 / PostgreSQL 002 (`05267a3`); registro transacional, consulta do histórico e conversão a partir de qualquer status não qualificado (`492dddc`). |
| F2a — Contexto das tarefas | Concluída | Vínculos nos dois bancos (`25775db`); API e repositórios (`43bad3c`). Cada tarefa criada pela API recebe um contexto na mesma transação. A obrigatoriedade não depende de FK circular. |
| F2b — Ciclo de vida e tela geral de tarefas | Concluída | Migrations SQLite 010 / PostgreSQL 004 (`343da9c`), validação, API e OpenAPI (`f18340f`), listagem e edição em `/tarefas` (`56856d6`). |
| Grid/Kanban | Aceite manual registrado (13/12/2026) | Usuária confirmou Grid/Kanban, status somente leitura e abertura da ficha pelo registro/card. D4/D12 aprovadas. |
| Ficha do Lead | Aceite manual registrado (13/12/2026) | Usuária confirmou ficha e fluxos abrangidos: régua/alteração de status, modal de qualificação, criação/listagem de tarefa e comportamento visual dos modais. D2/D3/D6/D13 aprovadas. |
| Modal de qualificação/conversão | Aceite manual da conversão bem-sucedida registrado (13/12/2026) | Usuária informou que a conversão concluída funcionou como esperado: nome obrigatório, valor/horas opcionais, demais campos vazios/padrão e navegação para `/oportunidades` (D9/D11). Cancelamento restaura status/motivo sem persistência parcial; validação mantém modal/valores e mostra erros; repetição/conflito não duplica registros. Relato manual cobre sucesso, não os demais cenários. Alterações locais precisam ser salvas antes da conversão. |
| Animação dos modais | Aceita visualmente no escopo da validação manual | Implementada em `342761b`, `a2e64bf`, com testes automatizados e respeito a `prefers-reduced-motion`; aceite visual manual dos modais informado pela usuária. |
| Grid responsiva (601–900px) | Aceite manual registrado no escopo da Grid | `be5c334`: células posicionadas para evitar sobreposição. A validação manual da Grid foi confirmada; não extrapolar para larguras ou cenários não mencionados. |
| Proprietário do Lead e Responsável da tarefa | Adiados | Aguardar usuários/identidade confiável; sem nome livre ou identidade fictícia. |
| PostgreSQL real e CI | Validação concluída | `npm run test:postgres`: 117 testes passaram inicialmente e 120 após D10, em container isolado PostgreSQL 17. A usuária confirmou que o job remoto do GitHub Actions passou; sem run ID ou data exata registrados. |

**Aceite manual (13/12/2026):** a usuária confirmou que a validação manual da
ficha e dos fluxos abrangidos está funcionando como esperado. O aceite inclui
Grid/Kanban com status somente leitura e abertura da ficha pelo registro/card;
régua e alteração de status; modal de qualificação; criação e listagem de tarefas;
e comportamento visual dos modais. Em confirmação posterior, informou que uma
conversão bem-sucedida funcionou como esperado: nome obrigatório, valor/horas
opcionais, demais campos vazios/padrão e navegação para `/oportunidades`
(D9/D11). As regras de validação, cancelamento e prevenção de duplicidade estão
confirmadas, mas o relato manual não atesta teste desses cenários. Proprietário/
Responsável seguem adiados até existirem usuários e identidade confiável, sem
atribuição por texto livre ou identidade fictícia.
PostgreSQL real validado localmente em 13/12/2026: `npm run test:postgres`
passou com 117 testes inicialmente e 120 após D10 em container isolado
PostgreSQL 17, incluindo testes reais dos repositórios e suíte de migrations.
O runner cria seu próprio serviço Docker.
Job remoto do GitHub Actions confirmado como aprovado pela usuária; sem run ID
ou data exata registrados.

**Validação técnica integrada reportada (12/12/2026):** os testes direcionados
passaram (473/473). `npm test`: 2.027 passaram e 104 foram pulados. `npm run
coverage`: 88,11% de statements, 84,93% de branches, 84,32% de functions e
89,80% de lines. Lint, build e `git diff --check` passaram. PostgreSQL não foi
executado porque `CRM_TEST_POSTGRES_URL` não estava disponível.

Os testes automatizados e a inspeção anterior que não chegou às telas (Electron
travado em `Page.enable`) não substituem o aceite manual registrado acima. O
aceite manual limita-se aos itens explicitamente confirmados; a conversão
bem-sucedida foi confirmada posteriormente, sem afirmar teste de validação,
cancelamento, repetição, outras origens ou cenários não citados.

**Validação técnica da ficha (11/12/2026, antes dos commits de animação e
responsividade):** `npm test` e `npm run coverage`:
2.018 testes passaram e 104 foram pulados. Cobertura: 88,06% de instruções,
84,87% de ramificações, 84,34% de funções e 89,76% de linhas. Lint, build e
`git diff --check` passaram. `tsc --noEmit --incremental false` apontou erros
em testes fora da alteração. SQLite em memória cobriu o vínculo após conversão;
PostgreSQL real não executado (`CRM_TEST_POSTGRES_URL` ausente). No Chromium
do Electron, com respostas fictícias, a ficha e os modais de tarefa e conversão
ficaram sem rolagem horizontal em 320, 600, 680, 900, 1100 e 1440px, com foco
dentro de cada modal ao abrir.

**Última validação da F2b:** 1.978 testes passaram e 103 foram pulados; a integração
com PostgreSQL real não foi executada. Cobertura: 87,72% de instruções, 84,35% de
ramificações, 83,49% de funções e 89,43% de linhas. Lint, build e `git diff --check` passaram.

**Validação técnica de Grid/Kanban (11/12/2026):** `npm test`: 2.004 testes
passaram e 104 foram pulados. `npm run coverage`: 87,92% de instruções,
84,59% de ramificações, 83,83% de funções e 89,62% de linhas; pisos preservados.
`npm run lint`, `npm run build` e `git diff --check` passaram. A execução
simultânea de teste/cobertura causou timeouts em testes antigos; a repetição
isolada da cobertura passou. Integração PostgreSQL real não executada
(`CRM_TEST_POSTGRES_URL` ausente); consultas SQLite testadas em memória e teste
equivalente PostgreSQL preparado. Checagem Chromium/Electron com respostas
fictícias de API: Grid e Kanban sem overflow da página/corte em 320, 600, 680,
900, 901, 1100 e 1440px; Kanban em linha única com rolagem horizontal até a
última coluna em todas essas larguras, conforme ajuste solicitado; modal nativo
aberto com foco interno. Barra de filtros ajustada para centralizar Status,
Grid/Kanban e contagem, com controles de 38px e foco visível; alturas e
alinhamento conferidos no Chromium. Não foram alterados dados
locais nem aplicadas migrations. Implementação validada pelo usuário; commits
separados por contexto registrados no quadro acima. Não foram criadas tags,
publicadas releases nem feito push.

**Ajuste de densidade da Grid:** cabeçalho único no padrão da lista de tarefas,
com Razão social, Nome fantasia, Contato, Status, Origem, Atualizado em e
Proprietário; sem rótulos repetidos nas linhas em desktop. Em até 900px, o
cabeçalho é ocultado e os rótulos acompanham os valores no layout responsivo.
Razão social e Nome fantasia são colunas clicáveis; o botão de lápis foi removido
da Grid, preservando navegação por teclado e clique na linha por link sobreposto.
No Kanban o resumo da empresa permanece compacto. No Chromium a linha mediu
88px em 1440px, com cabeçalho alinhado às células. O status da Grid é apenas
texto, sem dropdown ou abertura de modal; alterações exigem entrar no registro.
Atualização posterior: o Kanban também passou a exibir status somente leitura,
com navegação pelo card à ficha; os diálogos permanecem disponíveis pela régua.
Esta alteração ainda não teve validação visual em navegador.

Ao entregar cada etapa, atualizar este quadro com o escopo validado, commits,
pendências e próximo ponto de retomada. Alterações nas regras também devem constar
na [especificação de domínio](./especificacao-dominio-lead.md).

### Retomada para a próxima sessão

1. A validação local e o job remoto GitHub Actions foram confirmados; não há
   execução CI pendente de observação.
2. Proprietário/Responsável permanecem adiados até existirem usuários e
   identidade confiável; sem nome livre ou fictício.
   Captura de último contato real também não faz parte desta entrega. Manter Grid
   e Kanban com status somente leitura.

## 6. Dependências

- Revisão do usuário das decisões abertas antes de fechar schema e transições.
- Análise conjunta de `database/init.sql`, migrations existentes e dados atuais
  antes de qualquer migration.
- Alterações alinhadas aos contratos públicos dos repositórios e aos drivers
  SQLite e PostgreSQL; o Electron força SQLite.
- Compatibilidade com as restrições de `opportunities`, `tasks` e suas FKs
  compostas de empresa/contato.
- O formulário na ficha deve reutilizar o contexto `lead` da API de tarefas.
- Especificação de UX e acessibilidade conforme `docs/padrao-visual.md`.
- Testes automatizados obrigatórios; não reduzir os pisos de cobertura.
- A inclusão de Proprietário e Responsável depende de identidade confiável (D5 e D15).

## 7. Riscos e pontos de atenção

- **Conversão na ficha:** salvar alterações locais antes de confirmar a
  conversão, pois ela usa os dados persistidos.
- **Histórico sem dados retroativos:** a migration cria um registro inicial para
  os Leads existentes. Não inferir dele transições anteriores que nunca foram registradas.
- **Autoria:** um campo de texto de Proprietário não prova quem alterou status;
  sem autenticação, não atribuir eventos de auditoria a uma pessoa atual.
- **Tarefas:** ao integrar a ficha e a conversão, preservar os vínculos já criados
  com o contexto `lead`.
- **Ordenação e datas:** Kanban combina reunião e atividade e tarefas podem ter
  data civil/hora. Definir prioridade entre datas, comportamento sem data e
  regra de fuso/atraso; não apresentar datas civis como instantes.
- **Transação de conversão:** os registros relacionados devem ser todos criados
  ou nenhum; considerar retries, concorrência, validações e comportamento
  idempotente.
- **Dados pessoais:** Comunicação, histórico e Proprietário podem conter dados
  pessoais em texto livre. Evitar exposição em logs, mensagens de erro e
  respostas desnecessárias; avaliar acesso, retenção e minimização.
- **Responsividade e densidade:** Kanban, dropdowns e régua segmentada podem
  gerar overflow em telas estreitas; respeitar breakpoints e alvos de toque do
  padrão visual.

## 8. Decisões e questões em aberto

| # | Pergunta | Alternativas / efeito |
|---|---|---|
| **D1** | A implementação seguirá integralmente a tabela de transições da especificação de domínio? | Os estados, as transições manuais conhecidas e a exigência de motivo ao desqualificar já estão definidos na especificação; confirmar apenas casos técnicos não cobertos sem alterar essas regras. |
| **D2** | Quais fases na régua? | Aprovado: seis status do Lead na ordem do Kanban (§3.2). |
| **D3** | Como contar e exibir duração? | Aprovado: dias corridos em São Paulo e soma das reentradas (§3.3). |
| **D4** | Como apresentar Grid e Kanban? | Aprovado: Grid inicial, alternância com filtros compartilhados, sem persistência da preferência; seis colunas lado a lado com rolagem horizontal restrita ao quadro em todas as larguras (§3.2). |
| **D5** | Proprietário | Confirmado: adiar até existirem usuários/identidade confiável; sem nome livre ou identidade fictícia. |
| **D6** | Vínculo da tarefa ao Lead | Aprovado: manter no Lead após conversão, sem duplicar. |
| **D7** | Qual comportamento da próxima interação da Comunicação em relação à tarefa? | Criar tarefa é uma ação explícita pelo botão **Criar Tarefa**; não criar/atualizar tarefa implicitamente ao preencher a próxima interação. Se for necessária sincronização ou associação entre os campos, definir regra para evitar duplicidades. |
| **D8** | Comunicação exige integração externa (e-mail/WhatsApp)? | Esta etapa é registro interno sem envio/sincronização; eventual integração fica como decisão futura, fora do escopo atual. |
| **D9** | Que campos do formulário de oportunidade serão obrigatórios no modal? | Aprovado (13/12/2026): manter nome obrigatório, valor e horas opcionais; empresa/contato vêm do Lead; demais campos de oportunidade vazios/padrão. Sem expandir o modal. |
| **D10** | Que dados do Lead são copiados para oportunidade, empresa, contato ou tarefa? | Resolvido (13/12/2026): copiar ao máximo os campos com correspondência direta para Empresa e Contato; `lead_source_id` resolve o nome em `companies.lead_source`, com `Outro — <detalhe>` quando a origem é Outro e há `lead_source_other` (sem duplicá-lo em outro campo). Origens regulares mantêm seu nome. Qualificação e Comunicação continuam somente no Lead, sem cópia para Empresa, Contato, Oportunidade ou Tarefa. Tarefas permanecem vinculadas ao Lead, sem mudança nem duplicação. Oportunidade segue D9. Mapeamento detalhado na especificação §7. |
| **D11** | Que destino após conversão? | Aprovado (13/12/2026): navegar para `/oportunidades` após sucesso. |
| **D12** | Qual data rege a ordenação dos cards Kanban? | Aprovado: menor instante de tarefa Agendada do Lead (inclui atrasadas); reunião inclui Reunião/compromisso. Comunicação não é fallback; sem data ao final; desempate por nome fantasia/razão social e ID. Último contato: Não registrado, sem inferência (§3.2). |
| **D13** | Como definir “mais recentes primeiro” na lista de tarefas da ficha? | Aprovado: criação decrescente. |
| **D14** | Atraso | Implementado: somente `Agendada` com `scheduled_at` anterior ao instante atual aparece como `Atrasada`. Comparação por instante UTC; exibição em São Paulo. |
| **D15** | Responsável da tarefa | Confirmado: adiar até existirem usuários/identidade confiável; sem nome livre ou identidade fictícia. |
| **D16** | Duração | Implementada como `duration_minutes`: estimativa opcional em minutos inteiros positivos, sem efeito no atraso. |

## 9. Referências consultadas

- `docs/especificacao-dominio-lead.md` — escopo e regras de domínio alinhados à
  atualização completa do usuário de 09/12/2026, que substitui decisões
  históricas conflitantes; documento de domínio revisado para refletir essa
  fonte de verdade. Este plano detalha a experiência, decisões de UX/técnicas
  ainda abertas e diferenças em relação ao código atual.
- `docs/padrao-visual.md` — regras obrigatórias de listagem, formulário,
  validação, acessibilidade e responsividade.
- `src/components/leads-view.tsx`, `src/components/lead-form.tsx`,
  `src/lib/lead-status.ts` — listagem, edição e transições atuais.
- `src/app/api/leads/[id]/route.ts`,
  `src/app/api/leads/[id]/convert/route.ts`,
  `src/lib/repositories/sqlite/lead-conversion.ts` — validação e conversão atuais.
- `database/init.sql` — tabelas e vínculos atuais de Leads, oportunidades e
  tarefas.
- `src/components/tasks-view.tsx`, `src/components/opportunities-view.tsx` —
  fluxos existentes de tarefas e oportunidades.
