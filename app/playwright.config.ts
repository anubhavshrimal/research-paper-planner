import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "test/e2e",
  outputDir: "node_modules/.cache/playwright",
  fullyParallel: true,
  // Only a failure waits this long. A computer that runs several checks at once can be slow.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  use: { viewport: { width: 1440, height: 900 }, trace: "retain-on-failure" },
});
