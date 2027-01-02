# Imagem web no GHCR

Esta imagem executa **somente o modo web**, em Node.js 22, com Next.js
standalone e PostgreSQL. Não é o aplicativo Electron e não inclui o banco
SQLite, arquivos `.env`, logos enviados nem dados locais. O `Dockerfile` usa
`CRM_DB_DRIVER=postgres`, escuta na porta `3000` como usuário `node` e inclui
`database/postgresql` para executar migrations separadamente.

## Construção e publicação

No PR, [container.yml](../.github/workflows/container.yml) chama o CI
reutilizável (lint, cobertura, build e integração PostgreSQL), constrói e
testa a imagem com PostgreSQL descartável sem publicar. No push em `main` ou
dispatch **sobre main**, [deploy-web.yml](../.github/workflows/deploy-web.yml)
chama o CI uma única vez no SHA do evento, depois chama container para
construir **uma vez**, carregar a imagem local, executar o smoke e **só então**
publicar as tags. Production recebe exclusivamente o digest validado para
migrations e deploy. Ajuste checks obrigatórios que apontavam para o CI
independente. Push de tag desktop aciona apenas
[release.yml](../.github/workflows/release.yml), não o deploy web.

| Evento                      | Resultado                                                                  |
| --------------------------- | -------------------------------------------------------------------------- |
| Pull request                | Gates, build e smoke; **sem credenciais de publicação**                    |
| `workflow_dispatch` em main | Gates, publicação e deploy após aprovação configurada nos dois ambientes   |
| Push em `main`              | Gates, `sha-<SHA completo>` e `web-vX.Y.0`, migrations e deploy por digest |
| Push de tag `vX.Y.Z`        | Somente release desktop, sem imagem ou deploy web                          |

Configure as variáveis `REGISTRY=ghcr.io` e `IMAGE_NAME=crmini/crmini` no
ambiente GitHub **ContainerRegistry** (ajuste o nome para seu pacote). **Configure
required reviewers manualmente nesse ambiente E em Production** antes da
primeira publicação: o workflow não cria nem garante aprovações sozinho.
Sem essa configuração, os jobs entram automaticamente nos ambientes.
Não há alias `latest`. Não há publicação em PR ou tag. Só o job `publish` possui
`packages: write` e usa `GITHUB_TOKEN` via `docker/login-action@v3`.
`actions/checkout@v4` fixa o commit; `docker/setup-buildx-action@v3`
prepara o builder e `docker/build-push-action@v6` constrói com
`push: false`, `load: true`. `scripts/docker-smoke.sh` testa `crmini:smoke`
localmente; **falha do smoke impede qualquer publicação**. Só após o smoke,
`docker tag` cria duas referências para o mesmo image ID, `docker push`
publica ambas e `docker buildx imagetools inspect` consulta os dois digests
no registro; o job exige digests idênticos e baixa `@digest` para confirmar
que seu image ID corresponde ao testado. O digest do build local **não**
é tratado como digest do registro. Só então o job expõe
ao deploy a referência completa `REGISTRY/IMAGE_NAME@sha256:...`. Cada publicação
inclui as tags `sha-<SHA completo>` e `web-vX.Y.0` com metadados OCI de fonte,
revisão, versão web e data de criação UTC. O workflow reutilizável retorna
commit, versão, digest e imagem por digest, e os jobs registram resumos
`GITHUB_STEP_SUMMARY` sem credenciais. O script consulta a **última release desktop publicada** pela API
GitHub (`releases/latest`) e todas as versões do pacote GHCR (API de pacotes
de organização ou usuário, com paginação), usando o maior minor desktop/web
mais um; por exemplo, desktop `v0.12.4` gera `web-v0.13.0` e a publicação
seguinte `web-v0.14.0`. Não altera `package.json` nem cria Git tags. A leitura
usa somente `GITHUB_TOKEN` com `packages: write` (inclui leitura). Um pacote
inexistente pode retornar 404 antes da primeira publicação; confirme que o
token tem acesso ao pacote se este já existir. Qualquer erro 403/429 da API
falha fechado; não invente tag se a leitura falhar. `concurrency` serializa
publicações web no workflow, sem cancelar jobs em andamento, mas GitHub mantém
somente **um pending** por grupo: pushes intermediários podem não ser publicados,
e publicadores externos ao workflow ainda podem sobrescrever tags. Se o
smoke falhar, **nenhuma tag é publicada**. Se uma das duas publicações ou
a verificação posterior falhar, tags podem já ter sido publicadas, porém
nenhum deploy ocorre; não promova sem verificar o workflow. O image ID
comprova a configuração local, não garante bytes idênticos no manifest do
registro (o daemon pode recomprimir camadas); a equivalência de digest
entre as duas tags e o pull por digest comprovam a identidade promovida.
Acesso para leitura do pacote (público
ou privado), permissões da organização e política de retenção/exclusão de
imagens precisam ser configurados no GHCR pelo responsável; este workflow
**não remove imagens antigas**. Tags do registro podem ser sobrescritas por
quem tem permissão: para rollback ou reprodutibilidade, prefira fixar o
digest `@sha256:...` após a publicação e controle a retenção no GHCR.

