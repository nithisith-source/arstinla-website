// Admin: list app orders (with slips) and approve / reject.  Header: x-admin-key
import { json, ensureSchema } from "../../_lib/member.js";
import { PRODUCTS, ensureShopSchema, grant, pushLine } from "../../_lib/shop.js";

const denied = (request, env) => !env.ADMIN_KEY || (request.headers.get("x-admin-key") || "") !== env.ADMIN_KEY;

export async function onRequestGet({ request, env }) {
  if (denied(request, env)) return json({ ok: false, error: "Unauthorized" }, 401);
  if (!env.MEMBERS_DB) return json({ ok: false, error: "MEMBERS_DB is not bound" }, 500);
  const db = env.MEMBERS_DB;
  await ensureSchema(db); await ensureShopSchema(db);
  const status = new URL(request.url).searchParams.get("status") || "open";
  const where = status === "all" ? "" : status === "open" ? "WHERE o.status = 'review'" : "WHERE o.status = ?1";
  const stmt = db.prepare(`SELECT o.*, m.name AS member_name, m.picture AS member_picture,
      (SELECT until FROM entitlements e WHERE e.member_id = o.member_id AND e.product = o.product) AS current_until
    FROM orders o LEFT JOIN members m ON m.id = o.member_id ${where}
    ORDER BY CASE o.status WHEN 'review' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, o.created_at DESC LIMIT 200`);
  const rows = await (where.includes("?1") ? stmt.bind(status) : stmt).all();
  const sales = await db.prepare(`SELECT product, COUNT(*) AS n, SUM(amount) AS total FROM orders WHERE status = 'approved' GROUP BY product`).all();
  return json({ ok: true, products: PRODUCTS, orders: rows.results || [], sales: sales.results || [] });
}

export async function onRequestPost({ request, env, waitUntil }) {
  if (denied(request, env)) return json({ ok: false, error: "Unauthorized" }, 401);
  const db = env.MEMBERS_DB;
  if (!db) return json({ ok: false, error: "MEMBERS_DB is not bound" }, 500);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "Bad JSON" }, 400); }
  const { id, action, note, memberId, product } = body || {};
  await ensureShopSchema(db);
  // Give an app without an order (gift / bank transfer outside the site)
  if (action === "gift") {
    if (!memberId || !PRODUCTS[product]) return json({ ok: false, error: "Missing memberId/product" }, 400);
    const until = await grant(db, memberId, product, null);
    return json({ ok: true, until });
  }
  const o = await db.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first();
  if (!o) return json({ ok: false, error: "Order not found" }, 404);
  const now = new Date().toISOString();
  const p = PRODUCTS[o.product] || { name: o.product, path: "/" };
  const origin = new URL(request.url).origin;
  if (action === "approve") {
    if (o.status === "approved") return json({ ok: true, already: true });
    const until = await grant(db, o.member_id, o.product, o.id);
    await db.prepare("UPDATE orders SET status = 'approved', decided_at = ?1, note = COALESCE(?2, note) WHERE id = ?3").bind(now, note || null, o.id).run();
    const end = until ? new Date(until).toLocaleDateString("th-TH", { year: "numeric", month: "long", day: "numeric" }) : "ไม่มีวันหมดอายุ";
    waitUntil(pushLine(env, o.member_id, `✅ ชำระเงินเรียบร้อย\n${p.name}\nใช้งานได้ถึง ${end}\n\nเปิดแอป: ${origin}${p.path}\nขอบคุณที่ใช้ ARSTINLA`));
    return json({ ok: true, until });
  }
  if (action === "reject") {
    await db.prepare("UPDATE orders SET status = 'rejected', decided_at = ?1, note = ?2 WHERE id = ?3").bind(now, note || "", o.id).run();
    waitUntil(pushLine(env, o.member_id, `คำสั่งซื้อ ${o.id} (${p.name}) ยังตรวจยอดไม่ผ่าน${note ? "\nเหตุผล: " + note : ""}\nติดต่อ LINE @arstinla ได้เลย`));
    return json({ ok: true });
  }
  return json({ ok: false, error: "Unknown action" }, 400);
}
