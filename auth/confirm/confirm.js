const { createClient } = globalThis.supabase;

const HOSTED_URL = "https://vqzaoqkhtitiylredtuw.supabase.co";
const HOSTED_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZxemFvcWtodGl0aXlscmVkdHV3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkzMDcyMDYsImV4cCI6MjA5NDg4MzIwNn0._Pr1kvouf4xWPC3T7rOp246cMGgp4ztyEtUnyYKKODA";

const PATHS = {
  mail: '<rect x="48" y="96" width="416" height="320" rx="40" ry="40" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="32"/><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="32" d="M112 160l144 112 144-112"/>',
  check: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="32" d="M416 128L192 384l-96-96"/>',
  error: '<path d="M448 256c0-106-86-192-192-192S64 150 64 256s86 192 192 192 192-86 192-192z" fill="none" stroke="currentColor" stroke-miterlimit="10" stroke-width="32"/><path d="M250.26 166.05L256 288l5.73-121.95a5.74 5.74 0 00-5.79-6h0a5.74 5.74 0 00-5.68 6z" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="32"/><path d="M256 367.91a20 20 0 1120-20 20 20 0 01-20 20z"/>',
  eye: '<path d="M255.66 112c-77.94 0-157.89 45.11-220.83 135.33a16 16 0 00-.27 17.77C82.92 340.8 161.8 400 255.66 400c92.84 0 173.34-59.38 221.79-135.25a16.14 16.14 0 000-17.47C428.89 172.28 347.8 112 255.66 112z" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="32"/><circle cx="256" cy="256" r="80" fill="none" stroke="currentColor" stroke-miterlimit="10" stroke-width="32"/>',
  eyeOff: '<path d="M432 448a15.92 15.92 0 01-11.31-4.69l-352-352a16 16 0 0122.62-22.62l352 352A16 16 0 01432 448zM255.66 384c-41.49 0-81.5-12.28-118.92-36.5-34.07-22-64.74-53.51-88.7-91v-.08c19.94-28.57 41.78-52.73 65.24-72.21a2 2 0 00.14-2.94L93.5 161.38a2 2 0 00-2.71-.12c-24.92 21-48.05 46.76-69.08 76.92a31.92 31.92 0 00-.64 35.54c26.41 41.33 60.4 76.14 98.28 100.65C162 402 207.9 416 255.66 416a239.13 239.13 0 0075.8-12.58 2 2 0 00.77-3.31l-21.58-21.58a4 4 0 00-3.83-1 204.8 204.8 0 01-51.16 6.47zM490.84 238.6c-26.46-40.92-60.79-75.68-99.27-100.53C349 110.55 302 96 255.66 96a227.34 227.34 0 00-74.89 12.83 2 2 0 00-.75 3.31l21.55 21.55a4 4 0 003.88 1 192.82 192.82 0 0150.21-6.69c40.69 0 80.58 12.43 118.55 37 34.71 22.4 65.74 53.88 89.76 91a.13.13 0 010 .16 310.72 310.72 0 01-64.12 72.73 2 2 0 00-.15 2.95l19.9 19.89a2 2 0 002.7.13 343.49 343.49 0 0068.64-78.48 32.2 32.2 0 00-.1-34.78z"/><path d="M256 160a95.88 95.88 0 00-21.37 2.4 2 2 0 00-1 3.38l112.59 112.56a2 2 0 003.38-1A96 96 0 00256 160zM165.78 233.66a2 2 0 00-3.38 1 96 96 0 00115 115 2 2 0 001-3.38z"/>',
};

const PROMPT = {
  signup: ["mail", "Confirm your email", "Tap below to finish creating your Collabo account.", "Confirm email"],
  recovery: ["", "Reset your password", "Tap below to choose a new password.", "Continue"],
  email_change: ["", "Confirm your email change", "Tap below to confirm this address.", "Confirm"],
};

const NET = "Couldn't confirm. Check your connection and try again.";
const EXPIRED = ["This link has expired", "It may have been used already, or it's more than 24 hours old. Open Collabo on your phone to get a new one."];

