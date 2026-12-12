/* TerraX — strict auth validation, email verification, rate limiting, Google sign-in. */
"use strict";
const crypto = require("crypto");
const dns = require("dns");
const net = require("net");
const tls = require("tls");

const PERSONAL = new Set(["gmail.com","googlemail.com","outlook.com","hotmail.com","live.com","msn.com","yahoo.com","yahoo.co.uk","ymail.com","icloud.com","me.com","mac.com","aol.com","proton.me","protonmail.com","gmx.com","mail.com","zoho.com","yandex.com","fastmail.com"]);
const DISPOSABLE = new Set(("mailinator.com guerrillamail.com guerrillamail.net guerrillamail.org guerrillamail.biz guerrillamail.de sharklasers.com grr.la pokemail.net spam4.me tempmail.com temp-mail.org temp-mail.io tempmailo.com 10minutemail.com 10minutemail.net 10minutemail.org minutemail.com yopmail.com yopmail.fr yopmail.net throwawaymail.com throwaway.email fakeinbox.com fakeinbox.net getnada.com nada.email maildrop.cc mailnesia.com mailcatch.com dispostable.com disposablemail.com emailondeck.com trashmail.com trashmail.net trashmail.de mytemp.email tempinbox.com inboxbear.com mohmal.com mail-temp.com temporary-mail.net disposable.email guerrillamailblock.com spamgourmet.com mintemail.com mailmoat.com deadaddress.com e4ward.com anonbox.net binkmail.com bobmail.info").split(" "));
const BLOCKED = new Set(["example.com","example.org","example.net","example.edu","test.com","test.org","testing.com","localhost","localdomain","invalid","example","test","local","internal","home","lan","corp"]);
const COMMON = new Set(("password password1 password123 123456 12345678 123456789 1234567890 qwerty qwerty123 abc123 football baseball monkey dragon master sunshine princess welcome shadow superman michael ninja mustang password1234 iloveyou 123123 111111 12345 1234567 letmein admin admin123 login user guest demo terrax deltar vision egypt cairo alexandria ahmed mohamed mohammed hassan must2026 graduation student 87654321 000000 654321 qwertyuiop starwars computer michelle jessica pepper1111 zxcvbnm freedom trustno1").split(" "));

function classifyDomain(domain) {
  if (PERSONAL.has(domain)) return "personal";
  if (/(^|\.)edu(\.[a-z]{2})?$/.test(domain) || /(^|\.)ac\.[a-z]{2}$/.test(domain) || /(^|\.)sch\.[a-z]{2}$/.test(domain)) return "organizational";
  if (/(^|\.)gov(\.[a-z]{2})?$/.test(domain) || /(^|\.)mil(\.[a-z]{2})?$/.test(domain)) return "organizational";
  return "organizational"; // any non-personal domain with MX is treated as company/org
}
function isDisposable(domain) {
  if (DISPOSABLE.has(domain)) return true;
  const parts = domain.split(".");
  for (let i = 1; i < parts.length - 1; i++) if (DISPOSABLE.has(parts.slice(i).join("."))) return true;
  return /(^|[.-])(temp|temporary|disposable|throwaway|fake|trash|spam|guerrilla|mailinator|yopmail|10minute)([.-]|$)/.test(domain);
}
/* Strict format. Returns {ok,email,local,domain,type,error} error codes:
   EMAIL_FORMAT EMAIL_DISPOSABLE EMAIL_BLOCKED_DOMAIN */
function validateEmail(raw) {
  const email = String(raw || "").trim().toLowerCase();
  const bad = (error) => ({ ok: false, email, error: error || "EMAIL_FORMAT" });
  if (!email || email.length > 254 || /\s/.test(email)) return bad();
  const at = email.lastIndexOf("@");
  if (at < 1 || at !== email.indexOf("@")) return bad();
  const local = email.slice(0, at), domain = email.slice(at + 1);
  if (local.length > 64 || domain.length < 4 || domain.length > 253) return bad();
  if (!/^[a-z0-9!#$%&'*+\-/=?^_`{|}~.]+$/.test(local)) return bad();
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return bad();
  if (!/^[a-z0-9.-]+$/.test(domain) || domain.startsWith(".") || domain.endsWith(".") || domain.includes("..")) return bad();
  const labels = domain.split(".");
  if (labels.length < 2) return bad();
  for (const l of labels) {
    if (!l || l.length > 63 || l.startsWith("-") || l.endsWith("-") || !/^[a-z0-9-]+$/.test(l)) return bad();
  }
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,24}$/.test(tld)) return bad();
  if (BLOCKED.has(domain) || BLOCKED.has(tld) || labels.some((l) => l === "example" || l === "localhost" || l === "invalid")) return bad("EMAIL_BLOCKED_DOMAIN");
  if (isDisposable(domain)) return bad("EMAIL_DISPOSABLE");
  return { ok: true, email, local, domain, type: classifyDomain(domain) };
}

