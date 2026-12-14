# Migrations

O schema de `database/init.sql` e as migrations desta pasta são aplicados
automaticamente na abertura do banco:

- pela aplicação Next.js, em `src/lib/db.ts`;
- pelo Electron, em um processo Node separado antes de iniciar o Next.js
  (ver `electron/database-migrations.cjs`);
- manualmente por `npm run db:migrate`, com caminho opcional:
  `npm run db:migrate -- /tmp/banco.sqlite`. A CLI respeita `SQLITE_PATH` e
  `.env.local` e, sem argumento, usa o caminho padrão de
  `database/sqlite-paths.cjs`.

## Formato e regras

Cada migration é um arquivo `.sql` com nome
`NNN_nome_em_snake_case.sql` (três dígitos, por exemplo
`001_contacts_soft_delete.sql`). Arquivos fora desse padrão, como este
`README.md`, são ignorados; versões duplicadas impedem a execução com erro.

- **Append-only:** nunca edite uma migration já publicada. Crie a próxima
  versão (`002_...`) para corrigir ou complementar o schema.
- **Mantenha `init.sql` e a migration em sincronia:** `init.sql` é o schema de
  um banco novo e precisa refletir o resultado final das migrations. Ao criar
  uma migration, atualize o `init.sql` de forma idempotente (`IF NOT EXISTS`,
  coluna já presente na definição da tabela etc.).
- Cada migration é executada uma única vez, em ordem numérica, dentro de uma
  transação. Se o SQL falhar, aquela migration sofre rollback e a versão não é
  registrada; o erro é propagado e interrompe a abertura da aplicação.
- **Ordem em banco existente:** as migrations pendentes rodam primeiro e o
  `init.sql` (idempotente) é aplicado depois. Assim um índice ou constraint do
  schema atual pode referenciar colunas criadas pela migration.
- **Não use `BEGIN`/`COMMIT`/`ROLLBACK` nem `PRAGMA`** dentro de uma migration:
  o runner já controla a transação e comandos de transação aninhados falham.
  Use apenas DDL/DML simples.

## Marcador `-- @applied-if`

Bancos antigos podem já conter a alteração sem ter o registro da migration
(aplicada manualmente, por exemplo). A primeira linha da migration pode declarar
um SELECT de verificação:

```sql
-- @applied-if: SELECT 1 FROM pragma_table_info('contacts') WHERE name = 'is_active'
```

O marcador só é reconhecido na primeira linha do arquivo e a consulta precisa
começar com `SELECT` ou `WITH` (somente leitura). Se o SELECT retornar uma
linha, considera-se que a migration já está refletida no banco e o runner
apenas registra a versão, sem executar o DDL. Sem o marcador, a migration sempre
executa quando não há registro. O `;` final do SELECT é opcional e removido pelo
runner. Erros de SQL na verificação citam a versão e o arquivo da migration.

## Registro, backup e proteção

As versões aplicadas ficam na tabela `schema_migrations`
(`version`, `name`, `applied_at`), criada pelo runner e também declarada em
`init.sql`.

Antes de aplicar migrations pendentes em um banco existente, o runner executa
`wal_checkpoint(TRUNCATE)` e copia o arquivo para
`<caminho-do-banco>.bak-<AAAAMMDDhhmmss>` (com sufixo `-2`, `-3`, ... se o
caminho já existir). O backup é criado **antes** de qualquer alteração,
inclusive da tabela `schema_migrations`; se outro processo estiver usando o
banco e o checkpoint não puder ser concluído, a migração é abortada com erro em
vez de gerar um backup possivelmente inconsistente. Bancos em memória
(`:memory:`, usado em testes) não geram backup.

Se `schema_migrations` tiver uma versão que não existe nesta pasta, o banco foi
criado por uma versão mais nova do CRM. O runner recusa a operação com uma
mensagem clara e não altera nada, evitando downgrade acidental.

## Renomeação `clients` → `companies` (migration 007)

A migration `007_rename_clients_to_companies.sql` renomeia a entidade canônica
`clients` para `companies` e a coluna `client_id` para `company_id` em
`contacts`, `opportunities`, `tasks` e `events`, preservando IDs, dados, FKs
compostas e a semântica de exclusão (`CASCADE` dos contatos; `RESTRICT` de
oportunidades/tarefas/eventos).

