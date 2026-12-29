// ARSTINLA Community — central comment board (page: /community/)
//   GET    /api/board?from=/path&limit=50&before=ISO   → posts (+ topics with counts)
//   POST   /api/board  {body, path, title}             → new post (LINE login required)
//   DELETE /api/board?id=…                             → hide a post (its author, the owner, or x-admin-key)
// Every post remembers the page it came from (path + title) so the board can show where each comment started.
import { readSession, json, getMember, ensureSchema, randomId } from "../_lib/member.js";
import { isOwner, pushLine } from "../_lib/shop.js";

const MAX_BODY = 1000;
const MAX_TITLE = 140;
const GAP_SECONDS = 20; // one post per member per 20 s

let ready = false;
async function ensureBoard(db) {
  if (ready) return;
  await ensureSchema(db);
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS board_posts (
      id TEXT PRIMARY KEY,
      member_id TEXT NOT NULL,
      name TEXT,
      picture TEXT,
      body TEXT NOT NULL,
      page_path TEXT NOT NULL,
      page_title TEXT,
      created_at TEXT NOT NULL,
      hidden INTEGER DEFAULT 0
    )`),
    db.prepare(`CREATE INDEX IF NOT EXISTS board_created ON board_posts(created_at)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS board_path ON board_posts(page_path)`)
  ]);
  ready = true;
}

// Only paths of this site; drop tracking junk and anything odd.
function cleanPath(p) {
  let s = String(p || "/").trim();
  try { s = new URL(s, "https://arstinla.com").pathname + new URL(s, "https://arstinla.com").search; } catch { s = "/"; }
  if (!s.startsWith("/") || s.startsWith("//")) s = "/";
  s = s.replace(/[?&](utm_[^=&]+|fbclid|gclid)=[^&]*/g, "").replace(/\?&/, "?").replace(/\?$/, "");
  if (s.startsWith("/board") || s.startsWith("/community")) s = "/community/";
  return s.slice(0, 300);
}
const cleanTitle = t => String(t || "").replace(/\s+/g, " ").trim().slice(0, MAX_TITLE);
const adminKey = (request, env) => env.ADMIN_KEY && (request.headers.get("x-admin-key") || "") === env.ADMIN_KEY;

export async function onRequestGet({ request, env }) {
  const db = env.MEMBERS_DB;
  if (!db) return json({ ok: false, error: "MEMBERS_DB is not bound" }, 500);
  await ensureBoard(db);
  const q = new URL(request.url).searchParams;
  const from = q.get("from") ? cleanPath(q.get("from")) : null;
  const limit = Math.min(Math.max(parseInt(q.get("limit") || "50", 10) || 50, 1), 100);
  const before = q.get("before") || "9999";
  const s = await readSession(request, env);
  const me = s ? s.sub : null;

  const where = from ? "WHERE hidden = 0 AND page_path = ?1 AND created_at < ?2" : "WHERE hidden = 0 AND created_at < ?2";
  const rows = await db
    .prepare(`SELECT id, member_id, name, picture, body, page_path, page_title, created_at FROM board_posts ${where} ORDER BY created_at DESC LIMIT ?3`)
    .bind(from || "", before, limit + 1)
    .all();
  const list = rows.results || [];
  const more = list.length > limit;
  const posts = list.slice(0, limit).map(r => ({
    id: r.id, name: r.name, picture: r.picture, body: r.body,
    path: r.page_path, title: r.page_title, at: r.created_at,
    mine: !!me && (r.member_id === me || isOwner(env, me))
  }));
  const topics = await db
    .prepare(`SELECT page_path AS path, MAX(page_title) AS title, COUNT(*) AS n, MAX(created_at) AS last
              FROM board_posts WHERE hidden = 0 GROUP BY page_path ORDER BY last DESC LIMIT 200`)
    .all();
  return json({ ok: true, posts, more, topics: topics.results || [], me: me ? { owner: isOwner(env, me) } : null });
}

export async function onRequestPost({ request, env, waitUntil }) {
  const db = env.MEMBERS_DB;
  if (!db) return json({ ok: false, error: "MEMBERS_DB is not bound" }, 500);
  const s = await readSession(request, env);
  if (!s) return json({ ok: false, error: "login_required" }, 401);
  await ensureBoard(db);
  const m = await getMember(db, s.sub);
  if (!m) return json({ ok: false, error: "login_required" }, 401);

  let b;
  try { b = await request.json(); } catch { return json({ ok: false, error: "Bad JSON" }, 400); }
  const body = String(b?.body || "").replace(/\r\n/g, "\n").trim();
  if (!body) return json({ ok: false, error: "empty" }, 400);
  if (body.length > MAX_BODY) return json({ ok: false, error: "too_long", max: MAX_BODY }, 400);
  const path = cleanPath(b?.path);
  const title = cleanTitle(b?.title) || (path === "/" ? "หน้าแรก ARSTINLA" : path);

  const last = await db.prepare("SELECT created_at FROM board_posts WHERE member_id = ? ORDER BY created_at DESC LIMIT 1").bind(m.id).first();
  if (last && Date.now() - new Date(last.created_at).getTime() < GAP_SECONDS * 1000) {
    return json({ ok: false, error: "too_fast", wait: GAP_SECONDS }, 429);
  }

  const id = randomId(9);
  const at = new Date().toISOString();
  await db
    .prepare(`INSERT INTO board_posts (id, member_id, name, picture, body, page_path, page_title, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`)
    .bind(id, m.id, m.name || "สมาชิก", m.picture || "", body, path, title, at)
    .run();

  // Tell the owner on LINE (skip own posts).
  if (env.LINE_USER_ID && m.id !== env.LINE_USER_ID) {
    const site = new URL(request.url).origin;
    waitUntil(pushLine(env, env.LINE_USER_ID,
      `💬 ความคิดเห็นใหม่ใน ARSTINLA Community\nจาก: ${m.name || "สมาชิก"}\nหัวข้อ: ${title}\n\n${body.slice(0, 300)}\n\n${site}/community/?from=${encodeURIComponent(path)}`));
  }
  return json({ ok: true, post: { id, name: m.name, picture: m.picture, body, path, title, at, mine: true } });
}

export async function onRequestDelete({ request, env }) {
  const db = env.MEMBERS_DB;
  if (!db) return json({ ok: false, error: "MEMBERS_DB is not bound" }, 500);
  await ensureBoard(db);
  const id = new URL(request.url).searchParams.get("id") || "";
  const row = await db.prepare("SELECT member_id FROM board_posts WHERE id = ?").bind(id).first();
  if (!row) return json({ ok: false, error: "not_found" }, 404);
  const s = await readSession(request, env);
  const allowed = adminKey(request, env) || (s && (s.sub === row.member_id || isOwner(env, s.sub)));
  if (!allowed) return json({ ok: false, error: "forbidden" }, 403);
  await db.prepare("UPDATE board_posts SET hidden = 1 WHERE id = ?").bind(id).run();
  return json({ ok: true });
}