let mxResolver = null; // test hook
function _setMxResolver(fn) { mxResolver = fn; }
async function dohMx(domain, timeoutMs) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch("https://cloudflare-dns.com/dns-query?name=" + encodeURIComponent(domain) + "&type=MX", { headers: { accept: "application/dns-json" }, signal: ctl.signal });
    if (!r.ok) throw Object.assign(new Error("doh"), { code: "EDOH" });
    const j = await r.json();
    if (j.Status === 3) throw Object.assign(new Error("nxdomain"), { code: "ENOTFOUND" });
    const ans = (j.Answer || []).filter((a) => a.type === 15).map((a) => String(a.data || ""));
    // null MX "0 ." means domain accepts no mail
    const real = ans.filter((d) => !/^\s*0\s+\.\s*$/.test(d));
    return real.map((d) => ({ exchange: d.replace(/^\d+\s+/, "").replace(/\.$/, "") }));
  } finally { clearTimeout(t); }
}
/* MX check. Known major providers + edu/gov pass on resolver hiccup (not on NXDOMAIN/no-MX).
   Returns {ok,error?} EMAIL_NO_MX | EMAIL_DNS_RETRY */
async function checkMx(domain, opts) {
  opts = opts || {};
  const timeoutMs = opts.timeoutMs || 4000;
  const trusted = PERSONAL.has(domain) || /(^|\.)(edu|gov)(\.[a-z]{2})?$/.test(domain) || /(^|\.)ac\.[a-z]{2}$/.test(domain);
  const attempt = async () => {
    if (mxResolver) return mxResolver(domain);
    try {
      return await Promise.race([
        dns.promises.resolveMx(domain),
        new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error("timeout"), { code: "ETIMEOUT" })), timeoutMs)),
      ]);
    } catch (e) {
      if (e && (e.code === "ENOTFOUND" || e.code === "ENODATA")) throw e;
      return dohMx(domain, timeoutMs); // resolver refused/timed out → DNS-over-HTTPS
    }
  };
  try {
    const mx = await attempt();
    const real = (mx || []).filter((m) => m && m.exchange && m.exchange !== ".");
    if (real.length) return { ok: true, mx: real };
    return { ok: false, error: "EMAIL_NO_MX" };
  } catch (e) {
    if (e && (e.code === "ENOTFOUND" || e.code === "ENODATA")) return { ok: false, error: "EMAIL_NO_MX" };
    if (trusted) return { ok: true, mx: [], degraded: true };
    return { ok: false, error: "EMAIL_DNS_RETRY" };
  }
}

