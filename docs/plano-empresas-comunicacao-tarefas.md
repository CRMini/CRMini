# Plano — Empresas, histórico de contato e tarefas

> **Status:** implementação parcial com premissas conservadoras abaixo; identidade/proprietário e política de eventos ainda dependem de confirmação. Nenhuma migration foi aplicada a banco real.
> **Data/última sessão:** 13/12/2026 — criação do plano.
> **Retomada:** trabalhar por etapa, marcar `[x]` somente após evidência; registrar resumo, commits existentes/novos e pendências no log. Não criar commits sem autorização explícita.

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
- [x] Online, Proprietário = e-mail do criador da Empresa; conversão copia o Proprietário do Lead.
- [x] Proprietário é administrável/trocável (mecanismo depende das perguntas abertas).
- [x] Exclusão física somente se não houver qualquer registro relacionado; havendo relação, desativar em vez de excluir.
- [x] Grade mostra Proprietário e último contato; filtro ativo/inativo inicia em ativos.
- [x] Último contato deriva do evento mais recente que represente interação ocorrida. Tarefa apenas agendada não conta.
- [x] Formulário Empresa recebe campos do Lead que tenham correspondência em Empresa/Contato, excluindo qualificação; inclui Descrição da Empresa e Bairro.
- [x] Observações deixa de ser campo isolado e passa a linha do tempo de eventos **Histórico de Contato**.
- [x] Separar registro de evento passado (não aceita data futura) de tarefa futura agendada.
- [x] Botão **Registrar Evento** passa a **Tarefas** para iniciar atividade futura.
- [x] Criar Tarefa contextual: Empresa somente leitura; assunto; descrição expansível; responsável auto usuário atual e trocável (depende de identidade); tipos Tarefa, Ligar, Reunião, Almoço, Visita, WhatsApp com ícones; data/hora da próxima interação; duração; estados Agendada/Atrasada/Concluída/Cancelada.
- [x] Na tarefa, permitir editar, concluir e cancelar; cancelar altera status e registra timestamp. Criação oferece Salvar/Cancelar.
- [x] Tarefas aparecem abaixo da timeline de contato no Lead, recentes primeiro, em área com rolagem.
- [x] Após conversão, Comunicação/eventos e tarefas vinculam-se à Empresa; tarefa criada no Lead aparece também na tela geral de Tarefas.
- [x] Duração atual no repositório de tarefas é em minutos (`duration_minutes`); não presumir mudança de unidade.
- [x] Manter compatibilidade de persistência SQLite/PostgreSQL e contratos públicos dos repositórios; testar ambos conforme viabilidade/projeto.

## 3. Perguntas em aberto — não implementar enquanto bloquearem

**Premissas provisórias desta implementação (não são decisões confirmadas):** no desktop e online sem autenticação confiável, não gravar e-mail de Proprietário nem inventar usuário; a coluna da grade indica “Não disponível”, até existir fonte de identidade e edição autorizada. “Último contato” considera apenas eventos ativos (`reuniao`, `ligacao`, `email`, `mensagem`), por `occurred_at` civil; `nota` e tarefas futuras não contam. Essa classificação requer confirmação de negócio. Descrição nova não apaga as observações anteriores; a tarefa do Lead convertido aparece na empresa pelo vínculo com sua oportunidade, sem modificar nem duplicar o vínculo histórico da tarefa ao Lead. A exclusão física só ocorre sem contatos, oportunidades, eventos ou vínculo de tarefa da empresa; caso contrário, desativa, sem apagar filhos. Nenhuma migration foi aplicada a banco real.

- [ ] **Bloqueio: Proprietário no desktop sem identidade autenticada.** Confirmar se fica opcional e, se sim, como preencher/administrar/trocar manualmente; não inventar usuário nem identidade.
- [ ] Fechar inventário exato dos campos atuais do Lead que mapeiam para Empresa e Contato e os destinos campo a campo. Confirmar antes de ampliar formulário/schema/conversão; não copiar qualificação.
- [ ] Definir quais tipos/atributos de evento contam como interação real para “último contato”; propor critérios e obter confirmação/UAT antes de codificar o cálculo.
- [ ] Confirmar comportamento de remover/desativar Empresa com relações existentes e política para contatos/eventos associados, preservando integridade e histórico.
- [ ] Conferir unidade e comportamento de duração e se estados/fluxos atuais de tarefa divergem do fluxo desejado; decidir somente após comparação com implementação vigente.
- [ ] Confirmar UX dos seletores/filtros de ativos e inativos (além do padrão ativos por default).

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
- [x] Implementar exclusão física condicional e desativação quando relacionadas, com integridade referencial (SQLite em memória e SQL PostgreSQL com mock; integração PostgreSQL pendente).

