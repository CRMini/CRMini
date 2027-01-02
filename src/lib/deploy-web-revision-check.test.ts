import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const script = join(process.cwd(), "scripts/deploy-web-revision-check.py");
const image = "ghcr.io/crmini/crmini@sha256:" + "a".repeat(64);

function checkRevision(app: unknown) {
  return spawnSync("python3", [script], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, APP_JSON: JSON.stringify(app) },
  });
}

function checkDetails(properties: Record<string, unknown>) {
  return spawnSync("python3", [script], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      IMAGE: image,
      DETAILS: JSON.stringify({ properties }),
    },
  });
}

const healthyProperties = {
  template: { containers: [{ image }] },
  active: true,
  healthState: "Healthy",
  runningState: "Running",
};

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

  it("não aceita revisão sem 100% do tráfego", () => {
    const result = checkRevision({
      properties: {
        latestReadyRevisionName: "rev-1",
        latestRevisionName: "rev-1",
        configuration: {
          ingress: { traffic: [{ revisionName: "rev-1", weight: 99 }] },
        },
      },
    });
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe("");
  });

  it.each(["Running", "RunningAtMaxScale"])(
    "aceita revisão ativa e saudável no digest esperado em %s",
    (runningState) => {
      expect(checkDetails({ ...healthyProperties, runningState }).status).toBe(
        0,
      );
    },
  );

  it.each([
    { active: false },
    { healthState: "Unhealthy" },
    { runningState: "Stopped" },
    { template: { containers: [{ image: image.replace(/a$/, "b") }] } },
    { template: { containers: [{ image }, { image }] } },
  ])("rejeita revisão com estado ou imagem inválida: %j", (override) => {
    expect(checkDetails({ ...healthyProperties, ...override }).status).toBe(1);
  });
});