const link = window.__collaboLink || { token_hash: "", type: "" };
delete window.__collaboLink;

const panel = document.getElementById("panel");
const mark = document.getElementById("mark");
const titleEl = document.getElementById("title");
const ledeEl = document.getElementById("lede");
const backEl = document.getElementById("back");
const form = document.getElementById("form");
const pw1 = document.getElementById("pw1");
const pw2 = document.getElementById("pw2");
const help = document.getElementById("help");
const mismatch = document.getElementById("mismatch");
const go = document.getElementById("go");
const save = document.getElementById("save");
const net = document.getElementById("net");
let goLabel = "";
let db;

function glyph(name, size) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}" aria-hidden="true">${PATHS[name]}</svg>`;
}

function client() {
  if (db) return db;
  const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  const over = local && window.__COLLABO_SUPABASE__;
  db = createClient((over && over.url) || HOSTED_URL, (over && over.key) || HOSTED_KEY, {
    auth: { detectSessionInUrl: false, persistSession: false },
  });
  return db;
}

function paint(icon, heading, lede, button, sheet) {
  mark.hidden = !icon;
  mark.innerHTML = icon ? glyph(icon, 48) : "";
  titleEl.textContent = heading;
  ledeEl.textContent = lede;
  backEl.textContent = "";
  document.title = heading + " — Collabo";
  form.hidden = !sheet;
  panel.classList.toggle("top", !!sheet);
  go.hidden = !button;
  if (button) {
    goLabel = button;
    go.textContent = button;
    go.disabled = false;
    go.removeAttribute("aria-label");
  }
  net.textContent = "";
}

function busy(button, on, label) {
  button.disabled = on;
  button.setAttribute("aria-busy", on ? "true" : "false");
  if (on) {
    button.innerHTML = '<span class="spin" aria-hidden="true"></span>';
    button.setAttribute("aria-label", label);
  }
}

function offline(error) {
  if (!error) return false;
  if (error.name === "AuthRetryableFetchError" || error.status === 0) return true;
  return /fetch|network|load failed/i.test(error.message || "");
}

function expiredToken(error) {
  const status = Number(error.status || 0);
  if (status === 429 || status >= 500) return false;
  if (offline(error)) return false;
  const code = String(error.code || "");
  if (code === "otp_expired" || code === "otp_disabled") return true;
  const msg = String(error.message || "").toLowerCase();
  return msg.includes("expired") || msg.includes("invalid");
}

function helpLine(kind, text) {
  help.className = kind;
  help.innerHTML = (kind ? glyph(kind === "ok" ? "check" : "error", 16) : "") + text;
}

function showExpired() {
  paint("error", EXPIRED[0], EXPIRED[1], "", false);
  titleEl.focus();
}

function showReopen() {
  paint("mail", "Open the link again", "Open the link from the email again.", "", false);
  titleEl.focus();
}

function showMismatch() {
  mismatch.className = "bad";
  mismatch.innerHTML = glyph("error", 16) + "Passwords don't match.";
  pw2.setAttribute("aria-invalid", "true");
  pw2.focus({ preventScroll: true });
  const view = window.visualViewport;
  const top = view ? view.offsetTop : 0;
  const bottom = view ? view.offsetTop + view.height : window.innerHeight;
  const box = mismatch.getBoundingClientRect();
  if (box.top < top || box.bottom > bottom) mismatch.scrollIntoView({ block: "center", inline: "nearest" });
}

function showNet() {
  busy(go, false);
  go.textContent = goLabel;
  go.removeAttribute("aria-label");
  net.textContent = NET;
  go.focus();
}

function bindEye(button, input) {
  button.innerHTML = glyph("eye", 22);
  button.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.setAttribute("aria-label", show ? "Hide password" : "Show password");
    button.innerHTML = glyph(show ? "eyeOff" : "eye", 22);
    input.focus();
  });
}