**Aceite:** SQLite e PostgreSQL mantêm dados/vínculos consistentes; rollback em falha; dados legados não são apagados nem substituídos sem contrato explícito.

### E2 — API e regras de domínio
- [ ] Validar servidor/API, datas civis de evento sem futuro e instantes de tarefa como UTC apresentados em `America/Sao_Paulo`.
- [ ] Implementar cálculo de último contato apenas sobre eventos que cumpram os critérios confirmados; nunca contar tarefa meramente agendada.
- [ ] Implementar estados, timestamps e transições de tarefa conforme decisão após comparação do fluxo atual.
- [x] Não incluir integrações externas de e-mail/WhatsApp sem requisito confirmado.

**Aceite:** APIs rejeitam entradas inválidas, preservam associações Empresa/Contato e não vazam dados pessoais desnecessários; erros seguem contratos documentados.

### E3 — Formulário e grade de Empresas
- [ ] Atualizar rótulos/navegação para Empresas e campos aprovados, incluindo Descrição da Empresa e Bairro.
- [ ] Incluir Proprietário conforme as decisões de identidade por ambiente (sem identidade confiável: apenas “Não disponível”, sem persistir e-mail presumido).
- [ ] Implementar grade com Proprietário, último contato e filtro ativo/inativo, ativos como seleção inicial (filtro e último contato provisório implementados; Proprietário aguarda identidade confirmada).
- [ ] Aplicar padrão de `docs/padrao-visual.md`, acessibilidade, estados de carregamento/erro/vazio e responsividade.

**Aceite:** campos e filtros refletem dados persistidos; teclado, erros textuais, foco e larguras previstas são validados; não há overflow indevido.

### E4 — Histórico de Contato e Tarefas
- [ ] Apresentar eventos passados como timeline Histórico de Contato; data futura não é aceita.
- [ ] Separar visual e funcionalmente Registrar Evento de criar/agendar Tarefa.
- [ ] Criar fluxo contextual de tarefa com Empresa readonly, assunto, descrição expansível, responsável, tipos/ícones, data/hora, duração e Salvar/Cancelar.
- [ ] Implementar editar, concluir e cancelar tarefa; cancelamento persiste status e timestamp acordado.
- [ ] Na ficha do Lead, listar tarefas abaixo da timeline, criação mais recente primeiro e rolagem; manter acesso na tela geral de Tarefas.
- [ ] Após conversão, apresentar itens vinculados à Empresa sem duplicação.

**Aceite:** evento representa fato passado e tarefa representa atividade futura; cancelamento de criação não cria registro e cancelamento de tarefa existente altera seu estado; vínculo permanece correto antes/depois da conversão.

## 5. Testes e validações obrigatórios

- [ ] Testes de domínio/validação para sucesso, dados inválidos, limites temporais, último contato e estados de tarefa.
- [ ] Testes de rotas mockando repositórios: status HTTP, mensagens e chamadas.
- [ ] Testes de repositório SQLite `:memory:` para vínculos, exclusão/desativação, migração/conversão atômica, ausência de duplicação e casos relacionados.
- [ ] Testes PostgreSQL equivalentes/integrados onde aplicável; não assumir compatibilidade apenas por SQLite.
- [ ] Testes de componentes/páginas para formulário, filtros, timeline, ordenação, fluxos e repasse de props/params.
- [ ] Testes acessíveis/responsivos e de erro por campo conforme padrão visual.
- [ ] Executar `npm test`, `npm run coverage`, `npm run lint` e `npm run build` quando aplicável; registrar números/resultados reais.
- [ ] Revisar `git diff` e executar `git diff --check`; não aplicar migrations ao banco real nem apagar banco local sem autorização.

