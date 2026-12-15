# Plano — Empresas, histórico de contato e tarefas

> **Status (13/12/2026):** incremento atualmente implementado aceito para conclusão, limitado ao escopo entregue e evidenciado abaixo. Isto **não** significa aceite ou conclusão do plano inteiro: decisões de produto, trabalho técnico e validações listados como adiados permanecem pendentes. Nenhuma premissa provisória foi promovida a regra confirmada. PostgreSQL real integrado não foi validado para esta feature; nenhuma migration foi aplicada a banco real.
> **Data/última sessão:** 13/12/2026 — registro da decisão de concluir o incremento após commits `3502509`, `a1e7cfa`, `9c5fecc` e `b513f95`.
> **Retomada:** o incremento atual está encerrado no escopo comprovado; para retomar o restante, resolver decisões pendentes antes de implementar regras dependentes. Não criar commits sem autorização explícita.

## 1. Estado atual e objetivo

No código, a entidade de conta é `companies` (historicamente chamada Cliente em partes da interface); contatos pertencem à Empresa. O schema já contém `description` apenas no Lead, `neighborhood` em Empresa, `events` como fatos passados e `tasks` como atividades futuras. Eventos têm `occurred_at` civil, não futuro, e vínculo opcional a contato/oportunidade; tarefas usam `scheduled_at` ISO-8601 UTC, duração `duration_minutes` opcional em minutos positivos e estados persistidos Agendada/Concluída/Cancelada (Atrasada é derivado).

O plano propõe:
- apresentar Clientes como **Empresas** e melhorar formulário/grade;
- levar para Empresa os campos aplicáveis do Lead, sem campos de qualificação;
- substituir Observações por uma linha do tempo **Histórico de Contato**;
- integrar conversão, eventos e tarefas à Empresa, preservando integridade e histórico;
- ajustar o fluxo de criação/gestão de tarefas e a grade.

Desktop: sem login e SQLite. Online: proprietário da Empresa é o e-mail do criador; na conversão copia-se o proprietário da origem Lead. Proprietário deve ser administrável/trocável. A forma de representar/editar Proprietário no desktop sem identidade autenticada é bloqueadora e segue aberta.

## 2. Decisões confirmadas — checklist de rastreio

- [x] A interface chama Clientes de **Empresas**; nomes físicos/API existentes não mudam por presunção.
- [x] Desktop não tem login e usa SQLite.
- [ ] (pendente de confirmação) Online, Proprietário = e-mail do criador da Empresa; conversão copia o Proprietário do Lead.
- [ ] (pendente de confirmação) Proprietário administrável/trocável.
- [ ] (proposta implementada parcialmente) Exclusão física somente sem relações; havendo relação, desativar.
- [ ] (parcial) Grade inclui dados de contato recente e filtro ativo/inativo; identidade/proprietário e comportamento/default do filtro carecem de decisão e conferência funcional.
- [ ] (regra proposta, cálculo provisório) Último contato deriva de evento de interação; tarefa agendada não conta.
- [ ] (parcial) Formulário recebe Descrição da Empresa e Bairro; matriz completa Lead → Empresa/Contato não foi aprovada.
- [ ] A ficha identifica a timeline como **Histórico de Contato**; substituição funcional de Observações não está concluída nem decidida.
- [ ] (parcial/fluxos preexistentes) Separação conceitual de evento passado e tarefa futura existe; aceite end-to-end deste plano não foi confirmado.
- [ ] (parcial) A ficha oferece ações contextuais de tarefa; renomeação/fluxo completo ainda requer validação.
- [ ] (parcial) Há criação contextual; responsável e catálogo/ícones conforme proposta dependem de identidade/decisão e aceite.
- [ ] Funcionalidade completa de editar/concluir/cancelar conforme contrato proposto não está demonstrada aqui.
- [ ] (inventário legado) A seção de tarefas do Lead e a conversão requerem decisão; não declarar a experiência proposta concluída.
- [ ] Tarefas do Lead convertido continuam com vínculo histórico no Lead e aparecem relacionadas via oportunidade; transferência/duplicação não foi implementada.
- [x] Duração atual no repositório de tarefas é em minutos (`duration_minutes`); não presumir mudança de unidade.
- [ ] Suporte de código existe nos drivers SQLite/PostgreSQL; integração PostgreSQL real para esta feature permanece pendente.
- [x] Decisão da usuária: concluir somente o incremento já implementado, sem aceitar/concluir o plano inteiro e sem confirmar premissas provisórias.