Em push ou dispatch sobre main, o job `production` aguarda `publish` e entra no ambiente
GitHub **Production** (que só exige aprovação quando required reviewers estão
configurados pelo administrador). Usa OIDC (`id-token: write`) com os secrets do
repositório `CRMINIWEB_AZURE_CLIENT_ID`, `CRMINIWEB_AZURE_TENANT_ID` e
`CRMINIWEB_AZURE_SUBSCRIPTION_ID`, além das variáveis do ambiente Production
`CRMINIWEB_AZURE_RESOURCE_GROUP`, `CRMINIWEB_AZURE_MIGRATION_JOB` e
`CRMINIWEB_AZURE_CONTAINER_APP`. Executa o job manual de migrations com o
digest publicado, espera o sucesso (até 10 minutos) e somente então atualiza
o Container App com **o mesmo digest**. Antes de obter o token OIDC, confere
que todas as variáveis e secrets necessários existem; depois de autenticar,
confere que o job e o app existem, que o app tem apenas um container, modo
`Single`, um job manual com comando `node database/postgresql/migrate.cjs`
e uma probe de readiness configurada. Se houver registros privados
configurados no job, confere que incluem GHCR (não há prova de pull em preflight;
a execução do job valida o acesso real). Após a atualização, aguarda
até 10 minutos pela revisão mais recente **igual à latestReadyRevisionName**,
com 100% do tráfego, ativa, `Healthy`, `Running` e com a
imagem **exatamente** igual ao digest validado. Falha ou timeout deixam o
workflow vermelho (não há rollback automático). A probe deve verificar o
serviço real, incluindo a conexão ao banco quando apropriado; estado saudável
da revisão não garante que uma rota de ingress privado seja acessível do
runner GitHub. Opcionalmente configure `CRMINIWEB_SMOKE_URL` (HTTPS,
variável de Production) e `CRMINIWEB_SMOKE_TOKEN` (secret de Production) para
smoke HTTP autenticado de um endpoint acessível ao runner; ambos são
obrigatórios se qualquer um for informado. Sem acesso autorizado do runner,
valide HTTP por monitor dentro da rede privada; não abra ingress público só
para este workflow.
O job e a aplicação devem existir e estar configurados com acesso ao registro,
rede, banco, armazenamento persistente e secrets de runtime. Os secrets
`CRMINIWEB_REGISTRY_USERNAME`/`CRMINIWEB_REGISTRY_PASSWORD` do repositório
podem ser usados na configuração prévia de leitura no Azure, mas não são
necessários ao push no GHCR e não são passados à aplicação pelo workflow.
Configure aprovação, política de branches/tags e credencial federada do Azure
para Production no GitHub/Azure antes de usar o deploy; o workflow não
provisiona essas configurações. **Configure required reviewers manualmente
em Production e ContainerRegistry**: referenciar os ambientes no YAML não
exige aprovação por si só. `concurrency: production-deploy` impede duas
execuções simultâneas no job de produção, mas o GitHub não garante ordem FIFO
e mantém apenas uma execução pendente por grupo; um push novo pode substituir
o pendente. O job confere main antes de **atualizar o template do job**,
antes de iniciar sua execução e antes de atualizar o app; commits obsoletos
falham sem iniciar novas mutações. O template é atualizado por
`az containerapp job update --image <digest>` após o preflight; depois
`az containerapp job start` retorna o nome da execução desta tentativa.
O workflow compara o nome com a lista de execuções anteriores e consulta
o status da execução exata, nunca o último status agregado. A atualização
do template persiste mesmo se o job falhar ou main mudar antes do start.

