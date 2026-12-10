# Plano — funcionalidades de Leads

> Status: **planejamento para revisão do usuário**. Este documento descreve o estado
> desejado e o comportamento verificado no código em 09/12/2026. Nenhum código,
> schema ou migration foi alterado como parte desta etapa.
>
> A atualização do usuário de 09/12/2026 é a fonte de verdade para esta feature.
> `docs/especificacao-dominio-lead.md` foi alinhada a ela; decisões históricas
> conflitantes foram substituídas. Este plano descreve a experiência desejada e
> diferencia-a do código atual.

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
| Status | Os status incluem `Novo`, `Em contato`, `Qualificando`, `Qualificado`, `Reunião agendada` e `Desqualificado`. No formulário, o seletor oferece as transições permitidas pelo domínio atual. `Qualificado` e `Desqualificado` não são destinos manuais segundo `src/lib/lead-status.ts`. |
| Histórico e duração | A tabela `leads` guarda o status atual e timestamps gerais (`created_at`, `updated_at`); não foi localizado histórico de transições nem duração por fase. |
| Tarefas | `tasks` exige empresa e contato já persistidos e seus vínculos correspondentes. A tela de tarefas não oferece associação direta a um Lead. |
| Comunicação | O formulário grava texto de histórico, tipo de interação e data/hora da próxima interação. Isso não envia e-mail/WhatsApp e não cria automaticamente uma tarefa. |
| Conversão | `POST /api/leads/{id}/convert` cria empresa, contato e oportunidade em transação. O repositório mantém as associações via `company_id`/`contact_id`, e o Lead passa a `Qualificado` apenas se a conversão terminar com sucesso. Hoje só aceita Leads em `Em contato` ou `Qualificando`. |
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
- **Proprietário:** adicionar um campo para identificar a pessoa responsável
  pelo Lead. Na ausência de autenticação, a alternativa implementável é nome
  livre informado no cadastro/edição. Não preencher como “usuário atual” nem
  inferir identidade do sistema.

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
- Registrar as mudanças de status com informação suficiente para reconstruir
  histórico e calcular duração por fase; a estrutura de persistência, retenção,
  ordenação e eventual autoria dependem de decisões em aberto.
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
- Exibir os estados de tarefa `Agendada`, `Atrasada` e `Concluída`, com ações
  para concluir, editar ou cancelar uma tarefa existente. Não confundir
  `Atrasada` com um estado salvo manualmente até que a regra temporal seja
  definida; a classificação e a data/fuso usados para determinar atraso ficam
  pendentes (D14).
- Preservar a distinção entre atividade futura (tarefa) e registro de contato
  passado (histórico/comunicação), evitando duplicar a agenda e o histórico.
- Definir como tarefas do Lead, criado antes da conversão, se relacionam ao
  modelo atual: hoje `tasks` exige empresa e contato persistidos e seus vínculos
  correspondentes. A UX requerida pressupõe a empresa do Lead, mas não resolve
  se a tarefa terá vínculo direto ao Lead, se usará outro vínculo, nem como
  será tratada na conversão.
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
interface e a condição atual de status precisam mudar para atender o fluxo
acima. Dados de tarefa e o que da Comunicação é transferido para a oportunidade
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

## 5. Fases sugeridas

As fases são uma proposta de sequenciamento, não decisão de escopo fechado.

