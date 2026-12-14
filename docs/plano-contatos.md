# Plano — Contatos

> **Status:** escopo implementado e validado pelo usuário em `feature/contatos-melhoria-planejada`. Migrations preparadas, não aplicadas em bancos reais.
> **Última atualização:** 14/12/2026.
> **Retomada:** não presumir regras adicionais de unicidade, cardinalidade ou consentimento além do contrato abaixo.

> **Registro de execução (13/12/2026):** após a etapa inicial somente documental, foram implementados fluxos provisórios de contato de Lead/Empresa, preferências e endereço em branch separada, com migrations propostas, **não aplicadas** a bancos de uso real.

### Contrato implementado e aceito

- Criação exige exatamente um vínculo: `company_id` de empresa ativa ou `lead_id` de Lead ativo não qualificado. Edição não troca o vínculo. Contatos de Lead usam `lead_contacts` e aparecem na listagem geral; desativação preserva histórico. Não há unicidade de e-mail nem exigência de contato principal.
- `owner_name` é editável; na criação via API, se omitido, usa a preferência de nome do usuário quando disponível. Registros legados ficam sem proprietário inferido.
- `do_not_send` é verdadeiro por padrão, inclusive nos contatos legados após migration; apenas valor booleano explícito falso na API autoriza envio. Isto é uma preferência conservadora, **não comprovação legal de consentimento**.
- `address_mode = own` mantém endereço do contato (default para legados); `headquarters` apresenta dinamicamente o endereço atual da empresa/Lead sem copiar para os campos próprios, que permanecem editáveis ao voltar ao modo próprio. Contatos de Lead novos começam em `headquarters`.
- Na conversão do Lead, **`lead_contacts` permanecem no Lead histórico**, não são migrados, vinculados à empresa nem duplicados. A conversão continua criando somente o contato já previsto no fluxo legado da empresa, com opt-out conservador. Depois da conversão não se criam novos contatos no Lead qualificado; os existentes continuam consultáveis/editáveis. Comportamento validado pelo usuário.
- `database/init.sql` e `database/postgresql/init.sql` definem novos bancos; `012_lead_contacts_preferences.sql` (SQLite) e `006_lead_contacts_preferences.sql` (PostgreSQL) são migrations manuais para bancos existentes. Testes isolados não autorizam aplicá-las a bancos reais.

### Constatações históricas da primeira etapa (substituídas pelo contrato aceito acima)

- Já existem listagem, criação, edição, importação e desativação/reativação de contatos; o formulário exige empresa na criação e bloqueia sua alteração na edição. Os repositórios SQLite e PostgreSQL já suportam esses fluxos. Não inventar uma segunda implementação sem definir a diferença esperada.
- **Lead/Empresa:** inicialmente contatos exigiam `company_id`; a implementação provisória introduz `lead_contacts` separado sem criar empresa fictícia.
- **Conversão:** preservar o mecanismo transacional e os vínculos existentes; não migrar nem duplicar contatos automaticamente sem contrato de conversão explicitado.
- **Endereço Matriz:** existem campos de endereço em empresa e contato; a conversão atual copia o endereço do lead para o contato. Quando for definido o significado de “Matriz”, preferir herança dinâmica de endereço da empresa em vez de novas cópias, mantendo endereço próprio do contato e dados legados intactos. Sem requisito para precedência e edição, não alterar as leituras/gravações.
- **Proprietário:** a preferência `getUserName()` já existe; quando o campo for especificado, propor valor inicial editável, sem atualizar retroativamente proprietários legados nem inferir autoria histórica.
- **Consentimento:** não há contrato ou campo de consentimento nos contatos inspecionados. Eventual envio deve começar em **Não Enviar/opt-out**, inclusive para registros legados; não interpretar ausência de registro como consentimento nem fazer backfill de consentimento afirmativo.
- **Inativos:** `is_active` já suporta desativação/reativação e filtro na listagem. Preservar histórico e evitar exclusão física; regras de contato inativo na conversão e nos filtros precisam de definição verificável.
- **Aceite registrado:** usuário validou os fluxos implementados em 14/12/2026. Defaults conservadores não constituem prova legal de consentimento.

## 1. Objetivo e contexto

Registrar em um lugar versionável o planejamento da feature **Contatos**, para que decisões, requisitos, impactos e progresso sobrevivam entre sessões. O documento não substitui a inspeção do estado vigente do código antes de cada alteração.

O projeto já possui uma tela de listagem de contatos (`src/components/contacts-view.tsx`) e formulário de cliente com contatos (`src/components/client-form.tsx`), conforme `docs/padrao-visual.md`. As regras gerais de domínio dizem que contatos pertencem a um cliente por `client_id`, o cliente pode ser salvo sem contatos e um cartão sem nome não é persistido. Estas são referências existentes, não definição completa de uma nova feature.

## 2. Requisitos conhecidos

