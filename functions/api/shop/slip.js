// POST /api/shop/slip {order, image} → attach the transfer slip (JPEG/PNG data URL) and notify the owner on LINE.
import { readSession, json, authConfigured } from "../../_lib/member.js";
import { PRODUCTS, ensureShopSchema, pushLine } from "../../_lib/shop.js";

const MAX = 900_000; // characters of data URL (~650 KB image) — the page shrinks photos before sending

export async function onRequestPost({ request, env, waitUntil }) {
  if (!authConfigured(env)) return json({ ok: false, error: "not_configured" }, 503);
  const s = await readSession(request, env);
  if (!s) return json({ ok: false, error: "login_required" }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: "bad_json" }, 400); }
  const id = String(body && body.order || "");
  const image = String(body && body.image || "");
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) return json({ ok: false, error: "bad_image" }, 400);
  if (image.length > MAX) return json({ ok: false, error: "image_too_large" }, 413);
  const db = env.MEMBERS_DB;
  await ensureShopSchema(db);
  const o = await db.prepare("SELECT * FROM orders WHERE id = ? AND member_id = ?").bind(id, s.sub).first();
  if (!o) return json({ ok: false, error: "order_not_found" }, 404);
  if (o.status === "approved") return json({ ok: false, error: "already_approved" }, 409);
  const now = new Date().toISOString();
  await db.prepare("UPDATE orders SET slip = ?1, slip_at = ?2, status = 'review' WHERE id = ?3").bind(image, now, id).run();
  const p = PRODUCTS[o.product] || { name: o.product };
  const origin = new URL(request.url).origin;
  waitUntil(pushLine(env, String(env.LINE_USER_ID || "").trim(),
    `🧾 มีสลิปซื้อแอปใหม่\n${p.name}\nยอด ${Number(o.amount).toFixed(2)} บาท\nผู้ซื้อ: ${s.name || "-"}\nคำสั่งซื้อ: ${o.id}\n\nตรวจยอดในบัญชีแล้วกดอนุมัติที่\n${origin}/admin/orders/`));
  return json({ ok: true, status: "review" });
}
