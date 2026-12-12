#!/usr/bin/env node
/* Strict auth validation unit tests (api/_auth.js) with mocked MX + Google fetch. */
"use strict";
const A = require("../api/_auth");
let pass = 0; const fails = [];
const ok = (c, n, x) => { if (c) { pass++; console.log("  PASS " + n); } else { fails.push(n); console.log("  FAIL " + n + (x ? " → " + x : "")); } };
(async () => {
  console.log("== email format");
  for (const [email, code] of [
    ["plainaddress", "EMAIL_FORMAT"], ["a@@gmail.com", "EMAIL_FORMAT"], [".a@gmail.com", "EMAIL_FORMAT"],
    ["a..b@gmail.com", "EMAIL_FORMAT"], ["a@-gmail.com", "EMAIL_FORMAT"], ["a@gmail-.com", "EMAIL_FORMAT"],
    ["a@gmail.c", "EMAIL_FORMAT"], ["a@gmail.123", "EMAIL_FORMAT"], ["a b@gmail.com", "EMAIL_FORMAT"],
    ["x@mailinator.com", "EMAIL_DISPOSABLE"], ["x@sub.tempmail.com", "EMAIL_DISPOSABLE"],
    ["x@10minutemail.com", "EMAIL_DISPOSABLE"], ["x@yopmail.com", "EMAIL_DISPOSABLE"],
    ["x@example.com", "EMAIL_BLOCKED_DOMAIN"], ["x@test.com", "EMAIL_BLOCKED_DOMAIN"], ["x@localhost", "EMAIL_FORMAT"],
  ]) { const r = A.validateEmail(email); ok(!r.ok && r.error === code, email + " → " + code, JSON.stringify(r)); }
  ok(A.validateEmail("Student@MUST.edu.eg").type === "organizational", "edu.eg = organizational");
  ok(A.validateEmail("someone@gmail.com").type === "personal", "gmail = personal");
  ok(A.validateEmail("hasanyehia500@mohamed.com").ok, "mohamed.com format passes (MX exists; code gate blocks)");

  console.log("== MX (mocked)");
  A._setMxResolver(async (d) => { if (d === "nomx.example.org") return []; if (d === "gone.example.org") throw Object.assign(new Error("nx"), { code: "ENOTFOUND" }); if (d === "slow.example.org") throw Object.assign(new Error("t"), { code: "ETIMEOUT" }); return [{ exchange: "mail." + d }]; });
  ok((await A.checkMx("mohamed.com")).ok, "MX present passes");
  ok((await A.checkMx("nomx.example.org")).error === "EMAIL_NO_MX", "no MX rejected");
  ok((await A.checkMx("gone.example.org")).error === "EMAIL_NO_MX", "NXDOMAIN rejected");
  ok((await A.checkMx("slow.example.org")).error === "EMAIL_DNS_RETRY", "unknown-domain DNS timeout fails closed");
  ok((await A.checkMx("gmail.com")).ok, "known provider passes");
  A._setMxResolver(async () => { throw Object.assign(new Error("t"), { code: "ETIMEOUT" }); });
  ok((await A.checkMx("gmail.com")).ok, "major provider survives DNS hiccup");
  ok((await A.checkMx("must.edu.eg")).ok, "edu domain survives DNS hiccup");
  A._setMxResolver(null);

  console.log("== password policy");
  ok(A.passwordIssues("short1!").includes("length"), "short rejected");
  ok(A.passwordIssues("alllowercase1").includes("classes"), "2 classes rejected");
  ok(A.passwordIssues("Password123!").includes("common"), "Password123! common variant rejected");
  ok(A.passwordIssues("password123").includes("common"), "common rejected");
  ok(A.passwordIssues("Hassan2026!", { name: "Hassan Yehia" }).includes("containsName"), "contains name rejected");
  ok(A.passwordIssues("hasanyehia500!A1", { email: "hasanyehia500@mohamed.com" }).includes("containsEmail"), "contains email local rejected");
  ok(A.passwordIssues("TerraX2026!").length === 0, "strong accepted");

  console.log("== signup validation");
  let v = A.validateSignupStrict({ name: "Hassan Yehia", email: "x@guerrillamail.com", password: "TerraX2026!" });
  ok(!v.ok && v.errors.email === "EMAIL_DISPOSABLE", "disposable signup blocked");
  v = A.validateSignupStrict({ name: "Hassan Yehia", email: "h@must.edu.eg", password: "TerraX2026!", org: "MUST" });
  ok(v.ok && v.emailType === "organizational", "organizational signup shape ok");

  console.log("== codes");
  ok(/^\d{6}$/.test(A.newCode()), "6-digit code");
  ok(A.codeHash("a@gmail.com", "123456") !== A.codeHash("a@gmail.com", "123457"), "code hash differs");
  ok(!A.codeHash("a@gmail.com", "123456").includes("123456"), "code stored hashed only");

  console.log("== google token");
  const mkFetch = (payload) => async () => ({ ok: true, json: async () => payload });
  const base = { iss: "https://accounts.google.com", aud: "cid", exp: Math.floor(Date.now() / 1000) + 600, email: "s@must.edu.eg", email_verified: "true", name: "Student", sub: "123" };
  let g = await A.verifyGoogleIdToken("tok", { clientId: "cid", fetchFn: mkFetch(base) });
  ok(g.email === "s@must.edu.eg" && g.emailType === "organizational", "verified google accepted");
  try { await A.verifyGoogleIdToken("tok", { clientId: "cid", fetchFn: mkFetch({ ...base, email_verified: "false" }) }); ok(false, "unverified google rejected"); }
  catch (e) { ok(e.code === "GOOGLE_EMAIL_UNVERIFIED", "unverified google rejected"); }
  try { await A.verifyGoogleIdToken("tok", { clientId: "cid", fetchFn: mkFetch({ ...base, aud: "other" }) }); ok(false, "wrong aud rejected"); }
  catch (e) { ok(e.code === "GOOGLE_TOKEN_INVALID", "wrong aud rejected"); }
  try { await A.verifyGoogleIdToken("tok", { clientId: "cid", fetchFn: mkFetch({ ...base, exp: 1 }) }); ok(false, "expired rejected"); }
  catch (e) { ok(e.code === "GOOGLE_TOKEN_INVALID", "expired rejected"); }

  console.log("== mail sender priority (mocked fetch)");
  {
    const savedEnv = { ...process.env }, savedFetch = global.fetch;
    const calls = [];
    global.fetch = async (url, opts) => { calls.push({ url, opts }); return { ok: true, status: 200, json: async () => ({}) }; };
    for (const k of ["ELASTICEMAIL_API_KEY", "ELASTICEMAIL_FROM_EMAIL", "ELASTICEMAIL_FROM_NAME", "MAILJET_API_KEY", "MAILJET_SECRET_KEY", "MAILJET_FROM_EMAIL", "MAILJET_FROM_NAME", "BREVO_API_KEY", "BREVO_FROM_EMAIL", "RESEND_API_KEY", "SMTP_HOST", "SMTP_USER", "SMTP_PASS"]) delete process.env[k];
    ok(!A.senderConfigured(), "no sender env = not configured");
    Object.assign(process.env, { ELASTICEMAIL_API_KEY: "ek", ELASTICEMAIL_FROM_EMAIL: "terrax@example.org", MAILJET_API_KEY: "mk", MAILJET_SECRET_KEY: "ms", MAILJET_FROM_EMAIL: "terrax@example.org", BREVO_API_KEY: "bk", BREVO_FROM_EMAIL: "b@example.org", RESEND_API_KEY: "rk" });
    ok(A.senderConfigured(), "elasticemail env = configured");
    await A.sendVerificationEmail("user@gmail.com", "123456", "User");
    const ee = calls[calls.length - 1], eeBody = JSON.parse(ee.opts.body);
    ok(ee.url === "https://api.elasticemail.com/v4/emails", "elasticemail wins over mailjet/brevo/resend");
    ok(ee.opts.headers["X-ElasticEmail-ApiKey"] === "ek", "elasticemail api key header");
    ok(eeBody.Recipients[0].Email === "user@gmail.com" && eeBody.Content.From === "terrax@example.org" &&
       eeBody.Content.FromName === "TerraX" && /123456/.test(eeBody.Content.Subject) &&
       eeBody.Content.Body[0].ContentType === "HTML" && /123456/.test(eeBody.Content.Body[0].Content) &&
       eeBody.Content.Body[1].ContentType === "PlainText" && /123456/.test(eeBody.Content.Body[1].Content),
       "elasticemail message shape");
    delete process.env.ELASTICEMAIL_API_KEY;
    await A.sendVerificationEmail("user@gmail.com", "123456", "User");
    const mj = calls[calls.length - 1], mjBody = JSON.parse(mj.opts.body);
    ok(mj.url === "https://api.mailjet.com/v3.1/send", "mailjet wins over brevo/resend");
    ok(mj.opts.headers.Authorization === "Basic " + Buffer.from("mk:ms").toString("base64"), "mailjet basic auth");
    ok(mjBody.Messages[0].From.Email === "terrax@example.org" && mjBody.Messages[0].From.Name === "TerraX" &&
       mjBody.Messages[0].To[0].Email === "user@gmail.com" && /123456/.test(mjBody.Messages[0].TextPart) && /123456/.test(mjBody.Messages[0].HTMLPart),
       "mailjet message shape");
    delete process.env.MAILJET_API_KEY;
    await A.sendVerificationEmail("user@gmail.com", "123456", "User");
    ok(calls[calls.length - 1].url === "https://api.brevo.com/v3/smtp/email", "brevo fallback when mailjet absent");
    global.fetch = async () => ({ ok: false, status: 401, json: async () => ({}) });
    process.env.MAILJET_API_KEY = "mk";
    try { await A.sendVerificationEmail("user@gmail.com", "123456", "User"); ok(false, "mailjet failure throws EMAIL_SEND_FAILED"); }
    catch (e) { ok(e.code === "EMAIL_SEND_FAILED", "mailjet failure throws EMAIL_SEND_FAILED"); }
    process.env.ELASTICEMAIL_API_KEY = "ek";
    try { await A.sendVerificationEmail("user@gmail.com", "123456", "User"); ok(false, "elasticemail failure throws EMAIL_SEND_FAILED"); }
    catch (e) { ok(e.code === "EMAIL_SEND_FAILED", "elasticemail failure throws EMAIL_SEND_FAILED"); }
    // Fallthrough: first sender fails, second succeeds (Elastic restricted -> Mailjet delivers)
    const ftCalls = [];
    global.fetch = async (url) => { ftCalls.push(url); return url.includes("elasticemail") ? { ok: false, status: 403, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({}) }; };
    await A.sendVerificationEmail("user@gmail.com", "123456", "User");
    ok(ftCalls.length === 2 && ftCalls[0].includes("elasticemail") && ftCalls[1].includes("mailjet"),
       "first sender fails, second succeeds");
    // SMTP (Gmail) is tried first; unreachable SMTP falls through to Elastic
    Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: "1", SMTP_USER: "terrax@gmail.com", SMTP_PASS: "app-password" });
    ok(A.senderConfigured(), "smtp env = configured");
    ftCalls.length = 0;
    await A.sendVerificationEmail("user@gmail.com", "123456", "User");
    ok(ftCalls.length === 2 && ftCalls[0].includes("elasticemail") && ftCalls[1].includes("mailjet"),
       "smtp tried first and fails, chain falls through to mailjet");
    // All configured senders fail -> EMAIL_SEND_FAILED, every sender attempted
    let attempts = 0;
    global.fetch = async () => { attempts++; return { ok: false, status: 500, json: async () => ({}) }; };
    try { await A.sendVerificationEmail("user@gmail.com", "123456", "User"); ok(false, "all senders fail throws"); }
    catch (e) { ok(e.code === "EMAIL_SEND_FAILED" && attempts === 4, "all senders fail throws after trying each (smtp+elastic+mailjet+brevo/resend)"); }
    global.fetch = savedFetch;
    for (const k of Object.keys(process.env)) if (!(k in savedEnv)) delete process.env[k];
    Object.assign(process.env, savedEnv);
  }

  console.log("\n" + pass + " passed, " + fails.length + " failed" + (fails.length ? "\n  " + fails.join("\n  ") : ""));
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