## 3. Perguntas em aberto — não implementar enquanto bloquearem

**Premissas provisórias (não são decisões confirmadas):** não persistir identidade presumida; descrição nova não deve substituir `notes`; tarefas do Lead convertido são apresentadas por associação indireta via oportunidade sem mover/duplicar o vínculo histórico; exclusão condicional e critério de eventos para último contato são propostas sob validação. Não assumir como aprovado nenhum desses comportamentos. Nenhuma migration foi aplicada a banco real.

- [ ] **Bloqueio: Proprietário no desktop sem identidade autenticada.** Confirmar se fica opcional e, se sim, como preencher/administrar/trocar manualmente; não inventar usuário nem identidade.
- [ ] Fechar inventário exato dos campos atuais do Lead que mapeiam para Empresa e Contato e os destinos campo a campo. Confirmar antes de ampliar formulário/schema/conversão; não copiar qualificação.
- [ ] Definir quais tipos/atributos de evento contam como interação real para “último contato”; propor critérios e obter confirmação/UAT antes de codificar o cálculo.
- [ ] Confirmar comportamento de remover/desativar Empresa com relações existentes e política para contatos/eventos associados, preservando integridade e histórico (há implementação condicional, mas falta decisão).
- [ ] Conferir unidade e comportamento de duração e se estados/fluxos atuais de tarefa divergem do fluxo desejado; decidir somente após comparação com implementação vigente.
- [ ] Confirmar UX dos seletores/filtros de ativos e inativos e seleção inicial; não registrar default como decisão.

## 4. Etapas e critérios de aceite

### E0 — Descoberta e decisões
- [x] Inspecionar telas, APIs, validações, schema/migrations, contratos e implementações SQLite/PostgreSQL de Empresas, Leads, eventos e tarefas (inventário e testes da sessão; regras pendentes listadas na §3).
- [ ] Responder as perguntas bloqueadoras da §3 e atualizar esta documentação com as decisões e a fonte de confirmação.
- [ ] Fechar matriz de campos Lead → Empresa/Contato, sem inferir correspondências.

**Aceite:** cada decisão necessária à implementação está confirmada e registrada; nenhum bloqueio permanece tratado como decisão implícita.

### E1 — Modelo, conversão e persistência
- [x] Definir alterações necessárias em `database/init.sql` e migrations compatíveis para bancos existentes; analisar dados e impactos antes de propor mudanças (descrição opcional sem reescrever `notes`; migrations 011/005 testadas sem banco real).
- [ ] Atualizar contratos/repositórios de Empresa, Lead, eventos e tarefas nos dois drivers, mantendo atomicidade de operações relacionadas.
- [ ] Conversão copia os campos aprovados e o Proprietário, transfere/associa Comunicação e tarefas à Empresa sem perda nem duplicação; preservar referências históricas do Lead conforme decisão confirmada.
- [x] Implementar exclusão física condicional e desativação quando relacionadas, com testes SQLite isolado e PostgreSQL mockado; regra ainda depende de confirmação de negócio.

**Aceite:** SQLite e PostgreSQL mantêm dados/vínculos consistentes; rollback em falha; dados legados não são apagados nem substituídos sem contrato explícito.

### E2 — API e regras de domínio
- [ ] Validar servidor/API, datas civis de evento sem futuro e instantes de tarefa como UTC apresentados em `America/Sao_Paulo`.
- [ ] Confirmar semântica e implementar/validar cálculo de último contato; a apresentação/cálculo atual é provisória e não representa decisão confirmada.
- [ ] Implementar estados, timestamps e transições de tarefa conforme decisão após comparação do fluxo atual.
- [x] Não incluir integrações externas de e-mail/WhatsApp sem requisito confirmado.

