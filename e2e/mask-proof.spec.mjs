import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { shot } from "./shot.mjs";

const raw = process.env.RAW_SHOT === "1";
const api = process.env.SUPABASE_URL || "";
const anon = process.env.SUPABASE_ANON_KEY || "";
const mailpit = process.env.MAILPIT_URL || "http://127.0.0.1:54324";
const phone = process.env.ARTIFACTS_PHONE || "/tmp/53-web-phone";
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;

function addr() {
  return `t53${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@example.com`;
}
function pw() {
  return `Aa1!${Math.random().toString(36).slice(2)}Z9q`;
}
function redact(text) {
  return String(text)
    .replace(/token_hash=[^\s&"']+/gi, "token_hash=[redacted]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[redacted]")
    .replace(UUID, "[redacted]")
    .replace(/[A-Za-z0-9._%+-]*@[A-Za-z0-9.-]+/g, "[redacted]")
    .replace(/\bt53[a-z0-9]{4,}\b/gi, "[redacted]");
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
function ocr(file) {
  return execFileSync("tesseract", [file, "stdout", "--psm", "6"], { encoding: "utf8" });
}
function maskRatio(file, box, viewportWidth) {
  const script = `
from PIL import Image
im = Image.open(${JSON.stringify(file)}).convert("RGB")
scale = im.size[0] / ${viewportWidth}
x, y, w, h = ${box.x} * scale, ${box.y} * scale, ${box.width} * scale, ${box.height} * scale
x0, y0 = max(0, int(x)), max(0, int(y))
x1, y1 = min(im.size[0], int(x + w)), min(im.size[1], int(y + h))
crop = im.crop((x0, y0, x1, y1))
pixels = list(crop.getdata())
mag = sum(1 for p in pixels if p == (255, 0, 255))
print(mag, len(pixels))
`;
  const out = execFileSync("python3", ["-c", script], { encoding: "utf8" }).trim().split(/\s+/);
  const mag = Number(out[0]);
  const total = Number(out[1]);
  return total ? mag / total : 0;
}
async function openRecovery(page, token) {
  const hosted = [];
  page.on("request", (req) => {
    if (req.url().includes("supabase.co")) hosted.push(1);
  });
  await page.addInitScript((cfg) => { window.__COLLABO_SUPABASE__ = cfg; }, { url: api, key: anon });
  await page.goto("/auth/confirm/?token_hash=" + token + "&type=recovery");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  expect(hosted.length).toBe(0);
}
async function saveShot(page, name, w, h) {
  await page.setViewportSize({ width: w, height: h });
  const path = `${phone}/${name}-${w}x${h}.png`;
  if (raw) await page.screenshot({ path });
  else await shot(page, { path });
  return path;
}

test.beforeAll(() => {
  fs.mkdirSync(phone, { recursive: true });
  if (!api || !anon) throw new Error("local supabase env missing");
  if (api.includes("supabase.co")) throw new Error("refusing hosted supabase");
});

test("reset form screenshot hides the account email", async ({ page }) => {
  const user = await newUser();
  await call(api, anon, "/auth/v1/verify", { body: { type: "signup", token_hash: user.token } });
  await call(api, anon, "/auth/v1/recover", { body: { email: user.email } });
  const token = await inbox(user.email, "recovery");
  await openRecovery(page, token);
  await page.setViewportSize({ width: 390, height: 844 });
  const lede = page.locator("#lede");
  const ledeText = await lede.innerText();
  const domEmails = (ledeText.match(EMAIL) || []).length;
  const box = await lede.boundingBox();
  console.log("dom email count " + domEmails);
  console.log("lede starts For " + (ledeText.startsWith("For ") ? 1 : 0));
  expect(box).toBeTruthy();
  const file = `${phone}/05-reset-form-390x844.png`;
  if (raw) await page.screenshot({ path: file });
  else await shot(page, { path: file });
  const text = redact(ocr(file));
  console.log("ocr redacted:");
  console.log(text.trim());
  console.log("ocr redacted tokens " + (text.match(/\[redacted\]/g) || []).length);
  if (raw) {
    expect(domEmails).toBe(0);
    return;
  }
  const ratio = maskRatio(file, box, 390);
  console.log("mask selector #lede");
  console.log("mask pixel ratio " + ratio.toFixed(4));
  expect(domEmails).toBeGreaterThan(0);
  expect(ratio).toBeGreaterThan(0.8);
  const maskedText = ocr(file);
  expect((maskedText.match(EMAIL) || []).length).toBe(0);
  expect((maskedText.match(UUID) || []).length).toBe(0);
  await saveShot(page, "05-reset-form", 375, 667);
  await page.locator("#pw1").fill("long-enough-1");
  await page.locator("#pw2").fill("long-enough-2");
  await page.locator("#save").click();
  await expect(page.getByText("Passwords don't match.")).toBeVisible();
  await saveShot(page, "06-reset-mismatch", 390, 844);
  await saveShot(page, "06-reset-mismatch", 375, 667);
  const mismatch = ocr(`${phone}/06-reset-mismatch-390x844.png`);
  expect((mismatch.match(EMAIL) || []).length).toBe(0);
});

test("email changed screenshot hides the account email", async ({ page }) => {
  test.skip(raw, "red measures the unmasked reset form");
  const user = await newUser();
  await call(api, anon, "/auth/v1/verify", { body: { type: "signup", token_hash: user.token } });
  const session = await call(api, anon, "/auth/v1/token?grant_type=password", {
    body: { email: user.email, password: user.password },
  });
  expect(session.status).toBe(200);
  const next = addr();
  const changed = await call(api, anon, "/auth/v1/user", {
    method: "PUT",
    token: session.json.access_token,
    body: { email: next },
  });
  if (changed.status >= 400) throw new Error("email change " + changed.status);
  const a = await inbox(next, "email_change");
  const b = await inbox(user.email, "email_change");
  await page.addInitScript((cfg) => { window.__COLLABO_SUPABASE__ = cfg; }, { url: api, key: anon });
  await page.goto("/auth/confirm/?token_hash=" + a + "&type=email_change");
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { name: "One more step" })).toBeVisible();
  await page.goto("/auth/confirm/?token_hash=" + b + "&type=email_change");
  await page.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Email changed" })).toBeVisible();
  const lede = await page.locator("#lede").innerText();
  expect((lede.match(EMAIL) || []).length).toBeGreaterThan(0);
  await saveShot(page, "10-email-changed", 390, 844);
  await saveShot(page, "10-email-changed", 375, 667);
  const text = ocr(`${phone}/10-email-changed-390x844.png`);
  expect((text.match(EMAIL) || []).length).toBe(0);
});
