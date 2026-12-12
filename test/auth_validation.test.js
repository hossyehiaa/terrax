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

  console.log("\n" + pass + " passed, " + fails.length + " failed" + (fails.length ? "\n  " + fails.join("\n  ") : ""));
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
