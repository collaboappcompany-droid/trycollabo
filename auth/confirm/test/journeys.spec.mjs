import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { shot as maskShot } from "../../../e2e/shot.mjs";

const mode = process.env.MODE || "local";
const art = process.env.ARTIFACTS || "/tmp/53-web";
const api = process.env.SUPABASE_URL || "";
const anon = process.env.SUPABASE_ANON_KEY || "";
const mailpit = process.env.MAILPIT_URL || "http://127.0.0.1:54324";
const red = mode === "red";
const local = mode === "local";
const hosted = mode === "hosted";

test.beforeAll(async () => {
  fs.mkdirSync(art + "/phone", { recursive: true });
  const base = process.env.BASE_URL || "http://127.0.0.1:4173";
  const diskJs = fs.readFileSync(new URL("../confirm.js", import.meta.url), "utf8");
  const diskHtml = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const gotJs = await fetch(base + "/auth/confirm/confirm.js").then((r) => r.text());
  const gotHtml = await fetch(base + "/auth/confirm/").then((r) => r.text());
  if (gotJs !== diskJs || gotHtml !== diskHtml) throw new Error("served page does not match the working tree");
});

function addr() {
  return `t53${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@example.com`;
}
function pw() {
  return `Aa1!${Math.random().toString(36).slice(2)}Z9q`;
}
function hostedConfig() {
  const js = fs.readFileSync(new URL("../confirm.js", import.meta.url), "utf8");
  return {
    url: js.match(/HOSTED_URL = "([^"]+)"/)[1],
    key: js.match(/HOSTED_KEY = "([^"]+)"/)[1],
  };
}
async function call(base, key, path, { method = "POST", body, token } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      apikey: key,
      Authorization: "Bearer " + (token || key),
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch { json = {}; }
  return { status: res.status, json };
}
function hashOf(html, type) {
  const text = String(html || "").replace(/&amp;/g, "&");
  const found = text.match(new RegExp("token_hash=([^&\\\"'#\\s]+)&type=" + type, "i"));
  if (!found) throw new Error("no " + type + " link");
  return found[1];
}
async function inbox(to, type) {
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    const list = await fetch(mailpit + "/api/v1/messages").then((r) => r.json());
    for (const row of list.messages || []) {
      const tos = JSON.stringify(row.To || []);
      if (!tos.toLowerCase().includes(to.toLowerCase())) continue;
      const msg = await fetch(mailpit + "/api/v1/message/" + row.ID).then((r) => r.json());
      const html = `${msg.HTML || ""}\n${msg.Text || ""}`;
      if (!html.includes("type=" + type)) continue;
      return hashOf(html, type);
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("no mail " + type);
}
function userOf(json) {
  if (json && json.user && json.user.id) return json.user;
  if (json && json.id) return json;
  return null;
}
async function newUser() {
  const email = addr();
  const password = pw();
  const res = await call(api, anon, "/auth/v1/signup", { body: { email, password } });
  const user = userOf(res.json);
  if (!user) throw new Error("signup " + res.status);
  return { email, password, id: user.id, token: await inbox(email, "signup") };
}
async function hook(page) {
  if (local) await page.addInitScript((cfg) => { window.__COLLABO_SUPABASE__ = cfg; }, { url: api, key: anon });
  const hit = { n: 0 };
  page.on("request", (req) => { if (req.url().includes("/verify")) hit.n += 1; });
  return hit;
}
async function shot(page, name) {
  if (red) return;
  for (const [w, h] of [[375, 667], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await maskShot(page, { path: `${art}/phone/${name}-${w}x${h}.png` });
  }
  await page.setViewportSize({ width: 390, height: 844 });
}
async function open(page, query) {
  const hit = await hook(page);
  const res = await page.goto("/auth/confirm/" + query);
  if (res && res.status() >= 400) throw new Error("GET /auth/confirm/ status " + res.status());
  return hit;
}

test("unknown link shows expired and does not verify", async ({ page }) => {
  const hit = await open(page, "?token_hash=x&type=nope");
  await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();
  expect(hit.n).toBe(0);
  expect(page.url()).not.toContain("token_hash");
  if (red) return;
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
  const html = await (await page.request.get("/auth/confirm/")).text();
  expect(html).toContain("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/dist/umd/supabase.js");
  expect(html).toContain('integrity="sha384-A97u3Qnt9GZHURO9YJZRe7VQgGUeFzcv6I1oIGnUTxQrCxnpQMwR0/G8F2zt9abZ"');
  expect(html).toContain('crossorigin="anonymous"');
  const js = await (await page.request.get("/auth/confirm/confirm.js")).text();
  expect(js).not.toContain("service_role");
  expect(js).not.toContain("email=");
  expect(js).toContain("persistSession: false");
  await expect(page.getByRole("link", { name: "About Collabo" })).toHaveAttribute("href", "/");
});

test("signup confirm then confirmed, and a plain GET leaves the token", async ({ page }) => {
  test.skip(hosted, "local journey");
  const user = red ? null : await newUser();
  const q = user ? `?token_hash=${user.token}&type=signup` : "?token_hash=x&type=signup";
  if (user) {
    const got = await page.request.get("/auth/confirm/" + q);
    expect(got.status()).toBe(200);
    expect(await got.text()).not.toContain(user.token);
    const curl = execFileSync("curl", ["-sI", "http://127.0.0.1:4173/auth/confirm/" + q], { encoding: "utf8" });
    fs.writeFileSync(art + "/green-local-curl-headers.txt", curl.replace(/token_hash=\S+/g, "token_hash=[REDACTED]"));
    expect(curl).toMatch(/^HTTP\/1\.[01] 200/);
    const denied = await call(api, anon, "/auth/v1/token?grant_type=password", { body: { email: user.email, password: user.password } });
    expect(denied.status).not.toBe(200);
  }
  const hit = await open(page, q);
  await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
  expect(hit.n).toBe(0);
  expect(page.url()).not.toContain("token_hash");
  if (red) return;
  await shot(page, "01-signup-before");
  let release;
  const hold = new Promise((r) => { release = r; });
  await page.route("**/auth/v1/verify**", async (route) => { await hold; await route.continue(); });
  const tap = page.getByRole("button", { name: "Confirm email" }).click();
  await expect(page.getByRole("button", { name: "Confirming" })).toBeVisible();
  await shot(page, "02-signup-working");
  release();
  await tap;
  await expect(page.getByRole("heading", { name: "Email confirmed" })).toBeVisible();
  await expect(page.getByText("Go back to Collabo on your phone and log in.")).toBeVisible();
  expect(hit.n).toBe(1);
  const bag = await page.evaluate(() => JSON.stringify(localStorage));
  expect(bag).not.toContain("access_token");
  await shot(page, "03-signup-done");
  const ok = await call(api, anon, "/auth/v1/token?grant_type=password", { body: { email: user.email, password: user.password } });
  expect(ok.status).toBe(200);
  await open(page, q);
  await page.getByRole("button", { name: "Confirm email" }).click();
  await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();
  await shot(page, "12-already-used");
});

test("reset password form, mismatch, then done and old session revoked", async ({ page }) => {
  test.skip(hosted, "local journey");
  test.setTimeout(120000);
  const user = red ? null : await newUser();
  if (user) await call(api, anon, "/auth/v1/verify", { body: { type: "signup", token_hash: user.token } });
  const prior = user && await call(api, anon, "/auth/v1/token?grant_type=password", { body: { email: user.email, password: user.password } });
  const token = user && await (await call(api, anon, "/auth/v1/recover", { body: { email: user.email } }), inbox(user.email, "recovery"));
  const q = token ? `?token_hash=${token}&type=recovery` : "?token_hash=x&type=recovery";
  const hit = await open(page, q);
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  expect(hit.n).toBe(0);
  if (red) return;
  await shot(page, "04-reset-before");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  await expect(page.getByText("For " + user.email)).toBeVisible();
  await expect(page.locator("#pw2")).toHaveAttribute("enterkeyhint", "go");
  await shot(page, "05-reset-form");
  await page.locator("#pw1").fill("long-enough-1");
  await page.locator("#pw2").fill("long-enough-2");
  await page.locator("#save").click();
  await expect(page.getByText("Passwords don't match.")).toBeVisible();
  await expect(page.locator("#pw2")).toBeFocused();
  await shot(page, "06-reset-mismatch");
  await page.setViewportSize({ width: 375, height: 667 });
  const boxes = {
    pw1: await page.locator("#pw1").boundingBox(),
    pw2: await page.locator("#pw2").boundingBox(),
    save: await page.locator("#save").boundingBox(),
  };
  fs.writeFileSync(art + "/phone-boxes-375.json", JSON.stringify(boxes));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#pw1").fill(user.password);
  await page.locator("#pw2").fill(user.password);
  await page.locator("#save").click();
  await expect(page.getByText("Choose a different password.")).toBeVisible();
  const next = pw();
  await page.locator("#pw1").fill(next);
  await page.locator("#pw2").fill(next);
  await page.locator("#save").click();
  await expect(page.getByRole("heading", { name: "Password updated" })).toBeVisible();
  await expect(page.getByText("Any other devices have been signed out.")).toBeVisible();
  await shot(page, "07-reset-done");
  const again = await call(api, anon, "/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: prior.json.refresh_token } });
  expect(again.status).not.toBe(200);
  const relog = await call(api, anon, "/auth/v1/token?grant_type=password", { body: { email: user.email, password: next } });
  expect(relog.status).toBe(200);
});

test("email change first link then both", async ({ page }) => {
  test.skip(hosted, "local journey");
  const user = red ? null : await newUser();
  let q = "?token_hash=x&type=email_change";
  let second = q;
  let next = "";
  if (user) {
    await call(api, anon, "/auth/v1/verify", { body: { type: "signup", token_hash: user.token } });
    const session = await call(api, anon, "/auth/v1/token?grant_type=password", { body: { email: user.email, password: user.password } });
    next = addr();
    const changed = await call(api, anon, "/auth/v1/user", {
      method: "PUT",
      token: session.json.access_token,
      body: { email: next },
    });
    if (changed.status >= 400) throw new Error("email change " + changed.status);
    const a = await inbox(next, "email_change");
    const b = await inbox(user.email, "email_change");
    q = `?token_hash=${a}&type=email_change`;
    second = `?token_hash=${b}&type=email_change`;
  }
  const hit = await open(page, q);
  await expect(page.getByRole("heading", { name: "Confirm your email change" })).toBeVisible();
  expect(hit.n).toBe(0);
  if (red) return;
  await shot(page, "08-email-before");
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { name: "One more step" })).toBeVisible();
  await shot(page, "09-email-one-more");
  await open(page, second);
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Email changed" })).toBeVisible();
  await expect(page.getByText("Your Collabo email is now " + next + ".")).toBeVisible();
  await shot(page, "10-email-changed");
  const bag = await page.evaluate(() => JSON.stringify(localStorage));
  expect(bag).not.toContain("access_token");
});

test("expired link", async ({ page }) => {
  test.skip(hosted, "local journey");
  test.setTimeout(180000);
  const user = red ? null : await newUser();
  if (user) await new Promise((r) => setTimeout(r, 130000));
  const q = user ? `?token_hash=${user.token}&type=signup` : "?token_hash=x&type=signup";
  await open(page, q);
  await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
  if (red) return;
  await page.getByRole("button", { name: "Confirm email" }).click();
  await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();
  await shot(page, "11-expired");
  const denied = await call(api, anon, "/auth/v1/token?grant_type=password", { body: { email: user.email, password: user.password } });
  expect(denied.status).not.toBe(200);
});

function sessionBody() {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    sub: "00000000-0000-4000-8000-000000000001",
    email: "person@example.com",
    role: "authenticated",
    exp: 1999999999,
  })).toString("base64url");
  return {
    access_token: header + "." + payload + ".sig",
    token_type: "bearer",
    expires_in: 3600,
    refresh_token: "refresh-token",
    user: {
      id: "00000000-0000-4000-8000-000000000001",
      aud: "authenticated",
      role: "authenticated",
      email: "person@example.com",
    },
  };
}

