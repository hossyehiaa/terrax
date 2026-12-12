/* POST /api/auth/signup — strict validation + MX + mailbox verification.
   Creates an UNVERIFIED user and e-mails a 6-digit code. NO token until verified. */
"use strict";
const crypto = require("crypto");
const { getPool, initSchema, json, readBody, validateSignup, hashPassword } = require("../../api/_db");
const A = require("../../api/_auth");

module.exports = async function (req, res) {
  const ip = A.clientIp(req);
  try {
    const db = getPool(); await initSchema();
    const b = readBody(req);
    const v = validateSignup(b);
    if (!v.ok) { await A.recordAttempt(db, "signup", v.email, ip, false); return json(res, { ok: false, error: "INVALID", errors: v.errors, passwordIssues: v.passwordIssues }, 400); }
    if (await A.recentCount(db, "signup", v.email, ip, 60) >= 8) return json(res, { ok: false, error: "RATE_LIMITED", retryAfterSec: 900 }, 429);
    const mx = await A.checkMx(v.domain);
    if (!mx.ok) { await A.recordAttempt(db, "signup", v.email, ip, false); return json(res, { ok: false, error: mx.error, errors: { email: mx.error } }, 400); }
    if (!A.senderConfigured()) return json(res, { ok: false, error: "EMAIL_SENDER_NOT_CONFIGURED" }, 503);

    const ex = await db.query("SELECT * FROM users WHERE email=$1", [v.email]);
    if (ex.rows[0] && ex.rows[0].email_verified) return json(res, { ok: false, error: "EMAIL_TAKEN", errors: { email: "EMAIL_TAKEN" } }, 409);
    let user = ex.rows[0];
    if (!user) {
      const id = crypto.randomBytes(8).toString("hex");
      const salt = crypto.randomBytes(16).toString("hex");
      const r = await db.query(
        "INSERT INTO users (id,email,name,org,pw_salt,pw_hash,email_verified,email_type,auth_provider) VALUES ($1,$2,$3,$4,$5,$6,false,$7,'password') RETURNING *",
        [id, v.email, v.name, v.org, salt, hashPassword(v.password, salt), v.emailType]);
      user = r.rows[0];
    } else {
      const age = await A.lastCodeAgeSec(db, v.email);
      if (age !== null && age < 60) return json(res, { ok: true, needsVerification: true, email: v.email, emailType: v.emailType, resendAfterSec: Math.ceil(60 - age) }, 202);
    }
    const code = await A.issueCode(db, user);
    try { await A.sendVerificationEmail(user.email, code, user.name); }
    catch (e) {
      await db.query("DELETE FROM verification_codes WHERE user_id=$1", [user.id]);
      if (!ex.rows[0]) await db.query("DELETE FROM users WHERE id=$1", [user.id]);
      return json(res, { ok: false, error: e.code || "EMAIL_SEND_FAILED" }, 502);
    }
    await A.recordAttempt(db, "signup", v.email, ip, true);
    return json(res, { ok: true, needsVerification: true, email: v.email, emailType: v.emailType, expiresInSec: 600, resendAfterSec: 60 }, 202);
  } catch (e) {
    if (String(e.code || "").startsWith("23")) return json(res, { ok: false, error: "EMAIL_TAKEN", errors: { email: "EMAIL_TAKEN" } }, 409);
    return json(res, { ok: false, error: "SERVER" }, 500);
  }
};
