# Plano — funcionalidades de Leads

> **Ponto de retomada — 11/12/2026.** F1, F2a e F2b foram validadas e commitadas.
> A próxima entrega é **Grid/Kanban de Leads com datas reais** (§3.2); a fonte das datas,
> o desempate e o tratamento de cards sem data estão em D12. O quadro da §5 registra
> o que foi entregue. A §3 e os critérios da §4 descrevem o escopo desejado, inclusive o que falta.

## 1. Objetivo

Evoluir o fluxo de Leads para permitir cadastro e acompanhamento de potenciais
clientes em uma grade/Kanban, com alteração visível de status, histórico e tempo
em cada fase, tarefas e comunicação contextualizadas, e conversão para
oportunidade. A operação deve manter a empresa e o contato criados na conversão
corretamente associados à oportunidade.

Este plano não presume autenticação, integração com serviços de mensagens,
notificações, nem uma decisão final sobre como a régua de fases se relaciona ao
pipeline de oportunidades.

## 2. Estado atual verificado

| Área | Comportamento atual no código |
|---|---|
| Cadastro | `src/components/lead-form.tsx` tem dados da empresa, contato opcional, qualificação comercial e Comunicação. Não há campo Proprietário. Existem listas de referência editáveis para setor, segmento, cidade, país, cargo e origem. |
| Listagem | `src/components/leads-view.tsx` apresenta linhas em lista, busca e filtros de status. Não há Kanban nem edição de status pela listagem; há ação para abrir a edição. |
| Status | O seletor segue `src/lib/lead-status.ts`. Desqualificar exige motivo; `Qualificado` só é gravado pela conversão. |
| Histórico e duração | `lead_status_history` registra as mudanças. `GET /api/leads/{id}/history` expõe o histórico; a régua e os dias por fase ainda não aparecem na ficha. |
| Tarefas | A tela geral permite criar, editar, concluir e cancelar tarefas de empresa, contato, oportunidade ou Lead. A integração na ficha do Lead ainda não existe. |
| Comunicação | O formulário grava texto de histórico, tipo de interação e data/hora da próxima interação. Isso não envia e-mail/WhatsApp e não cria automaticamente uma tarefa. |
| Conversão | `POST /api/leads/{id}/convert` aceita Lead ativo não qualificado, inclusive `Desqualificado`, respeitadas as pré-condições de contato. Cria empresa, contato e oportunidade, promove o Lead e registra o histórico na mesma transação, preservando o motivo anterior quando aplicável. |
| Interface de conversão | Na edição há uma seção de conversão depois do formulário principal, com nome da oportunidade, valor e horas; não é modal e não se abre ao escolher `Qualificado`. A ação redireciona à listagem de oportunidades após sucesso. |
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
- **Proprietário (adiado):** identificar a pessoa responsável pelo Lead quando
  houver um modelo de identidade; não inferir um “usuário atual”.

Obrigatoriedades, opções e validações de domínio devem ser revisadas contra a
especificação separada e confirmadas antes da implementação. O campo
Proprietário ainda precisa de decisão sobre obrigatoriedade, possibilidade de
alteração, busca por opções e se é apenas texto ou referência futura a usuário.

### 3.2 Grid/Kanban

Evoluir a listagem atual com as apresentações Grid e Kanban. Os campos e
comportamentos abaixo são requisitos; permanecem abertas apenas as decisões de
apresentação e ordenação explicitadas em §8.

- **Grid:** apresentar nome fantasia, contato, última atualização, status e
  Proprietário/responsável. O nome da empresa deve ser clicável para abrir a
  ficha; também deve haver uma ação para abrir/editar a ficha que apareça ao
  passar o mouse sobre a linha, sem depender exclusivamente do hover (deve
  continuar disponível por teclado e toque).
- **Kanban:** organizar as colunas pelos seis status definidos na especificação:
  `Novo`, `Em contato`, `Qualificando`, `Qualificado`, `Reunião agendada` e
  `Desqualificado`. Cada card deve apresentar empresa, contato, data do último
  contato e data da reunião.
- No Kanban, ordenar cronologicamente pela data da reunião/atividade, da mais
  antiga para a mais distante. A escolha exata da data de referência quando
  houver reunião e atividade, ou nenhuma das duas, precisa ser definida (D12);
  não inventar data nem substituir ausência por uma ordem cronológica fictícia.
- Permitir busca e filtros para encontrar leads e acompanhar seus status.
- Oferecer mudança de status pela grid, com controle dropdown acessível e
  claramente rotulado; preservar confirmação/formulário específico quando uma
  mudança exigir dados adicionais.