function passwordIssues(pw, ctx) {
  pw = String(pw || ""); ctx = ctx || {};
  const issues = [];
  if (pw.length < 10) issues.push("length");
  if (pw.length > 128) issues.push("tooLong");
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (classes < 3) issues.push("classes");
  const low = pw.toLowerCase();
  if (COMMON.has(low) || COMMON.has(low.replace(/[^a-z0-9]/g, ""))) issues.push("common");
  const local = String(ctx.email || "").split("@")[0].toLowerCase();
  if (local && local.length >= 4 && low.includes(local)) issues.push("containsEmail");
  const nameParts = String(ctx.name || "").toLowerCase().split(/[^a-z\u0600-\u06ff]+/).filter((s) => s.length >= 4);
  if (nameParts.some((p) => low.includes(p))) issues.push("containsName");
  if (/^(.)\1+$/.test(pw) || "0123456789".includes(low) || "abcdefghijklmnopqrstuvwxyz".includes(low)) issues.push("sequence");
  return issues;
}
function validateNameOrg(b) {
  const errors = {};
  const name = String(b.name || "").trim().replace(/\s+/g, " ");
  const org = String(b.org || "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 60 || !/[\p{L}]/u.test(name) || /[<>{}\\]/.test(name)) errors.name = "NAME";
  if (org.length > 80 || /[<>{}\\]/.test(org)) errors.org = "ORG";
  return { errors, name, org };
}
function validateSignupStrict(b) {
  const errors = {};
  const { errors: ne, name, org } = validateNameOrg(b || {});
  Object.assign(errors, ne);
  const em = validateEmail(b && b.email);
  if (!em.ok) errors.email = em.error;
  const pw = String((b && b.password) || "");
  const issues = passwordIssues(pw, { email: em.email, name });
  if (issues.length) errors.password = "PASSWORD_WEAK";
  return { ok: !Object.keys(errors).length, errors, name, org, email: em.email, domain: em.domain, emailType: em.type, password: pw, passwordIssues: issues };
}

/* ---------------- verification codes ---------------- */
function codeHash(email, code) {
  return crypto.createHmac("sha256", process.env.AUTH_SECRET || "dev-secret").update("verify:" + email + ":" + code).digest("hex");
}
function newCode() { return String(crypto.randomInt(0, 1000000)).padStart(6, "0"); }
async function issueCode(db, user) {
  const code = newCode();
  await db.query("DELETE FROM verification_codes WHERE user_id=$1 AND purpose='signup'", [user.id]);
  await db.query(
    "INSERT INTO verification_codes (id,user_id,email,code_hash,purpose,attempts,expires_at,created_at) VALUES ($1,$2,$3,$4,'signup',0,now()+interval '10 minutes',now())",
    [crypto.randomBytes(8).toString("hex"), user.id, user.email, codeHash(user.email, code)]);
  return code;
}
async function lastCodeAgeSec(db, email) {
  const r = await db.query("SELECT EXTRACT(EPOCH FROM (now()-created_at)) AS age FROM verification_codes WHERE email=$1 AND purpose='signup' ORDER BY created_at DESC LIMIT 1", [email]);
  return r.rows[0] ? Number(r.rows[0].age) : null;
}

/* ---------------- mail sender ---------------- */
function senderConfigured() {
  return Boolean(
    (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) ||
    (process.env.ELASTICEMAIL_API_KEY && process.env.ELASTICEMAIL_FROM_EMAIL) ||
    (process.env.MAILJET_API_KEY && process.env.MAILJET_SECRET_KEY && process.env.MAILJET_FROM_EMAIL) ||
    (process.env.BREVO_API_KEY && process.env.BREVO_FROM_EMAIL) || process.env.RESEND_API_KEY);
}
async function sendViaElasticEmail(to, subject, text, html) {
  const r = await fetch("https://api.elasticemail.com/v4/emails", {
    method: "POST",
    headers: { "X-ElasticEmail-ApiKey": process.env.ELASTICEMAIL_API_KEY, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      Recipients: [{ Email: to }],
      Content: {
        From: process.env.ELASTICEMAIL_FROM_EMAIL,
        FromName: process.env.ELASTICEMAIL_FROM_NAME || "TerraX",
        Subject: subject,
        Body: [
          { ContentType: "HTML", Content: html },
          { ContentType: "PlainText", Content: text },
        ],
      },
    }),
  });
  if (!r.ok) throw Object.assign(new Error("elasticemail " + r.status), { code: "EMAIL_SEND_FAILED" });
}
async function sendViaMailjet(to, subject, text, html) {
  const auth = Buffer.from(process.env.MAILJET_API_KEY + ":" + process.env.MAILJET_SECRET_KEY).toString("base64");
  const r = await fetch("https://api.mailjet.com/v3.1/send", {
    method: "POST",
    headers: { Authorization: "Basic " + auth, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      Messages: [{
        From: { Email: process.env.MAILJET_FROM_EMAIL, Name: process.env.MAILJET_FROM_NAME || "TerraX" },
        To: [{ Email: to }], Subject: subject, TextPart: text, HTMLPart: html,
      }],
    }),
  });
  if (!r.ok) throw Object.assign(new Error("mailjet " + r.status), { code: "EMAIL_SEND_FAILED" });
}
async function sendViaBrevo(to, subject, text, html) {
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": process.env.BREVO_API_KEY, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender: { name: process.env.BREVO_FROM_NAME || "TerraX", email: process.env.BREVO_FROM_EMAIL },
      to: [{ email: to }], subject, textContent: text, htmlContent: html,
    }),
  });
  if (!r.ok) throw Object.assign(new Error("brevo " + r.status), { code: "EMAIL_SEND_FAILED" });
}
async function sendViaResend(to, subject, text, html) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + process.env.RESEND_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.RESEND_FROM || "TerraX <onboarding@resend.dev>", to: [to], subject, text, html }),
  });
  if (!r.ok) throw Object.assign(new Error("resend " + r.status), { code: "EMAIL_SEND_FAILED" });
}
function smtpSend(to, subject, text) {
  return new Promise((resolve, reject) => {
    const host = process.env.SMTP_HOST, port = Number(process.env.SMTP_PORT || 587);
    const user = process.env.SMTP_USER, pass = process.env.SMTP_PASS;
    const from = process.env.SMTP_FROM ||
      (process.env.SMTP_FROM_NAME ? process.env.SMTP_FROM_NAME + " <" + user + ">" : user);
    const fromAddr = (String(from).match(/<([^>]+)>/) || [null, from])[1];
    let sock = port === 465 ? tls.connect(port, host, { servername: host }) : net.connect(port, host);
    let buf = "", step = 0, upgraded = port === 465;
    const fail = (e) => { clearTimeout(timer); try { sock.destroy(); } catch (_) {} reject(Object.assign(e instanceof Error ? e : new Error(String(e)), { code: "EMAIL_SEND_FAILED" })); };
    const timer = setTimeout(() => fail(new Error("smtp timeout")), 15000);
    const send = (line) => sock.write(line + "\r\n");
    const body = ["From: " + from, "To: " + to, "Subject: " + subject, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "", text, "."].join("\r\n");
    function onData(d) {
      buf += d.toString("utf8");
      let idx;
      while ((idx = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, idx); buf = buf.slice(idx + 2);
        const code = parseInt(line.slice(0, 3), 10);
        if (line[3] === "-") continue; // multiline
        try {
          if (step === 0) { if (code !== 220) return fail(new Error(line)); send("EHLO terrax.app"); step = 1; }
          else if (step === 1) {
            if (!upgraded && process.env.SMTP_STARTTLS !== "false") { send("STARTTLS"); step = 2; }
            else { send("AUTH LOGIN"); step = 3; }
          } else if (step === 2) {
            if (code !== 220) return fail(new Error(line));
            sock.removeListener("data", onData);
            sock = tls.connect({ socket: sock, servername: host }, () => { sock.on("data", onData); send("EHLO terrax.app"); step = 1; upgraded = true; });
            sock.on("error", fail);
          } else if (step === 3) { send(Buffer.from(user).toString("base64")); step = 4; }
          else if (step === 4) { send(Buffer.from(pass).toString("base64")); step = 5; }
          else if (step === 5) { if (code !== 235) return fail(new Error("smtp auth " + line)); send("MAIL FROM:<" + fromAddr + ">"); step = 6; }
          else if (step === 6) { if (code >= 400) return fail(new Error(line)); send("RCPT TO:<" + to + ">"); step = 7; }
          else if (step === 7) { if (code >= 400) return fail(new Error(line)); send("DATA"); step = 8; }
          else if (step === 8) { if (code !== 354) return fail(new Error(line)); sock.write(body + "\r\n"); step = 9; }
          else if (step === 9) { if (code >= 400) return fail(new Error(line)); send("QUIT"); clearTimeout(timer); resolve(); }
        } catch (e) { return fail(e); }
      }
    }
    sock.on("data", onData);
    sock.on("error", fail);
  });
}
async function sendVerificationEmail(email, code, name) {
  const subject = "TerraX verification code: " + code;
  const text = "Hello " + (name || "") + ",\n\nYour TerraX verification code is " + code + ". It expires in 10 minutes.\nIf you did not create a TerraX account, ignore this e-mail.\n\nTerraX — AI-Powered Land & Crop Intelligence";
  const html = "<div style=\"font-family:Arial,sans-serif\"><h2>TerraX</h2><p>Your verification code is:</p><p style=\"font-size:32px;letter-spacing:6px\"><b>" + code + "</b></p><p>It expires in 10 minutes. If you did not create a TerraX account, ignore this e-mail.</p></div>";
  /* Try every configured sender in order until one succeeds: a restricted
     provider (e.g. Elastic without card verification) must not break signup
     when another sender can deliver. Gmail SMTP first when configured. */
  const chain = [];
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)
    chain.push(["smtp", () => smtpSend(email, subject, text)]);
  if (process.env.ELASTICEMAIL_API_KEY && process.env.ELASTICEMAIL_FROM_EMAIL)
    chain.push(["elasticemail", () => sendViaElasticEmail(email, subject, text, html)]);
  if (process.env.MAILJET_API_KEY && process.env.MAILJET_SECRET_KEY && process.env.MAILJET_FROM_EMAIL)
    chain.push(["mailjet", () => sendViaMailjet(email, subject, text, html)]);
  if (process.env.BREVO_API_KEY && process.env.BREVO_FROM_EMAIL)
    chain.push(["brevo", () => sendViaBrevo(email, subject, text, html)]);
  if (process.env.RESEND_API_KEY)
    chain.push(["resend", () => sendViaResend(email, subject, text, html)]);
  if (!chain.length) throw Object.assign(new Error("no sender"), { code: "EMAIL_SENDER_NOT_CONFIGURED" });
  for (const [name, send] of chain) {
    try { return await send(); }
    catch (e) { console.error("[mail] sender failed:", name, e && e.message); }
  }
  throw Object.assign(new Error("all senders failed"), { code: "EMAIL_SEND_FAILED" });
}