**Aceite:** APIs rejeitam entradas inválidas, preservam associações Empresa/Contato e não vazam dados pessoais desnecessários; erros seguem contratos documentados.

### E3 — Formulário e grade de Empresas
- [x] Apresentar Empresas; implementar campos Descrição da Empresa e Bairro (commits e testes). Matriz integral de campos permanece aberta.
- [ ] Incluir Proprietário conforme as decisões de identidade por ambiente (sem identidade confiável: apenas “Não disponível”, sem persistir e-mail presumido).
- [ ] Implementar grade com Proprietário, último contato e filtro ativo/inativo; filtro/último contato estão parcialmente implementados, proprietário não; seleção inicial precisa ser confirmada/verificada.
- [x] Ajustes de UI recentes com testes: tooltip, abas acessíveis na ficha e alinhamento da grade. [ ] Aceite completo de acessibilidade/responsividade/estados ainda requer validação.

**Aceite:** campos e filtros refletem dados persistidos; teclado, erros textuais, foco e larguras previstas são validados; não há overflow indevido.

### E4 — Histórico de Contato e Tarefas
- [ ] A ficha rotula a timeline existente como Histórico de Contato; experiência completa, semântica e validação de datas do escopo precisam ser fechadas.
- [ ] Separar visual e funcionalmente Registrar Evento de criar/agendar Tarefa.
- [ ] Criar fluxo contextual de tarefa com Empresa readonly, assunto, descrição expansível, responsável, tipos/ícones, data/hora, duração e Salvar/Cancelar.
- [ ] Implementar editar, concluir e cancelar tarefa; cancelamento persiste status e timestamp acordado.
- [ ] Na ficha do Lead, listar tarefas abaixo da timeline, criação mais recente primeiro e rolagem; manter acesso na tela geral de Tarefas.
- [ ] Após conversão, apresentar itens vinculados à Empresa sem duplicação.

**Aceite:** evento representa fato passado e tarefa representa atividade futura; cancelamento de criação não cria registro e cancelamento de tarefa existente altera seu estado; vínculo permanece correto antes/depois da conversão.

## 5. Testes e validações obrigatórios

- [ ] (parcial) Há testes de domínio/validação e regressão nos fluxos alterados; cobertura completa dos limites temporais, último contato e estados de tarefa ainda depende de definição/validação.
- [ ] (parcial) Existem testes de rotas; auditar cobertura completa de status/mensagens/chamadas para o escopo antes do aceite.
- [ ] (parcial) Existem testes SQLite isolados para alterações de repositório/exclusão/desativação; migração/conversão atômica e todos os cenários do plano não estão demonstrados como concluídos.
- [ ] Testes PostgreSQL equivalentes/integrados onde aplicável; não assumir compatibilidade apenas por SQLite.
- [ ] Testes de componentes/páginas para formulário, filtros, timeline, ordenação, fluxos e repasse de props/params.
- [ ] Testes acessíveis/responsivos e de erro por campo conforme padrão visual.
- [x] `npm test` nesta revisão: 2080 passaram, 107 ignorados (147 arquivos passaram, 8 ignorados).
- [ ] Cobertura mais recente reportada: 88,04% statements / 84,97% branches / 84,2% functions / 89,75% lines; lint e build reportados como OK na validação associada ao lote. Os números/ok de coverage, lint e build não foram reexecutados nesta sessão, portanto são registro histórico, não validação corrente.
- [ ] Executar/revisar `git diff` e `git diff --check`; não aplicar migrations ao banco real nem apagar banco local sem autorização.
- [ ] Integração PostgreSQL real para esta feature: pendente; testes com mocks/SQL não substituem execução contra PostgreSQL.

## 6. Instruções de retomada

