/* POST /api/auth/verify — { email, code } → verified + token. */
"use strict";
const crypto = require("crypto");
const { getPool, initSchema, json, readBody, publicUser, newToken } = require("../../api/_db");
const A = require("../../api/_auth");
module.exports = async function (req, res) {
  const ip = A.clientIp(req);
  try {
    const db = getPool(); await initSchema();
    const b = readBody(req);
    const em = A.validateEmail(b.email);
    const code = String(b.code || "").trim();
    if (!em.ok || !/^\d{6}$/.test(code)) return json(res, { ok: false, error: "CODE_INVALID" }, 400);
    if (await A.recentFailures(db, "verify", em.email, ip, 15) >= 10) return json(res, { ok: false, error: "RATE_LIMITED", retryAfterSec: 900 }, 429);
    const u = (await db.query("SELECT * FROM users WHERE email=$1", [em.email])).rows[0];
    const row = u && (await db.query("SELECT * FROM verification_codes WHERE user_id=$1 AND purpose='signup' ORDER BY created_at DESC LIMIT 1", [u.id])).rows[0];
    if (!u || !row) { await A.recordAttempt(db, "verify", em.email, ip, false); return json(res, { ok: false, error: "CODE_INVALID" }, 400); }
    if (new Date(row.expires_at).getTime() < Date.now()) return json(res, { ok: false, error: "CODE_EXPIRED" }, 400);
    if (row.attempts >= 5) return json(res, { ok: false, error: "CODE_ATTEMPTS_EXCEEDED" }, 429);
    const got = Buffer.from(A.codeHash(em.email, code)), want = Buffer.from(row.code_hash);
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) {
      await db.query("UPDATE verification_codes SET attempts=attempts+1 WHERE id=$1", [row.id]);
      await A.recordAttempt(db, "verify", em.email, ip, false);
      return json(res, { ok: false, error: "CODE_INVALID", attemptsLeft: Math.max(0, 4 - row.attempts) }, 400);
    }
    const upd = await db.query("UPDATE users SET email_verified=true WHERE id=$1 RETURNING *", [u.id]);
    await db.query("DELETE FROM verification_codes WHERE user_id=$1", [u.id]);
    await A.recordAttempt(db, "verify", em.email, ip, true);
    return json(res, { ok: true, user: publicUser(upd.rows[0]), token: newToken(u.id) });
  } catch (e) { return json(res, { ok: false, error: "SERVER" }, 500); }
};