Os workflows de desktop e web são independentes: uma falha em um não desfaz
o que o outro publicou. Habilite GitHub
Actions e GitHub Packages para o repositório/organização e permita ao
`GITHUB_TOKEN` publicar pacotes (`packages: write` no job de publicação);
não é necessário PAT nem criar a release ou o pacote manualmente. Se a
publicação da imagem falhar por permissões, confira as configurações de
Actions/Packages e o acesso do repositório ao pacote GHCR existente.

## Execução e migrations

Configure `CRM_POSTGRES_URL` **apenas em tempo de execução** por secret
(não use build args). O banco PostgreSQL deve ser acessível pela rede do
container e ter backup, retenção e controles de acesso próprios. Monte
armazenamento persistente gravável pelo usuário `node` em `/app/data/assets`
ou defina `CRM_ASSETS_DIR` para outro caminho persistente; sem isso os uploads
somem ao recriar o container. Não exponha credenciais em logs ou arquivos
versionados.

Exemplo local, com a URL já definida no ambiente e o PostgreSQL acessível na
rede Docker `minha-rede` (crie/configure a rede e o banco separadamente):

```bash
docker build -t crmini:local .
# Faça backup do banco antes de qualquer atualização.
docker run --rm --network minha-rede \
  -e CRM_POSTGRES_URL="$CRM_POSTGRES_URL" crmini:local \
  node database/postgresql/migrate.cjs
docker run --rm --network minha-rede -p 127.0.0.1:3000:3000 \
  -e CRM_POSTGRES_URL="$CRM_POSTGRES_URL" \
  -v crmini-assets:/app/data/assets crmini:local
```

Execute migrations **uma vez por atualização**, antes de trocar o serviço,
com a **mesma imagem/digest** que será implantada; não rode migrations
automaticamente em cada inicialização/réplica. Faça backup, coordene a
parada/compatibilidade da versão anterior e impeça o rollout se a migration
falhar. Cada arquivo de migration PostgreSQL é transacional, mas a sequência
de arquivos **não** é uma única transação: se um arquivo posterior falhar,
os anteriores continuam aplicados. Prepare backup e recuperação antes da
aprovação de Production. Em banco novo, o runner aplica o schema; em banco existente, aplica
apenas migrations pendentes. Não aplique migrations a produção sem autorização
e plano de recuperação. `bash scripts/docker-smoke.sh crmini:local` usa um
PostgreSQL descartável e precisa de Docker e `curl` locais.

## Pré-requisitos manuais no Azure Container Apps

O ambiente `cae-crmini`, a aplicação `crmini-web` e o job manual
`crmini-migrations` existem no resource group `rg-crmini`; a variável não
sensível `CRMINIWEB_AZURE_MIGRATION_JOB=crmini-migrations` existe no ambiente
GitHub Production. O job está provisionado, mas ainda usa a imagem de exemplo
`mcr.microsoft.com/k8se/quickstart-jobs:latest`, sem comando, args ou variáveis
de banco. Tem um container de `0.25` CPU / `0.5Gi`, timeout de 1800 segundos,
zero retries e paralelismo/conclusões de 1. Há referência a um secret de
registro GHCR no **job**, mas isso não prova que a credencial consegue fazer
pull; não altere o valor desse secret. A tentativa anterior de criar o job
com a imagem privada GHCR falhou com `UNAUTHORIZED`; esse recurso parcial
foi removido. O digest conhecido como executável é
`ghcr.io/crmini/crmini@sha256:cd314ed302fdabdd4a5616e4bac8959898c367366d35d4de312435fbfadf2e60`,
mas **não foi validado o pull autenticado pelo Azure com a credencial do job**.
Não substitua a imagem de exemplo até comprovar esse acesso, nem use o digest
antigo configurado no app. Em consulta somente leitura posterior, o app
`crmini-web` apresentou uma probe HTTP de readiness em `/`, porta `3000`, e
`latestReadyRevisionName=crmini-web--0000005`. Portanto, a probe **existe**;
o estado `Failed` e a ausência de revisão pronta descritos anteriormente não
devem ser tratados como estado atual. Nenhuma migration nem atualização do app
foi executada nessa consulta.