test("recovery session is not kept after verify and a reload", async ({ page }) => {
  test.skip(hosted, "local journey");
  await page.route("**/auth/v1/verify**", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(sessionBody()),
  }));
  await open(page, "?token_hash=abc&type=recovery");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  await page.reload();
  const bag = await page.evaluate(() => JSON.stringify(localStorage) + "\n" + JSON.stringify(sessionStorage));
  expect(bag).not.toContain("access_token");
  expect(bag).not.toContain("refresh_token");
});

async function verifyHttpStatus(page, status) {
  await page.route("**/auth/v1/verify**", (route) => route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify({ error_code: status === 429 ? "over_request_rate_limit" : "unexpected_failure", msg: status === 429 ? "Request rate limit reached" : "Internal server error" }),
  }));
  await open(page, "?token_hash=abc&type=signup");
  await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
  await page.getByRole("button", { name: "Confirm email" }).click();
  await expect(page.getByRole("heading", { name: "This link has expired" })).toHaveCount(0);
  await expect(page.getByText("Couldn't confirm. Check your connection and try again.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm email" })).toBeEnabled();
}

test("verifyOtp 429 shows the error state", async ({ page }) => {
  test.skip(hosted, "local journey");
  await verifyHttpStatus(page, 429);
});

test("verifyOtp 500 shows the error state", async ({ page }) => {
  test.skip(hosted, "local journey");
  await verifyHttpStatus(page, 500);
});

