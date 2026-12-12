#!/usr/bin/env node
/*
 * auth.test.js — DVAuth against Node's own crypto (OpenSSL) as the independent reference.
 *   node auth.test.js <auth.js>
 */
"use strict";
const path = require("path"), crypto = require("crypto");
const mem = new Map();
global.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};
const A = require(path.resolve(process.argv[2]));
let pass = 0, fails = [];
const ok = (c, n, x) => { if (c) { pass++; console.log("  PASS " + n); } else { fails.push(n); console.log("  FAIL " + n + (x ? "  → " + x : "")); } };
const ref = (s) => crypto.createHash("sha256").update(s, "utf8").digest("hex");

console.log("== SHA-256 vs OpenSSL");
const cases = ["", "abc", "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq", "a".repeat(55), "a".repeat(56), "a".repeat(63), "a".repeat(64), "a".repeat(65), "a".repeat(1000),
  "مرحبا بالعالم", "Δelta ✔ é", "x".repeat(100000)];
for (const c of cases) ok(A.sha256(c) === ref(c), "sha256(len " + c.length + ")" + (c.length < 20 ? " " + JSON.stringify(c) : ""));
const known = { "": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", abc: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad" };
for (const k of Object.keys(known)) ok(A.sha256(k) === known[k], "FIPS 180-4 vector " + JSON.stringify(k));

console.log("== validation (strict, mirrors server)");
const bad = (f, key) => { const r = A.validate(f); return !r.ok && !!r.errors[key]; };
ok(bad({ name: "A", email: "a@gmail.com", password: "TerraX2026!" }, "name"), "name too short");
ok(bad({ name: "Ahmed Ali", email: "ahmed", password: "TerraX2026!" }, "email"), "email without domain");
ok(A.validate({ name: "Ahmed Ali", email: "x@mailinator.com", password: "TerraX2026!" }).errors.email === "EMAIL_DISPOSABLE", "disposable rejected");
ok(A.validate({ name: "Ahmed Ali", email: "x@example.com", password: "TerraX2026!" }).errors.email === "EMAIL_BLOCKED_DOMAIN", "example domain rejected");
ok(bad({ name: "Ahmed Ali", email: "a@gmail.com", password: "12345678" }, "password"), "weak password rejected");
ok(bad({ name: "Ahmed Ali", email: "a@gmail.com", password: "alllowercase1" }, "password"), "2-class password rejected");
ok(bad({ name: "Ahmed Ali", email: "a@gmail.com", password: "TerraX2026!", confirm: "TerraX2027!" }, "confirm"), "confirmation mismatch");
ok(A.validate({ name: "Ahmed Ali", email: "A@GMAIL.COM", password: "TerraX2026!" }).email === "a@gmail.com", "email lower-cased");
ok(A.validate({ name: "Ahmed Ali", email: "a@must.edu.eg", password: "TerraX2026!" }).emailType === "organizational", "edu.eg organizational");

console.log("== local signup cannot bypass verification");
let r = A.signup({ name: "Ahmed Ali", email: "ahmed@gmail.com", password: "TerraX2026!", org: "Tanta University" });
ok(!r.ok && r.error === "EMAIL_VERIFICATION_REQUIRED" && A.count() === 0, "local signup refused, no account created");
r = A.login("ahmed@gmail.com", "TerraX2026!");
ok(!r.ok && r.error === "EMAIL_NOT_VERIFIED", "unverified local login blocked");

console.log("== demo account");
r = A.ensureDemo();
ok(r.ok && r.created === true && r.user.email === "demo@terrax.app" && r.user.name === "Demo user", "demo account created: " + A.DEMO.email);
r = A.ensureDemo();
ok(r.ok && r.created === false, "demo account is not duplicated");
r = A.login(A.DEMO.email, A.DEMO.password);
ok(r.ok && A.session().name === A.DEMO.name, "demo login with the published password");
r = A.login(A.DEMO.email, "nope1234");
ok(!r.ok, "demo rejects a wrong password");

console.log("\n" + pass + " passed, " + fails.length + " failed" + (fails.length ? "\n  " + fails.join("\n  ") : ""));
process.exit(fails.length ? 1 : 0);
