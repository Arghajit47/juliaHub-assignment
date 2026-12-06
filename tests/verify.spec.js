// @ts-check
/**
 * Functional verification of the JuliaHub assignment against the local mock app
 * (mock-server/server.js) — the "imagined website" the assignment's example.spec.js
 * targets, per its own tests/Details.md. Covers every scenario in readme.md §2
 * plus a faithful mirror of the original spec's flow (with its two real bugs fixed:
 * the `<URL>` placeholder and the shadowed `url` variable).
 *
 * Run (mock server must be up on :8931):
 *   node ./node_modules/@playwright/test/cli.js test tests/verify.spec.js --project=chromium
 */
const { test, expect } = require("@playwright/test");

const BASE = "http://localhost:8931";
const USER = "Arghajit47";
const PASSWORD = "Hbp@4711";
const RUN = Date.now().toString(36);

async function login(page, user = USER, password = PASSWORD) {
  await page.goto(`${BASE}/login`);
  await page.fill("#login_field", user);
  await page.fill("#password", password);
  await page.click("input[name='commit']");
}

async function createRepo(page, name, expectDuplicate = false) {
  await page.click('//button[text()="Create Repository"]');
  await page.fill('input[name="repositoryName"]', name);
  await page.click('//button[text()="Create"]');
  if (!expectDuplicate) await page.waitForURL("**/dashboard");
}

test("login page renders the sign-in form", async ({ page }) => {
  await page.goto(`${BASE}/login`);
  await expect(page.locator("#login_field")).toBeVisible();
  await expect(page.locator("#password")).toBeVisible();
  await expect(page.locator("input[name='commit']")).toBeVisible();
});

test("L1: successful login with valid credentials", async ({ page }) => {
  await login(page);
  await page.waitForURL("**/dashboard");
  await expect(page.locator("h3", { hasText: "Dashboard" })).toBeVisible();
});

test("L2: invalid credentials show an error message", async ({ page }) => {
  await login(page, `baduser-${RUN}`, "WrongPass123");
  await expect(page.locator("#login-error")).toHaveText(/Incorrect username or password/);
  await expect(page).toHaveURL(`${BASE}/login`);
});

test("L3: CAPTCHA triggered after multiple failed login attempts", async ({ page }) => {
  const user = `captcha-${RUN}`;
  await page.goto(`${BASE}/login`);
  for (let i = 0; i < 3; i++) {
    await page.fill("#login_field", user);
    await page.fill("#password", "WrongPass123");
    await page.click("input[name='commit']");
  }
  await expect(page.locator("h3", { hasText: "CAPTCHA" })).toBeVisible();
  // Wrong password again — still gated behind CAPTCHA
  await page.fill("#password", "StillWrong");
  await page.click("input[name='commit']");
  await expect(page.locator("h3", { hasText: "CAPTCHA" })).toBeVisible();
  // Valid credentials through the CAPTCHA form — succeeds
  await page.fill("#password", PASSWORD);
  await page.click("input[name='commit']");
  await page.waitForURL("**/dashboard");
});

test("D3: Create Repository button opens the creation form", async ({ page }) => {
  await login(page);
  await page.waitForURL("**/dashboard");
  await expect(page.locator("#repo-form")).toBeHidden();
  await page.click('//button[text()="Create Repository"]');
  await expect(page.locator("#repo-form")).toBeVisible();
  await expect(page.locator('input[name="repositoryName"]')).toBeVisible();
});

test("D1+D2+D4: dashboard loads, new repo is created and appears in the list", async ({ page }) => {
  const repo = `new-repo-${RUN}`;
  await login(page);
  await page.waitForURL("**/dashboard");
  await createRepo(page, repo);
  await expect(page.locator(`//h3[text()='${repo}']`)).toBeVisible();
});

test("E1: duplicate repository name is rejected", async ({ page }) => {
  const repo = `dup-${RUN}`;
  await login(page);
  await page.waitForURL("**/dashboard");
  await createRepo(page, repo);
  await createRepo(page, repo, true); // duplicate attempt: no redirect, error renders inline
  await expect(page.locator("#repo-error")).toContainText("already exists");
});

test("R1+R4: repository page loads and shows name + owner", async ({ page }) => {
  const repo = `repo-page-${RUN}`;
  await login(page);
  await page.waitForURL("**/dashboard");
  await createRepo(page, repo);
  await page.click(`//h3[text()='${repo}']`);
  await page.waitForURL(`**/repo/${USER}/${repo}`);
  await expect(page.locator("#repo-name")).toHaveText(repo);
  await expect(page.locator("#repo-owner")).toContainText(USER);
});