| Fase | Entrega | Dependências principais |
|---|---|---|
| **F0 — Decisões e contrato** | Partir da especificação de domínio já alinhada à atualização completa do usuário, sem reabrir regras confirmadas; fechar decisões restantes de Grid/Kanban, identidade, tarefas, datas/ordenação, régua, histórico e modal. | Revisão do usuário e decisões pendentes em §8. |
| **F1 — Persistência e API** | Preparar esquema/migration para Proprietário conforme decisão, histórico de status/duração e vínculo de tarefas ao Lead se aprovado; validar regras no servidor e manter os repositórios SQLite/PostgreSQL coerentes. | F0; análise de dados existentes, migrations e consumidores. |
| **F2 — Cadastro e listagem** | Campo Proprietário; Grid com campos/ações acordados, Kanban com colunas/cards/ordenação; dropdown de status, motivo obrigatório ao desqualificar e tratamento da seleção de Qualificado. Incluir testes de renderização, acessibilidade e transições. | F0; contrato de status, decisão de visualização, ordenação e modelo de autoria. |
| **F3 — Régua e histórico** | Régua no topo da ficha, histórico consultável e cálculo/visualização de duração por fase. | F1; decisão sobre fases representadas e regra de contagem. |
| **F4 — Tarefas e Comunicação** | Implementar criação explícita, campos, estados e ações da tarefa; exibir tarefas abaixo do Histórico de Contato e na listagem geral; preservar a distinção entre cancelar criação e cancelar tarefa existente. Testar validação, persistência, ordenação, estados e ações. | F0/F1; definição da associação Lead–tarefa, identidade do responsável e regras de data/atraso. |
| **F5 — Conversão em modal** | Formulário de oportunidade no modal, estados de cancelamento/erro/sucesso, rollback e associação correta empresa/contato. | F0; operação atômica e contrato atualizado da conversão. |
| **F6 — Validação integrada** | Testes de repositórios, rotas e UI para Grid/Kanban, status/motivos, criação e ciclo de vida de tarefas, conversão e regressões; revisão visual e documentação. | F1–F5 implementadas; todos os critérios de aceitação cobertos. |

## 6. Dependências

- Revisão do usuário das decisões abertas antes de fechar schema e transições.
- Análise conjunta de `database/init.sql`, migrations existentes e dados atuais
  antes de qualquer migration.
- Alterações alinhadas aos contratos públicos dos repositórios e aos drivers
  SQLite e PostgreSQL; o Electron força SQLite.
- Compatibilidade com as restrições de `opportunities`, `tasks` e suas FKs
  compostas de empresa/contato.
- O formulário de tarefa exige definir como o nome da empresa do Lead será
  apresentado sem criar uma empresa antes da conversão, e como essa tarefa será
  vinculada sem violar as FKs atuais.
- Especificação de UX e acessibilidade conforme `docs/padrao-visual.md`.
- Testes automatizados obrigatórios; não reduzir os pisos de cobertura.
- Para Proprietário automático, uma futura identidade autenticada confiável.
  Enquanto ela não existir, só é viável um campo de nome livre ou deixar a
  atribuição sem default, conforme decisão do usuário.
- O responsável da tarefa pode ser pré-preenchido automaticamente apenas quando
  houver identidade atual confiável; enquanto ela não existir, o comportamento
  provisório precisa ser decidido sem inventar identidade.

## 7. Riscos e pontos de atenção

- **Divergência com o código atual:** a regra confirmada permite solicitar
  `Qualificado` a partir de qualquer status anterior, inclusive
  `Desqualificado`; o código ainda limita a conversão a `Em contato` e
  `Qualificando`. A especificação de domínio foi atualizada como fonte de
  verdade para esta feature.
- **Régua possivelmente do pipeline errado:** a referência horizontal segmentada
  parece apresentar fases do pipeline de oportunidades, enquanto a tela é de
  Leads. Reutilizar os status de oportunidade sem confirmação misturaria dois
  ciclos de vida.
- **Histórico sem dados retroativos:** a tabela atual só mantém o status atual;
  não há base para reconstruir quando cada Lead entrou em fases anteriores.
  Definir como representar Leads já existentes (por exemplo, histórico
  disponível apenas a partir da implantação) sem inventar datas.
- **Autoria:** um campo de texto de Proprietário não prova quem alterou status;
  sem autenticação, não atribuir eventos de auditoria a uma pessoa atual.
- **Tarefas:** a estrutura atual exige empresa e contato persistidos, mas o Lead
  pode existir antes deles. A UX requerida inclui criar tarefas no formulário do
  Lead; ligá-las diretamente a Leads ou adaptá-las de outra forma muda domínio,
  APIs, consultas e telas existentes.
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

