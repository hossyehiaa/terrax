/* POST /api/auth/demo — shared TerraX demo account (pre-verified, clearly labeled). */
"use strict";
const crypto = require("crypto");
const { getPool, initSchema, json, publicUser, newToken, hashPassword } = require("../../api/_db");
const DEMO = { email: "demo@terrax.app", password: "TerraXDemo2026!", name: "Demo user", org: "" };
module.exports = async function (req, res) {
  try {
    const db = getPool(); await initSchema();
    let u = (await db.query("SELECT * FROM users WHERE email=$1", [DEMO.email])).rows[0];
    if (!u) {
      const id = crypto.randomBytes(8).toString("hex");
      const salt = crypto.randomBytes(16).toString("hex");
      u = (await db.query("INSERT INTO users (id,email,name,org,pw_salt,pw_hash,email_verified,email_type,auth_provider) VALUES ($1,$2,$3,'',$4,$5,true,'personal','demo') ON CONFLICT (email) DO NOTHING RETURNING *",
        [id, DEMO.email, DEMO.name, salt, hashPassword(DEMO.password, salt)])).rows[0]
        || (await db.query("SELECT * FROM users WHERE email=$1", [DEMO.email])).rows[0];
    } else if (!u.email_verified || u.name !== DEMO.name) {
      u = (await db.query("UPDATE users SET email_verified=true, auth_provider='demo', name=$2 WHERE id=$1 RETURNING *", [u.id, DEMO.name])).rows[0];
    }
    if (!u) return json(res, { ok: false, error: "SERVER" }, 500);
    return json(res, { ok: true, user: publicUser(u), token: newToken(u.id) });
  } catch (e) { return json(res, { ok: false, error: "SERVER" }, 500); }
};