test("network error keeps the button and the token", async ({ page }) => {
  test.skip(hosted, "local journey");
  const user = red ? null : await newUser();
  const q = user ? `?token_hash=${user.token}&type=signup` : "?token_hash=x&type=signup";
  await open(page, q);
  await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
  if (red) return;
  await page.route("**/auth/v1/verify**", (route) => route.abort());
  await page.getByRole("button", { name: "Confirm email" }).click();
  await expect(page.getByText("Couldn't confirm. Check your connection and try again.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Confirm email" })).toBeEnabled();
  await shot(page, "13-network-error");
  await page.unroute("**/auth/v1/verify**");
  await page.getByRole("button", { name: "Confirm email" }).click();
  await expect(page.getByRole("heading", { name: "Email confirmed" })).toBeVisible();
});

test("mismatch error stays above the keyboard with focus on confirm", async ({ page }) => {
  test.skip(hosted, "local journey");
  test.setTimeout(120000);
  const user = red ? null : await newUser();
  if (user) await call(api, anon, "/auth/v1/verify", { body: { type: "signup", token_hash: user.token } });
  const token = user && await (await call(api, anon, "/auth/v1/recover", { body: { email: user.email } }), inbox(user.email, "recovery"));
  const q = token ? `?token_hash=${token}&type=recovery` : "?token_hash=x&type=recovery";
  await open(page, q);
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  if (red) return;
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  const rows = [];
  for (const [w, h] of [[375, 363], [390, 363]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.locator("#pw1").fill("long-enough-1");
    await page.locator("#pw2").fill("long-enough-2");
    await page.locator("#pw2").press("Enter");
    await expect(page.getByText("Passwords don't match.")).toBeVisible();
    const measured = await page.evaluate(() => {
      const view = window.visualViewport;
      const limit = view ? view.offsetTop + view.height : window.innerHeight;
      const box = document.getElementById("mismatch").getBoundingClientRect();
      const outline = (id) => {
        const style = getComputedStyle(document.getElementById(id));
        return { style: style.outlineStyle, width: style.outlineWidth };
      };
      return {
        active: document.activeElement && document.activeElement.id,
        bottom: Math.round(box.bottom * 10) / 10,
        limit: Math.round(limit * 10) / 10,
        pw1: outline("pw1"),
        pw2: outline("pw2"),
      };
    });
    console.log("viewport " + w + "x" + h + " " + JSON.stringify(measured));
    rows.push(measured);
    if (process.env.WRITE_SHOTS === "1" && w === 375 && h === 363) {
      await maskShot(page, { path: `${art}/phone/06-reset-keyboard-${w}x${h}.png` });
    }
  }
  for (const row of rows) {
    expect(row.active).toBe("pw2");
    expect(row.bottom).toBeLessThanOrEqual(row.limit);
    expect(row.pw2.style).toBe("solid");
    expect(row.pw2.width).not.toBe("0px");
    expect(row.pw1.style).toBe("none");
  }
});

test("reload before the tap says to open the email link", async ({ page }) => {
  test.skip(hosted, "local journey");
  test.setTimeout(120000);
  const user = red ? null : await newUser();
  const q = user ? `?token_hash=${user.token}&type=signup` : "?token_hash=x&type=signup";
  const rows = [];
  for (const [w, h] of [[375, 667], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    const hit = await open(page, q);
    await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
    expect(hit.n).toBe(0);
    if (red) return;
    await page.reload();
    const heading = await page.locator("h1").innerText();
    const lede = await page.locator("#lede").innerText();
    const expired = await page.getByRole("heading", { name: "This link has expired" }).count();
    const reopen = heading === "Open the link again" ? 1 : 0;
    const ledeOk = lede === "Open the link from the email again." ? 1 : 0;
    console.log("viewport " + w + "x" + h + " expired " + expired + " reopen " + reopen + " lede " + ledeOk);
    rows.push({ expired, reopen, ledeOk });
  }
  for (const row of rows) {
    expect(row.expired).toBe(0);
    expect(row.reopen).toBe(1);
    expect(row.ledeOk).toBe(1);
  }
  const verify = await call(api, anon, "/auth/v1/verify", { body: { type: "signup", token_hash: user.token } });
  expect(verify.status).toBe(200);
});

let tmDomain = "";
async function mailAccount() {
  for (let i = 0; i < 5 && !tmDomain; i++) {
    const res = await fetch("https://api.mail.tm/domains");
    const data = res.ok ? await res.json().catch(() => null) : null;
    tmDomain = data && data["hydra:member"] && data["hydra:member"][0] && data["hydra:member"][0].domain;
    if (!tmDomain) await new Promise((r) => setTimeout(r, 5000));
  }
  if (!tmDomain) throw new Error("inbox domains");
  const domain = tmDomain;
  const address = `t53${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}@${domain}`;
  const password = pw();
  let made = await fetch("https://api.mail.tm/accounts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address, password }),
  });
  if (made.status === 429) {
    await new Promise((r) => setTimeout(r, 8000));
    made = await fetch("https://api.mail.tm/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address, password }),
    });
  }
  if (!made.ok) throw new Error("inbox " + made.status);
  let token = "";
  for (let i = 0; i < 4 && !token; i++) {
    const res = await fetch("https://api.mail.tm/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address, password }),
    });
    const data = res.ok ? await res.json().catch(() => null) : null;
    token = data && data.token || "";
    if (!token) await new Promise((r) => setTimeout(r, 4000));
  }
  if (!token) throw new Error("inbox token");
  return { address, password, token };
}
async function pollTm(box, type) {
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    const res = await fetch("https://api.mail.tm/messages", {
      headers: { Authorization: "Bearer " + box.token },
    });
    if (!res.ok) {
      await new Promise((r) => setTimeout(r, 4000));
      continue;
    }
    const list = await res.json().catch(() => null);
    if (!list) {
      await new Promise((r) => setTimeout(r, 4000));
      continue;
    }
    for (const row of list["hydra:member"] || []) {
      const got = await fetch("https://api.mail.tm/messages/" + row.id, {
        headers: { Authorization: "Bearer " + box.token },
      });
      const msg = got.ok ? await got.json().catch(() => null) : null;
      if (!msg) continue;
      const html = `${msg.html || ""}\n${msg.text || ""}`;
      if (!html.includes("type=" + type)) continue;
      return "?token_hash=" + hashOf(html, type) + "&type=" + type;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error("no hosted mail " + type);
}
function remember(email, id) {
  const file = process.env.HOSTED_ID_LOG || "/tmp/53-web-hosted-ids.txt";
  fs.appendFileSync(file, `email: ${email}\nauth user id: ${id || "missing"}\n`);
}

test("hosted signup link and already used", async ({ page }) => {
  test.skip(!hosted && !red, "hosted journey");
  let q = "?token_hash=x&type=signup";
  if (hosted) {
    const box = await mailAccount();
    const cfg = hostedConfig();
    const res = await call(cfg.url, cfg.key, "/auth/v1/signup", { body: { email: box.address, password: box.password, data: { age_confirmed: true } } });
    const made = userOf(res.json);
    remember(box.address, made && made.id);
    if (!made) throw new Error("hosted signup " + res.status);
    q = await pollTm(box, "signup");
    const got = await page.request.get("/auth/confirm/" + q);
    expect(got.status()).toBe(200);
    const denied = await call(cfg.url, cfg.key, "/auth/v1/token?grant_type=password", { body: { email: box.address, password: box.password } });
    expect(denied.status).not.toBe(200);
    const hit = await open(page, q);
    await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
    expect(hit.n).toBe(0);
    await page.getByRole("button", { name: "Confirm email" }).click();
    await expect(page.getByRole("heading", { name: "Email confirmed" })).toBeVisible();
    const ok = await call(cfg.url, cfg.key, "/auth/v1/token?grant_type=password", { body: { email: box.address, password: box.password } });
    expect(ok.status).toBe(200);
    await open(page, q);
    await page.getByRole("button", { name: "Confirm email" }).click();
    await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();
    return;
  }
  await open(page, q);
  await expect(page.getByRole("heading", { name: "Confirm your email" })).toBeVisible();
});

test("hosted recovery link", async ({ page }) => {
  test.skip(!hosted && !red, "hosted journey");
  if (red) {
    await open(page, "?token_hash=x&type=recovery");
    await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
    return;
  }
  const box = await mailAccount();
  const cfg = hostedConfig();
  const res = await call(cfg.url, cfg.key, "/auth/v1/signup", { body: { email: box.address, password: box.password, data: { age_confirmed: true } } });
  const made = userOf(res.json);
  remember(box.address, made && made.id);
  if (!made) throw new Error("hosted signup " + res.status);
  const signupQ = await pollTm(box, "signup");
  const token = new URLSearchParams(signupQ.slice(1)).get("token_hash");
  await call(cfg.url, cfg.key, "/auth/v1/verify", { body: { type: "signup", token_hash: token } });
  const sent = await call(cfg.url, cfg.key, "/auth/v1/recover", { body: { email: box.address } });
  if (sent.status >= 400) throw new Error("hosted recover " + sent.status);
  const q = await pollTm(box, "recovery");
  const hit = await open(page, q);
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  expect(hit.n).toBe(0);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  const next = pw();
  await page.locator("#pw1").fill(next);
  await page.locator("#pw2").fill(next);
  await page.locator("#save").click();
  await expect(page.getByRole("heading", { name: "Password updated" })).toBeVisible();
  const ok = await call(cfg.url, cfg.key, "/auth/v1/token?grant_type=password", { body: { email: box.address, password: next } });
  expect(ok.status).toBe(200);
});

test("hosted email change when the project sends the mail", async ({ page }) => {
  test.skip(!hosted && !red, "hosted journey");
  if (red) {
    await open(page, "?token_hash=x&type=email_change");
    await expect(page.getByRole("heading", { name: "Confirm your email change" })).toBeVisible();
    return;
  }
  const box = await mailAccount();
  const other = await mailAccount();
  const cfg = hostedConfig();
  const res = await call(cfg.url, cfg.key, "/auth/v1/signup", { body: { email: box.address, password: box.password, data: { age_confirmed: true } } });
  const made = userOf(res.json);
  remember(box.address, made && made.id);
  if (!made) throw new Error("hosted signup " + res.status);
  remember(other.address, "pending email-change target, no auth id until the change lands");
  const signupQ = await pollTm(box, "signup");
  await call(cfg.url, cfg.key, "/auth/v1/verify", { body: { type: "signup", token_hash: new URLSearchParams(signupQ.slice(1)).get("token_hash") } });
  const session = await call(cfg.url, cfg.key, "/auth/v1/token?grant_type=password", { body: { email: box.address, password: box.password } });
  const changed = await call(cfg.url, cfg.key, "/auth/v1/user", {
    method: "PUT",
    token: session.json.access_token,
    body: { email: other.address },
  });
  if (changed.status >= 400) {
    fs.appendFileSync(art + "/hosted-email-change.txt", "email change status " + changed.status + "\n");
    test.skip(true, "hosted email change returned " + changed.status);
  }
  const links = [];
  links.push(await pollTm(other, "email_change"));
  try { links.push(await pollTm(box, "email_change")); } catch { /* single confirmation */ }
  await open(page, links[0]);
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  const step = page.getByRole("heading", { name: "One more step" });
  const done = page.getByRole("heading", { name: "Email changed" });
  await expect(step.or(done)).toBeVisible();
  if (await done.isVisible()) {
    await expect(page.getByText(other.address)).toBeVisible();
    return;
  }
  if (links.length < 2) links.push(await pollTm(box, "email_change"));
  await open(page, links[1]);
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Email changed" })).toBeVisible();
  await expect(page.getByText(other.address)).toBeVisible();
});

// 53d: email link page polish. Auth is stubbed on the page origin (127.0.0.1),
// so these run with no Supabase and make no hosted calls.
const PHONES = [[375, 667], [390, 844]];
const ACCENT = "rgb(229, 230, 227)";

async function stubbed(page) {
  const seen = { hosted: 0 };
  page.on("request", (req) => { if (req.url().includes("supabase.co")) seen.hosted += 1; });
  await page.addInitScript(() => { window.__COLLABO_SUPABASE__ = { url: location.origin, key: "stub-key" }; });
  await page.route("**/auth/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/logout")) return route.fulfill({ status: 204 });
    const body = path.endsWith("/user") ? sessionBody().user : sessionBody();
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  return seen;
}