- Incluir `Qualificado` como opção acionável no dropdown: ao escolhê-la, abrir o
  modal de conversão, em vez de gravar o status diretamente.
- Ao escolher `Desqualificado`, solicitar e registrar um motivo da lista exata
  da especificação atual: `Orçamento`, `Prazo`, `Sem Resposta`, `Fechado com o
  Concorrente`, `Optou por Solução Interna`, `Sem Capacidade de Entrega` ou
  `Dados Inválidos`. Não permitir concluir essa transição sem motivo.
- Definir se Grid e Kanban serão modos simultâneos/alternáveis e qual será a
  vista inicial; manter os campos requeridos acima em qualquer apresentação
  aprovada.
- Preservar estados de carregamento, vazio e erro, contagem, navegação por
  teclado e nomes acessíveis, conforme `docs/padrao-visual.md`.

A referência visual fornecida mostra uma grade/listagem e dropdowns. Embora
`Qualificado` não apareça no dropdown da referência, deve estar disponível como
opção: escolhê-lo inicia a conversão e não grava o status diretamente. A
especificação de domínio lista os seis estados e sete motivos de desqualificação
acima; a interface deve seguir esses valores.

### 3.3 Status, régua e histórico de duração

- Disponibilizar alteração de status tanto pelo dropdown da grid quanto pela
  régua horizontal segmentada no topo do formulário de Lead.
- Exibir na régua os dias associados a cada fase/status, conforme a referência
  visual. Ainda é necessário definir como contar dias, o tratamento de
  transições repetidas, fases sem histórico prévio e se a duração é calendário
  ou dias úteis.
- Usar o histórico ordenado já persistido pela F1 como base para a duração por
  fase; os eventos não identificam um autor autenticado.
- Mostrar o histórico e os tempos na interface sem depender somente de cor.
- Manter a associação temporal correta: em conversões de fuso, datas civis não
  devem ser tratadas como instantes.

**Qualificado:** pode ser escolhido a partir de qualquer status atual, inclusive
`Desqualificado`, tanto no dropdown da grid como pela régua no topo do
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
  Também incluir essas tarefas na listagem geral de tarefas. A referência exata
  usada para definir “mais recentes” (criação ou data da interação) precisa ser
  confirmada (D13).
- Exibir os mesmos estados da tela geral: `Agendada`, `Atrasada`, `Concluída` e
  `Cancelada`. A regra de atraso e a unidade da duração estão definidas (D14 e D16).
- Preservar a distinção entre atividade futura (tarefa) e registro de contato
  passado (histórico/comunicação), evitando duplicar a agenda e o histórico.
- Usar o contexto `lead` já disponível antes da conversão, sem criar conta ou
  contato. O tratamento dessas tarefas após converter é uma questão separada (D6).
- Nesta etapa, “Comunicação” refere-se aos campos e registros internos do CRM.
  Envio real de e-mail/WhatsApp, sincronização externa e notificações não estão
  especificados nem são comportamento existente.

### 3.5 Conversão para oportunidade

Quando o usuário escolher `Qualificado`, abrir um **modal com o formulário de
criação da oportunidade**; não manter uma ação de conversão no rodapé da ficha.
O formulário deve solicitar os dados de oportunidade necessários ao contrato
existente e permitir correção de validação sem descartar o que foi preenchido.

Comportamento requerido:

1. Permitir escolher `Qualificado` a partir de qualquer status atual, inclusive
   `Desqualificado`, pelo dropdown da grid ou pela régua no topo do formulário;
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

O repositório atual já converte em transação, cria empresa antes do contato e
oportunidade, e usa as FKs para assegurar a associação empresa/contato. A
interface ainda precisa adotar o modal; a API já aceita as origens previstas.
Dados de tarefa e o que da Comunicação é transferido para a oportunidade
precisam de decisão própria; não presumir envio ou cópia adicional.

## 4. Critérios de aceitação

1. A ficha cria e edita os campos de escopo acordados, incluindo Proprietário,
   sem inventar uma identidade autenticada.
2. A Grid apresenta nome fantasia, contato, última atualização, status e
   Proprietário/responsável; o nome da empresa abre a ficha e a ação de
   abrir/editar é alcançável por mouse, teclado e toque.
3. O Kanban tem colunas para os seis status da especificação e cards com empresa,
   contato, data do último contato e data da reunião. A ordenação aprovada segue
   a regra cronológica da reunião/atividade, da mais antiga para a mais distante,
   incluindo tratamento definido para datas ausentes ou conflitantes.
