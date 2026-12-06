/**
 * JuliaHub mock server — the "imagined website" the assignment's example.spec.js targets,
 * built to the exact selectors, URLs, and behaviors the spec (and readme.md scenarios) assume:
 *   /login                 → #login_field, #password, input[name='commit']
 *   POST creds             → correct → /dashboard ; wrong → error msg; 3rd wrong → CAPTCHA
 *   /dashboard             → h3 repo list, "Create Repository" button, "Log Out" button
 *   /repo/:user/:repo      → repo/owner display, "Create Issue" button
 *   issue submit           → empty title → error; valid → appears as h3
 *   duplicate repo name    → error message
 *   /logout (POST)        → redirects to /login
 * Session via cookie "mock-session" (mirrors cookies.json fallback approach).
 */
const http = require("http");
const crypto = require("crypto");

const PORT = 8931;
const USER = "Arghajit47";
const PASSWORD = "Hbp@4711"; // spec's credential
const WRONG_PASSWORD = "WrongPass123";

const sessions = new Map(); // token → { user, failedLogins }
const repos = new Map();    // user → Set(repoName)
const issues = new Map();   // "user/repo" → [{title, id}]
const SESSION_COOKIE = "mock-session";

const html = (title, body) => `<!doctype html>
<html><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:48px auto;padding:0 16px}
h1{color:#24292f}h3{color:#0969da;margin:.4em 0}.card{border:1px solid #d0d7de;border-radius:8px;padding:16px;margin:12px 0}
.btn{display:inline-block;padding:8px 16px;border-radius:6px;border:1px solid #d0d7de;background:#f6f8fa;cursor:pointer}
.error{color:#cf222e;font-weight:600}.muted{color:#57606a}input{padding:6px 10px;border:1px solid #d0d7de;border-radius:6px;margin:4px 0}
form{display:inline}</style></head>
<body>${body}</body></html>`;

const loginPage = (extra = "") => html("Sign in", `
<h1>JuliaHub</h1>
<h3>Sign in to JuliaHub</h3>
${extra}
<form method="POST" action="/login">
  <input id="login_field" name="login_field" placeholder="Username" autocomplete="username"><br>
  <input id="password" name="password" type="password" placeholder="Password" autocomplete="current-password"><br>
  <input name="commit" type="submit" value="Sign in">
</form>
<p class="muted">Hint: wrong password → error; 3rd wrong attempt → CAPTCHA challenge.</p>
<p><a id="forgot-password" href="/forgot-password">Forgot Password</a></p>`);

const captchaPage = (sess) => html("CAPTCHA", `
<h1>JuliaHub</h1>
<h3>Too many failed attempts — CAPTCHA required</h3>
<p class="muted">Please solve the CAPTCHA to continue.</p>
<form method="POST" action="/login">
  <input type="hidden" name="login_field" value="${sess.lastUser || USER}">
  <input type="hidden" name="captcha_solved" value="1">
  <input id="password" name="password" type="password" placeholder="Password"><br>
  <input name="commit" type="submit" value="Sign in">
</form>`);

const dashboardPage = (user) => {
  const userRepos = [...(repos.get(user) || [])];
  // Spec's imagined DOM: repo titles are plain-text <h3> that navigate on click
  // (so `//h3[text()='name']` locators match exactly).
  const repoCards = userRepos.map((r) =>
    `<div class="card"><h3 class="repo-link" data-href="/repo/${user}/${r}" onclick="location.href=this.dataset.href">${r}</h3>
     <span class="muted">Owner: ${user}</span></div>`).join("");
  return html("Dashboard", `
<h1>JuliaHub</h1>
<h3>Dashboard</h3>
<button type="button" onclick="document.getElementById('repo-form').style.display='block'">Create Repository</button>
<form id="repo-form" method="POST" action="/create-repo" style="display:none">
  <input name="repositoryName" placeholder="Repository name">
  <button type="submit">Create</button>
</form>
${repoCards || '<p class="muted">No repositories yet.</p>'}
<form method="POST" action="/logout"><button type="submit">Log Out</button></form>`);
};

const repoPage = (user, repo, extra = "") => {
  const key = `${user}/${repo}`;
  // Issues as plain-text <h3> to match the spec's `//h3[text()='...']` locators.
  const list = (issues.get(key) || []).map((i) =>
    `<div class="card"><h3>${i.title}</h3><span class="muted">Issue #${i.id}</span></div>`).join("");
  return html(repo, `
<h1>JuliaHub</h1>
<h3 id="repo-name">${repo}</h3>
<p class="muted" id="repo-owner">Owner: ${user}</p>
${extra}
<button type="button" onclick="document.getElementById('issue-form').style.display='block'">Create Issue</button>
<form id="issue-form" method="POST" action="/repo/${user}/${repo}/create-issue" style="display:none">
  <input name="issueTitle" placeholder="Issue title">
  <button type="submit">Submit</button>
</form>
${list || '<p class="muted">No issues yet.</p>'}
<form method="POST" action="/logout"><button type="submit">Log Out</button></form>`);
};

