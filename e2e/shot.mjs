// Proof screenshots. Masks elements that show an account email, user id,
// or name. On the confirm page the account email is painted into #lede
// (confirm.js, the recovery line "For " + data.user.email, and the
// email-change line "Your Collabo email is now …").

export const MASK_COLOR = "#FF00FF";

export const ACCOUNT_SELECTORS = [
  "#lede",
  "[data-user-email]",
  "[data-user-id]",
  "[data-user-name]",
];

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;

function showsAccount(selector, text) {
  const value = String(text || "");
  if (!value.trim()) return false;
  if (selector === "[data-user-name]") return true;
  if (selector === "[data-user-id]") return UUID.test(value);
  return EMAIL.test(value) || UUID.test(value);
}

export async function maskLocators(page) {
  const locators = [];
  for (const selector of ACCOUNT_SELECTORS) {
    const group = page.locator(selector);
    const count = await group.count();
    for (let i = 0; i < count; i += 1) {
      const item = group.nth(i);
      if (!(await item.isVisible().catch(() => false))) continue;
      const text = await item.innerText().catch(() => "");
      if (showsAccount(selector, text)) locators.push(item);
    }
  }
  return locators;
}

export async function shot(page, options) {
  const mask = [...(options.mask || []), ...(await maskLocators(page))];
  const next = { ...options, maskColor: options.maskColor || MASK_COLOR };
  if (mask.length) next.mask = mask;
  else delete next.mask;
  return page.screenshot(next);
}