1. Ler este plano, `AGENTS.md`, `docs/padrao-visual.md`, `docs/plano-historico-eventos.md`, `docs/especificacao-dominio-lead.md` e `docs/plano-funcionalidades-leads.md`.
2. Resolver primeiro os bloqueios da §3; marcar `[x]` somente com confirmação explícita/evidência registrada.
3. Antes de tocar uma etapa, conferir o estado atual do código, migrations e contratos; este plano não substitui inspeção.
4. Ao concluir cada item, atualizar checklist, estado atual, data da sessão e log. Registrar resumo, arquivos/escopo, testes/validações, commits existentes ou autorizados e pendências. Nunca criar commit sem autorização.
5. Se surgirem novas perguntas, registrá-las como abertas; não preencher lacunas por suposição.

## 7. Log por sessão

| Data | Resumo / evidência | Testes e validações | Commits | Pendências / próximo passo |
|---|---|---|---|---|
| 13/12/2026 | Implementação funcional inicial descrita no plano, com pendências; não confundir premissas com decisões confirmadas. | Registro histórico: `npm test` 2075; coverage 88,02/84,92/84,07/89,75%; lint/build/diff-check OK. | `3502509` | Decisões abertas da §3; PostgreSQL real pendente. |
| 13/12/2026 | UI refinada: tooltip, abas acessíveis da ficha e alinhamento da grade; commits têm testes relacionados. | Validação posterior reportada: `npm test` 2080; coverage 88,04/84,97/84,2/89,75%; lint/build OK. Nesta revisão `npm test` executado: 2080 passaram, 107 ignorados. | `a1e7cfa`, `9c5fecc`, `b513f95` | Resolver decisões e completar cobertura/aceite; integração PostgreSQL real pendente. |
| 13/12/2026 | Revisão documental: corrigidas marcações de confirmação indevida, estado parcial e notas obsoletas; inventário histórico preservado. | `git diff --check`: passou. | Nenhum | Decisão: concluir escopo com as pendências abaixo ou adiar o restante. |
| 14/12/2026 | Melhorias finalizadas em oportunidades: visualizações Kanban/grade, filtros, receita recorrente e opções personalizáveis de tecnologia/serviço. Tarefas: abas de oportunidades, tarefas vinculadas, ciclo de vida e timeline de histórico. Migrations SQLite/PostgreSQL adicionadas, mas não aplicadas a banco real. | Não informado nesta atualização. | `06f467b`, `1cbf2b0` | Migrations não aplicadas a banco real. |

### Inventário verificado nesta sessão (E0 ainda incompleta)

- `companies` já tem `neighborhood`, `segment`, `revenue_band`, `employee_band`, `lead_source` e `notes`, mas não `description` separada; `leads.description` é atualmente copiada para `companies.notes` na conversão. Decidir se e como separar os textos existentes sem apagar observações anteriores.
- Não há coluna de proprietário/responsável autenticado em `companies`/`tasks`, nem mecanismo de autenticação confiável no desktop. A especificação anterior adia esses campos (`docs/especificacao-dominio-lead.md`, §7; `docs/plano-funcionalidades-leads.md`, D5/D15). A política online e a identidade desktop ainda requerem contrato confirmado.
- A conversão atual preserva as tarefas em contexto `lead`, sem copiá-las nem transferi-las (`docs/plano-funcionalidades-leads.md`, D6/D10). Este plano pede associação à Empresa após conversão; é necessária decisão explícita sobre vínculo simultâneo, histórico e tratamento de tarefas legadas antes de mudar essa regra já aceita.
- `events` já vincula eventos passados à Empresa, com `occurred_at` civil; `tasks` armazena instantes UTC e duração opcional positiva em minutos. Sem critério de quais `event_type` representam contato realizado, não calcular último contato.
- A exclusão da Empresa foi alterada para exclusão física condicional sem relações e desativação quando há vínculos. `contacts.company_id` usa `ON DELETE CASCADE`, enquanto oportunidades e eventos restringem exclusão. A implementação e seus testes não substituem a confirmação da política de negócio, ainda aberta na §3.
- A listagem/filtros e cálculo de contato recente tiveram alterações; a descrição antiga de que o filtro não existia está obsoleta. Confirmar estado/default atual e semântica com decisão/UAT.

## 8. Relatório para decisão: concluir agora ou deixar para depois

### Entregue ou evidenciado