## 8. Decisões em aberto para revisão

| # | Pergunta | Alternativas / efeito |
|---|---|---|
| **D1** | A implementação seguirá integralmente a tabela de transições da especificação de domínio? | Os estados, as transições manuais conhecidas e a exigência de motivo ao desqualificar já estão definidos na especificação; confirmar apenas casos técnicos não cobertos sem alterar essas regras. |
| **D2** | A régua mostra status do Lead ou etapas do pipeline de oportunidade? | Referência recebida parece de oportunidade. Confirmar fases e ordem; o controle de status no topo da ficha é requisito. |
| **D3** | Como contar e exibir duração? | Dias corridos ou úteis; dia de entrada/saída; status reentrado; fuso/virada de dia; históricos antigos sem timestamps de transição. |
| **D4** | Como apresentar Grid e Kanban? | Ambos são requisitos. Definir vista inicial, alternância, persistência da preferência e adaptação responsiva; os campos da Grid e do card e colunas do Kanban já estão especificados em §3.2. |
| **D5** | Como preencher Proprietário sem usuário autenticado? | Nome livre editável; campo opcional sem default; ou adiar atribuição automática para quando existir autenticação. Definir se haverá catálogo e como lidar com alteração de nome. |
| **D6** | Qual será o modelo de vínculo da tarefa ao Lead antes da conversão? | A criação de tarefas na ficha é requisito. Definir vínculo direto a Lead ou outra representação, incluindo a associação com empresa/contato após conversão; o modelo atual exige ambos persistidos. |
| **D7** | Qual comportamento da próxima interação da Comunicação em relação à tarefa? | Criar tarefa é uma ação explícita pelo botão **Criar Tarefa**; não criar/atualizar tarefa implicitamente ao preencher a próxima interação. Se for necessária sincronização ou associação entre os campos, definir regra para evitar duplicidades. |
| **D8** | O que significa “Comunicação” além do histórico interno? | Confirmar se envolve apenas registro de canal/histórico ou envio/integradores; integração externa não existe no comportamento inspecionado. |
| **D9** | Que campos do formulário de oportunidade serão obrigatórios no modal? | Atual seção atual tem nome, valor e horas; o formulário existente de oportunidade tem campos adicionais. Definir reaproveitamento e validação. |
| **D10** | Que dados do Lead são copiados para oportunidade, empresa, contato ou tarefa? | Confirmar transferência de Comunicação, qualificação, Proprietário e próxima interação; evitar cópia implícita de dados ou duplicação de atividades. |
| **D11** | Que destino após conversão? | Permanecer na ficha, abrir oportunidade recém-criada ou ir para a listagem; o fluxo atual navega para `/oportunidades`. |
| **D12** | Qual data rege a ordenação dos cards Kanban? | A ordem cronológica mais antiga → mais distante e os campos de data da reunião/último contato são requisitos. Decidir qual data usar quando ambas existirem, como desempatar e onde colocar cards sem data; confirmar também a fonte dos campos de data exibidos. |
| **D13** | Como definir “mais recentes primeiro” na lista de tarefas da ficha? | Manter a ordem mais recente → mais antiga; decidir se “recente” significa criação da tarefa ou data/hora da interação. |
| **D14** | Como determinar o estado `Atrasada`? | Definir se decorre de data/hora vencida, fuso aplicável e efeito de conclusão/cancelamento. `Agendada`, `Atrasada` e `Concluída`, bem como as ações de concluir, editar e cancelar, são requisitos. |
| **D15** | Como preencher o responsável da tarefa antes de existir identidade confiável? | O campo deve ser editável e pré-preenchido automaticamente quando houver identidade atual; até então definir comportamento provisório sem inventar usuário. |
| **D16** | Qual unidade e formato usar para duração da tarefa? | Campo de duração é requisito; definir unidade, limites e eventual relação com hora de término. |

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
