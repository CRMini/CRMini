import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = fs.readFileSync(
  path.join(process.cwd(), "src/app/globals.css"),
  "utf8",
);
const modalStyles = css.slice(css.indexOf("dialog {"), css.indexOf("body {"));

describe("transições nativas dos modais", () => {
  it("entra ao abrir com showModal e @starting-style", () => {
    expect(modalStyles).toMatch(
      /dialog\s*\{[^}]*opacity:\s*0;[^}]*transform:\s*translateY\(50px\)/,
    );
    expect(modalStyles).toMatch(
      /dialog\[open\]\s*\{[^}]*opacity:\s*1;[^}]*transform:\s*translateY\(0\)/,
    );
    expect(modalStyles).toMatch(
      /@starting-style\s*\{\s*dialog\[open\]\s*\{[^}]*opacity:\s*0;[^}]*transform:\s*translateY\(50px\)/,
    );
  });

  it("mantém o dialog visível na saída de close(), method=dialog e cancel nativos", () => {
    expect(modalStyles).toMatch(/dialog\s*\{[^}]*display:\s*none;/);
    expect(modalStyles).toMatch(/dialog\[open\]\s*\{[^}]*display:\s*block;/);
    const transition = modalStyles.match(
      /dialog\s*\{[^}]*transition:\s*([^;]+);/,
    );
    expect(transition?.[1]).toMatch(/opacity\s+380ms\s+ease-out/);
    expect(transition?.[1]).toMatch(/transform\s+380ms\s+ease-out/);
    expect(transition?.[1]).toMatch(
      /display\s+380ms\s+ease-out\s+allow-discrete/,
    );
    expect(transition?.[1]).toMatch(
      /overlay\s+380ms\s+ease-out\s+allow-discrete/,
    );
    expect(modalStyles).not.toMatch(/@keyframes|animation:/);
  });

  it("desativa entrada e saída animadas com movimento reduzido", () => {
    expect(modalStyles).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*dialog\s*\{\s*transition:\s*none;/,
    );
  });
});