- Contatos pertencem a um cliente/empresa; operações devem preservar essa associação.
- Nome da empresa é obrigatório; cadastro de empresa sem contatos é permitido.
- Um cartão de contato sem nome não é persistido.
- Demais campos de contato são opcionais, incluindo aniversário.
- Validar entradas também no servidor/API, independentemente da validação da interface.
- Não introduzir unicidade de CNPJ/e-mail nem exigir exatamente um contato principal sem requisito confirmado e avaliação dos dados.
- Consultas devem ser parametrizadas; operações envolvendo registros relacionados devem preservar integridade e usar transação/rollback quando aplicável.
- Datas civis, como aniversário, são `YYYY-MM-DD`, sem conversão de fuso.
- Interface deve seguir `docs/padrao-visual.md`, com erros por campo em borda vermelha e `.form-field-error`.
- Não incluir dados pessoais reais em fixtures, logs, código ou testes.

**Escopo definido para este incremento:** listagem responsiva, cadastro/edição de contatos de Empresa ou Lead, proprietário, preferência de envio e herança dinâmica do endereço da Matriz. Funcionalidades não descritas no contrato implementado não foram aprovadas por este aceite.

## 3. Estado atual e análise necessária

### Referências inspecionadas

- `AGENTS.md`: estrutura Next.js 15/React 19/TypeScript; APIs em `src/app/api`; schema novo em `database/init.sql`; migrations manuais para bancos existentes; persistência por contratos/repositórios e drivers SQLite/PostgreSQL.
- `docs/padrao-visual.md`: fontes de verdade visuais incluem `src/components/contacts-view.tsx` e `src/components/client-form.tsx`; interface em português brasileiro e reutilização dos padrões existentes.

### Inventário técnico antes de implementação

Inventário da etapa documental original; os itens pertinentes ao incremento foram inspecionados na implementação:

- [x] Página/rota que apresenta a listagem e os formulários de contatos.
- [x] Rotas API existentes, contratos de request/response e validações.
- [x] Schema atual, constraints, índices, migrations existentes e compatibilidade com bancos já criados.
- [x] Repositórios públicos e implementações SQLite/PostgreSQL.
- [x] Consumidores de contatos e conversão de Lead afetados pelo incremento.
- [x] Testes existentes de componentes, rotas, domínio, repositórios e migrations.
- [x] Dados legados representados em testes isolados de migration; **não houve auditoria de bancos reais**.

Não inferir que uma tela ou operação já existente atende ao escopo futuro sem inspecioná-la e validá-la.

## 4. Decisões

### Confirmadas pelo projeto

- [x] Contato pertence a cliente por `client_id`.
- [x] Contato é opcional no cadastro de cliente.
- [x] Cartão sem nome não é persistido; demais campos, inclusive aniversário, são opcionais.
- [x] Não presumir unicidade para CNPJ/e-mail nem exatamente um contato principal.

### Decisões para este incremento e limites futuros

- [x] Escopo, campos, validações e fluxo de conversão definidos no contrato implementado acima.
- [x] Nenhuma nova unicidade de e-mail nem cardinalidade de contato principal.
- [x] Desativação/reativação e filtros existentes preservados; não há exclusão física nova.
- [x] Proprietário inicial editável, sem atribuição retroativa a contatos legados.
- [x] Migrations propostas para SQLite e PostgreSQL, com defaults conservadores.
- [ ] Permissões específicas, ações em lote e novas regras de duplicidade/cardinalidade: fora do escopo; requerem definição separada.
- [ ] Aplicação de migrations em bancos reais: depende de autorização específica, backup e avaliação dos dados.
- [ ] Integração de migrations PostgreSQL em servidor descartável: não executada; testes atuais usam cliente simulado.

## 5. Fases de trabalho

### F0 — Descoberta e definição (incremento aceito)

- [x] Completar inventário técnico pertinente ao incremento da §3.
- [x] Confirmar escopo, regras e decisões da §4 com aceite do usuário.
- [x] Mapear fluxos e impactos nas entidades relacionadas afetadas.

**Aceite:** requisitos verificáveis registrados; nenhuma decisão necessária à implementação fica implícita.

### F1 — Domínio, schema e persistência

- [x] Determinar mudança de schema após comparar `database/init.sql`, migrations, constraints e consumidores.
- [x] Atualizar schemas novos e criar migrations numeradas para bancos existentes.
- [x] Atualizar implementações dos repositórios para os dois drivers, preservando contratos públicos.
- [x] Testar conversão/rollback e preservação de vínculos relacionados.

**Aceite:** dados e relações preservados nos drivers aplicáveis; migration validada em ambiente isolado/cópia; nenhuma migration aplicada a banco real sem autorização.

### F2 — API e regras

- [x] Implementar/ajustar endpoints conforme o contrato confirmado.
- [x] Validar entradas no servidor, associação Empresa/Lead, campos opcionais e erros.
- [x] Usar SQL parametrizado.

**Aceite:** casos válidos e inválidos têm respostas previsíveis; não é possível associar contato a cliente incorreto nem contornar validação via API.

