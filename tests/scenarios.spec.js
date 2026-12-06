// @ts-check
/** Scenario spec for pessimistic feature verification in juliaHub-assignment.
 *  Deterministic outcomes on every run (no real flake luck involved):
 *   - S1 passes FAST every run (never drifts)
 *   - S2 passes SLOW (duration 1200ms fixed) — will trigger drift detection
 *     because history medians come from run 1's same slow value... actually
 *     S2 is slow in BOTH runs → no drift; drift comes from S4 (see below)
 *   - S3 FLAKY (intentional): passes and fails within the SAME run via two
 *     retry-ordered assertions — Playwright marks it flaky on retry success.
 *     Configured retries in the CLI invocation (--retries=1) make this
 *     deterministic: fail-then-pass = "flaky" status.
 *   - S4 FAILS on run 2+ only (env switch), and — because it PASSED in run 1
 *     — becomes "newly broken" vs the baseline archive.
 *   - S5 fails in run 1 but is retried to pass → flaky as well (2nd flake).
 * Control env: SCENARIO_MODE=set2 selects run-2 behavior.
 */
const { test, expect } = require("@playwright/test");

test("S1: dashboard loads fast", async ({ page }) => {
  await page.goto("http://localhost:8931/");
  await expect(page.locator("body")).toBeVisible();
});

test("S2: creation form renders (slow-ish step)", async ({ page }) => {
  await page.goto("http://localhost:8931/");
  const start = Date.now();
  await page.waitForTimeout(900 + (process.env.SCENARIO_MODE === "set3" ? 2000 : 0)); // fixed artificial latency (set3 = drift simulation)
  await expect(page.locator("body")).toBeVisible();
  expect(Date.now() - start).toBeGreaterThan(800);
});

test("S3: intentional flake (fail then pass on retry)", async ({ page }) => {
  let attempts = 0;
  await page.goto("http://localhost:8931/");
  test.info().annotations.push({ type: "scenario", description: "flake-deterministic" });
  test.expect(1).toBe(1); // placeholder to keep structure clear
  attempts++;
  // Fail on FIRST attempt only — needs retry context:
  if (test.info().retry === 0) {
    throw new Error("S3 first-attempt intentional failure (flake simulation)");
  }
  await expect(page.locator("body")).toBeVisible();
});

test("S4: payment path (was green, now newly broken on run 2)", async ({ page }) => {
  await page.goto("http://localhost:8931/");
  if (process.env.SCENARIO_MODE === "set2") {
    throw new Error("S4 newly-broken simulation (set2 mode)");
  }
  await expect(page.locator("body")).toBeVisible();
});

test("S5: recovered on retry (second flake)", async ({ page }) => {
  await page.goto("http://localhost:8931/");
  if (test.info().retry === 0 && process.env.SCENARIO_MODE === "set2") {
    throw new Error("S5 first-attempt intentional failure (2nd flake)");
  }
  await expect(page.locator("body")).toBeVisible();
});
