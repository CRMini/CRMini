# Imagem web no GHCR

Esta imagem executa **somente o modo web**, em Node.js 22, com Next.js
standalone e PostgreSQL. Não é o aplicativo Electron e não inclui o banco
SQLite, arquivos `.env`, logos enviados nem dados locais. O `Dockerfile` usa
`CRM_DB_DRIVER=postgres`, escuta na porta `3000` como usuário `node` e inclui
`database/postgresql` para executar migrations separadamente.

## Construção e publicação

O workflow [container.yml](../.github/workflows/container.yml) executa os
gates reutilizáveis de CI (lint, cobertura, build e integração PostgreSQL)
antes de construir e testar a imagem com um PostgreSQL descartável. O checkout
da imagem aponta para o mesmo commit validado pelo CI. A imagem testada é
transferida como artefato (retenção de **1 dia**) ao job de publicação, sem
rebuild. O mesmo push de tag `vX.Y.Z` dispara também o workflow independente
[release.yml](../.github/workflows/release.yml), que publica os instaladores
desktop desse mesmo commit no GitHub Releases.

| Evento               | Resultado                                                                                                                          |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Pull request         | Gates, build e smoke; **sem credenciais de publicação**                                                                            |
| `workflow_dispatch`  | Gates, build e smoke; não publica                                                                                                  |
| Push em `main`       | Gates, build, smoke e `ghcr.io/crmini/crmini:sha-<SHA completo>`                                                                   |
| Push de tag `vX.Y.Z` | Mesmos gates e `ghcr.io/crmini/crmini:vX.Y.Z`, somente se a versão corresponder a `package.json`; dispara também a release desktop |

O nome deriva do repositório (`ghcr.io/<owner>/<repo>` em minúsculas);
os exemplos acima assumem `CRMini/CRMini`. A tag da imagem preserva o `v`
da tag Git (por exemplo, `v0.12.0`); não há alias `0.12.0` nem tag `latest`.
Também não há deploy automático nem publicação em PR. Só o job de publicação possui
`packages: write` e usa `GITHUB_TOKEN`. Acesso para leitura do pacote (público
ou privado), permissões da organização e política de retenção/exclusão de
imagens precisam ser configurados no GHCR pelo responsável; este workflow
**não remove imagens antigas**. Tags do registro podem ser sobrescritas por
quem tem permissão: para rollback ou reprodutibilidade, prefira fixar o
digest `@sha256:...` após a publicação e controle a retenção no GHCR.

Os workflows de desktop e container são independentes: uma falha no build,
smoke ou publicação de um deles não desfaz o que o outro publicou. Antes de
anunciar uma versão, confirme que **ambas** as execuções da tag passaram e
que a imagem `:vX.Y.Z` e os instaladores estão disponíveis. Habilite GitHub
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
falhar. Em banco novo, o runner aplica o schema; em banco existente, aplica
apenas migrations pendentes. Não aplique migrations a produção sem autorização
e plano de recuperação. `bash scripts/docker-smoke.sh crmini:local` usa um
PostgreSQL descartável e precisa de Docker e `curl` locais.

## Configuração manual no Azure Container Apps

Não há provisionamento Azure neste repositório. Um operador precisa criar o
Container Apps Environment, a aplicação, a rede/saída para PostgreSQL e um
registro/secret para a imagem GHCR. Configure manualmente:

1. Escolha uma tag `vX.Y.Z` ou `sha-<SHA>` publicada (preferencialmente fixe
   o digest). Se o pacote GHCR for privado, configure credenciais de **leitura**
   do registro como secret do Azure, com token de escopo mínimo; se público,
   confirme a visibilidade e o pull sem autenticação. `GITHUB_TOKEN` do
   workflow não é credencial de runtime.
2. Defina a porta alvo `3000` e as variáveis de runtime
   `CRM_DB_DRIVER=postgres`, `CRM_POSTGRES_URL` via secret e
   `CRM_ASSETS_DIR=/app/data/assets`. Configure probes/ingress e TLS conforme
   a política do ambiente.
3. Provisione armazenamento persistente para `/app/data/assets` (por exemplo,
   volume Azure Files) e verifique que o mount é gravável pelo usuário `node`.
   Configure backups do PostgreSQL **e** dos logos, retenção e recuperação.
4. Em uma execução separada com o digest escolhido, rode
   `node database/postgresql/migrate.cjs` com acesso ao mesmo banco/secret.
   Apenas após o sucesso atualize a revisão do serviço. Verifique HTTP,
   conexão com banco e uploads antes de encaminhar tráfego.

O CRM web atual **não implementa login, isolamento multi-tenant nem
autorização para exposição pública**. Não habilite ingress público sem
proteção externa apropriada; a imagem/GHCR não tornam o serviço seguro para
uso multiusuário. A estratégia de autenticação/cloud ainda está em
[planejamento](arquitetura-cloud-multiusuario.md). HTTPS, rede, observabilidade,
escala, migrations e políticas de backup/retenção são responsabilidade do
operador, não deste workflow.