/* ---------------- rate limiting (DB-backed) ---------------- */
function clientIp(req) {
  const h = (req && req.headers) || {};
  const xf = h["x-forwarded-for"] || h["X-Forwarded-For"] || "";
  return String(xf).split(",")[0].trim() || h["x-real-ip"] || (req && req.socket && req.socket.remoteAddress) || "unknown";
}
async function recordAttempt(db, kind, email, ip, success) {
  try { await db.query("INSERT INTO auth_attempts (kind,email,ip,success) VALUES ($1,$2,$3,$4)", [kind, email || "", ip || "", !!success]); } catch (e) { /* never block auth on audit */ }
}
async function recentFailures(db, kind, email, ip, minutes) {
  const r = await db.query(
    "SELECT count(*)::int AS n FROM auth_attempts WHERE kind=$1 AND success=false AND created_at > now() - ($2 || ' minutes')::interval AND (email=$3 OR ip=$4)",
    [kind, String(minutes || 15), email || "", ip || ""]);
  return r.rows[0] ? r.rows[0].n : 0;
}
async function recentCount(db, kind, email, ip, minutes) {
  const r = await db.query(
    "SELECT count(*)::int AS n FROM auth_attempts WHERE kind=$1 AND created_at > now() - ($2 || ' minutes')::interval AND (email=$3 OR ip=$4)",
    [kind, String(minutes || 60), email || "", ip || ""]);
  return r.rows[0] ? r.rows[0].n : 0;
}

