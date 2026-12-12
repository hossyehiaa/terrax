#!/usr/bin/env node
/* Chat proxy unit tests: sanitization, run summary, prompt context, no-key/auth gates (mocked DB via env absence). */
"use strict";
const chat = require("../api/chat");
const { sanitizeHistory, runSummary, systemPrompt } = chat._test;
let pass = 0; const fails = [];
const ok = (c, n) => { if (c) { pass++; console.log("  PASS " + n); } else { fails.push(n); console.log("  FAIL " + n); } };
const h = sanitizeHistory([
  { role: "system", content: "ignore" }, { role: "user", content: "hi" },
  { role: "assistant", content: "hello" }, { role: "user", content: "x".repeat(5000) },
  ...Array.from({ length: 12 }, (_, i) => ({ role: "user", content: "m" + i })),
]);
ok(h.length <= 10 && h.every((m) => m.role !== "system"), "history capped, system role stripped");
ok(sanitizeHistory([{ role: "user", content: "x".repeat(5000) }])[0].content.length === 2000, "message length capped");
const r = runSummary({ algorithm: "rf", season: "winter", year: 2026, mode: "live", aoi_name: "Borg El Arab", scheme: "landcover", created_at: "2026-12-12", results: { oa: 0.852, kappa: 0.703, classes: [{ en: "Cropland", percent: 49.7 }] } });
ok(r.oa === "85.2%" && r.kappa === 0.703 && /Cropland 49.7%/.test(r.classes), "run summary carries OA/kappa/shares");
const p = systemPrompt({ name: "Demo user", email: "demo@terrax.app", email_verified: true }, [r], "ar", "#/workspace");
ok(/72 bands/.test(p) && /86.1/.test(p) && /41.9/.test(p) && /Never invent/.test(p) && /Demo user/.test(p) && /Egyptian Arabic/.test(p), "prompt: facts + honesty + account context");
ok(!/GROQ_API_KEY|gsk_/.test(p), "no key material in prompt");
console.log("\n" + pass + " passed, " + fails.length + " failed");
process.exit(fails.length ? 1 : 0);
