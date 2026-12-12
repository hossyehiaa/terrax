/* POST /api/auth/google — { credential } Google ID token → verified session. */
"use strict";
const crypto = require("crypto");
const { getPool, initSchema, json, readBody, publicUser, newToken, hashPassword } = require("../../api/_db");
const A = require("../../api/_auth");
module.exports = async function (req, res) {
  const ip = A.clientIp(req);
  try {
    const db = getPool(); await initSchema();
    if (await A.recentCount(db, "google", "", ip, 15) >= 20) return json(res, { ok: false, error: "RATE_LIMITED" }, 429);
    let g;
    try { g = await A.verifyGoogleIdToken(readBody(req).credential); }
    catch (e) { await A.recordAttempt(db, "google", "", ip, false); return json(res, { ok: false, error: e.code || "GOOGLE_TOKEN_INVALID" }, e.code === "GOOGLE_NOT_CONFIGURED" ? 503 : 401); }
    let u = (await db.query("SELECT * FROM users WHERE email=$1", [g.email])).rows[0];
    if (u) {
      u = (await db.query("UPDATE users SET email_verified=true, email_type=$2, auth_provider='google', google_sub=$3 WHERE id=$1 RETURNING *", [u.id, g.emailType, g.sub])).rows[0];
    } else {
      const id = crypto.randomBytes(8).toString("hex");
      const salt = crypto.randomBytes(16).toString("hex");
      const unusable = crypto.randomBytes(32).toString("hex");
      u = (await db.query("INSERT INTO users (id,email,name,org,pw_salt,pw_hash,email_verified,email_type,auth_provider,google_sub) VALUES ($1,$2,$3,'',$4,$5,true,$6,'google',$7) RETURNING *",
        [id, g.email, g.name, salt, hashPassword(unusable, salt), g.emailType, g.sub])).rows[0];
    }
    await A.recordAttempt(db, "google", g.email, ip, true);
    return json(res, { ok: true, user: publicUser(u), token: newToken(u.id) });
  } catch (e) { return json(res, { ok: false, error: "SERVER" }, 500); }
};
