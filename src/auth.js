/*
 * TerraX — auth.js
 * Sign-up / login / logout / session for the static build. Everything lives in this browser
 * (localStorage): there is no server, so this is a demonstration of the flow, not production security.
 * Passwords are never stored — only a salted, iterated SHA-256 digest.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.DVAuth = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var KEY_USERS = "dv_users", KEY_SESSION = "dv_session", ITER = 4096;
  var DEMO = { email: "demo@terrax.app", password: "TerraXDemo2026!", name: "Demo user", org: "" };

  // ------------------------------------------------------------------ SHA-256 (FIPS 180-4), pure JS
  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  var rotr = function (x, n) { return (x >>> n) | (x << (32 - n)); };

  /** SHA-256 digest of a byte array → 32-byte Uint8Array */
  function sha256Bytes(msg) {
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var l = msg.length, bitLen = l * 8, padded = new Uint8Array((((l + 8) >> 6) + 1) << 6);
    padded.set(msg);
    padded[l] = 0x80;
    var dv = new DataView(padded.buffer);
    dv.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000), false);
    dv.setUint32(padded.length - 4, bitLen >>> 0, false);
    var w = new Int32Array(64), a, b, c, d, e, f, g, h, t1, t2, S0, S1, i, s0, s1;
    for (var off = 0; off < padded.length; off += 64) {
      for (i = 0; i < 16; i++) w[i] = dv.getInt32(off + i * 4, false);
      for (; i < 64; i++) {
        s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
      }
      a = H[0]; b = H[1]; c = H[2]; d = H[3]; e = H[4]; f = H[5]; g = H[6]; h = H[7];
      for (i = 0; i < 64; i++) {
        S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
        S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    var out = new Uint8Array(32);
    for (i = 0; i < 8; i++) { out[i * 4] = H[i] >>> 24; out[i * 4 + 1] = (H[i] >>> 16) & 255; out[i * 4 + 2] = (H[i] >>> 8) & 255; out[i * 4 + 3] = H[i] & 255; }
    return out;
  }
  function toHex(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16);
    return s;
  }
  /** SHA-256 of a UTF-8 string → lowercase hex */
  function sha256(str) { return toHex(sha256Bytes(new TextEncoder().encode(str))); }

  /** Salted + iterated digest (the number of rounds is stored with the record). */
  function hashPassword(password, salt, iter) {
    var h = sha256(salt + ":" + password);
    for (var i = 1; i < (iter || ITER); i++) h = sha256(h + password);
    return h;
  }
  function randomHex(nBytes) {
    var bytes = new Uint8Array(nBytes);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (var i = 0; i < nBytes; i++) bytes[i] = Math.floor(Math.random() * 256);
    return toHex(bytes);
  }

  // ------------------------------------------------------------------ storage
  function store() {
    try { return typeof localStorage !== "undefined" ? localStorage : null; } catch (e) { return null; }
  }
  function readJSON(key) {
    var s = store();
    if (!s) return null;
    try { return JSON.parse(s.getItem(key) || "null"); } catch (e) { return null; }
  }
  function writeJSON(key, value) {
    var s = store();
    if (!s) return false;
    try { if (value == null) s.removeItem(key); else s.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }
  function loadUsers() { return readJSON(KEY_USERS) || []; }
  function saveUsers(users) { return writeJSON(KEY_USERS, users); }
  function publicUser(u) { return { id: u.id, name: u.name, email: u.email, org: u.org || "", emailVerified: !!u.emailVerified, emailType: u.emailType || null, provider: u.provider || "password", demo: u.email === DEMO.email, created: u.created }; }

  // ------------------------------------------------------------------ validation (mirrors api/_auth.js)
  var PERSONAL = { "gmail.com":1,"googlemail.com":1,"outlook.com":1,"hotmail.com":1,"live.com":1,"msn.com":1,"yahoo.com":1,"ymail.com":1,"icloud.com":1,"me.com":1,"mac.com":1,"aol.com":1,"proton.me":1,"protonmail.com":1,"gmx.com":1,"mail.com":1,"zoho.com":1,"yandex.com":1,"fastmail.com":1 };
  var DISPOSABLE = {};
  ("mailinator.com guerrillamail.com guerrillamail.net sharklasers.com grr.la pokemail.net spam4.me tempmail.com temp-mail.org temp-mail.io tempmailo.com 10minutemail.com 10minutemail.net yopmail.com yopmail.fr throwawaymail.com throwaway.email fakeinbox.com getnada.com nada.email maildrop.cc mailnesia.com mailcatch.com dispostable.com disposablemail.com emailondeck.com trashmail.com mytemp.email tempinbox.com inboxbear.com mohmal.com temporary-mail.net disposable.email mintemail.com").split(" ").forEach(function(d){DISPOSABLE[d]=1;});
  var BLOCKED = { "example.com":1,"example.org":1,"example.net":1,"example.edu":1,"test.com":1,"localhost":1,"invalid":1,"example":1,"test":1,"local":1,"internal":1 };
  var COMMON = {};
  ("password password1 password123 12345678 123456789 qwerty qwerty123 abc123 football monkey dragon master sunshine princess welcome shadow superman iloveyou letmein admin123 terrax egypt cairo ahmed mohamed hassan graduation student").split(" ").forEach(function(d){COMMON[d]=1;});
  function classifyDomain(domain){ return PERSONAL[domain] ? "personal" : "organizational"; }
  function isDisposable(domain){
    if (DISPOSABLE[domain]) return true;
    var parts=domain.split(".");
    for (var i=1;i<parts.length-1;i++) if (DISPOSABLE[parts.slice(i).join(".")]) return true;
    return /(^|[.-])(temp|temporary|disposable|throwaway|fake|trash|spam|guerrilla|mailinator|yopmail|10minute)([.-]|$)/.test(domain);
  }
  function validateEmail(raw){
    var email=String(raw||"").trim().toLowerCase();
    function bad(e){ return { ok:false, email:email, error:e||"EMAIL_FORMAT" }; }
    if (!email || email.length>254 || /\s/.test(email)) return bad();
    var at=email.lastIndexOf("@");
    if (at<1 || at!==email.indexOf("@")) return bad();
    var local=email.slice(0,at), domain=email.slice(at+1);
    if (local.length>64 || domain.length<4 || domain.length>253) return bad();
    if (!/^[a-z0-9!#$%&'*+\-/=?^_`{|}~.]+$/.test(local)) return bad();
    if (local.charAt(0)==="." || local.endsWith(".") || local.indexOf("..")>=0) return bad();
    if (!/^[a-z0-9.-]+$/.test(domain) || domain.charAt(0)==="." || domain.endsWith(".") || domain.indexOf("..")>=0) return bad();
    var labels=domain.split(".");
    if (labels.length<2) return bad();
    for (var i=0;i<labels.length;i++){ var l=labels[i]; if(!l||l.length>63||l.charAt(0)==="-"||l.endsWith("-")||!/^[a-z0-9-]+$/.test(l)) return bad(); }
    var tld=labels[labels.length-1];
    if (!/^[a-z]{2,24}$/.test(tld)) return bad();
    if (BLOCKED[domain]||BLOCKED[tld]||labels.indexOf("example")>=0||labels.indexOf("localhost")>=0||labels.indexOf("invalid")>=0) return bad("EMAIL_BLOCKED_DOMAIN");
    if (isDisposable(domain)) return bad("EMAIL_DISPOSABLE");
    return { ok:true, email:email, local:local, domain:domain, type:classifyDomain(domain) };
  }
  function passwordIssues(pw, ctx){
    pw=String(pw||""); ctx=ctx||{}; var issues=[];
    if (pw.length<10) issues.push("length");
    if (pw.length>128) issues.push("tooLong");
    var classes=[/[a-z]/,/[A-Z]/,/[0-9]/,/[^A-Za-z0-9]/].filter(function(r){return r.test(pw);}).length;
    if (classes<3) issues.push("classes");
    var low=pw.toLowerCase();
    if (COMMON[low]||COMMON[low.replace(/[^a-z0-9]/g,"")]) issues.push("common");
    var local=String(ctx.email||"").split("@")[0].toLowerCase();
    if (local&&local.length>=4&&low.indexOf(local)>=0) issues.push("containsEmail");
    String(ctx.name||"").toLowerCase().split(/[^a-z\u0600-\u06ff]+/).forEach(function(p){ if(p.length>=4&&low.indexOf(p)>=0&&issues.indexOf("containsName")<0) issues.push("containsName"); });
    return issues;
  }
  function validate(form) {
    var errors = {};
    var name = String(form.name || "").trim().replace(/\s+/g," "), emailRaw = String(form.email || ""), pw = String(form.password || "");
    var org = String(form.org || "").trim().replace(/\s+/g," ");
    if (name.length < 2 || name.length > 60 || !/[A-Za-z\u0600-\u06ff]/.test(name) || /[<>{}\\]/.test(name)) errors.name = "NAME";
    if (org.length > 80 || /[<>{}\\]/.test(org)) errors.org = "ORG";
    var em = validateEmail(emailRaw);
    if (!em.ok) errors.email = em.error;
    var issues = passwordIssues(pw, { email: em.email, name: name });
    if (issues.length) errors.password = "PASSWORD_WEAK";
    if (form.confirm != null && form.confirm !== pw) errors.confirm = "CONFIRM";
    return { ok: !Object.keys(errors).length, errors: errors, name: name, email: em.email, domain: em.domain, emailType: em.type, org: org, password: pw, passwordIssues: issues };
  }

  // ------------------------------------------------------------------ API
  function createAccount(form, internalDemo) {
    var v = validate(form);
    if (!internalDemo) return { ok: false, error: "EMAIL_VERIFICATION_REQUIRED", errors: v.errors, passwordIssues: v.passwordIssues };
    if (v.email !== DEMO.email) return { ok: false, error: "INVALID", errors: v.errors };
    var users = loadUsers();
    for (var i = 0; i < users.length; i++) if (users[i].email === v.email) return { ok: false, error: "EMAIL_TAKEN", errors: { email: "EMAIL_TAKEN" } };
    var salt = randomHex(16), now = new Date().toISOString();
    var user = { id: randomHex(8), name: v.name, email: v.email, org: v.org, emailVerified: !!internalDemo, emailType: v.emailType, provider: internalDemo ? "demo" : "password", salt: salt, hash: hashPassword(v.password, salt), iter: ITER, created: now };
    users.push(user);
    if (!saveUsers(users)) return { ok: false, error: "STORAGE" };
    return { ok: true, user: publicUser(user) };
  }
  function login(email, password) {
    email = String(email || "").trim().toLowerCase();
    var users = loadUsers(), u = null;
    for (var i = 0; i < users.length; i++) if (users[i].email === email) u = users[i];
    if (email !== DEMO.email) return { ok: false, error: "EMAIL_NOT_VERIFIED", needsVerification: true, email: email };
    if (!u || u.hash !== hashPassword(String(password || ""), u.salt, u.iter)) return { ok: false, error: "BAD_CREDENTIALS" };
    var session = { token: randomHex(16), userId: u.id, email: u.email, name: u.name, org: u.org || "", since: new Date().toISOString() };
    if (!writeJSON(KEY_SESSION, session)) return { ok: false, error: "STORAGE" };
    return { ok: true, user: publicUser(u), session: session };
  }
  function logout() { writeJSON(KEY_SESSION, null); }
  function session() {
    var s = readJSON(KEY_SESSION);
    if (!s || !s.userId) return null;
    var users = loadUsers();
    for (var i = 0; i < users.length; i++) if (users[i].id === s.userId) return s;
    return null;
  }
  /** The demo account exists so a visitor can look around without signing up. */
  function ensureDemo() {
    var users = loadUsers();
    for (var i = 0; i < users.length; i++) if (users[i].email === DEMO.email) return { ok: true, user: publicUser(users[i]), created: false };
    var r = createAccount({ name: DEMO.name, email: DEMO.email, password: DEMO.password, org: DEMO.org }, true);
    if (r.ok) r.created = true;
    return r;
  }
  /** Number of accounts stored in this browser (for the tests). */
  function count() { return loadUsers().length; }

  return {
    signup: createAccount, login: login, logout: logout, session: session, ensureDemo: ensureDemo, count: count,
    sha256: sha256, hashPassword: hashPassword, validate: validate, validateEmail: validateEmail, passwordIssues: passwordIssues, DEMO: DEMO, KEYS: { users: KEY_USERS, session: KEY_SESSION }
  };
});