async function reach(page, state) {
  if (state === "expired") {
    await page.goto("/auth/confirm/?token_hash=x&type=nope");
    await expect(page.getByRole("heading", { name: "This link has expired" })).toBeVisible();
  } else if (state === "updated") {
    await page.goto("/auth/confirm/?token_hash=abc&type=recovery");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.locator("#pw1").fill("long-enough-1");
    await page.locator("#pw2").fill("long-enough-1");
    await page.locator("#pw2").press("Enter");
    await expect(page.getByRole("heading", { name: "Password updated" })).toBeVisible();
  } else {
    await page.goto("/auth/confirm/?token_hash=abc&type=email_change");
    await page.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Email changed" })).toBeVisible();
  }
}

async function snap(page, name, w, h) {
  await maskShot(page, { path: `${art}/phone/53d-${name}-${w}x${h}.png` });
}

test("53d: the focused heading shows a thin accent ring or none, never the browser box", async ({ page }) => {
  test.skip(hosted, "local journey");
  const seen = await stubbed(page);
  for (const [w, h] of PHONES) {
    await page.setViewportSize({ width: w, height: h });
    for (const state of ["updated", "expired"]) {
      await reach(page, state);
      const ring = await page.evaluate(() => {
        const el = document.activeElement;
        const s = getComputedStyle(el);
        return { id: el.id, style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor };
      });
      console.log(`53d ring ${state} ${w}x${h} ${JSON.stringify(ring)}`);
      await snap(page, `ring-${state}`, w, h);
      expect(ring.id).toBe("title");
      const thin = ring.style === "none" || (ring.style === "solid" && parseFloat(ring.width) <= 2 && ring.color === ACCENT);
      expect.soft(thin, `${state} ${w}x${h} focus ring ${JSON.stringify(ring)}`).toBe(true);
    }
  }
  expect(seen.hosted).toBe(0);
});