`/` não é endpoint de saúde adequado: o dashboard captura falhas de banco e
ainda retorna HTTP 200. O endpoint `GET /api/health` da versão que contém esta
alteração devolve 200 somente quando a leitura PostgreSQL funciona e 503 caso
contrário, sem dados do banco na resposta. Antes de mudar a probe no Azure,
confirme que a **imagem em execução** inclui essa rota e que ela responde
corretamente dentro da rede; uma imagem anterior pode devolver 404. Configure
então a readiness HTTP com caminho `/api/health`, porta `3000` e esquema HTTP
(TLS é responsabilidade do ingress); ajuste timeout e períodos considerando
o tempo de conexão ao banco. Não mude a probe para uma rota ausente na imagem
atual e não execute migrations ou deploy apenas para testar a probe.

O secret `CRM_POSTGRES_URL` existe no repositório GitHub (inspeção somente
dos nomes, sem ler valores), não no ambiente Production. O job ainda não possui
secret nem variável `CRM_POSTGRES_URL`. O workflow **não transfere** o secret
GitHub para o Azure: passá-lo como argumento da CLI exporia a URL na listagem
de processos. Configure-o manualmente pelo portal Azure, sem copiar o valor
para comandos, arquivos temporários ou logs. O ambiente Production está sem
required reviewers: manter essa configuração inalterada não equivale a exigir
aprovação para um push em `main`.

**Não aprove Production nem inicie o job** antes de completar e verificar
os pré-requisitos abaixo. O workflow de deploy inicia o job em pushes de
`main` após as aprovações de Production; o ambiente Production ainda precisa
ter required reviewers configurados para impedir execuções automáticas sem
aprovação.

Um operador precisa configurar a rede/saída para o PostgreSQL Supabase,
credenciais e runtime, sem adicionar valores secretos ao repositório:

1. O workflow usa o digest publicado; para operações manuais, escolha uma tag
   `web-vX.Y.0` ou `sha-<SHA>` publicada e fixe o digest. Se o pacote GHCR for privado, configure credenciais de **leitura**
   do registro como secret do Azure, com token de escopo mínimo; se público,
   confirme a visibilidade e o pull sem autenticação. `GITHUB_TOKEN` do
   workflow não é credencial de runtime.
2. Defina a porta alvo `3000`, modo de revisões `Single`, uma probe de
   readiness funcional e as variáveis de runtime
   `CRM_DB_DRIVER=postgres`, `CRM_POSTGRES_URL` via secret e
   `CRM_ASSETS_DIR=/app/data/assets`. Configure probes/ingress e TLS conforme
   a política do ambiente.
3. Provisione armazenamento persistente para `/app/data/assets` (por exemplo,
   volume Azure Files) e verifique que o mount é gravável pelo usuário `node`.
   Configure backups do PostgreSQL **e** dos logos, retenção e recuperação.
4. Antes de qualquer execução, obtenha a URL de conexão correta por canal
   seguro; a presença do secret GitHub `CRM_POSTGRES_URL` não configura o job.
   No **portal Azure**, abra o Container Apps Job `crmini-migrations` e adicione
   o secret `postgres-url` com a URL; no único container do job, configure
   `CRM_POSTGRES_URL` como referência ao secret `postgres-url` e
   `CRM_DB_DRIVER=postgres`. Confira apenas os nomes e a referência, **não**
   leia nem imprima o valor. Verifique conectividade de rede com o banco e
   prepare backup antes de executar migrations.