/* ---------------- Google ID token ---------------- */
async function verifyGoogleIdToken(idToken, opts) {
  opts = opts || {};
  const clientId = opts.clientId || process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw Object.assign(new Error("google not configured"), { code: "GOOGLE_NOT_CONFIGURED" });
  const fetchFn = opts.fetchFn || fetch;
  const r = await fetchFn("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(String(idToken || "")));
  if (!r.ok) throw Object.assign(new Error("bad google token"), { code: "GOOGLE_TOKEN_INVALID" });
  const p = await r.json();
  const issOk = p.iss === "accounts.google.com" || p.iss === "https://accounts.google.com";
  if (!issOk || p.aud !== clientId || Number(p.exp) * 1000 < Date.now()) throw Object.assign(new Error("bad google claims"), { code: "GOOGLE_TOKEN_INVALID" });
  if (!(p.email_verified === true || p.email_verified === "true")) throw Object.assign(new Error("google email unverified"), { code: "GOOGLE_EMAIL_UNVERIFIED" });
  const em = validateEmail(p.email);
  if (!em.ok) throw Object.assign(new Error("google email invalid"), { code: em.error });
  return { email: em.email, domain: em.domain, emailType: em.type, name: String(p.name || em.local).slice(0, 60), sub: String(p.sub || ""), picture: p.picture || "" };
}

module.exports = {
  PERSONAL, DISPOSABLE, validateEmail, isDisposable, classifyDomain, checkMx, _setMxResolver,
  passwordIssues, validateSignupStrict, validateNameOrg,
  codeHash, newCode, issueCode, lastCodeAgeSec,
  senderConfigured, sendVerificationEmail,
  clientIp, recordAttempt, recentFailures, recentCount,
  verifyGoogleIdToken,
};
