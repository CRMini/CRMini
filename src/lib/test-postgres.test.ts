import { describe, expect, it, vi } from "vitest";

const { assertTestUrl, main } = require("../../scripts/test-postgres.cjs") as {
  assertTestUrl: (url: string | undefined, ci?: boolean) => void;
  main: (options: {
    argv?: string[];
    env?: Record<string, string>;
    runCommand?: (command: string, args: string[]) => void;
    resetSchema?: () => Promise<void>;
    testFiles?: string[];
    logError?: (message: string) => void;
  }) => Promise<void>;
};

describe("proteção do banco PostgreSQL de teste", () => {
  it("aceita apenas o banco isolado na porta local ou no serviço do CI", () => {
    expect(() =>
      assertTestUrl("postgres://test:test@127.0.0.1:55432/crm_test"),
    ).not.toThrow();
    expect(() =>
      assertTestUrl("postgres://test:test@127.0.0.1:5432/crm_test", true),
    ).not.toThrow();
  });

  it.each([
    undefined,
    "postgres://crm:crm@127.0.0.1:5432/crm",
    "postgres://test:test@127.0.0.1:5432/crm_test",
    "postgres://test:test@127.0.0.1:55432/crm",
    "postgres://test:test@outro-host:55432/crm_test",
    "postgres://test:test@127.0.0.1:55432/crm_test?host=outro-host",
    "postgres://test:test@127.0.0.1:55432/crm_test?options=-c",
    "file://test:test@127.0.0.1:55432/crm_test",
  ])("recusa destino não isolado (%s)", (url) => {
    expect(() => assertTestUrl(url)).toThrow();
  });
});

describe("limpeza do PostgreSQL de teste", () => {
  const resetSchema = async () => {};
  const testFiles = ["sample.integration.test.ts"];
  const cleanup = ["compose", "rm", "-s", "-f", "postgres-test"];

  it("remove apenas postgres-test depois de executar os testes", async () => {
    const runCommand = vi.fn();
    await main({ runCommand, resetSchema, testFiles });
    expect(runCommand.mock.calls.map((call) => call[1])).toEqual([
      ["compose", "up", "-d", "--wait", "postgres-test"],
      expect.arrayContaining(["run"]),
      expect.arrayContaining(["run"]),
      cleanup,
    ]);
  });

  it.each(["up", "testes", "schema"])("remove postgres-test mesmo após falha em %s", async (stage) => {
    const failure = new Error("falha original");
    const runCommand = vi.fn((command: string, args: string[]) => {
      if (stage === "up" && args[1] === "up") throw failure;
      if (stage === "testes" && command === process.execPath) throw failure;
    });
    const failingReset = async () => {
      if (stage === "schema") throw failure;
    };
    await expect(main({ runCommand, resetSchema: failingReset, testFiles })).rejects.toBe(failure);
    expect(runCommand).toHaveBeenLastCalledWith("docker", cleanup, expect.anything());
  });

  it("não mascara falha da suíte quando a limpeza também falha", async () => {
    const failure = new Error("falha original");
    const logError = vi.fn();
    const runCommand = vi.fn((command: string, args: string[]) => {
      if (command === process.execPath) throw failure;
      if (args[1] === "rm") throw new Error("docker indisponível");
    });
    await expect(main({ runCommand, resetSchema, testFiles, logError })).rejects.toBe(failure);
    expect(logError).toHaveBeenCalledWith(expect.stringContaining("docker indisponível"));
  });

  it("limpa o container ao receber SIGINT antes da suíte", async () => {
    const runCommand = vi.fn((_command: string, args: string[]) => {
      if (args[1] === "up") process.listeners("SIGINT").at(-1)?.("SIGINT");
    });
    await expect(main({ runCommand, resetSchema, testFiles })).rejects.toMatchObject({
      exitCode: 130,
    });
    expect(runCommand).toHaveBeenLastCalledWith("docker", cleanup, expect.anything());
    expect(runCommand).toHaveBeenCalledTimes(2);
  });

  it("não usa Docker no CI", async () => {
    const runCommand = vi.fn();
    await main({
      argv: ["node", "script", "--ci"],
      env: { GITHUB_ACTIONS: "true" },
      runCommand,
      resetSchema,
      testFiles,
    });
    expect(runCommand).toHaveBeenCalledTimes(2);
    expect(runCommand.mock.calls.every((call) => call[0] === process.execPath)).toBe(true);
  });
});