5. Configure manualmente o job para executar `command: ["node"]` e
   `args: ["database/postgresql/migrate.cjs"]`. O preflight do deploy exige
   exatamente essa separação entre comando e argumentos; uma configuração
   equivalente em uma única string não passa na validação. Valide previamente o acesso de leitura
   ao pacote GHCR com a credencial já referenciada pelo **job**, sem alterar
   seu valor. A imagem executável conhecida é
   `ghcr.io/crmini/crmini@sha256:cd314ed302fdabdd4a5616e4bac8959898c367366d35d4de312435fbfadf2e60`,
   mas o pull autenticado pelo Azure **não foi verificado**; não atualize a
   imagem do job sem confirmar o acesso. Se falhar, um operador autorizado
   deve corrigir a permissão de leitura antes de mudar o template. Ajuste
   tamanho, timeout e limites conforme aprovação do operador.

Com os pré-requisitos verificados e a aprovação de Production configurada,
o workflow atualiza o template do job para o digest publicado, inicia sua
própria execução e aguarda o sucesso antes de atualizar o app. Verifique
HTTP, conexão com banco e uploads antes de encaminhar tráfego. **Não aprove
Production nem inicie o job enquanto os pré-requisitos não forem concluídos.**

## Primeira publicação, recuperação e custos

Antes da primeira publicação real, um administrador deve: habilitar Actions e
Packages para o repositório, conferir acesso de escrita/leitura do `GITHUB_TOKEN`
ao pacote GHCR, publicar ao menos uma release desktop `vX.Y.Z` (base da
numeração web), criar os ambientes **ContainerRegistry** e **Production** com
required reviewers e restrição de branch `main`, configurar as variáveis e
secrets listados acima, provisionar o app e o job manual no Azure, verificar
rede/registro/secret de banco e preparar backup testado (banco e logos).
Faça primeiro um PR para validar gates e smoke sem publicação. Em seguida,
um push em `main` ou dispatch **selecionando main** aguarda aprovação no
ContainerRegistry e depois em Production; confira SHA, versão, digest,
backup e custos **antes** de cada aprovação. Após o deploy, confira a revisão,
o monitor HTTP autenticado dentro da rede e os uploads. Sem required
reviewers, não há pausa de aprovação.

Se a migration **falhar**, não implante a imagem; identifique a execução
indicada no resumo, inspecione logs no Azure e confira migrations aplicadas
e o backup antes de reexecutar. A sequência de arquivos não é transação
única; migrations já confirmadas não são revertidas automaticamente. Se a
migration **suceder** mas a atualização ou probe falhar, mantenha o app
anterior quando possível, diagnostique o erro e avalie compatibilidade do
schema migrado com a versão anterior. Para rollback manual, use o digest
**anterior já publicado** (do histórico da revisão/registro, com retenção
garantida): após avaliação de compatibilidade e backup, um operador
autorizado pode executar
`az containerapp update --name "$APP" --resource-group "$RESOURCE_GROUP" --image "$PREVIOUS_IMAGE"`.
Verifique revisão pronta, tráfego e saúde após a operação. **Isso não
desfaz migrations**; recuperação de dados/schema exige plano manual e
restauração de backup quando apropriado. Não há rollback automático.

GHCR, runner Actions, armazenamento de imagens, Azure Container Apps,
execuções do job, logs, rede/egresso, PostgreSQL e volumes persistentes podem
gerar custos e exigir políticas de retenção/backup. O smoke em Actions usa
PostgreSQL descartável e não valida conectividade privada real, desempenho,
autorização nem migrations contra dados de produção. Acesso HTTP de runner
público pode ser impossível sem rede autorizada; não exponha ingress
público para satisfazer o teste. Os `uses:` estão em versões principais
(`@vN`), **não fixados em SHA**: essa escolha preserva atualizações de
patch desses actions, mas aceita mudanças no upstream. Fixação por SHA
exige revisão/política de atualização própria; não foi feita sem
versões verificadas e aprovação.

O CRM web atual **não implementa login, isolamento multi-tenant nem
autorização para exposição pública**. Não habilite ingress público sem
proteção externa apropriada; a imagem/GHCR não tornam o serviço seguro para
uso multiusuário. A estratégia de autenticação/cloud ainda está em
[planejamento](arquitetura-cloud-multiusuario.md). HTTPS, rede, observabilidade,
escala, migrations e políticas de backup/retenção são responsabilidade do
operador, não deste workflow.