const body = (req) => new Promise((res) => {
  let b = "";
  req.on("data", (c) => (b += c));
  req.on("end", () => res(Object.fromEntries(new URLSearchParams(b))));
});

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://localhost:${PORT}`);
  const cookies = Object.fromEntries((req.headers.cookie || "").split(";").map((c) => c.split("=")).filter((p) => p[0].trim()).map(([k, v]) => [k.trim(), v]));
  const token = cookies[SESSION_COOKIE];
  const sess = token && sessions.get(token);
  const route = (pattern) => {
    const m = u.pathname.match(pattern);
    return m ? m.slice(1) : null;
  };

  if (u.pathname === "/" && !sess) { res.writeHead(302, { Location: "/login" }); return res.end(); }
  if (u.pathname === "/" && sess) { res.writeHead(302, { Location: "/dashboard" }); return res.end(); }

  if (u.pathname === "/login" && req.method === "GET") {
    if (sess) { res.writeHead(302, { Location: "/dashboard" }); return res.end(); }
    res.writeHead(200, { "Content-Type": "text/html" });
    return res.end(loginPage());
  }

  if (u.pathname === "/login" && req.method === "POST") {
    const f = await body(req);
    const user = f.login_field || USER;
    const priorFails = failedCounts.get(user) || 0;
    if (f.password === PASSWORD && (f.captcha_solved || priorFails < 3)) {
      failedCounts.delete(user); // successful login resets the counter
      const t = crypto.randomBytes(16).toString("hex");
      sessions.set(t, { user, failedLogins: 0, lastUser: user });
      res.writeHead(302, { "Set-Cookie": `${SESSION_COOKIE}=${t}; Path=/; HttpOnly`, Location: "/dashboard" });
      return res.end();
    }
    const fails = priorFails + 1;
    failedCounts.set(user, fails);
    res.writeHead(200, { "Content-Type": "text/html" });
    // readme scenario 3: CAPTCHA triggered after multiple failed attempts
    return res.end(fails >= 3 ? captchaPage({ lastUser: user }) : loginPage('<p class="error" id="login-error">Incorrect username or password.</p>'));
  }

  if (u.pathname === "/forgot-password" && req.method === "GET") {
    return (res.writeHead(200, { "Content-Type": "text/html" }),
      res.end(html("Forgot Password", '<h1>JuliaHub</h1><h3>Forgot Password</h3><p class="muted">Reset link sent (mock).</p>')));
  }

  if (u.pathname === "/dashboard") {
    if (!sess) { res.writeHead(302, { Location: "/login" }); return res.end(); }
    return (res.writeHead(200, { "Content-Type": "text/html" }), res.end(dashboardPage(sess.user)));
  }

  const repoMatch = route(/^\/repo\/([^/]+)\/([^/]+)$/);
  if (repoMatch && req.method === "GET") {
    const [user, repo] = repoMatch;
    if (!sess) { res.writeHead(302, { Location: "/login" }); return res.end(); }
    if (!repos.get(user)?.has(repo)) {
      res.writeHead(200, { "Content-Type": "text/html" });
      return res.end(html("Not found", `<h1>JuliaHub</h1><p class="error">Repository not found.</p>`));
    }
    return (res.writeHead(200, { "Content-Type": "text/html" }), res.end(repoPage(user, repo)));
  }

  if (u.pathname === "/create-repo" && req.method === "POST") {
    if (!sess) { res.writeHead(302, { Location: "/login" }); return res.end(); }
    const f = await body(req);
    const name = (f.repositoryName || "").trim();
    if (!name) {
      res.writeHead(200, { "Content-Type": "text/html" });
      return res.end(dashboardPage(sess.user).replace("<h3>Dashboard</h3>", '<h3>Dashboard</h3><p class="error" id="repo-error">Repository name is required.</p>'));
    }
    if (repos.get(sess.user)?.has(name)) {
      res.writeHead(200, { "Content-Type": "text/html" });
      return res.end(dashboardPage(sess.user).replace("<h3>Dashboard</h3>", `<h3>Dashboard</h3><p class="error" id="repo-error">A repository named "${name}" already exists. Please choose another name.</p>`));
    }
    if (!repos.has(sess.user)) repos.set(sess.user, new Set());
    repos.get(sess.user).add(name);
    issues.set(`${sess.user}/${name}`, []);
    res.writeHead(302, { Location: "/dashboard" });
    return res.end();
  }

  const issueMatch = u.pathname.match(/^\/repo\/([^/]+)\/([^/]+)\/create-issue$/);
  if (issueMatch && req.method === "POST") {
    const [, user, repo] = issueMatch;
    if (!sess) { res.writeHead(302, { Location: "/login" }); return res.end(); }
    const f = await body(req);
    const key = `${user}/${repo}`;
    const title = (f.issueTitle || "").trim();
    if (!title) {
      res.writeHead(200, { "Content-Type": "text/html" });
      return res.end(repoPage(user, repo, `<p class="error" id="issue-error">Issue title is required.</p>`));
    }
    const list = issues.get(key) || [];
    list.push({ title, id: list.length + 1 });
    issues.set(key, list);
    res.writeHead(302, { Location: `/repo/${user}/${repo}` });
    return res.end();
  }

  if (u.pathname === "/logout" && req.method === "POST") {
    if (token) sessions.delete(token);
    res.writeHead(302, { Location: "/login" });
    return res.end();
  }

  res.writeHead(404, { "Content-Type": "text/html" });
  res.end(html("404", "<h1>JuliaHub</h1><p class='error'>404 — not found</p>"));
});

const failedCounts = new Map(); // user → consecutive failures

server.listen(PORT, () => console.log(`JuliaHub mock listening on http://localhost:${PORT} (user=${USER})`));

// Expose state for potential future use
module.exports = { server, PORT, USER, PASSWORD, WRONG_PASSWORD, repos, issues, sessions };
