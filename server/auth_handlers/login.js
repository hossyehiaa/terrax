/* POST /api/auth/login — generic errors, DB lockout, verified-mailbox gate. */
"use strict";
const crypto = require("crypto");
const { getPool, initSchema, json, readBody, publicUser, newToken, verifyPassword, hashPassword } = require("../../api/_db");
const A = require("../../api/_auth");
const DEMO_EMAIL = "demo@terrax.app";
module.exports = async function (req, res) {
  const ip = A.clientIp(req);
  try {
    const db = getPool(); await initSchema();
    const b = readBody(req);
    const email = String(b.email || "").trim().toLowerCase();
    const password = String(b.password || "");
    if (!email || !password) return json(res, { ok: false, error: "BAD_CREDENTIALS" }, 401);
    if (await A.recentFailures(db, "login", email, ip, 15) >= 5)
      return json(res, { ok: false, error: "ACCOUNT_LOCKED", retryAfterSec: 900 }, 429);
    const u = (await db.query("SELECT * FROM users WHERE email=$1", [email])).rows[0];
    if (!u) {
      hashPassword(password, "00000000000000000000000000000000"); // timing parity
      await A.recordAttempt(db, "login", email, ip, false);
      return json(res, { ok: false, error: "BAD_CREDENTIALS" }, 401);
    }
    if (!verifyPassword(password, u.pw_salt, u.pw_hash)) {
      await A.recordAttempt(db, "login", email, ip, false);
      return json(res, { ok: false, error: "BAD_CREDENTIALS" }, 401);
    }
    if (email !== DEMO_EMAIL && !u.email_verified) {
      const em = A.validateEmail(email);
      if (!em.ok) return json(res, { ok: false, error: "EMAIL_DOMAIN_INVALID", errors: { email: em.error } }, 403);
      const mx = await A.checkMx(em.domain);
      if (!mx.ok && mx.error === "EMAIL_NO_MX") return json(res, { ok: false, error: "EMAIL_DOMAIN_INVALID", errors: { email: "EMAIL_NO_MX" } }, 403);
      return json(res, { ok: false, error: "EMAIL_NOT_VERIFIED", needsVerification: true, email }, 403);
    }
    await A.recordAttempt(db, "login", email, ip, true);
    await db.query("DELETE FROM auth_attempts WHERE kind='login' AND email=$1 AND success=false", [email]);
    return json(res, { ok: true, user: publicUser(u), token: newToken(u.id) });
  } catch (e) { return json(res, { ok: false, error: "SERVER" }, 500); }
};
