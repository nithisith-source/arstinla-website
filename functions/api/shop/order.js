// POST /api/shop/order {product} → a pending order with its own amount (random satang) and a PromptPay QR payload.
import { readSession, json, authConfigured, randomId } from "../../_lib/member.js";
import { PRODUCTS, shopReady, paidAppsOn, ensureShopSchema, promptpayPayload } from "../../_lib/shop.js";

export async function onRequestPost({ request, env }) {
  if (!authConfigured(env)) return json({ ok: false, error: "not_configured" }, 503);
  if (!shopReady(env) || !paidAppsOn(env)) return json({ ok: false, error: "shop_not_ready" }, 503);
  const s = await readSession(request, env);
  if (!s) return json({ ok: false, error: "login_required" }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }
  const product = String(body && body.product || "");
  const p = PRODUCTS[product];
  if (!p) return json({ ok: false, error: "unknown_product" }, 400);
  const db = env.MEMBERS_DB;
  await ensureShopSchema(db);
  // Reuse an open order (not yet approved) for the same app instead of piling up new ones.
  let o = await db.prepare("SELECT * FROM orders WHERE member_id = ? AND product = ? AND status IN ('pending','review') ORDER BY created_at DESC LIMIT 1").bind(s.sub, product).first();
  if (!o || Math.floor(o.amount) !== p.price) {
    const satang = (1 + Math.floor(Math.random() * 98)) / 100; // e.g. 390.37 — makes each transfer easy to match
    o = { id: "A" + Date.now().toString(36).toUpperCase() + randomId(3).toUpperCase().replace(/[^A-Z0-9]/g, ""), member_id: s.sub, product, amount: Math.round((p.price + satang) * 100) / 100, status: "pending", created_at: new Date().toISOString() };
    await db.prepare("INSERT INTO orders (id, member_id, product, amount, status, created_at) VALUES (?1, ?2, ?3, ?4, 'pending', ?5)")
      .bind(o.id, o.member_id, o.product, o.amount, o.created_at).run();
  }
  return json({ ok: true, order: { id: o.id, product, name: p.name, amount: o.amount, status: o.status, created_at: o.created_at }, payload: promptpayPayload(env.PROMPTPAY_ID, o.amount) });
}
