// @ts-check
import { defineConfig, devices } from "@playwright/test";

/**
 * LOCAL pulse-reporter verification config — mirrors playwright.config.js
 * but runs the local build of @arghajit/playwright-pulse-report 0.3.6
 * (installed from tarball with --no-save) into its own output dir, so the
 * existing pulse-report/ (@arghajit/dummy 0.3.43 data) stays untouched.
 */
export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 3 : 1,
  workers: process.env.CI ? 1 : undefined,
  reporter: [
    [
      "@arghajit/playwright-pulse-report",
      {
        reportDescription: `Local 0.3.6 reporter verification ${new Date().toISOString()}`,
        logo: "tests/common/custom_logo.png",
        // verification note: keep TRUE so the reporter writes the main JSON at
        // onEnd every run. generate-report's config-reader scans only
        // playwright.config.* (not this file), so a false here would make the
        // CLI assume merge-branch semantics the deferred runs never satisfy —
        // archives kept replaying the stale first run (verified live 2026-12-06).
        resetOnEachRun: true,
        outputDir: "pulse-report-local",
      },
    ],
  ],
  use: {
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    trace: "on", // traces even on pass — lets pulse_inspect_trace demo against a green run
  },
  projects: [
    {
      name: "Chrome Project",
      use: { ...devices["Desktop Chrome"] },
      workers: 1,
    },
  ],
});
