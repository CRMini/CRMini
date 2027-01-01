import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const script = join(process.cwd(), "scripts/deploy-web-revision-check.py");

function checkRevision(app: unknown) {
  return spawnSync("python3", [script], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, APP_JSON: JSON.stringify(app) },
  });
}

describe("verificador da revisão do deploy web", () => {
  it.each([
    {
      properties: {
        latestReadyRevisionName: "rev-1",
        latestRevisionName: "rev-1",
      },
    },
    {
      properties: {
        latestReadyRevisionName: "rev-1",
        latestRevisionName: "rev-1",
        configuration: null,
      },
    },
    {
      properties: {
        latestReadyRevisionName: "rev-1",
        latestRevisionName: "rev-1",
        configuration: { ingress: null },
      },
    },
    {
      properties: {
        latestReadyRevisionName: "rev-1",
        latestRevisionName: "rev-1",
        configuration: { ingress: { traffic: null } },
      },
    },
  ])(
    "continua sem sucesso quando configuração/tráfego é nulo ou ausente: %j",
    (app) => {
      const result = checkRevision(app);
      expect(result.status).toBe(0);
      expect(result.stdout.trim()).toBe("");
    },
  );

  it("retorna revisão saudável com 100% do tráfego", () => {
    const result = checkRevision({
      properties: {
        latestReadyRevisionName: "rev-1",
        latestRevisionName: "rev-1",
        configuration: {
          ingress: { traffic: [{ revisionName: "rev-1", weight: 100 }] },
        },
      },
    });
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe("rev-1");
  });
});