test("53d: the wordmark link and every footer link are at least 44x44", async ({ page }) => {
  test.skip(hosted, "local journey");
  const seen = await stubbed(page);
  for (const [w, h] of PHONES) {
    await page.setViewportSize({ width: w, height: h });
    await reach(page, "expired");
    const boxes = await page.evaluate(() => [...document.querySelectorAll("header a, footer a")].map((a) => {
      const r = a.getBoundingClientRect();
      return { name: a.textContent.trim() || a.querySelector("img").alt, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
    }));
    console.log(`53d targets ${w}x${h} ${JSON.stringify(boxes)}`);
    await snap(page, "targets", w, h);
    expect(boxes.map((b) => b.name)).toEqual(["Collabo", "About Collabo", "Terms", "Privacy"]);
    for (const b of boxes) {
      expect.soft(b.w, `${b.name} width at ${w}x${h}`).toBeGreaterThanOrEqual(44);
      expect.soft(b.h, `${b.name} height at ${w}x${h}`).toBeGreaterThanOrEqual(44);
    }
  }
  expect(seen.hosted).toBe(0);
});

test("53d: Email changed says to go back to the phone", async ({ page }) => {
  test.skip(hosted, "local journey");
  const seen = await stubbed(page);
  for (const [w, h] of PHONES) {
    await page.setViewportSize({ width: w, height: h });
    await reach(page, "changed");
    await snap(page, "email-changed", w, h);
    await expect.soft(page.getByText("Go back to Collabo on your phone")).toBeVisible({ timeout: 2000 });
  }
  expect(seen.hosted).toBe(0);
});