4. As mudanças de status são acessíveis pela Grid e pela régua do topo da ficha.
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
   `Desqualificado`, pelo dropdown da grid ou pela régua abre o modal do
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
| Grid/Kanban | Próxima | Integrar atividades reais aos cards e implementar os controles de status (§3.2; D4 e D12). |
| Ficha do Lead | Pendente | Régua, histórico visível e dias por fase; criação e lista de tarefas na Comunicação, abaixo do Histórico de Contato. |
| Modal de conversão | Pendente | Ligar Grid e régua à API existente, com cancelamento e erros sem perda dos valores. |
| Proprietário do Lead e Responsável da tarefa | Adiados | Sem atribuição provisória enquanto não houver identidade confiável. |
| Validação integrada | Pendente | Validar os fluxos entre as telas após a integração. |

**Última validação da F2b:** 1.978 testes passaram e 103 foram pulados; a integração
com PostgreSQL real não foi executada. Cobertura: 87,72% de instruções, 84,35% de
ramificações, 83,49% de funções e 89,43% de linhas. Lint, build e `git diff --check` passaram.

Ao entregar cada etapa, atualizar este quadro com o escopo validado, commits,
pendências e próximo ponto de retomada. Alterações nas regras também devem constar
na [especificação de domínio](./especificacao-dominio-lead.md).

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

- **Conversão na interface:** a API já permite converter a partir de `Desqualificado`;
  `lead-form.tsx` ainda só exibe a seção para `Em contato` e `Qualificando`.
- **Régua possivelmente do pipeline errado:** a referência horizontal segmentada
  parece apresentar fases do pipeline de oportunidades, enquanto a tela é de
  Leads. Reutilizar os status de oportunidade sem confirmação misturaria dois
  ciclos de vida.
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
| **D2** | A régua mostra status do Lead ou etapas do pipeline de oportunidade? | Referência recebida parece de oportunidade. Confirmar fases e ordem; o controle de status no topo da ficha é requisito. |
| **D3** | Como contar e exibir duração? | Dias corridos ou úteis; dia de entrada/saída; status reentrado; fuso/virada de dia; históricos antigos sem timestamps de transição. |
| **D4** | Como apresentar Grid e Kanban? | Ambos são requisitos. Definir vista inicial, alternância, persistência da preferência e adaptação responsiva; os campos da Grid e do card e colunas do Kanban já estão especificados em §3.2. |
| **D5** | Proprietário | Campo adiado; não implementar nome livre como substituto de identidade. |
| **D6** | Vínculo da tarefa ao Lead | Implementado via `context: { type: "lead", id }`. Falta definir o tratamento do vínculo após a conversão. |
| **D7** | Qual comportamento da próxima interação da Comunicação em relação à tarefa? | Criar tarefa é uma ação explícita pelo botão **Criar Tarefa**; não criar/atualizar tarefa implicitamente ao preencher a próxima interação. Se for necessária sincronização ou associação entre os campos, definir regra para evitar duplicidades. |
| **D8** | O que significa “Comunicação” além do histórico interno? | Confirmar se envolve apenas registro de canal/histórico ou envio/integradores; integração externa não existe no comportamento inspecionado. |
| **D9** | Que campos do formulário de oportunidade serão obrigatórios no modal? | Atual seção atual tem nome, valor e horas; o formulário existente de oportunidade tem campos adicionais. Definir reaproveitamento e validação. |
| **D10** | Que dados do Lead são copiados para oportunidade, empresa, contato ou tarefa? | Confirmar transferência de Comunicação, qualificação, Proprietário e próxima interação; evitar cópia implícita de dados ou duplicação de atividades. |
| **D11** | Que destino após conversão? | Permanecer na ficha, abrir oportunidade recém-criada ou ir para a listagem; o fluxo atual navega para `/oportunidades`. |
| **D12** | Qual data rege a ordenação dos cards Kanban? | A ordem cronológica mais antiga → mais distante e os campos de data da reunião/último contato são requisitos. Decidir qual data usar quando ambas existirem, como desempatar e onde colocar cards sem data; confirmar também a fonte dos campos de data exibidos. |
| **D13** | Como definir “mais recentes primeiro” na lista de tarefas da ficha? | Manter a ordem mais recente → mais antiga; decidir se “recente” significa criação da tarefa ou data/hora da interação. |
| **D14** | Atraso | Implementado: somente `Agendada` com `scheduled_at` anterior ao instante atual aparece como `Atrasada`. Comparação por instante UTC; exibição em São Paulo. |
| **D15** | Responsável da tarefa | Campo adiado enquanto não houver identidade confiável. |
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
