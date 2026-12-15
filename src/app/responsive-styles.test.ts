import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = fs.readFileSync(
  path.join(process.cwd(), "src/app/globals.css"),
  "utf8",
);

type CssBlock = { prelude: string; body: string };

/** Quebra um trecho de CSS em blocos de primeiro nível, respeitando aninhamento. */
function topLevelBlocks(source: string): CssBlock[] {
  const blocks: CssBlock[] = [];
  let depth = 0;
  let preludeStart = 0;
  let bodyStart = -1;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") {
      if (depth === 0) {
        bodyStart = index + 1;
      }
      depth += 1;
    } else if (char === "}" && depth > 0) {
      depth -= 1;
      if (depth === 0) {
        blocks.push({
          prelude: source.slice(preludeStart, bodyStart - 1).trim(),
          body: source.slice(bodyStart, index),
        });
        preludeStart = index + 1;
      }
    }
  }

  return blocks;
}

const topBlocks = topLevelBlocks(css);

/**
 * CSS sem `@import` e sem comentários. Sem isso o prelude da primeira regra
 * carrega o `@import` e regras precedidas de comentário não batem com o
 * seletor exato (`:root`, `.sidebar.collapsed`).
 */
const cleanCss = css
  .replace(/@import[^\n]*/g, "")
  .replace(/\/\*[\s\S]*?\*\//g, "");
const cleanTopBlocks = topLevelBlocks(cleanCss);

/** Normaliza espaços para comparar valores que o Prettier quebra em várias linhas. */
function normalize(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** Seletores de uma regra, separando listas com vírgula (ex.: `.a, .b {`). */
function selectorParts(prelude: string): string[] {
  return prelude.split(",").map((part) => normalize(part));
}

/** Valor normalizado da propriedade dentro das declarações, ou `undefined` se ausente. */
function value(declarations: string, property: string): string | undefined {
  const match = declarations.match(
    new RegExp(`(?:^|[;{])\\s*${property}\\s*:\\s*([^;}]*)`),
  );
  return match ? normalize(match[1]) : undefined;
}

/** Compara `grid-column` ignorando o espaçamento em volta da barra (`1 / -1` = `1/-1`). */
function gridColumn(declarations: string): string | undefined {
  return value(declarations, "grid-column")?.replace(/\s*\/\s*/g, "/");
}

/** Corpo das media queries cujo prelude contém exatamente a consulta informada. */
function mediaBodies(mediaQuery: string): string[] {
  return topBlocks
    .filter(
      (block) =>
        block.prelude.startsWith("@media") &&
        normalize(block.prelude).includes(mediaQuery),
    )
    .map((block) => block.body);
}

/** Regras de primeiro nível cujo prelude contém o seletor exato. */
function rulesWithSelector(source: string, selector: string): CssBlock[] {
  return topLevelBlocks(source).filter((block) =>
    selectorParts(block.prelude).includes(selector),
  );
}

/**
 * Regra do seletor dentro de `@media`. Se houver repetição, devolve a última,
 * que é a que vence na cascata.
 */
function ruleInMedia(mediaQuery: string, selector: string): CssBlock {
  const matches = mediaBodies(mediaQuery).flatMap((body) =>
    rulesWithSelector(body, selector),
  );
  expect(
    matches.length,
    `regra ausente para ${selector} em @media ${mediaQuery}`,
  ).toBeGreaterThanOrEqual(1);
  return matches[matches.length - 1];
}

/** Conta as faixas de `grid-template-columns` respeitando os parênteses de `minmax()`. */
function gridTrackCount(template: string): number {
  let depth = 0;
  let count = 0;
  let inToken = false;

  for (const char of template) {
    if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
    }

    if (depth === 0 && /\s/.test(char)) {
      if (inToken) {
        count += 1;
        inToken = false;
      }
      continue;
    }

    inToken = true;
  }

  return inToken ? count + 1 : count;
}

describe("Responsividade dos estilos globais", () => {
  it("distribui as células da Grid de leads sem compartilhar posição em ≤ 900px", () => {
    const row = ruleInMedia(
      "(max-width: 900px)",
      "main.records-page .lead-row",
    );
    expect(value(row.body, "grid-template-columns")).toBe(
      "44px minmax(0, 1fr) minmax(0, 1fr)",
    );
    expect(
      value(
        ruleInMedia("(max-width: 900px)", "main.records-page .lead-grid-header")
          .body,
        "display",
      ),
    ).toBe("none");

    const cells = [
      ['main.records-page .lead-row [data-label="Razão social"]', "2", "1"],
      ['main.records-page .lead-row [data-label="Nome fantasia"]', "3", "1"],
      ["main.records-page .lead-row .contact-list-person", "2", "2"],
      ["main.records-page .lead-row .lead-readonly-status", "3", "2"],
      ['main.records-page .lead-row [data-label="Origem"]', "2", "3"],
      ['main.records-page .lead-row [data-label="Atualizado em"]', "3", "3"],
      ['main.records-page .lead-row [data-label="Proprietário"]', "2", "4"],
    ] as const;
    for (const [selector, column, rowNumber] of cells) {
      const rule = ruleInMedia("(max-width: 900px)", selector);
      expect(gridColumn(rule.body), selector).toBe(column);
      expect(value(rule.body, "grid-row"), selector).toBe(rowNumber);
    }
    expect(
      value(
        ruleInMedia(
          "(max-width: 900px)",
          "main.records-page .lead-row .contact-list-company",
        ).body,
        "grid-row",
      ),
    ).toBe("auto");
    expect(
      value(
        ruleInMedia("(max-width: 600px)", "main.records-page .lead-row").body,
        "display",
      ),
    ).toBe("flex");
  });

  it("mantém a linha de contatos em 4 faixas e as ações em linha própria em ≤ 900px", () => {
    // Em 681px as ações mediam 93px e eram cortadas pela coluna final de 26px.
    const row = ruleInMedia("(max-width: 900px)", ".contact-row");
    const columns = value(row.body, "grid-template-columns") ?? "";

    expect(columns).toBe("42px minmax(0, 1fr) minmax(0, 1fr) 26px");
    expect(columns).not.toContain("minmax(150px");
    expect(gridTrackCount(columns)).toBe(4);

    const actions = ruleInMedia(
      "(max-width: 900px)",
      ".contact-row > .contact-row-actions",
    );
    expect(gridColumn(actions.body)).toBe("1/-1");
    expect(value(actions.body, "grid-row")).toBe("3");
    expect(value(actions.body, "justify-self")).toBe("start");
  });

  it("alinha as sete colunas de contato no desktop e empilha sem rolagem em telas estreitas", () => {
    const header = rulesWithSelector(cleanCss, "main.records-page .contact-list-header").find((block) => value(block.body, "grid-template-columns"))!;
    const row = rulesWithSelector(cleanCss, "main.records-page .contact-row--contacts").at(-1)!;
    expect(value(header.body, "grid-template-columns")).toBe(value(row.body, "grid-template-columns"));
    expect(value(ruleInMedia("(max-width: 900px)", "main.records-page .contact-list-header").body, "display")).toBe("none");
    expect(value(ruleInMedia("(max-width: 900px)", "main.records-page .contact-row--contacts").body, "grid-template-columns")).toBe("repeat(2, minmax(0, 1fr))");
    expect(value(ruleInMedia("(max-width: 600px)", "main.records-page .contact-row--contacts").body, "grid-template-columns")).toBe("minmax(0, 1fr)");
    expect(value(ruleInMedia("(max-width: 900px)", "main.records-page .contact-grid-value::before").body, "content")).toBe("attr(data-label)");
  });

  it("mantém a borda inferior do último card de oportunidade em ≤ 600px", () => {
    const row = ruleInMedia("(max-width: 600px)", ".opportunity-table-row");
    expect(value(row.body, "border")).toBe("1px solid #e6e9e5");

    const lastRow = ruleInMedia(
      "(max-width: 600px)",
      ".opportunity-table-row:last-child",
    );
    expect(value(lastRow.body, "border-bottom")).toBe("1px solid #e6e9e5");
  });

  it("reduz os filtros de contatos para 2 colunas e empilha busca e contador em ≤ 900px", () => {
    // Sem isso a busca e o contador mantinham mínimos fixos e estouravam a viewport.
    const filters = ruleInMedia("(max-width: 900px)", ".contact-filters");
    expect(value(filters.body, "grid-template-columns")).toBe(
      "repeat(2, minmax(0, 1fr))",
    );

    const search = ruleInMedia(
      "(max-width: 900px)",
      ".contact-filters > input",
    );
    expect(gridColumn(search.body)).toBe("1/-1");

    for (const selector of [
      ".contact-filter-meta",
      ".contact-filters > .contact-count",
    ]) {
      const counter = ruleInMedia("(max-width: 900px)", selector);
      expect(
        gridColumn(counter.body),
        `contador fora da linha inteira: ${selector}`,
      ).toBe("1/-1");
    }
  });

  it("mantém o painel de métricas em 2 colunas em ≤ 900px", () => {
    const grid = ruleInMedia("(max-width: 900px)", ".metric-grid");
    expect(value(grid.body, "grid-template-columns")).toBe(
      "repeat(2, minmax(0, 1fr))",
    );
  });

  it("reduz o painel de métricas para 1 coluna em ≤ 680px", () => {
    const grid = ruleInMedia("(max-width: 680px)", ".metric-grid");
    expect(value(grid.body, "grid-template-columns")).toBe("1fr");
  });

  it("reduz os filtros de oportunidades para 2 colunas em ≤ 1100px", () => {
    // Em 901px os filtros causavam overflow horizontal de 103px na página.
    const filters = ruleInMedia("(max-width: 1100px)", ".opportunity-filters");
    const columns = value(filters.body, "grid-template-columns") ?? "";

    expect(columns).toBe("minmax(0, 1fr) minmax(170px, 220px)");
    expect(gridTrackCount(columns)).toBe(2);

    const search = ruleInMedia(
      "(max-width: 1100px)",
      ".opportunity-filters > input",
    );
    expect(gridColumn(search.body)).toBe("1/-1");

    const counter = ruleInMedia(
      "(max-width: 1100px)",
      ".opportunity-filters .contact-count",
    );
    expect(gridColumn(counter.body)).toBe("1/-1");
  });

  it("mantém a sidebar em 100dvh com rolagem própria fora de media query", () => {
    // Viewports baixas (barra do navegador móvel) exigem dvh; 100vh escondia o rodapé.
    const sidebarRules = topBlocks.filter((block) =>
      selectorParts(block.prelude).includes(".sidebar"),
    );
    expect(sidebarRules.length).toBeGreaterThanOrEqual(1);

    const rulesWithHeight = sidebarRules.filter(
      (block) => value(block.body, "height") !== undefined,
    );
    expect(
      rulesWithHeight.length,
      "esperava uma regra de topo definindo a altura da sidebar",
    ).toBe(1);

    const sidebar = rulesWithHeight[0];
    expect(value(sidebar.body, "height")).toBe("100dvh");
    expect(value(sidebar.body, "overflow-y")).toBe("auto");
    expect(value(sidebar.body, "overflow-x")).toBe("hidden");

    expect(
      sidebarRules.map((block) => value(block.body, "height")),
      "sobrou height: 100vh em uma regra de topo da sidebar",
    ).not.toContain("100vh");
  });

  it("garante alvos de toque de 38px em ≤ 600px", () => {
    const selectors = [
      ".breadcrumbs a",
      ".records-header .text-link",
      ".contact-row-actions .text-link",
      ".client-row .text-link",
      ".contact-filters .contact-filter-toggle",
      ".task-status select",
      ".opportunity-status select",
    ];

    const rules = mediaBodies("(max-width: 600px)").flatMap((body) =>
      topLevelBlocks(body),
    );
    const touchRule = rules.find((rule) => {
      const parts = selectorParts(rule.prelude);
      return selectors.every((selector) => parts.includes(selector));
    });
    expect(
      touchRule,
      "regra única de alvos de toque ausente em @media (max-width: 600px)",
    ).toBeDefined();

    const touchDeclarations = touchRule ? touchRule.body : "";
    expect(value(touchDeclarations, "min-height")).toBe("38px");
    expect(value(touchDeclarations, "display")).toBe("inline-flex");

    // Cada alvo precisa manter o mínimo mesmo se a regra conjunta for dividida.
    for (const selector of selectors) {
      const minHeights = rules
        .filter((rule) => selectorParts(rule.prelude).includes(selector))
        .map((rule) => value(rule.body, "min-height"));
      expect(minHeights, `alvo de toque sem 38px: ${selector}`).toContain(
        "38px",
      );
    }
  });

  it.each(["desktop", "1100px", "900px", "680px", "600px"])(
    "mantém cinco colunas alinhadas e sem divisores de tarefas em %s",
    (breakpoint) => {
      const mediaRules =
        breakpoint === "desktop"
          ? []
          : cleanTopBlocks.flatMap((block) => {
              const maxWidthQuery = /^@media\s+\(max-width:\s*(\d+)px\)$/;
              const maxWidth = block.prelude.match(maxWidthQuery)?.[1];
              return maxWidth && Number.parseInt(breakpoint) <= Number(maxWidth)
                ? topLevelBlocks(block.body)
                : [];
            });
      const rules = [...cleanTopBlocks, ...mediaRules];
      function declaration(selector: string, property: string) {
        return rules
          .filter((rule) => selectorParts(rule.prelude).includes(selector))
          .map((rule) => value(rule.body, property))
          .filter((entry) => entry !== undefined)
          .at(-1);
      }

      const columns = declaration(".task-row", "grid-template-columns") ?? "";
      expect(gridTrackCount(columns)).toBe(5);
      expect(declaration(".task-list-header", "grid-template-columns")).toBe(
        columns,
      );
      expect(declaration(".task-list-header", "display")).toBe("grid");
      expect(declaration(".task-list-header", "clip-path")).toBeUndefined();
      expect(declaration(".task-row", "gap")).toBe("14px");
      expect(declaration(".task-list-header", "gap")).toBe("14px");

      const cell = '.task-row > [role="cell"]';
      expect(declaration(cell, "overflow-wrap")).toBe("anywhere");
      expect(declaration(cell, "grid-area")).toBe("auto");
      const cellRules = rules.filter((rule) =>
        selectorParts(rule.prelude).some(
          (selector) =>
            selector.startsWith(".task-row >") ||
            selector.startsWith(".task-list-header >"),
        ),
      );
      const cellDividersOrStacking =
        /(?:^|;)\s*(?:border[\w-]*|grid-column|grid-row|content)\s*:/;
      for (const rule of cellRules) {
        expect(rule.body, rule.prelude).not.toMatch(cellDividersOrStacking);
      }
    },
  );

  it("rola apenas a grade de tarefas quando a largura mínima não cabe e preserva os alvos de toque", () => {
    const table = rulesWithSelector(cleanCss, ".task-list-section")[0];
    const [tracks] = rulesWithSelector(cleanCss, ".task-row");
    const actions = rulesWithSelector(cleanCss, ".task-row-actions")[0];
    const touchAction = ruleInMedia(
      "(max-width: 600px)",
      "main.records-page .row-action",
    );
    expect(value(table.body, "overflow-x")).toBe("auto");
    expect(value(table.body, "min-width")).toBe("0");
    expect(value(tracks.body, "min-width")).toBe("540px");

    const columns = value(tracks.body, "grid-template-columns") ?? "";
    const actionColumnWidth = Number.parseInt(columns.split(" ").at(-1) ?? "");
    const touchWidth = Number.parseInt(value(touchAction.body, "width")!);
    const actionGap = Number.parseInt(value(actions.body, "gap")!);
    expect(touchWidth).toBe(38);
    expect(actionColumnWidth).toBeGreaterThanOrEqual(
      3 * touchWidth + 2 * actionGap,
    );
  });

  it("mantém os mínimos da linha de contato dentro de 901px", () => {
    // Em 901px sobram ~581px de conteúdo; mínimos de 120/130px cortavam as ações.
    const base = topBlocks.find((block) =>
      selectorParts(block.prelude).includes(".contact-row"),
    );
    expect(base, "regra base de .contact-row ausente").toBeDefined();
    if (!base) return;

    const columns = value(base.body, "grid-template-columns") ?? "";
    expect(gridTrackCount(columns)).toBe(6);
    expect(columns).toContain("minmax(96px, 1.1fr)");
    expect(columns).toContain("minmax(100px, 1fr)");
    expect(columns).toContain("minmax(110px, 1fr)");
    expect(columns).not.toContain("minmax(120px");
    expect(columns).not.toContain("minmax(130px");
  });

  it("amplia ícones de toque em ≤ 600px e o logo da sidebar em ≤ 680px", () => {
    // Ícone LinkedIn (25px) e logo da sidebar (31px) ficavam abaixo do mínimo confortável.
    const linkedin = mediaBodies("(max-width: 600px)")
      .flatMap((body) => topLevelBlocks(body))
      .filter(
        (rule) =>
          selectorParts(rule.prelude).includes(".linkedin-link") &&
          value(rule.body, "width") === "32px",
      );
    expect(linkedin.length).toBeGreaterThanOrEqual(1);
    expect(value(linkedin[0].body, "height")).toBe("32px");

    const brand = ruleInMedia("(max-width: 680px)", ".sidebar .brand");
    expect(value(brand.body, "min-height")).toBe("44px");
  });

  it("alinha as colunas do cabeçalho e das linhas de empresas com ações de largura constante", () => {
    const track = rulesWithSelector(
      cleanCss,
      "main.records-page .company-grid-track",
    ).at(-1);
    expect(track, "grade compartilhada de empresas ausente").toBeDefined();
    expect(value(track!.body, "display")).toBe("grid");
    const columns = value(track!.body, "grid-template-columns") ?? "";
    expect(columns).toBe(
      "58px minmax(0, 1.4fr) minmax(0, 1.1fr) repeat(4, minmax(0, 0.8fr)) 72px",
    );
    expect(value(track!.body, "gap")).toBe("14px");

    const actions = rulesWithSelector(
      cleanCss,
      "main.records-page .client-row-actions",
    ).at(-1);
    expect(value(actions!.body, "gap")).toBe("8px");
    const button = rulesWithSelector(
      cleanCss,
      "main.records-page .row-action",
    ).at(-1);
    expect(value(button!.body, "width")).toBe("32px");
  });

  it("reorganiza as colunas de empresas sem largura mínima em ≤ 1100px e ≤ 600px", () => {
    const row = ruleInMedia(
      "(max-width: 1100px)",
      "main.records-page .company-grid-row",
    );
    expect(value(row.body, "grid-template-columns")).toBe(
      "58px repeat(2, minmax(0, 1fr))",
    );
    const header = ruleInMedia(
      "(max-width: 1100px)",
      "main.records-page .company-grid-header",
    );
    expect(value(header.body, "display")).toBe("none");
    const compact = ruleInMedia(
      "(max-width: 600px)",
      "main.records-page .company-grid-row",
    );
    expect(value(compact.body, "grid-template-columns")).toBe(
      "44px minmax(0, 1fr)",
    );
  });

  it("mantém a linha da importação do LinkedIn compacta e sem rolagem horizontal", () => {
    // A grade de seis colunas não cabia em 1024px e a coluna LinkedIn ficava
    // inacessível; a linha agora usa larguras flexíveis e, abaixo de 900px,
    // reorganiza o conteúdo em faixas.
    const row = cleanTopBlocks.find(
      (block) => normalize(block.prelude) === ".linkedin-import-table-row",
    );
    expect(row, "regra base da linha ausente").toBeDefined();
    expect(value(row!.body, "min-height")).toBe("72px");

    const shared = cleanTopBlocks.find(
      (block) =>
        selectorParts(block.prelude).includes(
          ".linkedin-import-table-header",
        ) &&
        selectorParts(block.prelude).includes(".linkedin-import-table-row"),
    );
    expect(shared, "grade compartilhada ausente").toBeDefined();
    expect(shared!.body).not.toContain("min-width");

    const wide = value(shared!.body, "grid-template-columns") ?? "";
    expect(gridTrackCount(wide)).toBe(6);
    expect(wide).toContain("minmax(0, 1.6fr)");
    expect(wide).not.toContain("minmax(120px");

    const stacked = ruleInMedia(
      "(max-width: 1100px)",
      ".linkedin-import-table-row",
    );
    expect(value(stacked.body, "grid-template-columns")).toBe(
      "20px minmax(0, 1fr) auto",
    );
    expect(value(stacked.body, "grid-template-areas")).toContain("identity");

    const header = ruleInMedia(
      "(max-width: 1100px)",
      ".linkedin-import-table-header",
    );
    expect(value(header.body, "display")).toBe("none");

    // A grade fixa de 850px obrigava rolagem horizontal e escondia a coluna
    // LinkedIn em janelas de 1024px.
    const tableRules = mediaBodies("(max-width: 1100px)")
      .flatMap((body) => topLevelBlocks(body))
      .filter((rule) => rule.prelude.includes(".linkedin-import-table"));
    expect(
      tableRules.map((rule) => value(rule.body, "overflow-x")),
    ).not.toContain("auto");
    expect(
      tableRules.map((rule) => value(rule.body, "min-width")),
    ).not.toContain("850px");

    const badge = cleanTopBlocks.find((block) =>
      selectorParts(block.prelude).includes(".linkedin-import-badge"),
    );
    expect(badge, "regra do selo ausente").toBeDefined();
    expect(value(badge!.body, "white-space")).toBe("nowrap");
    expect(value(badge!.body, "text-overflow")).toBe("ellipsis");
  });

  it("define os tokens de largura da barra lateral em :root", () => {
    const root = cleanTopBlocks.find(
      (block) => normalize(block.prelude) === ":root",
    );
    expect(root, ":root ausente").toBeDefined();
    if (!root) return;

    expect(value(root.body, "--sidebar-width")).toBe("248px");
    expect(value(root.body, "--sidebar-width-compact")).toBe("72px");
  });

  it("liga a largura da sidebar ao token e anima a transição", () => {
    const sidebarRules = cleanTopBlocks.filter((block) =>
      selectorParts(block.prelude).includes(".sidebar"),
    );

    const widths = sidebarRules
      .map((block) => value(block.body, "width"))
      .filter((width): width is string => width !== undefined);
    expect(widths, "sidebar sem var(--sidebar-width)").toContain(
      "var(--sidebar-width)",
    );

    // A transição de largura é o que dá o efeito de recolher/expandir.
    const transitions = sidebarRules
      .map((block) => value(block.body, "transition"))
      .filter((transition): transition is string => transition !== undefined);
    expect(transitions.some((transition) => transition.includes("width"))).toBe(
      true,
    );
  });

  it("recolhe a sidebar com a largura compacta e esconde os rótulos", () => {
    const collapsedWidths = rulesWithSelector(cleanCss, ".sidebar.collapsed")
      .map((block) => value(block.body, "width"))
      .filter((width): width is string => width !== undefined);
    expect(
      collapsedWidths,
      "regra de largura para .sidebar.collapsed ausente",
    ).toContain("var(--sidebar-width-compact)");

    const navItem = rulesWithSelector(cleanCss, ".sidebar.collapsed .nav-item");
    expect(
      navItem.some((block) => value(block.body, "font-size") === "0"),
      ".sidebar.collapsed .nav-item deveria zerar o font-size",
    ).toBe(true);
  });

  it("compacta a sidebar recolhida e esconde o botão em ≤ 680px", () => {
    const collapsed = ruleInMedia("(max-width: 680px)", ".sidebar.collapsed");
    expect(value(collapsed.body, "width")).toBe("62px");

    // Sem espaço para o rótulo, o botão sai de cena e o recolhimento é fixo.
    const toggle = ruleInMedia("(max-width: 680px)", ".sidebar-toggle");
    expect(value(toggle.body, "display")).toBe("none");
  });

  it("desliga a transição da sidebar com prefers-reduced-motion", () => {
    const sidebar = ruleInMedia("(prefers-reduced-motion: reduce)", ".sidebar");
    expect(value(sidebar.body, "transition")).toBe("none");
  });

  it("sobrepõe o link na linha da oportunidade e mantém as ações acima", () => {
    const link = topBlocks.find((block) =>
      block.prelude.includes(".opportunity-row-link"),
    );
    expect(link, "regra de .opportunity-row-link ausente").toBeDefined();
    if (!link) return;
    expect(value(link.body, "position")).toBe("absolute");
    expect(value(link.body, "inset")).toBe("0");
    expect(value(link.body, "z-index")).toBe("1");

    const actions = topBlocks.find((block) =>
      block.prelude.includes(".opportunity-row-actions"),
    );
    expect(actions, "regra de .opportunity-row-actions ausente").toBeDefined();
    if (!actions) return;
    expect(value(actions.body, "position")).toBe("relative");
    expect(value(actions.body, "z-index")).toBe("2");

    const header = topBlocks.find((block) =>
      block.prelude.includes(".opportunity-table-header > span:last-child"),
    );
    expect(header, "cabeçalho de ações sem alinhamento").toBeDefined();
    if (header) expect(value(header.body, "text-align")).toBe("right");
  });

  it("sobrepõe o link na linha do cliente e mantém as ações acima", () => {
    const link = topBlocks.find((block) =>
      block.prelude.includes(".client-row-link"),
    );
    expect(link, "regra de .client-row-link ausente").toBeDefined();
    if (!link) return;
    expect(value(link.body, "position")).toBe("absolute");
    expect(value(link.body, "inset")).toBe("0");
    expect(value(link.body, "z-index")).toBe("1");

    const actions = topBlocks.find((block) =>
      block.prelude.includes(".client-row-actions"),
    );
    expect(actions, "regra de .client-row-actions ausente").toBeDefined();
    if (!actions) return;
    expect(value(actions.body, "position")).toBe("relative");
    expect(value(actions.body, "z-index")).toBe("2");
  });
});
