# CRMini

[![CI](https://github.com/CRMini/CRMini/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/CRMini/CRMini/actions/workflows/ci.yml)
[![Release](https://github.com/CRMini/CRMini/actions/workflows/release.yml/badge.svg)](https://github.com/CRMini/CRMini/actions/workflows/release.yml)
[![Versão](https://img.shields.io/github/package-json/v/CRMini/CRMini?label=vers%C3%A3o)](https://github.com/CRMini/CRMini/releases)

Aplicação web de CRM para organizar empresas clientes, contatos, oportunidades e tarefas. Os dados são persistidos em um arquivo SQLite local; a interface permite acompanhar informações e atividades comerciais em um só lugar. O mesmo código roda no navegador (`npm run dev`) e em uma janela desktop com Electron.

![Demonstração das telas do CRMini: visão geral, clientes, contatos, oportunidades e tarefas](./docs/crmini-demo.gif)

## Funcionalidades

- **Visão geral:** métricas de contatos e oportunidades, oportunidades recentes e saudação com o nome configurado pelo usuário.
- **Clientes:** listagem, cadastro, edição, logo (enviado ou buscado automaticamente a partir do site do cliente) e desativação. Cada cliente pode ter vários contatos, exibidos no cadastro do cliente.
- **Contatos:** listagem com filtros, cadastro, edição, ativação/desativação e associação ao cliente.
- **Importação do LinkedIn:** seleção do `Connections.csv`, revisão das conexões, vínculo ou cadastro da empresa e importação em lote como contatos.
- **Oportunidades:** cadastro, acompanhamento por status, motivo de perda, valores, moedas, horas de projeto, página de detalhe com histórico e edição em rota própria.
- **Tarefas:** cadastro, filtros por dia/status e alteração entre `Aberto` e `Concluído`.
- **Histórico:** registro de eventos passados (reunião, ligação, e-mail, mensagem ou nota) na página do cliente, com vínculo opcional a um contato e a uma oportunidade. A consulta fica separada da edição do cadastro; eventos podem ser editados e excluídos logicamente.
- **Configurações:** nome do usuário (usado nas saudações) e, no aplicativo desktop, caminho do banco e pasta de imagens.
- **Aplicativo desktop:** splash de inicialização, barra lateral recolhível e atualização automática pelo GitHub Releases no app instalado.
- **Formulários:** autocomplete de endereço por CEP (ViaCEP), máscaras de CNPJ, CEP e telefone, além da busca de dados cadastrais pelo site da empresa.

## Tecnologias

- Next.js 15 e React 19
- TypeScript 5
- SQLite 3, acessado pela biblioteca `better-sqlite3` 13 (arquivo local, WAL e foreign keys)
- Electron 44, `electron-builder` 26 e `electron-updater` 6 para o aplicativo desktop
- ESLint 9 e Prettier 3 para análise estática e formatação
- Vitest 5 + React Testing Library/jsdom para testes automatizados de lógica e componentes React

## Requisitos

- Node.js **22.12 ou superior** e npm. Essa versão é exigida pelo Electron 44 e pelo Vitest 5.
- Para gerar os instaladores do Windows, o build precisa rodar em uma máquina Windows (veja [Distribuição](#distribuição-github-releases)).

## Configuração e execução local

Na raiz do repositório, instale as dependências:

```bash
npm install
```

Opcionalmente copie `.env.example` para `.env.local`. O Next.js e os scripts de banco (`db:seed` e `db:migrate`) leem esse arquivo. As variáveis disponíveis são:

- `SQLITE_PATH`: caminho do arquivo SQLite. Sem override, o banco fica em `$XDG_DATA_HOME/CRMini/crm.sqlite` ou `~/.local/share/CRMini/crm.sqlite` no Linux; `~/Library/Application Support/CRMini/crm.sqlite` no macOS; `%APPDATA%\CRMini\crm.sqlite` no Windows.
- `CRM_ASSETS_DIR`: pasta dos logos no modo web. Sem override, usa `./tmp/assets`. No aplicativo desktop o Electron define essa variável sozinho, junto do banco.
- `CRM_DB_DRIVER`: provedor de persistência lido no servidor: `sqlite` (padrão quando ausente) ou `postgres`. Valores desconhecidos interrompem a inicialização com erro explícito, sem fallback silencioso. O aplicativo desktop sempre usa SQLite.
- `CRM_POSTGRES_URL`: string de conexão PostgreSQL, obrigatória quando `CRM_DB_DRIVER=postgres`.
- `CRM_POSTGRES_MAX_CONNECTIONS`: limite de conexões do pool PostgreSQL. Sem override, usa 10.

Inicie a aplicação:

```bash
npm run dev
```

Acesse [http://localhost:3000](http://localhost:3000). Na primeira conexão, o arquivo do banco é criado e o schema de `database/init.sql` é aplicado automaticamente, sem etapa manual.

### Usar PostgreSQL no modo web

O schema SQLite continua sendo o padrão. O caminho mais curto usa o PostgreSQL local definido em `compose.yaml`:

```bash
npm run db:up          # sobe o PostgreSQL e espera ficar saudável
npm run dev:postgres   # aplica o schema e inicia o Next.js
npm run db:down        # derruba o container; os dados ficam no volume
```

`dev:postgres` usa `CRM_POSTGRES_URL` quando definida. Sem ela, usa `postgres://crm:crm@127.0.0.1:5432/crm`, o mesmo banco do compose, e avisa no terminal. As migrations são aplicadas antes do Next.js; se falharem, o servidor não inicia.

Para outro servidor PostgreSQL, basta definir a variável e rodar o mesmo script:

```bash
export CRM_POSTGRES_URL=postgres://usuario:senha@outro-host:5432/crm
npm run dev:postgres
```

O schema também pode ser aplicado isoladamente com `npm run db:migrate:postgres`.

`npm run db:migrate:postgres` aplica as migrations versionadas de `database/postgresql/migrations` em ordem e, em seguida, reaplica `database/postgresql/init.sql` de forma idempotente. Em banco novo, o `init.sql` cria tudo e as migrations entram apenas no registro (`schema_migrations`); em banco existente, só as migrations pendentes rodam, cada uma em transação com `BEGIN`/`COMMIT`/`ROLLBACK`, antes do schema atual. O comando precisa ser executado antes de subir a aplicação. O banco começa vazio: `npm run db:seed` continua sendo exclusivo do SQLite. No desktop, o Electron força `sqlite` e ignora essas variáveis.

### Imagem Docker para o modo web

O `Dockerfile` gera a imagem web standalone com PostgreSQL. Pull requests
validam build e smoke sem publicar. Pushes em `main` e execuções manuais
**sobre main** chamam gates, publicam `sha-<SHA completo>` e
`web-vX.Y.0` no GHCR e implantam o digest validado após migrations. Cada
publicação incrementa o minor a partir da última release desktop publicada e
da última tag web no pacote GHCR; tags desktop **não** disparam deploy web.
**Um administrador deve configurar required reviewers nos ambientes
ContainerRegistry e Production**; referenciá-los no YAML não exige aprovação
por si só. Não há tag `latest`.
Para configuração de runtime, GHCR, Azure Container Apps, migrations, backups,
retenção e limitações de segurança, veja o
[guia da imagem web](docs/container-registry.md).

Os testes PostgreSQL usam o serviço **separado** `postgres-test` (container
`crm-postgres-test`, porta local `127.0.0.1:55432`, usuário `test`, banco
`crm_test` e dados temporários em `tmpfs`). Docker e Docker Compose são
necessários. O comando sobe **somente** esse serviço, espera o healthcheck,
roda testes de repositório e de migrations e remove automaticamente o
container de teste ao terminar (inclusive em caso de falha):

```bash
npm run test:postgres
```

**Atenção:** esses testes apagam registros, e a suíte de migrations executa
`DROP TABLE ... CASCADE` no banco de teste. Não aponte
`CRM_TEST_POSTGRES_URL` para um banco de desenvolvimento: o runner e o setup do
Vitest recusam host, porta, usuário e nome de banco diferentes do destino
isolado. Se a porta 55432 já estiver ocupada, libere-a antes de executar.
Não use `docker compose down -v`: o volume `crm-postgres-data` do serviço dev
deve ser preservado. O `tmpfs` de teste perde seus dados quando o container é
removido. Com a URL de teste presente, o Vitest roda os arquivos em série para
evitar colisões. No CI, o job `integration-tests` usa um serviço
`postgres:17-alpine` próprio em `127.0.0.1:5432/crm_test` e habilita
`CRM_TEST_POSTGRES_DISPOSABLE=1` para executar também as migrations; o job
`unit-tests` mantém SQLite e os pisos de cobertura.

### Paginação das tarefas

`GET /api/tasks` continua retornando o array completo quando `paginated` não é
informado. Para consultas externas, `?paginated=1&page=1&pageSize=25` retorna
`{ items, page, pageSize, hasMore }`, com `page` a partir de 1 e `pageSize` em
25, 50 ou 100 (padrão: 25). Os filtros existentes de data, status, Lead, empresa
e oportunidade permanecem disponíveis; a ordenação segue o contexto e usa o
ID como desempate. A tela de tarefas usa páginas de 25 itens (ajustáveis para
50 ou 100) e aplica no servidor os filtros de status, tipo de atividade, tipo
de vínculo e registro vinculado antes da paginação. Os filtros `context_type`,
`context_id` (junto ao tipo) e `contact_type` são exclusivos de `paginated`.
`GET /api/tasks/references` retorna somente `{ type, id, label }` para os
vínculos distintos das tarefas, opcionalmente filtrados por `date` (dia civil
`YYYY-MM-DD`). As opções de registro permanecem independentes da página e dos
demais filtros, sem carregar tarefas ou entidades completas.

### Medição isolada de consultas

`node scripts/benchmark-sqlite.cjs 1000` mede consultas representativas usando
apenas SQLite em memória e dados sintéticos. Veja escopo, limitações e leitura
dos planos de execução em [docs/benchmark-consultas.md](docs/benchmark-consultas.md).

## Executar no Electron

Para desenvolver na janela desktop, use:

```bash
npm run desktop:dev
```

Esse comando inicia o Electron com `next dev`. Alterações no código do Next.js são atualizadas automaticamente, sem executar `npm run build`. Encerre outras instâncias do CRM antes de iniciar.

Para executar a versão de produção dentro do Electron:

```bash
npm run desktop
```

O comando `npm run desktop` executa `desktop:build` (equivalente a `npm run build && npm run prepare:standalone`) e, em seguida, `check:electron-abi` e o Electron servindo o build standalone (`.next/standalone/server.js`). Ele sempre gera o build antes de abrir a janela. Alterações no código do Electron exigem reiniciar o aplicativo. Veja também [electron/README.md](./electron/README.md).

O servidor standalone roda sob `ELECTRON_RUN_AS_NODE`. O `better-sqlite3` 13 usa prebuilds N-API (`prebuilds/<plataforma>-<arch>.node`), compatíveis com Node e Electron, então não é preciso reconstruir o módulo para cada runtime. O comando `npm run desktop` executa `npm run check:electron-abi` antes de abrir a janela e falha com uma mensagem explícita se o prebuild da plataforma não carregar.

A preferência de barra lateral recolhida/expandida é salva em `userData/preferences.json` no Electron e em `localStorage` (`crmini.sidebar.collapsed`) no navegador. A splash de inicialização permanece visível enquanto o banco/migrations e o servidor Next.js são preparados.

## Distribuição (GitHub Releases)

O aplicativo desktop é distribuído pelo GitHub Releases: enviar uma tag `vX.Y.Z` dispara apenas `.github/workflows/release.yml`, que gera instaladores em `windows-latest`. A publicação e o deploy web são independentes, exclusivos de pushes em `main` ou dispatch sobre `main`; a tag desktop não os aciona.

Para publicar uma versão:

1. Atualize `version` no `package.json` e no `package-lock.json` (prefira `npm version X.Y.Z --no-git-tag-version`) e faça um commit de versionamento.
2. Crie uma tag anotada no mesmo valor, com o prefixo `v`: `git tag -a vX.Y.Z -m "🔖 CRMini X.Y.Z"`.
3. Envie o commit e a tag: `git push origin main && git push origin vX.Y.Z`.

O critério de escolha do número (SemVer e a política para versões `0.x`) e o checklist completo estão em [`.agents/skills/release-semver/SKILL.md`](./.agents/skills/release-semver/SKILL.md). Ambos os workflows exigem tag `vX.Y.Z` idêntica à `version` do `package.json` (sem `v`). Eles também podem ser executados manualmente (`workflow_dispatch`) sem publicar: no desktop, os `.exe` gerados ficam disponíveis no artefato `crmini-windows` da execução (retenção de 7 dias). Consulte [o guia do GHCR](docs/container-registry.md) para permissões de Packages, conferência da imagem e configuração de runtime.

Cada execução disparada por tag publica os dois instaladores e os metadados de atualização (`latest.yml` e `*.blockmap`):

- `CRMini-<versão>-setup.exe`: instalador NSIS por usuário, sem exigir administrador, com atalhos no menu Iniciar e na área de trabalho e desinstalador registrado. Desinstalar não apaga o banco, as preferências nem os logos do usuário.
- `CRMini-<versão>-portable.exe`: executa sem instalar, mas continua gravando os dados no diretório do usuário.
- `latest.yml` e `*.blockmap`: consumidos pelo `electron-updater` para oferecer a atualização automática.

O build precisa rodar no Windows: o `better-sqlite3` carrega um binário nativo por plataforma/arquitetura (`prebuilds/win32-x64.node`), então um pacote gerado em Linux não serve para Windows. Para gerar localmente em uma máquina Windows, use `npm run package:win` (instaladores em `dist/`) ou `npm run package:dir` (apenas o diretório `dist/win-unpacked`, útil para inspeção).

A partir da 0.2.0 o app instalado se atualiza pelo próprio GitHub Releases: o `electron-updater` lê o feed gerado a partir de `build.publish`, então o repositório precisa ser **público** e cada release precisa publicar `latest.yml` e os `*.blockmap` (o workflow valida esses arquivos antes de publicar). A checagem roda em segundo plano e o download só começa quando o usuário aceita; o `portable.exe` e o `npm run dev` não se atualizam. Para desligar a checagem no app instalado, defina `CRM_DISABLE_UPDATES=1`. O comportamento completo está em [electron/README.md](./electron/README.md).

As notas da release são geradas automaticamente a partir dos commits (`generate_release_notes`), mas podem vir apenas com o link do changelog. O checklist em [`.agents/skills/release-semver/SKILL.md`](./.agents/skills/release-semver/SKILL.md) orienta revisar e, se necessário, preencher a descrição em português.

Os binários **não são assinados**: o SmartScreen pode exibir o aviso "O Windows protegeu o seu PC" na primeira execução, e a liberação exige "Mais informações → Executar assim mesmo". A assinatura de código continua fora do fluxo; a atualização automática existe a partir da 0.2.0 e o aviso do SmartScreen também aparece nas atualizações. O plano técnico completo está em [docs/empacotamento-windows.md](./docs/empacotamento-windows.md).

## Banco de dados e migrations

O banco é um arquivo SQLite local no diretório de dados do usuário (configurável por `SQLITE_PATH`). No Electron, o banco padrão fica em `app.getPath("userData")/crm.sqlite`: `%APPDATA%\CRMini` no Windows, `~/.config/CRMini` no Linux e `~/Library/Application Support/CRMini` no macOS. A escolha de outro banco é feita em Configurações e fica salva nas preferências do usuário; o app reinicia para abrir o novo caminho, sem mover ou apagar o anterior. Se o caminho salvo não estiver disponível ou for inválido, o app informa o problema e oferece seletor explícito de recuperação; cancelar encerra o app preservando a preferência e sem criar banco vazio.

Na abertura, as migrations pendentes de `database/migrations` são executadas automaticamente em ordem e, em seguida, o schema de `database/init.sql` é reaplicado de forma idempotente (em banco novo, o `init.sql` cria tudo e as migrations históricas entram apenas no registro). No Electron, as migrations rodam antes de iniciar o Next.js, e uma falha impede a abertura da janela. A CLI também está disponível:

```bash
npm run db:migrate
npm run db:migrate -- /tmp/banco.sqlite
```

Antes de aplicar migrations pendentes, o runner cria uma cópia de segurança `<caminho-do-banco>.bak-<AAAAMMDDhhmmss>`; bancos criados por uma versão mais nova do CRM, com migrations desconhecidas, são recusados sem alteração. O formato append-only e as regras de `init.sql` estão em [database/migrations/README.md](./database/migrations/README.md).

A migration SQLite `011_company_description.sql` e a PostgreSQL `005_company_description.sql` acrescentam `companies.description` sem alterar as observações (`notes`) existentes. Faça backup antes de atualizar um banco existente e execute o runner correspondente antes de iniciar a aplicação; não execute essas migrations manualmente duas vezes. A listagem de Empresas mostra último contato apenas para eventos ativos de reunião, ligação, e-mail ou mensagem; notas e tarefas agendadas não contam. Empresas sem registros relacionados podem ser removidas fisicamente; com contatos, oportunidades, eventos ou tarefas relacionadas, a ação apenas desativa a empresa e preserva o histórico.

As migrations SQLite `013_opportunity_recurring_revenue.sql` e PostgreSQL `007_opportunity_recurring_revenue.sql` acrescentam `opportunities.recurring_revenue` (0 ou 1), com padrão 0 para os registros existentes. Antes de atualizar bancos existentes, faça backup e execute o runner correspondente (`npm run db:migrate` no SQLite ou `npm run db:migrate:postgres` no PostgreSQL) antes de iniciar a aplicação; não execute os arquivos SQL manualmente duas vezes.

As migrations SQLite `014_opportunity_options.sql` e PostgreSQL `008_opportunity_options.sql` criam o catálogo persistente de tecnologias e tipos de serviço. As opções antigas preenchidas em oportunidades também aparecem na seleção; novas opções podem ser cadastradas pelo formulário da oportunidade. Execute o runner correspondente após backup e antes de iniciar a aplicação com bancos existentes.

As migrations SQLite `015_task_status_changed_at.sql` e PostgreSQL `009_task_status_changed_at.sql` adicionam a data UTC da transição do status das tarefas. Tarefas antigas permanecem com data de transição desconhecida (`NULL`); `updated_at` não permite recuperar a data histórica com segurança. Faça backup e execute o runner correspondente antes de iniciar a aplicação com bancos existentes.

As migrations SQLite `016_task_responsible.sql` e PostgreSQL `010_task_responsible.sql` adicionam o responsável opcional em texto livre e classificam tarefas antigas dos tipos `email`, `telefone` e `compromisso` como `Tarefa`, sem alterar os vínculos nem as datas. Após fazer backup de um banco existente, execute `npm run db:migrate` (SQLite) ou `npm run db:migrate:postgres` (PostgreSQL).

Crie tarefas na aba **Tarefas** da Empresa ou da Oportunidade e em **Comunicação** no Lead salvo. A Empresa agrega também tarefas de seus contatos, oportunidades e leads convertidos. Use os filtros de tipo de vínculo e de registro na lista geral ou na Empresa. **Encerrar tarefa** muda o status para **Concluída**; **Cancelar tarefa** exige confirmação. Tarefas concluídas ou canceladas não podem ser editadas.

No desktop, os logos ficam em `assets/` na mesma pasta do banco em uso (Configurações exibe o caminho). Para backup ou para levar o CRM a outro computador, encerre o app e copie o arquivo do banco (por exemplo, `<pasta>/crm.sqlite`) junto da pasta `<pasta>/assets/`; copiar só o banco deixa as imagens para trás. No modo web, os logos ficam em `CRM_ASSETS_DIR` ou, sem override, em `tmp/assets`, um armazenamento provisório não versionado. Além do upload, o logo pode ser buscado no site do cliente: a busca usa `<link rel="icon">`, `apple-touch-icon`, `og:image` e, por fim, `/favicon.ico`, e aceita apenas PNG, JPG ou WebP até 2 MB (SVG é rejeitado).

O cadastro de cliente também pode buscar os dados cadastrais no site da empresa: razão social, nome fantasia, CNPJ, telefone, e-mail e endereço. A busca lê os dados estruturados da home (JSON-LD, OpenGraph e microdata) e o texto visível, sem crawl e sem gravar nada no servidor; o resultado aparece em uma prévia revisável campo a campo, e campos já preenchidos só são substituídos com marcação explícita do usuário.

O histórico da página do cliente registra o que já aconteceu (evento = passado); agendamentos continuam em Tarefas (tarefa = futuro). Cada evento tem uma data civil (`occurred_at`), não pode ser futuro e aceita vínculo opcional com um contato e uma oportunidade do mesmo cliente. Em `/clientes/[id]` ficam o resumo, os contatos e o histórico; o formulário de edição fica em `/clientes/[id]/editar`.

Para descartar completamente o banco em uso e recriá-lo do zero, encerre o app e apague o arquivo indicado em Configurações no desktop (ou o caminho de `SQLITE_PATH`/padrão no modo web), junto dos arquivos `-wal` e `-shm` ao lado dele. Isso apaga todos os dados.

Para inserir os dados de demonstração (três empresas, seis contatos e três oportunidades), execute:

```bash
npm run db:seed
```

O seed pode ser executado novamente sem duplicar esses registros; ele usa `ON CONFLICT (id) DO UPDATE` e atualiza os registros de demonstração.

### Convenções de dados

- IDs são UUIDs em texto gerados pela aplicação.
- Booleanos são `INTEGER` 0/1 no banco e `true`/`false` nas respostas das APIs.
- Valores monetários e horas de projeto são `TEXT` com decimal canônico (ex.: `"1234.56"`), preservando a precisão decimal; somas do painel usam aritmética de centavos inteiros.
- Datas civis (aniversário, abertura de oportunidade) são `TEXT` no formato `YYYY-MM-DD`, sem conversão de fuso.
- Instantes (`created_at`, `updated_at`, `scheduled_at`) são `TEXT` ISO-8601 em UTC (`YYYY-MM-DDTHH:MM:SS.sssZ`), apresentados na interface no fuso `America/Sao_Paulo`.
- A busca textual usa `LIKE` do SQLite, que ignora maiúsculas/minúsculas apenas para caracteres ASCII.

## Importação do LinkedIn

A tela **Contatos → Importar do LinkedIn** (`/contatos/importar`) lê o `Connections.csv` exportado pelo LinkedIn. O arquivo é interpretado no navegador e não é enviado ao servidor; apenas as conexões selecionadas são enviadas para a API.

- O parser ignora o preâmbulo do export, remove BOM, aceita campos entre aspas e detecta `,`, `;` ou tabulação no cabeçalho.
- Limites: 5 MB e 10.000 conexões por arquivo; a importação aceita até 1.000 contatos por requisição.
- Duplicatas fortes são bloqueadas: mesma URL de perfil do LinkedIn em contato ativo (global) ou mesmo e-mail em contato ativo do mesmo cliente. A checagem é repetida no servidor.
- Empresas são associadas pelo nome normalizado (sem acentos, caixa e espaços repetidos). Empresas não cadastradas podem ser criadas em um formulário aberto logo abaixo da própria conexão, sem perder a seleção.
- O progresso (conexões interpretadas, seleção, filtros, página e rolagem) fica no `sessionStorage` desta aba por até duas horas. Assim, ao abrir o detalhe de um contato e voltar, a lista retorna exatamente ao ponto anterior. O rascunho é limpo ao descartar o arquivo ou fechar a aba e nunca contém o texto bruto do CSV.
- Links para o detalhe do contato a partir da importação usam `?returnTo=/contatos/importar`; o botão de voltar do formulário retorna à importação.
- A importação grava em uma única transação. Falhas de banco fazem rollback total; itens inválidos ou duplicados são devolvidos com o motivo.
- Nenhuma migration é necessária: `contacts` já possui os campos usados e não há índice único de e-mail ou LinkedIn.

## Testes e validação

Execute os testes automatizados (não precisam de serviços externos) com Vitest:

```bash
npm test
```

Os testes ficam próximos aos módulos em `src/` e são descobertos por `src/**/*.test.{ts,tsx}`. `npm run test:components` também executa a suíte Vitest completa. Os testes de repositório usam um banco SQLite em memória, isolado do banco local.

Para medir a cobertura (Vitest + V8, relatório em texto, HTML e JSON-summary em `coverage/`):

```bash
npm run coverage
```

A cobertura inclui `src/**/*.{ts,tsx}`, `electron/**/*.cjs` e `scripts/**/*.cjs`. O comando aplica os pisos mínimos configurados em `vitest.config.mts` (statements 80, branches 82, functions 72, lines 81) e falha se a cobertura ficar abaixo deles. Ao adicionar testes que elevem a cobertura de forma sustentada, atualize os pisos no mesmo commit.

Para verificar lint, formatação e gerar a versão de produção:

```bash
npm run lint
npm run format:check
npm run build
```

Use `npm run format` para aplicar o Prettier. O build usa `output: "standalone"`; por isso `npm run start` não é compatível com essa configuração. Para pré-visualizar a versão de produção no navegador, gere o standalone e execute o servidor diretamente:

```bash
npm run build
npm run prepare:standalone
node .next/standalone/server.js
```

### Integração contínua

No PR, [`.github/workflows/container.yml`](./.github/workflows/container.yml) chama o [CI reutilizável](./.github/workflows/ci.yml) e testa a imagem sem publicar. Para push em `main` ou dispatch sobre `main`, [`.github/workflows/deploy-web.yml`](./.github/workflows/deploy-web.yml) chama o mesmo CI uma vez (lint, cobertura, build e integração PostgreSQL), depois container para publicar e testar a imagem e finalmente Production para migrations e deploy. Atualize checks obrigatórios que apontavam para a execução independente do CI. O relatório de `coverage/` é publicado como artefato `coverage-report` quando o job falha. `npm run format:check` ainda não é um gate do CI.

O workflow [`.github/workflows/release.yml`](./.github/workflows/release.yml) também executa `npm run coverage` antes de empacotar os instaladores, então uma tag `vX.Y.Z` não publica release com teste ou cobertura falhando.

## Verificação de responsividade

A checagem de responsividade é manual e opcional: abre cada rota no Chromium do Electron em modo headless, redimensiona a janela e reporta overflow de página e conteúdo cortado nas listagens (`.contact-row-actions` e `.task-status`). Ela percorre 10 rotas (incluindo `/configuracoes` e as telas de cadastro) em 21 larguras, de 320 a 1440 px, com as transições dos breakpoints 600/601, 680/681 e 900/901. Precisa de um servidor da aplicação rodando em paralelo — inicie `npm run dev` em outro terminal — e não faz parte de `npm test`. O Chromium usado é o do Electron, então as dependências de desenvolvimento precisam estar instaladas:

```bash
npm run layout:check
```

Para apontar para outra instância, defina `LAYOUT_BASE_URL` (padrão `http://localhost:3000`):

```bash
LAYOUT_BASE_URL=http://localhost:3001 npm run layout:check
```

O comando imprime uma linha por problema com rota, largura e medida, termina com `X verificações, Y problemas` e sai com código 1 se algo falhar. Listagens vazias impedem a medição de conteúdo cortado; rode `npm run db:seed` para usar os dados de demonstração.

Clientes não são excluídos pela aplicação: a ação disponível os desativa e preserva o histórico. Contatos também são desativados em vez de removidos, podendo ser reativados. A duração de projeto é persistida em horas (8 por dia, 40 por semana e 160 por mês). Datas e horários seguem o padrão brasileiro na interface e o fuso `America/Sao_Paulo`; instantes são armazenados em UTC, enquanto campos de data civil permanecem sem conversão de fuso. Logos aceitam PNG, JPG ou WebP até 2 MB; no desktop eles são gravados em `assets/` junto do banco escolhido e, sem o app desktop, em `CRM_ASSETS_DIR` ou `tmp/assets`. A busca pelo site só ocorre por ação do usuário, substitui o logo atual após confirmação, exige site público acessível (endereços privados ou internos são bloqueados) e conexão com a internet. A busca de dados cadastrais é pontual (uma única requisição à home), exige site público, não persiste nada no servidor e nunca substitui um campo preenchido sem confirmação do usuário.