- Campos Descrição da Empresa e Bairro, filtros/coluna de contato recente, operações de exclusão condicional/desativação, ajustes de tarefas contextualizados e conversão da descrição foram implementados no commit `3502509`, com alterações de schema/migrations e testes. Migrations não foram aplicadas a banco real.
- Refinamentos de tooltip (`a1e7cfa`), abas acessíveis da ficha (`9c5fecc`) e alinhamento da grade (`b513f95`) têm alterações de implementação e testes.
- Suíte atual executada nesta revisão: 2080 testes passaram, 107 ignorados. Resultados reportados para coverage (88,04/84,97/84,2/89,75), lint e build são históricos; não foram repetidos nesta revisão.
- Compatibilidade PostgreSQL tem alterações e testes com mock; integração real PostgreSQL desta feature continua pendente.

### Pendências agrupadas

**Decisões de produto/negócio (não presumir):**
1. Identidade/proprietário: se existe proprietário sem login no desktop, como atribuir/alterar e qual é a fonte de identidade online; eventual cópia na conversão.
2. Último contato: que tipos/atributos contam como interação efetiva, e qual semântica/data usar.
3. Campos do Lead: matriz campo a campo de destinos Empresa/Contato; destino da descrição em relação a `notes`.
4. Exclusão: quando permitir exclusão física, e política para contatos, eventos, tarefas e histórico relacionado.
5. Tarefas convertidas: associação, apresentação e preservação do vínculo histórico Lead; evitar escolher implicitamente transferência, vínculo simultâneo ou duplicação.
6. UX de filtro de ativos/inativos e estado inicial; tipos, responsável e transições de tarefas que excedam o comportamento já existente.

**Trabalho técnico/validação após decisão:**
1. Fechar E0 e registrar fonte explícita para cada decisão; então ajustar modelo, APIs e conversão apenas onde necessário.
2. Revisar cobertura de regras/rotas/componentes contra os critérios acordados, complementar testes e validar cenários acessíveis/responsivos.
3. Executar integração PostgreSQL real em ambiente descartável autorizado, além de SQLite isolado; não considerar mocks equivalentes.
4. Reexecutar coverage, lint e build após mudanças; validar migrations em cópia/ambiente descartável e manter banco real intacto.

### Opções recomendadas para a usuária decidir

- **Concluir agora o incremento já implementado:** aceitar apenas o escopo comprovado, registrar explicitamente que proprietário, semântica de último contato e políticas de conversão/exclusão permanecem pendentes; não declarar o plano inteiro concluído.
- **Adiar a conclusão do plano (recomendado):** primeiro responder os itens de decisão acima; depois finalizar o trabalho técnico e a integração PostgreSQL real. Esta opção evita cristalizar premissas em regras.
- **Separar entrega em duas etapas:** considerar UI/campos e correções visuais como incremento técnico parcial, deixando persistência/conversão e regras pendentes bloqueadas até decisão e validação integrada.

**Decisão registrada:** concluir o incremento já implementado. O aceite limita-se às entregas e evidências na seção 8; não representa aceite/conclusão do plano inteiro. Ficam fora de escopo/adiados até decisão explícita: identidade/proprietário, semântica de último contato, matriz de campos Lead → Empresa/Contato, política de exclusão e relações, tarefas após conversão, UX/defaults de filtros, aspectos adicionais de tarefas, conclusão das etapas E0–E4, auditoria/complementação de testes e validações, e integração PostgreSQL real. A decisão não confirma nenhuma premissa provisória da §3 ou §8 como regra de negócio.

| 13/12/2026 | Decisão da usuária: concluir o incremento já implementado, restrito ao escopo comprovado; plano inteiro e decisões pendentes ficam adiados. Nenhuma premissa provisória foi confirmada. | Registro histórico: `npm test` 2080 passaram, 107 ignorados; coverage 88,04/84,97/84,2/89,75, lint e build reportados OK, sem reexecução nesta sessão. `git diff --check` executado nesta atualização documental. | Nenhum | Retomar somente após decisões explícitas; integração PostgreSQL real e demais itens adiados continuam pendentes. |
