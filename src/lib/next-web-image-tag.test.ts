import { describe, expect, it } from "vitest";

// O script é CJS porque também roda diretamente no runner Node.js 22.
const { nextWebTag } = require("../../scripts/next-web-image-tag.cjs");

describe("versão da imagem web", () => {
  it("avança o minor da última release desktop com patch zero", () => {
    expect(nextWebTag("v0.12.4", [])).toBe("web-v0.13.0");
  });
  it("avança o minor da última publicação web sem repetir tag", () => {
    expect(nextWebTag("v0.12.4", ["web-v0.13.0", "sha-abc"])).toBe(
      "web-v0.14.0",
    );
  });
  it("acompanha releases desktop posteriores e ignora tags alheias", () => {
    expect(nextWebTag("v1.3.2", ["web-v0.42.0", "web-v1.2.0", "v1.9.0"])).toBe(
      "web-v1.4.0",
    );
  });
  it("rejeita release inválida", () => {
    expect(() => nextWebTag("v1.2", [])).toThrow("Release desktop inválida");
  });
});