### F3 — Interface

- [x] Implementar/ajustar listagem e formulários dentro do escopo aprovado.
- [x] Aplicar padrões de `docs/padrao-visual.md` e responsividade.
- [x] Manter interface coerente com API e fluxos existentes de erro/desativação.

**Aceite:** fluxo funcional e acessível em larguras relevantes; erros por campo seguem o padrão visual; nenhum comportamento não aprovado é introduzido.

### F4 — Testes, validação e entrega

- [x] Cobrir regras de domínio: sucesso, validações, limites e associação.
- [x] Cobrir rotas: status, mensagens e chamadas ao repositório com repositórios mockados.
- [x] Cobrir persistência/SQL com SQLite `:memory:` isolado e PostgreSQL com cliente simulado.
- [ ] Testar migration PostgreSQL com servidor descartável: pendente.
- [x] Cobrir componentes e interações relevantes.
- [x] Executar `npm test`, `npm run coverage`, `npm run lint` e `npm run build` (registro de 13/12).
- [x] Revisar diff e executar `git diff --check`.

**Aceite:** testes automatizados obrigatórios aprovados; pisos de cobertura do projeto mantidos; validações e limitações registradas com precisão.

## 6. Matriz de impactos a verificar

| Área | Impacto a avaliar | Situação |
|---|---|---|
| UI | Listagem, formulário, acessibilidade, responsividade e estados | Implementado e testado |
| API | Endpoints, contrato, validação e formato de erros | Implementado e testado |
| Schema | Tabelas, colunas, constraints, índices e relações | Atualizado para bancos novos |
| Migrations | Compatibilidade e transformação de dados existentes | SQLite isolado testado; PostgreSQL simulado; não aplicadas em bancos reais |
| Repositórios | Drivers SQLite/PostgreSQL | Implementados e testados |
| Testes | Domínio, rotas, repositórios, migrations e UI | Suíte, cobertura e build aprovados em 13/12 |

## 7. Critérios de aceite gerais

- [x] Escopo e regras deste incremento confirmados e documentados.
- [x] Vínculos Empresa/Lead preservados conforme o contrato adotado.
- [x] API valida entradas independentemente da interface.
- [x] Nenhuma nova unicidade/cardinalidade foi criada.
- [x] Migration SQLite testada isoladamente, sem aplicação em banco real; PostgreSQL simulado (integração real pendente).
- [x] Testes cobrem sucesso, validações, casos-limite e fluxos afetados.
- [x] Interface segue os padrões visuais e de acessibilidade do projeto.
- [x] Validações registradas; commits autorizados explicitamente pelo usuário em 14/12/2026.

## 8. Acompanhamento da implementação

### Checklist

- [x] F0 — Descoberta e definição do incremento concluída.
- [x] F1 — Domínio, schema e persistência implementados (migrations reais pendentes).
- [x] F2 — API e regras implementadas.
- [x] F3 — Interface implementada.
- [x] F4 — Testes e validações executados; integração PostgreSQL real pendente.
- [x] Aceite explícito registrado em 14/12/2026.

### Log por sessão

| Data | Resumo/evidência | Arquivos/escopo | Testes e validações | Decisões/pendências |
|---|---|---|---|---|
| 13/12/2026 | Criado plano versionável; somente documentação, sem implementação da feature. | `docs/plano-contatos.md` | Não executados: alteração documental. | Escopo e decisões da §4 pendentes; inventário técnico da §3 pendente. |
| 13/12/2026 | Implementação provisória e testes isolados de migrations/defaults legados SQLite e simulação PostgreSQL; revisão de diff. | Formulário, API, repositórios, schemas, migrations e testes (ver git status). | `npm test`: 2097 aprovados, 107 ignorados; `npm run coverage`: 88,16% statements, 84,89% branches, 84,35% functions, 89,86% lines; `npm run lint` e `npm run build`: aprovados; `git diff --check`: aprovado. | Migrations não aplicadas em bancos reais. Testes PostgreSQL sem servidor usam cliente simulado; testes de integração reais exigem banco explicitamente descartável e não foram executados. Aceite de produto pendente. |
| 14/12/2026 | Usuário validou explicitamente o incremento e autorizou documentação, commits e integração na main. | Contrato deste plano e alterações da branch. | Validação anterior registrada acima; revisão e verificação final da entrega são registradas no relatório de execução. | Migrations não executadas; teste PostgreSQL integrado em servidor descartável continua pendente. |

### Instruções para retomada

1. Ler `AGENTS.md`, este plano e `docs/padrao-visual.md`.
2. Inspecionar código, schema, migrations, contratos, repositórios e testes atuais; atualizar o inventário.
3. Resolver decisões pendentes antes de codificar regras dependentes.
4. Atualizar checklists/log somente com evidência; não estender o aceite a funcionalidades fora do contrato acima.
5. Não aplicar migrations a banco real nem apagar banco local sem autorização explícita; novos commits exigem validação conforme `AGENTS.md`.