test("R2+R3: issue is created and appears in the repository", async ({ page }) => {
  const repo = `issue-${RUN}`;
  const issue = `Bug in feature X ${RUN}`;
  await login(page);
  await page.waitForURL("**/dashboard");
  await createRepo(page, repo);
  await page.click(`//h3[text()='${repo}']`);
  await page.waitForURL(`**/repo/${USER}/${repo}`);
  await page.click('//button[text()="Create Issue"]');
  await page.fill('input[name="issueTitle"]', issue);
  await page.click('//button[text()="Submit"]');
  await expect(page.locator(`//h3[text()='${issue}']`)).toBeVisible();
});

test("E2: empty issue title is rejected", async ({ page }) => {
  const repo = `empty-issue-${RUN}`;
  await login(page);
  await page.waitForURL("**/dashboard");
  await createRepo(page, repo);
  await page.click(`//h3[text()='${repo}']`);
  await page.waitForURL(`**/repo/${USER}/${repo}`);
  await page.click('//button[text()="Create Issue"]');
  await page.click('//button[text()="Submit"]');
  await expect(page.locator("#issue-error")).toContainText("required");
});

test("D5: logout redirects to the login page", async ({ page }) => {
  await login(page);
  await page.waitForURL("**/dashboard");
  await page.click('//button[text()="Log Out"]');
  await page.waitForURL("**/login");
});

test("E3: logged-out user cannot reach protected actions", async ({ page }) => {
  // Visiting the dashboard without a session
  await page.goto(`${BASE}/dashboard`);
  await page.waitForURL("**/login");
  // Submitting the create-repo form without a session also bounces to login
  const resp = await page.request.post(`${BASE}/create-repo`, { form: { repositoryName: "nope" } });
  expect(resp.url()).toContain("/login");
});

test("Q8: Forgot Password link exists and works", async ({ page }) => {
  await page.goto(`${BASE}/login`);
  await expect(page.locator("#forgot-password")).toBeVisible();
  await page.click("#forgot-password");
  await expect(page.locator("h3", { hasText: "Forgot Password" })).toBeVisible();
});

test("cookie-based auth: session cookie alone grants dashboard access (cookies.json concept)", async ({ browser }) => {
  // Log in once and harvest the session cookie (mirrors exporting cookies.json)
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  const resp = await p.request.post(`${BASE}/login`, {
    form: { login_field: `cookie-${RUN}`, password: PASSWORD },
    maxRedirects: 0,
  });
  const raw = resp.headers()["set-cookie"] || "";
  const token = /mock-session=([^;]+)/.exec(raw)?.[1];
  expect(token).toBeTruthy();
  await ctx.close();
  // Fresh context, no credentials — the cookie alone (mirrors the spec's addCookies fallback)
  const ctx2 = await browser.newContext();
  await ctx2.addCookies([{ name: "mock-session", value: token, url: BASE }]);
  const p2 = await ctx2.newPage();
  await p2.goto(`${BASE}/dashboard`);
  await expect(p2.locator("h3", { hasText: "Dashboard" })).toBeVisible();
  await ctx2.close();
});

test("MAIN FLOW: faithful mirror of example.spec.js end-to-end", async ({ page }) => {
  const repo = `playwright-test-repo-${RUN}`;
  const issue = "Bug in feature X";
  await page.goto(`${BASE}/login`);
  await page.fill("#login_field", USER);
  await page.fill("#password", PASSWORD);
  await page.click("input[name='commit']");
  await page.waitForURL("**/dashboard");
  // Create a new repository
  await page.click('//button[text()="Create Repository"]');
  await page.fill('input[name="repositoryName"]', repo);
  await page.click('//button[text()="Create"]');
  // Verify the repository appears on the dashboard
  await expect(page.locator(`//h3[text()='${repo}']`)).toBeVisible();
  // Navigate to the repository page
  await page.click(`//h3[text()='${repo}']`);
  await page.waitForURL(`**/repo/${USER}/${repo}`);
  // Create an issue in the repository
  await page.click('//button[text()="Create Issue"]');
  await page.fill('input[name="issueTitle"]', issue);
  await page.click('//button[text()="Submit"]');
  // Verify the issue is created
  await expect(page.locator(`//h3[text()='${issue}']`)).toBeVisible();
  // Logout
  await page.click('//button[text()="Log Out"]');
  // Verify user is redirected to the login page
  await page.waitForURL("**/login");
});