- Usa `ALTER TABLE ... RENAME TO` (tabela) e `ALTER TABLE ... RENAME COLUMN`
  (colunas), que propagam as referências de FK automaticamente; os índices são
  recriados com nomes canônicos (`companies_company_name_idx`,
  `contacts_company_id_idx`, etc.).
- O marcador `-- @applied-if` verifica a existência da tabela `companies` e
  torna a migration idempotente; em banco novo, o `init.sql` já cria `companies`
  e a migration 007 entra apenas como baseline.
- Os nomes das constraints de FK compostas (`opportunity_contact_client_fk`,
  `task_contact_client_fk`, `event_contact_client_fk`,
  `event_opportunity_client_fk`) são mantidos: o SQLite não renomeia constraints
  sem reconstruir a tabela, e esses identificadores são internos (não aparecem
  em API/UI).
- A entidade de negócio `Leads` permanece separada e a conversão lead→empresa
  continua explícita; o rótulo semântico `Indicação de Clientes` (fonte de lead)
  não foi alterado.

## Migrations PostgreSQL versionadas

O runner `database/postgresql/migrate.cjs` aplica `database/postgresql/init.sql`
e as migrations versionadas de `database/postgresql/migrations` (mesmo formato
`NNN_nome_em_snake_case.sql` e marcador `-- @applied-if`, com consulta
PostgreSQL, por exemplo contra `information_schema.tables`).

- Banco novo (sem `companies` nem `clients`): aplica o `init.sql` completo e
  registra todas as migrations como baseline, sem executar o DDL histórico.
- Banco existente: aplica as migrations pendentes em ordem, cada uma dentro de
  `BEGIN`/`COMMIT`/`ROLLBACK`, registra a versão em `schema_migrations` e, por
  fim, reaplica o `init.sql` (idempotente) — a ordem migrations → schema atual é
  a mesma do SQLite.
- Não há backup automático de arquivo (o banco é remoto); a proteção de dados
  fica a cargo do operador do PostgreSQL. Assim como no SQLite, bancos com
  migrations desconhecidas são recusados sem alteração.

A migration PostgreSQL correspondente à renomeação é
`database/postgresql/migrations/001_rename_clients_to_companies.sql`.

## Histórico de status dos leads

A migration SQLite `008_lead_status_history.sql` e a migration PostgreSQL
`database/postgresql/migrations/002_lead_status_history.sql` criam a tabela de
histórico depois das migrations anteriores de cada banco:

1. SQLite: `001`–`007`, depois `008_lead_status_history.sql`.
2. PostgreSQL: `001_rename_clients_to_companies.sql`, depois
   `002_lead_status_history.sql`.

Não execute os arquivos SQL manualmente em bancos de usuário. A aplicação e os
runners desktop aplicam as pendências automaticamente. Para execução manual,
use os runners, que registram versões e controlam as transações:

```sh
# SQLite: opcionalmente indique o arquivo; sem argumento usa o caminho padrão.
npm run db:migrate -- /caminho/para/crm.sqlite

# PostgreSQL: forneça uma URL de conexão com um banco autorizado.
CRM_POSTGRES_URL=postgres://usuario:senha@host:porta/banco \
  npm run db:migrate:postgres
```

Ao aplicar a migration em um banco existente, ela cria uma linha baseline por
lead: `from_status` fica nulo, `to_status` recebe o status corrente e
`event_order` começa em 1. `changed_at` é o instante UTC da implantação, não a
data original de criação do lead. A migration não reconstrói transições nem
presume etapas anteriores; somente mudanças posteriores à implantação podem
formar eventos históricos. Os dados e o status corrente dos leads não são
alterados.

No PostgreSQL, a migration `002` faz o baseline apenas quando `leads` já existe.
Em bancos legados anteriores à tabela de Leads, ela não cria dependências nessa
fase; o `init.sql`, aplicado depois pelo runner, cria `leads` e o histórico
vazios, sem baseline porque não havia Leads a migrar.

Em banco novo, o `init.sql` já contém a tabela. O runner registra a migration
como baseline sem executar o SQL histórico; portanto, não há leads existentes a
popular nesse momento. As migrations `008`/`002` não usam `-- @applied-if`:
uma tabela preexistente sem a versão registrada não é adotada automaticamente,
pois não é possível presumir que constraints, índices e linhas baseline estejam
completos. Se houver uma tabela de histórico criada manualmente, faça backup e
reconcilie o schema antes de executar o runner. SQLite cria backup
automaticamente antes de migrations pendentes; no PostgreSQL, o operador deve
garantir backup antes da execução.