pw1.addEventListener("input", () => {
  const ok = pw1.value.length >= 8;
  helpLine(ok ? "ok" : "", "At least 8 characters");
  if (pw2.value) mismatch.className = pw1.value === pw2.value ? "" : "bad";
  if (pw2.value) mismatch.innerHTML = pw1.value === pw2.value ? "" : glyph("error", 16) + "Passwords don't match.";
});

pw2.addEventListener("input", () => {
  const bad = pw2.value.length > 0 && pw1.value !== pw2.value;
  mismatch.className = bad ? "bad" : "";
  mismatch.innerHTML = bad ? glyph("error", 16) + "Passwords don't match." : "";
});

bindEye(document.getElementById("eye1"), pw1);
bindEye(document.getElementById("eye2"), pw2);

go.addEventListener("click", async () => {
  net.textContent = "";
  busy(go, true, "Confirming");
  try {
    const { data, error } = await client().auth.verifyOtp({ token_hash: link.token_hash, type: link.type });
    if (error) {
      if (expiredToken(error)) showExpired();
      else showNet();
      return;
    }
    // The first of two email-change links returns 200 and no user.
    if (link.type === "email_change" && (!data || !data.user)) {
      await client().auth.signOut({ scope: "local" });
      paint("check", "One more step", "We've confirmed this address. Now tap the link we sent to your other email address to finish the change.", "", false);
      titleEl.focus();
      return;
    }
    if (!data || !data.user) {
      showExpired();
      return;
    }
    if (link.type === "recovery") {
      busy(go, false);
      paint("", "Choose a new password", "For " + (data.user.email || ""), "", true);
      titleEl.focus();
      return;
    }
    const pending = link.type === "email_change" && (data.user.new_email || data.user.email_change);
    const email = data.user.email || "";
    await client().auth.signOut({ scope: "local" });
    if (link.type === "email_change" && pending) {
      paint("check", "One more step", "We've confirmed this address. Now tap the link we sent to your other email address to finish the change.", "", false);
    } else if (link.type === "email_change") {
      paint("check", "Email changed", "Your Collabo email is now " + email + ".", "", false);
      backEl.textContent = "Go back to Collabo on your phone.";
    } else {
      paint("check", "Email confirmed", "Go back to Collabo on your phone and log in.", "", false);
    }
    titleEl.focus();
  } catch (error) {
    showNet();
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  net.textContent = "";
  const next = pw1.value;
  const again = pw2.value;
  if (next.length < 8) {
    helpLine("bad", "Use at least 8 characters.");
    pw1.setAttribute("aria-invalid", "true");
    pw1.focus();
    return;
  }
  pw1.removeAttribute("aria-invalid");
  if (next !== again) {
    showMismatch();
    return;
  }
  pw2.removeAttribute("aria-invalid");
  busy(save, true, "Saving");
  try {
    const { error } = await client().auth.updateUser({ password: next });
    if (error) {
      busy(save, false);
      save.textContent = "Save password";
      save.removeAttribute("aria-label");
      if (offline(error)) {
        net.textContent = NET;
        return;
      }
      const msg = (error.message || "").toLowerCase();
      const same = error.code === "same_password" || msg.includes("different");
      const weak = error.code === "weak_password" || msg.includes("at least") || msg.includes("weak") || msg.includes("character");
      if (!same && !weak) {
        net.textContent = NET;
        save.focus();
        return;
      }
      helpLine("bad", same ? "Choose a different password." : "Use at least 8 characters.");
      pw1.setAttribute("aria-invalid", "true");
      pw1.focus();
      return;
    }
    let signed = await client().auth.signOut({ scope: "global" });
    if (signed.error) signed = await client().auth.signOut({ scope: "global" });
    paint("check", "Password updated", "Log in on your phone with your new password. Any other devices have been signed out.", "", false);
    titleEl.focus();
  } catch (error) {
    busy(save, false);
    save.textContent = "Save password";
    save.removeAttribute("aria-label");
    net.textContent = NET;
  }
});

const prompt = PROMPT[link.type];
if (!link.token_hash && !link.type) showReopen();
else if (!link.token_hash || !prompt) showExpired();
else paint(prompt[0], prompt[1], prompt[2], prompt[3], false);