## 6. Instruções de retomada

1. Ler este plano, `AGENTS.md`, `docs/padrao-visual.md`, `docs/plano-historico-eventos.md`, `docs/especificacao-dominio-lead.md` e `docs/plano-funcionalidades-leads.md`.
2. Resolver primeiro os bloqueios da §3; marcar `[x]` somente com confirmação explícita/evidência registrada.
3. Antes de tocar uma etapa, conferir o estado atual do código, migrations e contratos; este plano não substitui inspeção.
4. Ao concluir cada item, atualizar checklist, estado atual, data da sessão e log. Registrar resumo, arquivos/escopo, testes/validações, commits existentes ou autorizados e pendências. Nunca criar commit sem autorização.
5. Se surgirem novas perguntas, registrá-las como abertas; não preencher lacunas por suposição.

## 7. Log por sessão

| Data | Resumo / evidência | Testes e validações | Commits | Pendências / próximo passo |
|---|---|---|---|---|
| 13/12/2026 | Criado plano documental; nenhuma implementação ou aceite/teste funcional afirmado. | `git diff --check` pendente de execução. | Nenhum. | Resolver bloqueios da §3; iniciar E0. |
| 13/12/2026 | Inspeção inicial de `companies`, `leads`, `events`, `tasks`, suas rotas, contratos e schema SQLite/PostgreSQL. A ficha da Empresa agora identifica a timeline existente como **Histórico de Contato** (sem mover nem apagar `notes`). | Teste de componente atualizado; resultados dos comandos constam no relatório da sessão. | Nenhum. | Aguardar definições da §3 antes de mudar esquema, conversão, identidade ou semântica de exclusão. |
| 13/12/2026 | Descrição/Bairro, filtros de empresas, último contato provisório, exclusão física condicional e desativação, tarefas contextuais na ficha, conversão da descrição e migrations sem aplicação real. Sem responsável inventado. Tarefas de Lead convertido aparecem na empresa via oportunidade sem alteração do vínculo original. | `npm test`: 2075 passaram, 107 ignorados; `npm run coverage`: 88,02% statements / 84,92% branches / 84,07% functions / 89,75% lines; `npm run lint`, `npm run build` e `git diff --check`: passaram. | Nenhum. | Confirmar identidade online/desktop, critérios de evento e política definitiva de tarefas de Lead convertido; testar PostgreSQL integrado somente em banco descartável autorizado. |

### Inventário verificado nesta sessão (E0 ainda incompleta)

- `companies` já tem `neighborhood`, `segment`, `revenue_band`, `employee_band`, `lead_source` e `notes`, mas não `description` separada; `leads.description` é atualmente copiada para `companies.notes` na conversão. Decidir se e como separar os textos existentes sem apagar observações anteriores.
- Não há coluna de proprietário/responsável autenticado em `companies`/`tasks`, nem mecanismo de autenticação confiável no desktop. A especificação anterior adia esses campos (`docs/especificacao-dominio-lead.md`, §7; `docs/plano-funcionalidades-leads.md`, D5/D15). A política online e a identidade desktop ainda requerem contrato confirmado.
- A conversão atual preserva as tarefas em contexto `lead`, sem copiá-las nem transferi-las (`docs/plano-funcionalidades-leads.md`, D6/D10). Este plano pede associação à Empresa após conversão; é necessária decisão explícita sobre vínculo simultâneo, histórico e tratamento de tarefas legadas antes de mudar essa regra já aceita.
- `events` já vincula eventos passados à Empresa, com `occurred_at` civil; `tasks` armazena instantes UTC e duração opcional positiva em minutos. Sem critério de quais `event_type` representam contato realizado, não calcular último contato.
- `DELETE /api/companies/{id}` só desativa; `contacts.company_id` usa `ON DELETE CASCADE`, enquanto oportunidades e eventos restringem exclusão. Exclusão física condicional depende da política de contatos e relações, ainda aberta na §3.
- `GET /api/companies` devolve ativos e inativos; o filtro de listagem ainda não implementa o padrão inicial "ativos". A apresentação dos filtros além do padrão depende da confirmação da §3.