## Contextos de tarefas

A ampliação de tarefas é aplicada depois das migrations de histórico de Leads:

1. SQLite: `001`–`008`, depois `009_task_contexts.sql`.
2. PostgreSQL: `001_rename_clients_to_companies.sql`,
    `002_lead_status_history.sql`, depois
    `003_task_contexts.sql`.

O contexto fica separado dos dados da tarefa:

- `tasks` guarda assunto, tipo, descrição, agendamento, duração opcional e
  status;
- `task_entity_links` relaciona cada tarefa a um único contexto por meio de
  `task_id`, `entity_type` e `entity_id`;
- `task_contact_associations` preserva, opcionalmente, o contato associado às
  tarefas antigas. Uma tarefa nova vinculada a uma empresa não precisa de
  contato.

A PK/FK `task_entity_links.task_id` impede mais de um vínculo por tarefa, e a FK
para `tasks` remove o vínculo junto com a tarefa. Como `entity_id` pode apontar
para tabelas diferentes, não há uma FK SQL polimórfica: triggers SQLite e
PostgreSQL validam tipo/alvo e impedem excluir ou trocar o ID de uma entidade
referenciada. O repositório cria a tarefa e seu vínculo na mesma transação; a
obrigatoriedade de haver um vínculo é, portanto, garantida pelo fluxo da
aplicação, não por uma FK adiada da tabela `tasks`.

Na migration SQLite, `tasks` é reconstruída. Cada tarefa antiga vira um contexto
`company` com o ID da empresa, e o contato antigo é preservado em
`task_contact_associations`. No PostgreSQL, a migration `003` faz o mesmo
backfill e remove as antigas colunas de contexto de `tasks`.

O PostgreSQL pode aplicar `003` antes de existir a tabela `leads`; a migration
não depende dela. O runner reaplica `init.sql` depois das migrations, criando
`leads` se necessário e instalando os triggers após a criação das quatro
entidades-alvo. Em banco novo, os runners aplicam o schema atual e registram as
migrations como baseline, sem executar os DDL históricos.

Adicionar um tipo de entidade não exige coluna nova em `tasks` nem reconstruir
essa tabela. Ainda requer registrar o tipo na validação/resolução da aplicação
e atualizar os triggers de validação e proteção contra órfãos nos dois bancos;
essa atualização é uma migration pequena.

## Ciclo de vida das tarefas

A migração de tipos e status vem depois dos contextos:

1. SQLite: `001`–`009`, depois `010_task_lifecycle.sql` e
   `011_company_description.sql`.
2. PostgreSQL: `001_rename_clients_to_companies.sql`,
   `002_lead_status_history.sql`, `003_task_contexts.sql`, depois
   `004_task_lifecycle.sql` e `005_company_description.sql`.

O que muda nos dois bancos:

- `contact_type` passa a aceitar `Tarefa`, `Ligar`, `Reunião`, `Almoço`, `Visita`
  e `WhatsApp`. Os tipos legados (`email`, `telefone`, `compromisso`) continuam
  no CHECK para que linhas históricas permaneçam válidas, mas a validação da
  aplicação só cria tarefas com os tipos novos.
- `status` passa a aceitar apenas `Agendada`, `Concluída` e `Cancelada`, com
  default `Agendada`. `Aberto` vira `Agendada` e `Concluído` vira `Concluída` na
  própria migration. `Atrasada` nunca é gravada: é derivada de `scheduled_at`
  vencido no fuso `America/Sao_Paulo` durante a leitura.
- `duration_minutes` é novo, opcional e só aceita inteiro maior que zero. Tarefas
  antigas ficam sem duração; nenhum valor é inventado.

No SQLite, `tasks` é reconstruída de novo: os vínculos de `task_entity_links` e
`task_contact_associations` são copiados para tabelas temporárias antes do
`DROP TABLE tasks` (a FK `ON DELETE CASCADE` apagaria as linhas filhas) e
restaurados depois. O trigger `task_entity_links_validate_insert` é remontado
depois do restauro, porque um vínculo histórico pode apontar para uma entidade
desativada depois da criação da tarefa. No PostgreSQL, a migration `004` troca
as constraints, converte os status e adiciona `duration_minutes`.

Bancos novos não executam nenhum desses DDL: o `init.sql` já descreve o schema
final, e `@init-check` confirma que `duration_minutes` e o novo default de
`status` estão no init dos dois bancos.
