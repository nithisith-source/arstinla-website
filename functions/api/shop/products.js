// GET /api/shop/products → price list, plus (when logged in) my apps and my orders.
import { readSession, json, authConfigured } from "../../_lib/member.js";
import { PRODUCTS, shopReady, paidAppsOn, entitlementsOf, ensureShopSchema, isOwner } from "../../_lib/shop.js";

export async function onRequestGet({ request, env }) {
  const products = Object.entries(PRODUCTS).map(([id, p]) => ({ id, ...p }));
  const out = { products, ready: shopReady(env), paidApps: paidAppsOn(env), payee: String(env.PROMPTPAY_NAME || "").trim(), member: null, owned: {}, orders: [] };
  if (!authConfigured(env)) return json(out);
  const s = await readSession(request, env);
  if (!s) return json(out);
  out.member = { uid: s.sub, name: s.name, owner: isOwner(env, s.sub) };
  if (!env.MEMBERS_DB) return json(out);
  await ensureShopSchema(env.MEMBERS_DB);
  out.owned = await entitlementsOf(env.MEMBERS_DB, s.sub);
  const rows = await env.MEMBERS_DB
    .prepare("SELECT id, product, amount, status, note, created_at, slip_at, decided_at FROM orders WHERE member_id = ? ORDER BY created_at DESC LIMIT 30")
    .bind(s.sub).all();
  out.orders = rows.results || [];
  return json(out);
}
