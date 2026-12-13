import "@testing-library/jest-dom/vitest";
// Impede que a suíte real (incluindo DROP das migrations) use o banco de dev.
if (process.env.CRM_TEST_POSTGRES_URL) {
  const { assertTestUrl } = require("./scripts/test-postgres.cjs");
  assertTestUrl(process.env.CRM_TEST_POSTGRES_URL, process.env.GITHUB_ACTIONS === "true");
}
