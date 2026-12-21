import { existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const script = join(process.cwd(), "scripts/benchmark-sqlite.cjs");

describe("benchmark SQLite isolado", () => {
  it("mede consultas com EXPLAIN sem criar ou consultar SQLITE_PATH", () => {
    const forbiddenPath = `/tmp/opencode/crmini-benchmark-must-not-open-${process.pid}.sqlite`;
    expect(existsSync(forbiddenPath)).toBe(false);
    const output = execFileSync(process.execPath, [script, "100"], {
      encoding: "utf8",
      env: { ...process.env, SQLITE_PATH: forbiddenPath },
    });
    const data = JSON.parse(output);
    expect(data).toMatchObject({
      driver: "sqlite",
      database: ":memory:",
      tasks: 100,
      companies: 10,
      iterations: 20,
    });
    for (const name of ["taskPage", "eventTimeline", "dashboardCounts"]) {
      expect(data.results[name].millisecondsPerRun).toBeGreaterThanOrEqual(0);
      expect(data.results[name].plan).toEqual(expect.arrayContaining([expect.any(String)]));
    }
    expect(data.results.taskPage.returnedRows).toBe(10);
    expect(data.results.eventTimeline.returnedRows).toBe(10);
    expect(data.results.dashboardCounts.returnedRows).toBe(1);
    expect(existsSync(forbiddenPath)).toBe(false);
  });

  it.each(["0", "-1", "1.5", "20001", "1 2"])("recusa quantidade inválida %s", (input) => {
    const args = input.split(" ");
    const result = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Uso: node scripts/benchmark-sqlite.cjs");
    expect(result.stdout).toBe("");
  });
});
