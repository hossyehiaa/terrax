/*
 * Delta Vision — api/_db.js (shared by all serverless functions)
 * Neon Postgres via `pg`. One pool per lambda instance. scrypt password hashing,
 * HMAC-SHA256 session tokens ("uid.exp.hmac"), JSON input guards.
 *
 * Env vars (set in Vercel, never in code):
 *   DATABASE_URL  postgres://… (Neon)
 *   AUTH_SECRET   long random string for token signing
 */
"use strict";
const { Pool } = require("pg");
const crypto = require("crypto");

let pool = null;
function getPool() {
  if (!pool) {
    const cs = process.env.DATABASE_URL;
    if (!cs) throw Object.assign(new Error("DATABASE_URL is not set"), { statusCode: 500 });
    // serverless: one pool per instance; Neon pooler handles the rest
    pool = new Pool({
      connectionString: cs,
      max: 3,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: cs.includes("sslmode=") ? { rejectUnauthorized: true } : { rejectUnauthorized: true }
    });
  }
  return pool;
}

// ---------------------------------------------------------------- schema
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  org           TEXT NOT NULL DEFAULT '',
  pw_salt       TEXT NOT NULL,
  pw_hash       TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS runs (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  algorithm     TEXT NOT NULL,
  season        TEXT NOT NULL,
  year          INT,
  mode          TEXT NOT NULL DEFAULT 'preview',
  aoi_name      TEXT NOT NULL DEFAULT '',
  aoi_geo       JSONB NOT NULL,
  sample_points JSONB,
  params        JSONB,
  results       JSONB NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS runs_user_idx ON runs (user_id, created_at DESC);
ALTER TABLE runs ADD COLUMN IF NOT EXISTS scheme TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_type TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'password';
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub TEXT;
CREATE TABLE IF NOT EXISTS verification_codes (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL, code_hash TEXT NOT NULL, purpose TEXT NOT NULL DEFAULT 'signup',
  attempts INT NOT NULL DEFAULT 0, expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS verification_codes_email_idx ON verification_codes (email, created_at DESC);
CREATE TABLE IF NOT EXISTS auth_attempts (
  id BIGSERIAL PRIMARY KEY, kind TEXT NOT NULL, email TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '', success BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_attempts_idx ON auth_attempts (kind, email, ip, created_at DESC);
CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now());
`;

async function initSchema() {
  const db = getPool();
  await db.query(SCHEMA);
  const m = await db.query("INSERT INTO schema_migrations (id) VALUES ('strict_auth_v1') ON CONFLICT (id) DO NOTHING RETURNING id");
  if (m.rowCount) {
    await db.query(`UPDATE users SET email_verified=true, email_type=COALESCE(email_type,'personal')
      WHERE lower(split_part(email,'@',2)) IN ('gmail.com','googlemail.com','outlook.com','hotmail.com','live.com','yahoo.com','icloud.com','me.com','proton.me','protonmail.com')
         OR lower(split_part(email,'@',2)) ~ '(^|\\.)(edu|gov)(\\.[a-z]{2})?$'
         OR lower(split_part(email,'@',2)) ~ '(^|\\.)ac\\.[a-z]{2}$'`);
    await db.query("UPDATE users SET email_verified=true, auth_provider='demo', name='Demo user' WHERE email='demo@terrax.app'");
  }
}

// ---------------------------------------------------------------- password + tokens
function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), String(salt), 64).toString("hex");
}
function verifyPassword(password, salt, hash) {
  const got = hashPassword(password, salt);
  const a = Buffer.from(got), b = Buffer.from(String(hash));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function sign(payload) {
  return crypto.createHmac("sha256", process.env.AUTH_SECRET || "dev-secret").update(payload).digest("hex");
}
function newToken(userId) {
  const exp = String(Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 14); // 14 days
  return userId + "." + exp + "." + sign(userId + "." + exp);
}
function parseToken(raw) {
  const parts = String(raw || "").split(".");
  if (parts.length !== 3) return null;
  const [uid, exp, mac] = parts;
  const expect = sign(uid + "." + exp);
  const a = Buffer.from(mac), b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (parseInt(exp, 10) < Math.floor(Date.now() / 1000)) return null;
  return { userId: uid };
}

// ---------------------------------------------------------------- helpers
function send(res, body, status) {
  const payload = JSON.stringify(body);
  const code = status || 200;
  // Vercel Node functions write through res; the returned object is for tests/tools
  if (res && typeof res.end === "function") {
    res.statusCode = code;
    if (res.setHeader) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("X-Frame-Options", "DENY");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("Cache-Control", "no-store");
    }
    res.end(payload);
  }
  return { statusCode: code, headers: { "Content-Type": "application/json; charset=utf-8" }, body: payload };
}
const json = (res, body, status) => send(res, body, status);
function readBody(req) {
  // Vercel puts the parsed JSON body in req.body already
  if (req.body && typeof req.body === "object") return req.body;
  try { return JSON.parse(req.body || "{}"); } catch (e) { return {}; }
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function validateSignup(b) { return require("./_auth").validateSignupStrict(b || {}); }
function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, org: u.org || "", emailVerified: !!u.email_verified, emailType: u.email_type || null, provider: u.auth_provider || "password", demo: u.email === "demo@terrax.app", created: u.created_at instanceof Date ? u.created_at.toISOString() : String(u.created_at || "") };
}
function authUser(req) {
  const h = (req.headers && (req.headers.authorization || req.headers.Authorization)) || "";
  const m = /^Bearer\s+(.+)$/i.exec(String(h));
  if (!m) return null;
  const tok = parseToken(m[1]);
  return tok ? tok.userId : null;
}

module.exports = {
  getPool, initSchema, hashPassword, verifyPassword, newToken, parseToken,
  json: send, readBody, validateSignup, publicUser, authUser, EMAIL_RE
};
