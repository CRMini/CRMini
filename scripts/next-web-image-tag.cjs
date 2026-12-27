// A única fonte de sequência web é a lista de tags do pacote GHCR. Não cria
// Git tags nem altera package.json (versões desktop são independentes).
function nextWebTag(desktop, tags) {
  const release = /^v(\d+)\.(\d+)\.(\d+)$/.exec(desktop);
  if (!release) throw new Error(`Release desktop inválida: ${desktop}`);
  let newest = [Number(release[1]), Number(release[2])];
  for (const tag of tags) {
    const match = /^web-v(\d+)\.(\d+)\.0$/.exec(tag);
    if (!match) continue;
    const candidate = [Number(match[1]), Number(match[2])];
    if (
      candidate[0] > newest[0] ||
      (candidate[0] === newest[0] && candidate[1] > newest[1])
    ) {
      newest = candidate;
    }
  }
  if (
    !newest.every(Number.isSafeInteger) ||
    newest[1] === Number.MAX_SAFE_INTEGER
  ) {
    throw new Error("Versão fora do intervalo seguro");
  }
  return `web-v${newest[0]}.${newest[1] + 1}.0`;
}

async function getJson(url, token, allowMissing = false) {
  const response = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (allowMissing && response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub API ${response.status}: ${url}`);
  return response;
}

async function packageTags(base, token) {
  const tags = [];
  let url = `${base}?per_page=100`;
  for (let page = 0; url && page < 100; page++) {
    const response = await getJson(url, token, page === 0);
    if (!response) return null;
    const versions = await response.json();
    for (const version of versions)
      tags.push(...(version.metadata?.container?.tags ?? []));
    const next = response.headers
      .get("link")
      ?.split(",")
      .find((link) => /rel="next"/.test(link));
    url = next?.match(/<([^>]+)>/)?.[1] ?? null;
    if (page === 99 && url)
      throw new Error("Paginação de versões do GHCR excedeu o limite");
  }
  return tags;
}

async function main() {
  const { GH_TOKEN, GITHUB_REPOSITORY, IMAGE_NAME } = process.env;
  if (!GH_TOKEN || !GITHUB_REPOSITORY || !IMAGE_NAME)
    throw new Error("Variáveis GitHub/IMAGE_NAME ausentes");
  const [owner, ...packageParts] = IMAGE_NAME.split("/");
  if (
    !owner ||
    packageParts.length === 0 ||
    packageParts.some((part) => !part)
  ) {
    throw new Error("IMAGE_NAME deve ser owner/package");
  }
  const desktopResponse = await getJson(
    `https://api.github.com/repos/${GITHUB_REPOSITORY}/releases/latest`,
    GH_TOKEN,
  );
  const desktop = (await desktopResponse.json()).tag_name;
  const path = encodeURIComponent(packageParts.join("/"));
  let tags = await packageTags(
    `https://api.github.com/orgs/${owner}/packages/container/${path}/versions`,
    GH_TOKEN,
  );
  if (tags === null) {
    tags = await packageTags(
      `https://api.github.com/users/${owner}/packages/container/${path}/versions`,
      GH_TOKEN,
    );
  }
  // Um pacote ainda não publicado retorna 404 em ambas as rotas. Também pode
  // ser pacote privado inacessível: conferir acesso ao GITHUB_TOKEN no GHCR.
  console.log(nextWebTag(desktop, tags ?? []));
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { nextWebTag };
