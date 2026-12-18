// ARSTINLA app shop — sell each app separately, paid by PromptPay QR + slip, approved by admin.
// No request handlers live here, so this file never becomes a public route.
//
// Cloudflare settings (Pages project → Settings):
//   Variable  PROMPTPAY_ID = PromptPay phone number or 13-digit ID that receives the money
//   Variable  PAID_APPS = "on"   ← locks paid apps for members who have not bought them (off by default)
//   Optional  OWNER_IDS = LINE user ids (comma-separated) that can open every app without buying
//   Uses      MEMBERS_DB, LINE_CHANNEL_ACCESS_TOKEN, LINE_USER_ID (notify the owner of new slips)

// days: how long one purchase lasts (null = no end date). Change prices here only.
export const PRODUCTS = {
  "boq":             { name: "ARSTINLA BOQ — เครื่องคิด BOQ บ้าน 1–2 ชั้น", path: "/apps/boq/", price: 390, days: 365 },
  "interior-boq":    { name: "ARSTINLA BOQ ตกแต่งภายใน", path: "/apps/interior-boq/", price: 490, days: 365 },
  "quotation":       { name: "ARSTINLA Quotation — ใบเสนอราคาค่าออกแบบ", path: "/apps/quotation/", price: 290, days: 365 },
  "meeting-status":  { name: "ARSTINLA Consult — บันทึกประชุมและสถานะงาน", path: "/apps/meeting-status/", price: 290, days: 365 },
  "quote-compare":   { name: "เทียบใบเสนอราคาผู้รับเหมา", path: "/apps/quote-compare/", price: 190, days: 365 },
  "stage-checklist": { name: "ตรวจรับงานงวด", path: "/apps/stage-checklist/", price: 190, days: 365 },
  "site-diary":      { name: "บันทึกหน้างานประจำวัน", path: "/apps/site-diary/", price: 190, days: 365 },
  "mai-tor-mai":     { name: "ไม้ต่อไม้ — บันทึกการเทรด TFEX", path: "/apps/mai-tor-mai/", price: 199, days: 365 },
  "jairu":           { name: "ใจรู้ — เข้าใจตัวเอง 30 วัน", path: "/apps/jairu/", price: 199, days: null },
  "tangluer":        { name: "ตังค์เหลือ — รายรับรายจ่ายจากสลิป", path: "/apps/tangluer/", price: 99, days: 365 }
};

export const paidAppsOn = env => String(env.PAID_APPS || "").toLowerCase() === "on";
export const shopReady = env => Boolean(promptpayTarget(env.PROMPTPAY_ID) && env.MEMBERS_DB);

export function productForPath(pathname) {
  for (const [id, p] of Object.entries(PRODUCTS)) if (pathname.startsWith(p.path)) return id;
  return null;
}

export function isOwner(env, memberId) {
  const ids = [env.LINE_USER_ID, ...String(env.OWNER_IDS || "").split(",")].map(s => String(s || "").trim()).filter(Boolean);
  return ids.includes(memberId);
}

let shopSchema = false;
export async function ensureShopSchema(db) {
  if (shopSchema) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL,
      product TEXT NOT NULL,
      amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      slip TEXT,
      slip_at TEXT,
      note TEXT,
      created_at TEXT NOT NULL,
      decided_at TEXT
    )`),
    db.prepare(`CREATE INDEX IF NOT EXISTS orders_member ON orders(member_id)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS orders_status ON orders(status)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS entitlements (
      member_id TEXT NOT NULL,
      product TEXT NOT NULL,
      until TEXT,
      order_id TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (member_id, product)
    )`)
  ]);
  shopSchema = true;
}

export const activeUntil = until => !until || new Date(until).getTime() > Date.now();

export async function entitlementsOf(db, memberId) {
  await ensureShopSchema(db);
  const rows = (await db.prepare("SELECT product, until FROM entitlements WHERE member_id = ?").bind(memberId).all()).results || [];
  const out = {};
  for (const r of rows) if (activeUntil(r.until)) out[r.product] = r.until || null;
  return out;
}

export async function hasProduct(db, memberId, product) {
  await ensureShopSchema(db);
  const r = await db.prepare("SELECT until FROM entitlements WHERE member_id = ? AND product = ?").bind(memberId, product).first();
  return Boolean(r && activeUntil(r.until));
}

// Approve: extend from today or from the current end date, whichever is later.
export async function grant(db, memberId, product, orderId) {
  await ensureShopSchema(db);
  const p = PRODUCTS[product];
  const cur = await db.prepare("SELECT until FROM entitlements WHERE member_id = ? AND product = ?").bind(memberId, product).first();
  let until = null;
  if (p && p.days) {
    const base = cur && cur.until && new Date(cur.until).getTime() > Date.now() ? new Date(cur.until).getTime() : Date.now();
    until = new Date(base + p.days * 864e5).toISOString();
  }
  const now = new Date().toISOString();
  await db.prepare(`INSERT INTO entitlements (member_id, product, until, order_id, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
    ON CONFLICT(member_id, product) DO UPDATE SET until = excluded.until, order_id = excluded.order_id, updated_at = excluded.updated_at`)
    .bind(memberId, product, until, orderId || null, now).run();
  return until;
}

/* ---------------- PromptPay QR (EMVCo, Thai QR Payment) ---------------- */

export function promptpayTarget(raw) {
  const d = String(raw || "").replace(/\D/g, "");
  if (d.length === 10 && d.startsWith("0")) return { tag: "01", value: ("0066" + d.slice(1)).padStart(13, "0") };
  if (d.length === 13) return { tag: "02", value: d };
  if (d.length === 15) return { tag: "03", value: d };
  return null;
}

const f = (id, v) => id + String(v.length).padStart(2, "0") + v;

function crc16(s) {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function promptpayPayload(raw, amount) {
  const t = promptpayTarget(raw);
  if (!t) return null;
  const acct = f("00", "A000000677010111") + f(t.tag, t.value);
  let s = f("00", "01") + f("01", "12") + f("29", acct) + f("53", "764") + f("54", Number(amount).toFixed(2)) + f("58", "TH") + "6304";
  return s + crc16(s);
}

export async function pushLine(env, to, text) {
  const token = String(env.LINE_CHANNEL_ACCESS_TOKEN || "").trim();
  if (!token || !to) return false;
  try {
    const r = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ to, messages: [{ type: "text", text: text.slice(0, 4900) }] })
    });
    return r.ok;
  } catch {
    return false;
  }
}
