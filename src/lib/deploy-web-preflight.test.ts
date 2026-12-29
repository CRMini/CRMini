import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const script = join(process.cwd(), "scripts/deploy-web-preflight.py");

function runPreflight(
  command: unknown,
  args: unknown,
  jobConfiguration: Record<string, unknown> = { triggerType: "Manual" },
  appConfiguration: Record<string, unknown> = { activeRevisionsMode: "Single" },
  probes: unknown[] = [{ type: "Readiness" }],
) {
  return spawnSync("python3", [script], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      JOB: JSON.stringify({
        properties: {
          template: { containers: [{ command, args }] },
          configuration: jobConfiguration,
        },
      }),
      CONFIG: JSON.stringify({
        properties: {
          template: { containers: [{ probes }] },
          configuration: appConfiguration,
        },
      }),
    },
  });
}

describe("preflight do deploy web", () => {
  it("aceita node no command e o caminho da migration em args", () => {
    const result = runPreflight(["node"], ["database/postgresql/migrate.cjs"]);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe("");
  });

  it.each([
    [["node", "database/postgresql/migrate.cjs"], undefined],
    [["node", "database/postgresql/migrate.cjs"], []],
    [["node"], undefined],
    [["node"], []],
    [["node"], ["database/postgresql/other.cjs"]],
    [["sh"], ["database/postgresql/migrate.cjs"]],
  ])("recusa command %j com args %j", (command, args) => {
    const result = runPreflight(command, args);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "::error::Job deve executar node database/postgresql/migrate.cjs em um único container",
    );
  });

  it("mantém a exigência de job manual", () => {
    const result = runPreflight(["node"], ["database/postgresql/migrate.cjs"], {
      triggerType: "Schedule",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Job de migrations deve ser manual");
  });

  it("mantém a exigência de readiness no app", () => {
    const result = runPreflight(
      ["node"],
      ["database/postgresql/migrate.cjs"],
      { triggerType: "Manual" },
      { activeRevisionsMode: "Single" },
      [],
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Configure readiness probe");
  });
});
