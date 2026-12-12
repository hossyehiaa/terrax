/* POST /api/auth/resend — { email } → generic ok (no enumeration), 60s cooldown. */
"use strict";
const { getPool, initSchema, json, readBody } = require("../../api/_db");
const A = require("../../api/_auth");
module.exports = async function (req, res) {
  const ip = A.clientIp(req);
  try {
    const db = getPool(); await initSchema();
    const em = A.validateEmail(readBody(req).email);
    if (!em.ok) return json(res, { ok: false, error: em.error, errors: { email: em.error } }, 400);
    if (await A.recentCount(db, "resend", em.email, ip, 60) >= 5) return json(res, { ok: false, error: "RATE_LIMITED", retryAfterSec: 900 }, 429);
    const u = (await db.query("SELECT * FROM users WHERE email=$1", [em.email])).rows[0];
    await A.recordAttempt(db, "resend", em.email, ip, true);
    if (!u || u.email_verified) return json(res, { ok: true, needsVerification: false, resendAfterSec: 60 }, 202);
    if (!A.senderConfigured()) return json(res, { ok: false, error: "EMAIL_SENDER_NOT_CONFIGURED" }, 503);
    const age = await A.lastCodeAgeSec(db, em.email);
    if (age !== null && age < 60) return json(res, { ok: true, needsVerification: true, email: em.email, resendAfterSec: Math.ceil(60 - age) }, 202);
    const code = await A.issueCode(db, u);
    await A.sendVerificationEmail(u.email, code, u.name);
    return json(res, { ok: true, needsVerification: true, email: em.email, expiresInSec: 600, resendAfterSec: 60 }, 202);
  } catch (e) { return json(res, { ok: false, error: e.code || "SERVER" }, e.code ? 502 : 500); }
};
