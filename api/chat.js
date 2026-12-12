/* POST /api/chat — TerraX assistant proxy to Groq. Auth required (demo allowed).
   Server builds account context from the DB; GROQ_API_KEY never leaves the server. */
"use strict";
const { getPool, initSchema, json, readBody, authUser, publicUser } = require("./_db");
const A = require("./_auth");

function sanitizeHistory(h) {
  if (!Array.isArray(h)) return [];
  return h.slice(-10).filter((m) => m && (m.role === "user" || m.role === "assistant"))
    .map((m) => ({ role: m.role, content: String(m.content || "").slice(0, 2000) }))
    .filter((m) => m.content.trim());
}
function runSummary(r) {
  const res = r.results || {};
  const classes = Array.isArray(res.classes) ? res.classes.slice(0, 11).map((c) =>
    (c.en || c.name || c.code || "?") + " " + (c.percent != null ? Number(c.percent).toFixed(1) + "%" : "")).join(", ") : "";
  return {
    when: r.created_at, algorithm: r.algorithm, season: r.season, year: r.year, mode: r.mode,
    scheme: r.scheme || res.scheme, aoi: r.aoi_name,
    oa: res.oa != null ? Math.round(res.oa * 1000) / 10 + "%" : null,
    kappa: res.kappa != null ? Math.round(res.kappa * 1000) / 1000 : null,
    classes,
  };
}
function systemPrompt(user, runs, lang, view) {
  return [
    "You are the TerraX assistant inside the TerraX web app — AI-Powered Land & Crop Intelligence for Borg El Arab and Egyptian agricultural lands.",
    "Answer in the user's language: Egyptian Arabic dialect if they write Arabic, otherwise English. Be concise, practical, step-by-step when explaining how to do something in the app.",
    "Platform facts you may rely on: Sentinel-1 SAR + Sentinel-2 optical fusion, 72 bands for a 6-month window (64 for 4 months, 96 full year); two schemes — Level 1 land cover (Water, Urban, Bare Land, Cropland; measured OA about 86.1%) and Level 2 seasonal crop type (winter 9 classes, summer 8; winter OA about 41.9%, honestly low because crop types overlap spectrally); winter and summer crops never share one model; 455 training / 340 strictly disjoint validation points; areas reported in feddan (1 feddan = 4200 m²), ha and km²; exports: CSV, GeoTIFF, classified PNG, printable report; algorithms include Random Forest (safest default), SVM, Gradient Boosting, MLP, k-NN, CART, Naive Bayes, Minimum Distance, Mahalanobis, K-Means, plus Compare-All / accuracy league; custom AOI via shapefile/GeoJSON/KML/CSV upload, drawing, or the built-in Borg El Arab boundary (595.73 km², 141,840.48 feddan); accounts require a verified e-mail or Google sign-in; the demo account is demo@terrax.app.",
    "Never invent the user's data. Only use the account context below; if it does not contain the answer, say so plainly.",
    "Account context: " + JSON.stringify({ name: user.name, org: user.org || "", email: user.email, emailVerified: !!user.email_verified, emailType: user.email_type || null, demo: user.email === "demo@terrax.app", language: lang || "en", currentView: view || "", savedRuns: runs }),
  ].join("\n");
}
module.exports = async function (req, res) {
  const ip = A.clientIp(req);
  try {
    const db = getPool(); await initSchema();
    const uid = authUser(req);
    if (!uid) return json(res, { ok: false, error: "AUTH" }, 401);
    const user = (await db.query("SELECT * FROM users WHERE id=$1", [uid])).rows[0];
    if (!user) return json(res, { ok: false, error: "AUTH" }, 401);
    if (!process.env.GROQ_API_KEY) return json(res, { ok: false, error: "CHAT_NOT_CONFIGURED" }, 503);
    const b = readBody(req);
    const message = String(b.message || "").trim().slice(0, 2000);
    if (!message) return json(res, { ok: false, error: "EMPTY_MESSAGE" }, 400);
    if (await A.recentCount(db, "chat", user.email, ip, 60) >= 40)
      return json(res, { ok: false, error: "RATE_LIMITED", retryAfterSec: 900 }, 429);
    const runs = (await db.query(
      "SELECT algorithm,season,year,mode,aoi_name,scheme,results,created_at FROM runs WHERE user_id=$1 ORDER BY created_at DESC LIMIT 8",
      [user.id])).rows.map(runSummary);
    const messages = [
      { role: "system", content: systemPrompt(user, runs, b.lang, b.view) },
      ...sanitizeHistory(b.history),
      { role: "user", content: message },
    ];
    const models = [process.env.GROQ_MODEL || "llama-3.3-70b-versatile", "llama-3.1-8b-instant", "openai/gpt-oss-120b"];
    let r = null, lastStatus = 0, lastBody = "";
    for (const model of [...new Set(models)]) {
      r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + process.env.GROQ_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ model, messages, temperature: 0.4, max_tokens: 700 }),
      });
      if (r.ok) break;
      lastStatus = r.status;
      lastBody = (await r.text().catch(() => "")).slice(0, 300);
      console.error("groq chat failed", model, lastStatus, lastBody);
      if (lastStatus !== 400 && lastStatus !== 404) break; // auth/rate errors won't heal by switching model
    }
    if (!r || !r.ok) return json(res, { ok: false, error: "CHAT_UPSTREAM", upstreamStatus: lastStatus }, 502);
    const j = await r.json();
    const reply = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (!reply) return json(res, { ok: false, error: "CHAT_UPSTREAM" }, 502);
    await A.recordAttempt(db, "chat", user.email, ip, true);
    return json(res, { ok: true, reply: String(reply).slice(0, 6000), user: publicUser(user) });
  } catch (e) { return json(res, { ok: false, error: "SERVER" }, 500); }
};
module.exports._test = { sanitizeHistory, runSummary, systemPrompt };
