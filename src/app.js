/*
 * TerraX — app.js
 * The single-page front end: hash routing, landing-page widgets, the demo auth flow,
 * the workspace (shapefile upload, drawing, the preview classification, feddan results),
 * and the static Algorithms / Data-upload / Guide pages.
 *
 * Everything class-map-shaped here is the PREVIEW adapter (DVBackend): an illustrative
 * pattern built from the season's classes and their regional weights. Real classification
 * happens on the Earth Engine engine; swap this adapter for your run endpoint.
 */
(function () {
  "use strict";

  var I = window.DVI18N, D = window.DVData, G = window.DVGeo, A = window.DVAuth;
  var S = window.DVSrv;   // server adapter (deployed build); undefined in the pure-local single file
  var KEY_PREFS = "dv_prefs";

  // ---------------------------------------------------------------- state
  var state = {
    lang: I.lang(),
    scheme: I.DEFAULT_SCHEME,   // "general" = Level 1 land cover, "crops" = Level 2 crop type
    season: I.DEFAULT_SEASON,
    year: I.DEFAULT_YEAR,
    customFrom: null,           // custom date range (season === "custom")
    customTo: null,
    algorithm: I.DEFAULT_ALGORITHM,
    params: I.defaults(),
    aoi: null,        // { kind, name, fc, areaM2, parcels:[{name, areaM2}], crsLabel, warnings, encoding }
    samples: [],
    results: null,
    secondUnit: "km2",
    drawing: null,    // { mode:"poly"|"rect", points:[], first }
    picking: false,
    layers: { overlay: true, gt: false, aoi: true, ab: false },
    abSplit: 50,      // A/B wipe position (percent)
    gee: { checked: false, live: false, demoConfirmed: false, unsure: false, url: null }  // real Earth Engine backend on the server
  };
  // Indicative Egyptian agronomy per class code (tons/feddan, m³/feddan) —
  // PLANNING figures for the decision-support panel, labelled as indicative
  // in the UI; not measurements. Medicinal plants are too heterogeneous to
  // carry a figure and are omitted on purpose.
  var CROP_DSS = {
    WHT: { yieldTFed: 2.8, waterM3Fed: 1900 }, MZE: { yieldTFed: 3.2, waterM3Fed: 3100 },
    POT: { yieldTFed: 11, waterM3Fed: 3000 }, BET: { yieldTFed: 20, waterM3Fed: 3300 },
    VEG: { yieldTFed: 10, waterM3Fed: 3000 }, CIT: { yieldTFed: 10, waterM3Fed: 5500 },
    GRP: { yieldTFed: 8, waterM3Fed: 4500 }
  };
  try { var p = JSON.parse(localStorage.getItem(KEY_PREFS) || "{}"); if (p) { ["scheme","season","year","algorithm","secondUnit"].forEach(function (k) { if (p[k] != null) state[k] = p[k]; }); if (p.params) state.params = p.params; if (p.customFrom) state.customFrom = p.customFrom; if (p.customTo) state.customTo = p.customTo; } } catch (e) { /* ignore */ }
  if (state.season === "custom" && !(state.customFrom && state.customTo)) state.season = I.DEFAULT_SEASON;
  function savePrefs() {
    try { localStorage.setItem(KEY_PREFS, JSON.stringify({ scheme: state.scheme, season: state.season, year: state.year, algorithm: state.algorithm, params: state.params, secondUnit: state.secondUnit, customFrom: state.customFrom, customTo: state.customTo })); } catch (e) { /* ignore */ }
  }
  var $ = function (sel) { return document.querySelector(sel); };
  var $$ = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };

  // ---------------------------------------------------------------- scheme / period helpers
  /** the run's scheme: "general" (Level 1) or "crops" (Level 2) */
  function currentScheme() { return state.scheme === "crops" ? "crops" : "general"; }
  /** season family of the selected period (presets carry theirs; custom detects) */
  function currentFamily() { return I.seasonFamily(state.season, state.customFrom, state.customTo); }
  /** the period the engine resolves for the current selection */
  function currentPeriod() {
    if (state.season === "custom") return { dateFrom: state.customFrom, dateTo: state.customTo };
    return I.period(state.season, state.year);
  }
  /** classes of the current scheme that compete in the current season family */
  function currentActiveClasses() { return I.activeClasses(currentScheme(), currentFamily()); }
  function classById(id, scheme) { return I.classById(id, scheme == null ? currentScheme() : scheme); }
  /** manual sample points keep their own scheme's ids — resolve the class for
   *  display from either level (crop ids are valid at Level 2, 1–4 at Level 1) */
  function sampleClass(id) { return I.classById(id, currentScheme()) || I.classById(id, currentScheme() === "crops" ? "general" : "crops"); }
  /** class display name in the active language */
  function className(c) { return c ? (state.lang === "ar" ? c.ar : c.en) : ""; }
  /** map a crop-type class id to the current scheme (Level 1 rolls crops up) */
  function mapClassId(id) {
    if (currentScheme() !== "general") return id;
    var crops = I.classesOf("crops");
    for (var i = 0; i < crops.length; i++) if (crops[i].id === id) {
      // crop ids 1..8 are cropland (4); 9/10/11 map to bare/urban/water (3/2/1)
      if (id >= 9) return ({ 9: 3, 10: 2, 11: 1 })[id];
      return 4;
    }
    return id;
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var t = function (path, vars) { return I.t(path, vars); };
  var fmt = I.fmt;
  var feddan = function (m2, digits) { return fmt(G.m2ToFeddan(m2), digits == null ? 2 : digits); };

  // ---------------------------------------------------------------- toasts
  var toastTimer = null;
  function toast(msg, isErr) {
    var node = $("#toast"); if (!node) return;
    node.textContent = msg;
    node.classList.toggle("is-err", !!isErr);
    node.classList.add("is-on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { node.classList.remove("is-on"); }, 3600);
  }

  // ---------------------------------------------------------------- routing
  var VIEWS = ["home", "login", "signup", "workspace", "algorithms", "upload", "guide", "about", "help", "settings"];
  function route() {
    var h = (location.hash || "#/").replace(/^#\/?/, "");
    var name = h.split("?")[0].split("/")[0] || "home";
    if (VIEWS.indexOf(name) < 0) name = "home";
    var next = null;
    if (name === "login" || name === "signup") {
      if (authSession()) next = "workspace";
    } else if (name === "workspace" || name === "upload") {
      if (!authSession()) { next = "login"; try { sessionStorage.setItem("dv_next", "#/" + h); } catch (e) { /* ignore */ } }
    }
    if (next) { location.hash = "#/" + next; return; }
    VIEWS.forEach(function (v) { var node = $("#view-" + v); if (node) node.classList.toggle("is-on", v === name); });
    document.body.classList.toggle("is-workspace", name === "workspace");
    if (name === "workspace") onWorkspaceEnter();
    if (name === "about" || name === "help" || name === "settings") renderTxPages();
    var links = $$("#nav-links a");
    links.forEach(function (a) { a.classList.toggle("is-active", a.getAttribute("href") === "#/" + name || (name === "home" && a.getAttribute("href") === "#/")); });
    $("#nav-drawer").classList.remove("is-open");
    $("#menu-btn").classList.remove("is-open");
    $("#menu-btn").setAttribute("aria-expanded", "false");
    window.scrollTo(0, 0);
    document.title = t("meta.title");
  }
  window.addEventListener("hashchange", route);

  // ---------------------------------------------------------------- i18n application
  function applyTranslations() {
    document.documentElement.lang = state.lang;
    document.documentElement.dir = I.dir();
    $$("[data-i18n]").forEach(function (node) {
      var key = node.getAttribute("data-i18n");
      var v = t(key);
      if (v && v !== key) node.textContent = v;
    });
    $$("[data-i18n-ph]").forEach(function (node) { node.placeholder = t(node.getAttribute("data-i18n-ph")); });
    $$("[data-i18n-aria]").forEach(function (node) { node.setAttribute("aria-label", t(node.getAttribute("data-i18n-aria"))); });
    $$("[data-i18n-title]").forEach(function (node) { node.title = t(node.getAttribute("data-i18n-title")); });
    $$("[data-i18n-alt]").forEach(function (node) { node.alt = t(node.getAttribute("data-i18n-alt")); });
    var langBtn = $("#lang-btn"); if (langBtn) langBtn.textContent = t("nav.langLabel");
    document.title = t("meta.title");
  }

  // ---------------------------------------------------------------- home: dynamic lists
  function renderHome() {
    // hero stats
    var stats = $("#hero-stats"); stats.innerHTML = "";
    t("home.stats").forEach(function (s) {
      var d = el("div", "stat");
      d.appendChild(el("span", "stat-value num", s.value));
      d.appendChild(el("span", "stat-label", s.label));
      d.appendChild(el("span", "stat-text", s.text));
      stats.appendChild(d);
    });
    $("#hero-feddan").textContent = "141,840.48"; // exact geodesic area of digitized polygon (static, per identity spec)

    // carousel: the same five photos, crossfading under the caption block
    var slides = t("home.slides"), total = slides.length;
    var IMGS = ["c_space", "c_drone", "c_tablet", "c_wheat", "c_rice"];
    var stage = $("#carousel-stage"), texts = $("#carousel-texts"), thumbs = $("#carousel-thumbs");
    stage.innerHTML = ""; texts.innerHTML = ""; thumbs.innerHTML = "";
    slides.forEach(function (s, i) {
      var sl = el("div", "slide" + (i === 0 ? " is-on" : ""));
      var img = el("img"); img.dataset.img = IMGS[i]; img.alt = t("home.slideAlt", { n: i + 1, total: total });
      sl.appendChild(img); stage.appendChild(sl);
      var tx = el("div", "carousel-text" + (i === 0 ? " is-on" : ""));
      tx.appendChild(el("span", "carousel-kicker", s.kicker));
      tx.appendChild(el("h3", null, s.title));
      tx.appendChild(el("p", null, s.text));
      texts.appendChild(tx);
      var th = el("button", "thumb" + (i === 0 ? " is-on" : ""));
      th.type = "button"; th.setAttribute("aria-label", t("home.slideAlt", { n: i + 1, total: total }));
      var ti = el("img"); ti.dataset.img = IMGS[i]; ti.alt = "";
      th.appendChild(ti); thumbs.appendChild(th);
    });
    var current = 0, timer = null;
    function show(i) {
      current = (i + slides.length) % slides.length;
      $$("#carousel-stage .slide").forEach(function (n, k) { n.classList.toggle("is-on", k === current); });
      $$("#carousel-texts .carousel-text").forEach(function (n, k) { n.classList.toggle("is-on", k === current); });
      $$("#carousel-thumbs .thumb").forEach(function (n, k) { n.classList.toggle("is-on", k === current); });
      $("#carousel-page").textContent = t("common.pages", { n: current + 1, total: slides.length });
    }
    function restart() {
      clearInterval(timer);
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) timer = setInterval(function () { show(current + 1); }, 6000);
    }
    thumbs.addEventListener("click", function (ev) { var b = ev.target.closest(".thumb"); if (b) { show(Array.prototype.indexOf.call(thumbs.children, b)); restart(); } });
    $("#carousel-prev").addEventListener("click", function () { show(current - 1); restart(); });
    $("#carousel-next").addEventListener("click", function () { show(current + 1); restart(); });
    var carousel = $("#carousel");
    carousel.addEventListener("mouseenter", function () { clearInterval(timer); });
    carousel.addEventListener("mouseleave", restart);
    show(0); restart();

    // product cards
    var items = t("home.product.items");
    var IMGS_P = ["p_laptop", "p_mosaic", "p_desert", "c_tablet"];
    var row = $("#product-row"); row.innerHTML = "";
    items.forEach(function (it, i) {
      var card = el("article", "product-card");
      var img = el("img"); img.dataset.img = IMGS_P[i]; img.alt = it.title; img.loading = "lazy";
      card.appendChild(img);
      var cap = el("div", "product-caption");
      cap.appendChild(el("h3", null, it.title));
      cap.appendChild(el("p", null, it.text));
      card.appendChild(cap);
      row.appendChild(card);
    });
    $("#product-watermark").textContent = t("home.product.watermark");
    $("#product-prev").addEventListener("click", function () { row.scrollBy({ left: (I.dir() === "rtl" ? 1 : -1) * row.clientWidth * 0.7, behavior: "smooth" }); });
    $("#product-next").addEventListener("click", function () { row.scrollBy({ left: (I.dir() === "rtl" ? -1 : 1) * row.clientWidth * 0.7, behavior: "smooth" }); });

    // feature tiles
    var fitems = t("home.features.items");
    var ICONS = [
      '<path d="M12 15V3M7 8l5-5 5 5"></path><path d="M4 15v4a2 2 0 002 2h12a2 2 0 002-2v-4"></path>',
      '<path d="M3 9l9-6 9 6v6l-9 6-9-6z"></path><path d="M3 9l9 6 9-6M12 15v9"></path>',
      '<rect x="4" y="3" width="16" height="18" rx="2"></rect><path d="M8 7h8M8 12h8M8 17h5"></path>',
      '<circle cx="12" cy="12" r="3"></circle><circle cx="5" cy="6" r="2"></circle><circle cx="19" cy="6" r="2"></circle><circle cx="5" cy="18" r="2"></circle><circle cx="19" cy="18" r="2"></circle><path d="M7 7l3 3M17 7l-3 3M7 17l3-3M17 17l-3-3"></path>'
    ];
    var grid = $("#feature-grid"); grid.innerHTML = "";
    fitems.forEach(function (it, i) {
      var tile = el("article", "tile reveal");
      var ic = el("span", "icon-tile");
      ic.innerHTML = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[i] + '</svg>';
      tile.appendChild(ic);
      tile.appendChild(el("h3", null, it.title));
      tile.appendChild(el("p", null, it.text));
      grid.appendChild(tile);
    });

    // steps
    var steps = $("#steps"); steps.innerHTML = "";
    t("home.steps.items").forEach(function (s, i) {
      var d = el("article", "step reveal");
      d.appendChild(el("span", "step-num num", String(i + 1)));
      d.appendChild(el("h3", null, s.title));
      d.appendChild(el("p", null, s.text));
      steps.appendChild(d);
    });
    $("#sample-text").textContent = t("ws.sample.text", { area: feddan(D.BOURJ.areaM2) });
    assignImages();
  }

  function assignImages() {
    $$("img[data-img]").forEach(function (img) {
      var name = img.getAttribute("data-img");
      if (window.DVIMG && window.DVIMG[name]) img.src = window.DVIMG[name];
    });
  }

  // ---------------------------------------------------------------- reveal on scroll
  function observeReveals() {
    if (!("IntersectionObserver" in window)) { $$(".reveal").forEach(function (n) { n.classList.add("is-in"); }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("is-in"); io.unobserve(en.target); } });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.05 });
    $$(".reveal").forEach(function (n) { if (!n.classList.contains("is-in")) io.observe(n); });
  }

  // ---------------------------------------------------------------- auth UI
  function renderNavAuth() {
    var nu = $("#tx2-nav-user"); if (nu) nu.hidden = !!authSession();
    var box = $("#nav-auth"); box.innerHTML = "";
    var langBtn = el("button", "lang-btn");
    langBtn.id = "lang-btn"; langBtn.type = "button"; langBtn.textContent = t("nav.langLabel");
    langBtn.setAttribute("aria-label", t("nav.langLabel"));
    langBtn.addEventListener("click", toggleLang);
    box.appendChild(langBtn);
    var sess = authSession();
    if (!sess) {
      var a1 = el("a", "btn btn-ghost", t("nav.login")); a1.href = "#/login"; box.appendChild(a1);
      var a2 = el("a", "btn btn-lime", t("nav.getStarted")); a2.href = "#/signup"; box.appendChild(a2);
    } else {
      var acc = el("div", "account");
      var btn = el("button", "account-btn");
      btn.id = "account-btn";
      btn.type = "button";
      var av = el("span", "avatar", (sess.name || sess.email || "?").trim().charAt(0).toUpperCase() || "?");
      var nm = el("span", null, (sess.name || sess.email).split("@")[0]);
      btn.appendChild(av); btn.appendChild(nm);
      btn.setAttribute("aria-expanded", "false");
      var menu = el("div", "account-menu"); menu.hidden = true;
      var who = el("div", "who");
      var b = el("b", null, sess.name || ""); var em = el("span", null, sess.email || "");
      who.appendChild(b); who.appendChild(em);
      if (sess.org) who.appendChild(el("span", null, sess.org));
      menu.appendChild(who);
      var out = el("button", "btn btn-ghost btn-sm", t("nav.logout"));
      out.type = "button";
      out.addEventListener("click", function () { authLogout(); toast(t("common.toasts.loggedOut")); renderNavAuth(); route(); });
      menu.appendChild(out);
      btn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        menu.hidden = !menu.hidden;
        btn.setAttribute("aria-expanded", String(!menu.hidden));
      });
      document.addEventListener("click", function () { if (!menu.hidden) { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); } });
      acc.appendChild(btn); acc.appendChild(menu);
      box.appendChild(acc);
    }
  }

  function toggleLang() {
    state.lang = state.lang === "ar" ? "en" : "ar";
    I.setLang(state.lang);
    applyTranslations();
    renderNavAuth(); renderHome(); renderWorkspaceChrome(); renderAlgorithmPage(); renderUploadPage(); renderGuidePage(); renderTxPages(); applyModeBadge();
    observeReveals();   // re-rendered .reveal nodes are new elements — observe them again
    toast(state.lang === "ar" ? "تم التبديل إلى العربية" : "Switched to English");
  }

  // ---------------------------------------------------------------- async auth (server, with local fallback)
  // Wraps DVSrv so the rest of app.js keeps calling login/signup/demo/logout/session synchronously:
  // the forms disable their submit button while the promise settles.
  function authLogin(email, password) {
    if (!S) { var r = A.login(email, password); return Promise.resolve(r); }
    return S.login(email, password);
  }
  function authSignup(form) {
    if (!S) { var r = A.signup(form); return Promise.resolve(r); }
    return S.signup(form);
  }
  function authDemo() {
    if (!S) { A.ensureDemo(); var r = A.login(A.DEMO.email, A.DEMO.password); return Promise.resolve(r); }
    return S.demo();
  }
  function authLogout() {
    if (S) S.logout(); else A.logout();
  }
  function authSession() {
    return S ? S.session() : A.session();
  }
  function isServerAuth() { return !!(S && S.isServer && S.isServer()); }

  // ---------------------------------------------------------------- auth forms
  function fieldError(form, key, msg) {
    var node = form.querySelector('[data-err="' + key + '"]');
    if (node) node.textContent = msg || "";
    var input = form.querySelector('[name="' + key + '"]');
    if (input) input.closest(".field").classList.toggle("has-err", !!msg);
  }
  function clearErrors(form) { $$("#" + form.id + " .field").forEach(function (f) { f.classList.remove("has-err"); }); $$("[data-err]").forEach(function (n) { n.textContent = ""; }); var fe = form.querySelector(".form-err"); if (fe) fe.hidden = true; }
  function formError(form, msg) { var fe = form.querySelector(".form-err"); if (fe) { fe.textContent = msg; fe.hidden = false; } }

  function authErrText(code) {
    var k = "tx.authx.err" + code;
    var v = t(k);
    return v !== k ? v : t("common.unknownError", { code: code || "?" });
  }
  var verifyState = { email: "", timer: null };
  function showVerify(panelId, formId, email, resendAfterSec) {
    verifyState.email = email;
    var panel = $(panelId), form = $(formId);
    if (!panel) return;
    if (form) form.hidden = true;
    panel.hidden = false;
    panel.querySelector(".verify-text").textContent = t("tx.authx.verifyText", { email: email });
    var err = panel.querySelector(".verify-err"); err.hidden = true;
    var codeInput = panel.querySelector(".verify-code"); codeInput.value = "";
    startResendCountdown(panel, resendAfterSec == null ? 60 : resendAfterSec);
    setTimeout(function () { codeInput.focus(); }, 60);
  }
  function startResendCountdown(panel, sec) {
    var btn = panel.querySelector(".verify-resend");
    clearInterval(verifyState.timer);
    var left = Math.max(0, Math.round(sec || 0));
    function paint() {
      btn.disabled = left > 0;
      btn.textContent = left > 0 ? t("tx.authx.resendIn", { s: left }) : t("tx.authx.resend");
    }
    paint();
    if (left > 0) verifyState.timer = setInterval(function () { left--; paint(); if (left <= 0) clearInterval(verifyState.timer); }, 1000);
  }
  function wireVerifyPanel(panelId, formId) {
    var panel = $(panelId); if (!panel) return;
    panel.querySelector(".verify-btn").addEventListener("click", function () {
      var btn = this; btn.disabled = true;
      var code = panel.querySelector(".verify-code").value.trim();
      var done = function (res) {
        btn.disabled = false;
        if (res.ok) { panel.hidden = true; var f = $(formId); if (f) f.hidden = false; afterLogin(t("common.toasts.signedUp", { name: res.user.name })); }
        else { var e = panel.querySelector(".verify-err"); e.textContent = authErrText(res.error); e.hidden = false; }
      };
      if (S && S.verify) S.verify(verifyState.email, code).then(done);
      else done({ ok: false, error: "EMAIL_VERIFICATION_REQUIRED" });
    });
    panel.querySelector(".verify-resend").addEventListener("click", function () {
      var btn = this; btn.disabled = true;
      var done = function (res) {
        if (res.ok) { toast(t("tx.authx.codeSent")); startResendCountdown(panel, res.resendAfterSec == null ? 60 : res.resendAfterSec); }
        else { var e = panel.querySelector(".verify-err"); e.textContent = authErrText(res.error); e.hidden = false; startResendCountdown(panel, res.resendAfterSec || 0); }
      };
      if (S && S.resend) S.resend(verifyState.email).then(done);
      else done({ ok: false, error: "EMAIL_VERIFICATION_REQUIRED" });
    });
    panel.querySelector(".verify-code").addEventListener("input", function () { this.value = this.value.replace(/[^0-9]/g, "").slice(0, 6); });
  }
  var googleLoaded = false;
  function initGoogleButtons() {
    if (!S || !S.authConfig || googleLoaded) return;
    S.authConfig().then(function (cfg) {
      if (!cfg || !cfg.googleClientId) return;
      googleLoaded = true;
      var sc = document.createElement("script");
      sc.src = "https://accounts.google.com/gsi/client"; sc.async = true; sc.defer = true;
      sc.onload = function () {
        if (!window.google || !google.accounts) return;
        google.accounts.id.initialize({ client_id: cfg.googleClientId, callback: function (resp) {
          S.google(resp.credential).then(function (res) {
            if (res.ok) afterLogin(t("common.toasts.welcomed", { name: res.user.name }));
            else toast(authErrText(res.error), true);
          });
        }});
        ["#google-login", "#google-signup"].forEach(function (sel) {
          var slot = $(sel); if (!slot) return;
          slot.hidden = false; slot.innerHTML = "";
          google.accounts.id.renderButton(slot, { theme: "outline", size: "large", width: 320, text: "continue_with", locale: state.lang === "ar" ? "ar" : "en" });
        });
      };
      document.head.appendChild(sc);
    });
  }
  var chatHistory = [];
  function initChat() {
    var fab = $("#tx-chat-fab"), panel = $("#tx-chat-panel");
    if (!fab || !panel || fab.dataset.done) return;
    fab.dataset.done = "1";
    var msgs = $("#tx-chat-msgs");
    function bubble(text, who) {
      var d = el("div", "tx-chat-msg " + who, text);
      msgs.appendChild(d); msgs.scrollTop = msgs.scrollHeight;
      return d;
    }
    function greet() {
      if (msgs.children.length) return;
      var sess = authSession();
      bubble(sess ? t("tx.authx.chatHello", { name: sess.name || sess.email }) : t("tx.authx.chatLogin"), "bot");
    }
    fab.addEventListener("click", function () {
      panel.hidden = !panel.hidden;
      fab.setAttribute("aria-expanded", String(!panel.hidden));
      if (!panel.hidden) { greet(); $("#tx-chat-input").focus(); }
    });
    $("#tx-chat-close").addEventListener("click", function () { panel.hidden = true; fab.setAttribute("aria-expanded", "false"); });
    function send(text) {
      text = String(text || "").trim().slice(0, 2000);
      if (!text) return;
      bubble(text, "me");
      var sess = authSession();
      if (!sess || !S || !S.chat) { bubble(t("tx.authx.chatLogin"), "bot"); return; }
      var wait = bubble("…", "bot");
      S.chat(text, chatHistory, state.lang, state.view || location.hash).then(function (res) {
        if (res.ok) {
          wait.textContent = res.reply;
          chatHistory.push({ role: "user", content: text }, { role: "assistant", content: res.reply });
          chatHistory = chatHistory.slice(-10);
        } else {
          wait.textContent = res.error === "CHAT_NOT_CONFIGURED" ? t("tx.authx.chatNotConfigured")
            : res.error === "AUTH" ? t("tx.authx.chatLogin") : t("tx.authx.chatError");
        }
        msgs.scrollTop = msgs.scrollHeight;
      });
    }
    $("#tx-chat-form").addEventListener("submit", function (ev) {
      ev.preventDefault();
      var input = $("#tx-chat-input");
      send(input.value); input.value = "";
    });
    $$("#tx-chat-chips [data-chat-chip]").forEach(function (chip) {
      chip.addEventListener("click", function () { send(chip.textContent.trim()); });
    });
  }
  function initAuthForms() {
    $("#demo-email").textContent = A.DEMO.email;
    $("#demo-password").textContent = A.DEMO.password;
    wireVerifyPanel("#login-verify", "#login-form");
    wireVerifyPanel("#signup-verify", "#signup-form");
    initGoogleButtons();

    var lf = $("#login-form");
    lf.addEventListener("submit", function (ev) {
      ev.preventDefault(); clearErrors(lf);
      var email = $("#login-email").value.trim(), password = $("#login-password").value;
      var bad = false;
      if (!email) { fieldError(lf, "email", t("login.required")); bad = true; }
      if (!password) { fieldError(lf, "password", t("login.required")); bad = true; }
      if (bad) return;
      var submitBtn = lf.querySelector("button[type=submit]");
      submitBtn.disabled = true;
      authLogin(email, password).then(function (res) {
        submitBtn.disabled = false;
        if (res.ok) afterLogin(t("common.toasts.welcomed", { name: res.user.name || res.user.email }));
        else if (res.error === "EMAIL_NOT_VERIFIED" || res.needsVerification) {
          formError(lf, authErrText("EMAIL_NOT_VERIFIED"));
          showVerify("#login-verify", "#login-form", res.email || email, 0);
          if (S && S.resend) S.resend(res.email || email).then(function (r) {
            var panel = $("#login-verify");
            if (r.ok) startResendCountdown(panel, r.resendAfterSec == null ? 60 : r.resendAfterSec);
            else if (r.error !== "RATE_LIMITED") { var e = panel.querySelector(".verify-err"); e.textContent = authErrText(r.error); e.hidden = false; }
          });
        }
        else if (res.error === "BAD_CREDENTIALS") formError(lf, t("login.error.BAD_CREDENTIALS"));
        else formError(lf, authErrText(res.error));
      });
    });
    $("#demo-btn").addEventListener("click", function () {
      var btn = $("#demo-btn"); btn.disabled = true;
      authDemo().then(function (res) {
        btn.disabled = false;
        if (res.ok) afterLogin(t("common.toasts.welcomed", { name: res.user.name }));
        else toast(t("common.error"), true);
      });
    });

    // live email-type hint + password checklist/meter
    var emailInput = $("#su-email"), pwInput = $("#su-password");
    function paintEmailType() {
      var hint = $("#su-email-type"); if (!hint) return;
      var em = A.validateEmail(emailInput.value);
      hint.textContent = !emailInput.value.trim() ? "" : em.ok ? t(em.type === "organizational" ? "tx.authx.emailOrg" : "tx.authx.emailPersonal") : authErrText(em.error);
      hint.classList.toggle("is-bad", !!emailInput.value.trim() && !em.ok);
    }
    function paintPassword() {
      var pw = pwInput.value;
      var issues = A.passwordIssues(pw, { email: emailInput.value, name: $("#su-name").value });
      var rules = { length: issues.indexOf("length") < 0 && issues.indexOf("tooLong") < 0,
        classes: issues.indexOf("classes") < 0,
        common: issues.indexOf("common") < 0 && issues.indexOf("containsEmail") < 0 && issues.indexOf("containsName") < 0 };
      $$("#pw-checklist li").forEach(function (li) { li.classList.toggle("is-ok", !!rules[li.getAttribute("data-rule")]); });
      var score = (rules.length ? 1 : 0) + (rules.classes ? 1 : 0) + (rules.common ? 1 : 0) + (pw.length >= 14 ? 1 : 0);
      var fill = $("#pw-meter-fill");
      if (fill) { fill.style.width = (pw ? Math.max(12, score * 25) : 0) + "%"; fill.className = score >= 3 ? "is-strong" : score === 2 ? "is-fair" : "is-weak"; }
      var lab = $("#pw-strength-label");
      if (lab) lab.textContent = pw ? t(score >= 3 ? "tx.authx.strengthStrong" : score === 2 ? "tx.authx.strengthFair" : "tx.authx.strengthWeak") : "";
    }
    emailInput.addEventListener("input", paintEmailType);
    pwInput.addEventListener("input", paintPassword);
    $("#su-name").addEventListener("input", paintPassword);

    var sf = $("#signup-form");
    sf.addEventListener("submit", function (ev) {
      ev.preventDefault(); clearErrors(sf);
      var name = $("#su-name").value.trim(), org = $("#su-org").value.trim();
      var email = $("#su-email").value.trim(), password = $("#su-password").value, confirm = $("#su-confirm").value;
      var submitBtn = sf.querySelector("button[type=submit]");
      submitBtn.disabled = true;
      authSignup({ name: name, email: email, password: password, org: org, confirm: confirm }).then(function (res) {
        submitBtn.disabled = false;
        if (res.ok && res.needsVerification) showVerify("#signup-verify", "#signup-form", res.email || email, res.resendAfterSec);
        else if (res.ok && res.session) afterLogin(t("common.toasts.signedUp", { name: res.user.name }));
        else if (res.errors && Object.keys(res.errors).length) {
          Object.keys(res.errors).forEach(function (k) {
            var code = res.errors[k];
            fieldError(sf, k, k === "email" ? authErrText(code) : k === "password" ? authErrText("PASSWORD_WEAK") : t("signup.error." + k));
          });
          if (res.error === "EMAIL_TAKEN") formError(sf, t("signup.error.EMAIL_TAKEN"));
        } else formError(sf, authErrText(res.error));
      });
    });
  }
  /** pull the user's recent live runs into the client cache (and the compare
   *  table) — switching to an already-computed combination is instant even
   *  right after login. Bounded: last 6 live runs, small AOIs only. */
  var runCacheHydrated = false;
  function hydrateRunCache() {
    if (runCacheHydrated || !S || !S.isServer()) return;
    runCacheHydrated = true;
    S.listRuns().then(function (r) {
      if (!r || !r.ok || !r.runs) return;
      var live = r.runs.filter(function (x) { return x.mode === "live"; }).slice(0, 6);
      live.forEach(function (meta) {
        S.getRun(meta.id).then(function (run) {
          if (!run || !run.results || !run.results.tileUrl) return;
          try {
            var geo = JSON.stringify(run.aoiGeo || {});
            if (geo.length > 60000) return;   // skip huge shapefile AOIs
            var input = {
              scheme: run.scheme, algorithm: run.algorithm, season: run.season, year: run.year,
              dateFrom: run.results.dateFrom, dateTo: run.results.dateTo,
              params: run.params || {}, cloudMax: null,
              samplePoints: run.samplePoints || [], aoiGeo: run.aoiGeo,
            };
            var rr = run.results;
            var res = {
              mode: "live", algorithm: run.algorithm, scheme: run.scheme || "general",
              family: rr.family || null, activeClassIds: rr.activeClassIds || null,
              excludedClassIds: rr.excludedClassIds || [], season: rr.season,
              dateFrom: rr.dateFrom, dateTo: rr.dateTo, tileUrl: rr.tileUrl, previewImage: null,
              oa: rr.oa, kappa: rr.kappa, classes: rr.classes || [], confusion: rr.confusion || null,
              nValPoints: rr.nValPoints, nImages: rr.nImages, nTrain: rr.nTrain, nVal: rr.nVal,
              sampleSource: rr.sampleSource, durationMs: rr.durationMs, noteCodes: rr.noteCodes || [],
              featureStack: rr.featureStack || null,   // hydrated cache rows keep the fusion indicator
              downloadUrl: rr.downloadUrl, downloadScaleM: rr.downloadScaleM, areaKm2: rr.areaKm2,
            };
            // fill in the class display fields the snapshot keeps
            res.classes = (res.classes || []).map(function (c) {
              var cls = classById(c.classId, run.scheme || "general");
              return Object.assign({ name: cls ? className(cls) : String(c.classId) }, c);
            });
            runCache.set(runCacheKey(input), res);
            recordCompare(res);
          } catch (e) { /* one bad row never breaks hydration */ }
        }, function () { /* best-effort */ });
      });
    }, function () { /* offline: skip */ });
  }

  function afterLogin(msg) {
    toast(msg);
    hydrateRunCache();
    renderNavAuth();
    var next = "#/workspace";
    try { next = sessionStorage.getItem("dv_next") || next; sessionStorage.removeItem("dv_next"); } catch (e) { /* ignore */ }
    location.hash = next;
  }

  // ---------------------------------------------------------------- the map
  var map = null, aoiLayer = null, samplesLayer = null, overlayLayer = null, drawLayer = null, sceneLayer = null, sceneActive = null;
  var overlayPreviewLayer = null, bakedOverlay = null, bakedCanvas = null, bakedUrl = null, bakePromise = null, bakeSettled = true;
  var gtLayer = null, basemaps = null, activeBasemap = "satellite", hybridLabels = null, abOn = false;
  /* Earth Engine dynamic-map overlays: a zoom-in can ask Earth Engine for
   * dozens of cold dynamic tiles at once, and the engine throttles/drops
   * individual tiles — Leaflet then discards the loaded imagery and blank
   * holes appear in the middle of the layer. Native rendering is capped at
   * z12 so a zoom beyond that upscales already-loaded tiles locally; failed
   * tiles retry up to five times with exponential backoff. The
   * classification overlay goes further and is baked into a single
   * L.imageOverlay (see bakeOverlay) so it issues no tile request at all. */
  function geeTileOpts(extra) {
    return Object.assign({
      maxNativeZoom: 12, maxZoom: 19, keepBuffer: 6,
      updateWhenIdle: true, updateWhenZooming: false,
    }, extra || {});
  }
  function attachTileRetry(layer) {
    layer.on("tileerror", function (ev) {
      var tile = ev.tile;
      if (!tile) return;
      var tries = +(tile.getAttribute("data-retries") || 0);
      if (tries >= 5) return;                       // 5 retries, then give up
      tile.setAttribute("data-retries", String(tries + 1));
      setTimeout(function () {
        var src = tile.src;                         // same URL (throttle/timeout retry)
        tile.src = "";
        tile.src = src;
      }, 500 * Math.pow(2, tries));   // 0.5 s → 1 s → 2 s → 4 s → 8 s
    });
  }
  function initMap() {
    if (map) return;
    var Esri_WorldImagery = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: "Imagery &copy; Esri, Maxar, Earthstar Geographics" });
    var OSM = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" });
    var CartoDark = L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", { maxZoom: 20, subdomains: "abcd", attribution: "&copy; OpenStreetMap contributors &copy; CARTO" });
    hybridLabels = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, pane: "shadowPane" });
    basemaps = { satellite: Esri_WorldImagery, streets: OSM, dark: CartoDark, hybrid: Esri_WorldImagery, none: null };
    map = L.map("map", { center: [30.9, 29.85], zoom: 8, zoomControl: true, worldCopyJump: true, fullscreenControl: false });
    if (basemaps[activeBasemap]) basemaps[activeBasemap].addTo(map);
    else $("#map").classList.add("map-blank");   // blank basemap: classified layer only
    aoiLayer = L.layerGroup().addTo(map);
    samplesLayer = L.layerGroup().addTo(map);
    drawLayer = L.layerGroup().addTo(map);
    gtLayer = L.layerGroup();          // ground-truth reference points — toggled
    map.on("click", onMapClick);
    map.on("mousemove", function (ev) {
      // circle tool: live radius preview after the centre was placed
      if (state.drawing && state.drawing.mode === "circle" && state.drawing.center) {
        var c = state.drawing.center;
        var R = 6371000, latR = c[0] * Math.PI / 180;
        var dy = (ev.latlng.lat - c[0]) * Math.PI / 180 * R;
        var dx = (ev.latlng.lng - c[1]) * Math.PI / 180 * R * Math.cos(latR);
        var km = Math.sqrt(dy * dy + dx * dx) / 1000;
        if (state.drawing._preview) drawLayer.removeLayer(state.drawing._preview);
        state.drawing._preview = L.circle([c[0], c[1]], {
          radius: Math.max(50, Math.min(500000, km * 1000)),
          color: "#151515", weight: 2, dashArray: "6 6", fillOpacity: 0.04,
        }).addTo(drawLayer);
      }
      var box = $("#map-coords"); if (!box) return;
      box.hidden = false;
      box.textContent = ev.latlng.lat.toFixed(5) + ", " + ev.latlng.lng.toFixed(5);
    });
    map.on("mouseout", function () { var box = $("#map-coords"); if (box) box.hidden = true; });
    $$("#basemap-seg button").forEach(function (b) {
      b.addEventListener("click", function () {
        activeBasemap = b.getAttribute("data-basemap");
        // remove only the base layers — the scene layer and the live EE overlay must survive
        map.eachLayer(function (l) {
          var isBase = Object.keys(basemaps).some(function (k) { return basemaps[k] === l; });
          if (isBase) map.removeLayer(l);
        });
        if (hybridLabels) map.removeLayer(hybridLabels);
        $("#map").classList.toggle("map-blank", activeBasemap === "none");
        if (basemaps[activeBasemap]) basemaps[activeBasemap].addTo(map);
        if (activeBasemap === "hybrid") hybridLabels.addTo(map);
        $$("#basemap-seg button").forEach(function (x) { x.classList.toggle("is-on", x === b); });
      });
    });
    $$("#scene-seg button").forEach(function (b) {
      b.addEventListener("click", function () { setSceneLayer(b.getAttribute("data-scene")); });
    });
    $("#overlay-opacity").addEventListener("input", function () {
      if (overlayLayer) overlayLayer.setOpacity(parseFloat(this.value));
      if (bakedOverlay && bakedOverlay !== overlayLayer) bakedOverlay.setOpacity(parseFloat(this.value));
    });
    $("#fit-btn").addEventListener("click", fitAoi);
    $("#fullscreen-btn").addEventListener("click", toggleFullscreen);
    $("#reset-aoi-btn").addEventListener("click", loadSampleAoi);
    // #geojson-input (the import) is now triggered from the AOI panel label
    $("#geojson-input").addEventListener("change", function () {
      if (!this.files || !this.files.length) return;
      var file = this.files[0];
      file.text().then(loadGeoJson, function () { toast(t("errors.BAD_GEOJSON"), true); });
      this.value = "";
    });
    $$("#layer-toggles button").forEach(function (b) {
      b.addEventListener("click", function () {
        var layer = b.getAttribute("data-layer");
        var on = layer in state.layers ? !state.layers[layer] : !b.classList.contains("is-on");
        setLayerToggle(layer, on);
      });
    });
    initAbSlider();
    map.on("keypress", function (ev) { if (ev.originalEvent.key === "Escape") endDrawing(false); });
    map.on("dblclick", function () { if (state.drawing && state.drawing.mode === "poly" && state.drawing.points.length >= 3) endDrawing(true); });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" && state.drawing && state.drawing.mode === "poly" && state.drawing.points.length >= 3) endDrawing(true);
      if (ev.key === "Escape" && state.drawing) endDrawing(false);
    });
  }
  function toggleFullscreen() {
    // fullscreen the WHOLE map card: the map fills 100% of the viewport and
    // the legend stays visible underneath (CSS .ws-map:fullscreen)
    var card = $("#view-workspace .ws-map") || $("#map-wrap") || $("#map").parentNode;
    if (!document.fullscreenElement) {
      (card.requestFullscreen || card.webkitRequestFullscreen || function () {}).call(card);
    } else {
      (document.exitFullscreen || document.webkitExitFullscreen || function () {}).call(document);
    }
  }
  document.addEventListener("fullscreenchange", function () {
    setTimeout(function () { if (map) map.invalidateSize(); }, 120);
    setTimeout(function () { if (map) map.invalidateSize(); }, 450);
  });
  function setLayerToggle(layer, on) {
    state.layers[layer] = on;
    var btn = document.querySelector('#layer-toggles button[data-layer="' + layer + '"]');
    if (btn) btn.classList.toggle("is-on", !!on);
    if (layer === "overlay") {
      if (overlayLayer) { if (on) overlayLayer.addTo(map); else map.removeLayer(overlayLayer); }
    } else if (layer === "aoi") {
      if (aoiLayer) { if (on) aoiLayer.addTo(map); else map.removeLayer(aoiLayer); }
    } else if (layer === "gt") {
      if (on) { buildGroundTruthLayer(); gtLayer.addTo(map); } else map.removeLayer(gtLayer);
    } else if (layer === "ab") {
      setAbMode(on);
    }
  }
  /** the 795 built-in reference points, coloured by their class in the
   *  current scheme — solid markers are the professor's 455 training
   *  points, hollow ones the 340 withheld validation points */
  function buildGroundTruthLayer() {
    gtLayer.clearLayers();
    var pts = (D.REFERENCE_POINTS && D.REFERENCE_POINTS.points) || [];
    var scheme = currentScheme();
    pts.forEach(function (p) {
      var id = scheme === "crops" ? p[0] : mapClassId(p[0]);
      var c = classById(id, scheme);
      if (!c) return;
      var validation = p[3] === "validation";   // 4th tuple element: the role
      var mark = L.circleMarker([p[2], p[1]], {
        radius: validation ? 4 : 3.5, color: "#ffffff", weight: 0.8,
        fillColor: c.color, fillOpacity: validation ? 0.35 : 0.95
      });
      mark.bindTooltip(className(c) + " (" + c.code + ") · " + t(validation ? "ws.samples.roleValidation" : "ws.samples.roleTrain"), { direction: "top" });
      gtLayer.addLayer(mark);
    });
  }
  // ---------------------------------------------------------------- A/B wipe slider
  function initAbSlider() {
    var slider = $("#ab-slider"), handle = $("#ab-handle");
    if (!slider || !handle) return;
    var dragging = false;
    function pos(ev) {
      var rect = slider.getBoundingClientRect();
      var x = (ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left;
      var pct = Math.max(0, Math.min(100, (x / rect.width) * 100));
      state.abSplit = pct;
      applyAbSplit();
    }
    handle.addEventListener("mousedown", function (ev) { dragging = true; ev.preventDefault(); });
    slider.addEventListener("mousedown", function (ev) { dragging = true; pos(ev); });
    window.addEventListener("mousemove", function (ev) { if (dragging) pos(ev); });
    window.addEventListener("mouseup", function () { dragging = false; });
    handle.addEventListener("touchstart", function (ev) { dragging = true; pos(ev); }, { passive: true });
    window.addEventListener("touchmove", function (ev) { if (dragging) pos(ev); }, { passive: true });
    window.addEventListener("touchend", function () { dragging = false; });
    applyAbSplit();
  }
  function setAbMode(on) {
    abOn = !!on;
    var slider = $("#ab-slider");
    if (slider) slider.hidden = !abOn || !overlayLayer;
    applyAbSplit();
  }
  function applyAbSplit() {
    var slider = $("#ab-slider"), handle = $("#ab-handle");
    if (handle) {
      handle.style.left = state.abSplit + "%";
      handle.setAttribute("aria-valuenow", Math.round(state.abSplit));
    }
    if (slider) slider.setAttribute("data-ab", abOn ? "on" : "off");
    var el = abTargetElement();
    if (!el) return;
    if (abOn && overlayLayer) {
      var rtl = I.dir() === "rtl";
      var pct = rtl ? 100 - state.abSplit : state.abSplit;
      el.style.clipPath = "inset(0 0 0 " + pct + "%)";
      el.style.webkitClipPath = "inset(0 0 0 " + pct + "%)";
    } else {
      el.style.clipPath = "";
      el.style.webkitClipPath = "";
    }
  }
  function abTargetElement() {
    if (bakedOverlay) return bakedOverlay._image || null;   // the baked raster is the live overlay
    if (!overlayLayer) return null;
    if (overlayLayer.getContainer) { var c = overlayLayer.getContainer(); if (c) return c; }
    return overlayLayer._image || null;
  }
  function fitAoi() {
    if (!state.aoi) return;
    var b = G.collectionBbox(state.aoi.fc);
    map.fitBounds([[b[1], b[0]], [b[3], b[2]]], { padding: [24, 24] });
  }
  function styleAoi() {
    return { color: "#c6f24e", weight: 2, opacity: 1, fillColor: "#ffffff", fillOpacity: 0.04, dashArray: null };
  }

  function drawAoi() {
    aoiLayer.clearLayers();
    if (!state.aoi) { $("#legend").innerHTML = ""; return; }
    var feats = state.aoi.fc.features;
    var cap = 5000;
    var shown = 0;
    feats.forEach(function (f) {
      if (f.geometry && (f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon")) {
        var l = L.geoJSON(f, { style: styleAoi, pane: "overlayPane" });
        if (shown < cap) { aoiLayer.addLayer(l); shown++; }
      }
    });
    var note = $("#aoi-warn");
    if (note) note.remove();
    if (feats.length > cap) {
      var p = el("p", "hint", t("ws.aoi.outlinesCapped", { n: fmt(cap, 0), total: fmt(feats.length, 0) }));
      p.id = "aoi-warn";
      $("#map").closest(".ws-map").appendChild(p);
    }
    if (!mapInitFit) { fitAoi(); mapInitFit = true; }
    renderLegend();
  }
  var mapInitFit = false;
  function onWorkspaceEnter() {
    initMap();
    setTimeout(function () { map.invalidateSize(); }, 60);
    if (state.aoi && !mapInitFit) { fitAoi(); mapInitFit = true; }
  }

  function renderLegend() {
    var lg = $("#legend"); lg.innerHTML = "";
    if (!state.results) {
      var note = el("span", "fineprint", state.lastRunError || t("ws.map.outline"));
      if (state.lastRunError) note.style.color = "#f87171";
      lg.appendChild(note);
      if (state.lastRunError && state.aoi) {
        var retry = el("button", "chip", t("common.retry"));
        retry.type = "button";
        retry.addEventListener("click", function () { runPreview(state.algorithm, {}); });
        lg.appendChild(retry);
      }
      return;
    }
    var items = state.results.classes;
    var lgWrap = el("div", "legend-items");
    items.forEach(function (c) {
      var it = el("button", "legend-item");
      it.type = "button";
      it.appendChild(el("span", "swatch"));
      it.lastChild.style.background = c.color;
      it.appendChild(el("span", null, c.name));
      if (c.percent != null) it.appendChild(el("small", "num", fmt(c.percent, 1) + "%"));
      it.addEventListener("click", function () {
        $$("#legend .legend-item").forEach(function (x) { x.classList.remove("is-sel"); });
        it.classList.add("is-sel");
        legendDetail(c);
      });
      lgWrap.appendChild(it);
    });
    lg.appendChild(lgWrap);
    var det = el("div", "legend-detail"); det.id = "legend-detail";
    lg.appendChild(det);
  }
  /** one-class detail strip under the legend (click a legend item) */
  function legendDetail(c) {
    var box = $("#legend-detail"); if (!box) return;
    box.innerHTML = "";
    box.hidden = false;
    box.appendChild(el("b", null, c.name));
    var parts = [];
    parts.push(t("units.feddan") + " " + feddan(c.areaM2));
    if (c.percent != null) parts.push(fmt(c.percent, 1) + "%");
    if (c.pa != null) parts.push("PA " + fmt(c.pa * 100, 1) + "%");
    if (c.ua != null) parts.push("UA " + fmt(c.ua * 100, 1) + "%");
    if (c.support) parts.push("n=" + fmt(c.support, 0));
    box.appendChild(el("span", "num", parts.join(" · ")));
  }

  // ---------------------------------------------------------------- AOI: shapefile upload
  function setAoi(aoi) {
    state.aoi = aoi;
    state.lastRunError = null;
    state.results = null;
    resetClassificationOverlay();   // stale baked Borj raster never outlives its AOI
    drawAoi();
    renderAoiSummary();
    renderSamples(); // refresh: sample markers sit on top of the AOI
    renderResults();
  }
  /** Drop EVERY layer and raster of the previous classification the moment
   *  the AOI changes: the live z11 preview, the baked L.imageOverlay, its
   *  blob URL (revoked) and canvas, and the in-flight bake promise (marked
   *  settled so export/print never await a raster of the OLD AOI). What
   *  remains on the map is the new AOI outline only — results come back
   *  with the run. */
  function resetClassificationOverlay() {
    if (overlayLayer) { map.removeLayer(overlayLayer); overlayLayer = null; }
    if (overlayPreviewLayer) { map.removeLayer(overlayPreviewLayer); overlayPreviewLayer = null; }
    if (bakedOverlay) { map.removeLayer(bakedOverlay); bakedOverlay = null; }
    bakedCanvas = null; bakePromise = null; bakeSettled = true;
    if (bakedUrl) { try { URL.revokeObjectURL(bakedUrl); } catch (e) { /* noop */ } bakedUrl = null; }
  }
  function clearAoi() {
    state.aoi = null; state.results = null;
    aoiLayer.clearLayers(); drawLayer.clearLayers();
    resetClassificationOverlay();
    mapInitFit = false;
    renderAoiSummary(); renderResults(); renderLegend();
  }

  function shpBufferInfo(res) {
    // re-parse with an explicit encoding, using the buffers kept on the result
    return res.buffers;
  }

  async function loadShapefileFiles(fileList, encoding) {
    var files = Array.prototype.slice.call(fileList);
    if (files.some(function (f) { return /\.(rar|7z|tar|gz)$/i.test(f.name); })) throw G.fail("ARCHIVE_UNSUPPORTED");
    var valid = files.filter(function (f) { return /\.(shp|shx|dbf|prj|cpg|zip|geojson|json)$/i.test(f.name); });
    if (!valid.length) throw G.fail("SHP_MISSING");
    var res = await G.loadShapefiles(valid, { encoding: encoding || "auto" });
    return res;
  }

  function describeShp(res) {
    var parcels = [];
    var feats = res.featureCollection.features;
    var nameField = res.nameField;
    feats.forEach(function (f, i) {
      var g = f.geometry;
      if (g && (g.type === "Polygon" || g.type === "MultiPolygon")) {
        var name = nameField && f.properties && f.properties[nameField] != null ? String(f.properties[nameField]) : "";
        parcels.push({ name: name || ("#" + (i + 1)), areaM2: G.geometryAreaM2(g), properties: f.properties });
      }
    });
    var total = 0; parcels.forEach(function (p) { total += p.areaM2; });
    var crsLabel = res.crs && res.crs.name ? res.crs.name : t("ws.aoi.crsLatLon");
    var aoi = {
      kind: "shp",
      name: res.layerName,
      fc: res.featureCollection,
      areaM2: total,
      parcels: parcels,
      crsLabel: crsLabel,
      encoding: res.encodingUsed || null,
      warnings: (res.warnings || []).slice(),
      nFeatures: res.nFeatures,
      geometryTypes: res.geometryTypes,
      nameField: nameField,
      attributes: res.dbf ? res.dbf.fields : null,
      attrRows: res.dbf ? res.dbf.records : null
    };
    if (!parcels.length) throw G.fail("NO_POLYGONS");
    return aoi;
  }

  function initUploadTab() {
    var input = $("#shp-input"), drop = $("#shp-drop");
    var encSel = $("#encoding-select");
    G.ENCODINGS.forEach(function (e) {
      var o = el("option", null, e[1]); o.value = e[0]; encSel.appendChild(o);
    });
    encSel.addEventListener("change", function () { reparseEncoding(); });

    async function handleFiles(fileList) {
      var enc = encSel.value === "auto" ? "auto" : encSel.value;
      try {
        toast(t("ws.upload.processing"));
        var gj = Array.prototype.slice.call(fileList).filter(function (f) { return /\.(geojson|json)$/i.test(f.name); });
        if (gj.length && gj.length === fileList.length) { loadGeoJson(await gj[0].text()); toast(t("ws.upload.applied")); showFileList(fileList); return; }
        var res = await loadShapefileFiles(fileList, enc);
        var aoi = describeShp(res);
        aoi.buffers = res.buffers;
        aoi.otherLayers = res.otherLayers || [];
        setAoi(aoi);
        toast(t("ws.upload.applied"));
        showFileList(fileList);
        if (aoi.warnings && aoi.warnings.length) toast(warnText(aoi), false);
      } catch (err) {
        toast(errorText(err), true);
      }
    }
    function showFileList(fileList) {
      var box = $("#shp-files"); box.innerHTML = ""; box.hidden = false;
      Array.prototype.slice.call(fileList).forEach(function (f) {
        var pill = el("div", "file-pill");
        pill.appendChild(el("span", null, f.name));
        box.appendChild(pill);
      });
    }
    input.addEventListener("change", function () { if (input.files.length) handleFiles(input.files); input.value = ""; });
    ["dragover", "dragenter"].forEach(function (evname) { drop.addEventListener(evname, function (ev) { ev.preventDefault(); drop.classList.add("is-over"); }); });
    ["dragleave", "drop"].forEach(function (evname) { drop.addEventListener(evname, function (ev) { ev.preventDefault(); drop.classList.remove("is-over"); }); });
    drop.addEventListener("drop", function (ev) {
      if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length) handleFiles(ev.dataTransfer.files);
    });

    async function reparseEncoding() {
      // re-read the same buffers under the newly chosen encoding
      if (!state.aoi || state.aoi.kind !== "shp" || !state.aoi.buffers) return;
      var enc = encSel.value === "auto" ? "auto" : encSel.value;
      try {
        var res = G.parseShapefileSet(state.aoi.buffers, { encoding: enc, layerName: state.aoi.name });
        res.buffers = state.aoi.buffers;
        var aoi = describeShp(res);
        aoi.buffers = state.aoi.buffers;
        setAoi(aoi);
        toast(t("ws.upload.applied"));
      } catch (err) { toast(errorText(err), true); }
    }
  }
  function warnText(aoi) {
    var parts = (aoi.warnings || []).map(function (w) { return t("warns." + w); });
    if (aoi.otherLayers && aoi.otherLayers.length) parts.push(t("warns.otherLayers", { names: aoi.otherLayers.join(", ") }));
    return parts.join(" · ");
  }
  function errorText(err) {
    // NEVER surface raw server text/JSON/codes to the user: translate the
    // stable error code, log the technical detail to the console only
    var code = err && err.code ? err.code : null;
    if (code && /^BACKEND_/.test(code) && code !== "BACKEND_BAD") code = "BACKEND";
    var msg = code ? t("errors." + code) : null;
    var out = msg && msg !== ("errors." + code) ? msg : null;
    if (!out) {
      try { console.warn("dv error", code, err && err.message); } catch (e) { /* noop */ }
      out = t("errors.run_failed");
    }
    return out;
  }

  // ---------------------------------------------------------------- AOI: sample / draw / circle / bbox
  function loadSampleAoi() {
    var ring = D.BOURJ.ring.map(function (p) { return [p[0], p[1]]; });
    var fc = { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }] };
    // the AOI's area is computed by the SAME geodesic formula as the engine
    // (595.735 km² = 141,841.6 feddan) — chip, table footer and report all
    // show one number
    var sampleArea = G.geometryAreaM2(fc.features[0].geometry);
    var aoi = {
      kind: "sample",
      name: D.BOURJ.nameAr + " — " + D.BOURJ.name,
      fc: fc,
      areaM2: sampleArea,
      parcels: [{ name: D.BOURJ.name, areaM2: sampleArea, properties: {} }],
      crsLabel: "WGS84",
      warnings: []
    };
    setAoi(aoi);
    toast(t("ws.upload.applied"));
  }

  /** Parse an uploaded GeoJSON file into an AOI (polygons / multipolygons). */
  function loadGeoJson(text) {
    var data;
    try { data = JSON.parse(text); } catch (e) { throw G.fail("BAD_GEOJSON"); }
    var fc = data && data.type === "FeatureCollection" ? data
      : data && (data.type === "Feature") ? { type: "FeatureCollection", features: [data] }
      : data && (data.type === "Polygon" || data.type === "MultiPolygon") ? { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: data }] }
      : null;
    if (!fc || !Array.isArray(fc.features) || !fc.features.length) throw G.fail("BAD_GEOJSON");
    var area = 0, parcels = [];
    fc.features.forEach(function (f, i) {
      var g = f.geometry;
      if (g && (g.type === "Polygon" || g.type === "MultiPolygon")) {
        var a = G.geometryAreaM2(g);
        area += a;
        parcels.push({ name: (f.properties && (f.properties.name || f.properties.NAME)) || ("#" + (i + 1)), areaM2: a, properties: f.properties || {} });
      }
    });
    if (!parcels.length) throw G.fail("BAD_GEOJSON");
    setAoi({ kind: "geojson", name: t("ws.aoi.kinds.geojson"), fc: fc, areaM2: area, parcels: parcels, crsLabel: "WGS84", warnings: [] });
    toast(t("ws.upload.applied"));
  }

  function startDrawing(mode) {
    state.drawing = { mode: mode, points: [], center: null };
    drawLayer.clearLayers();
    var wrap = $("#map");
    wrap.classList.add("crosshair");
    if (map && map.doubleClickZoom) map.doubleClickZoom.disable();
    syncDrawToolButtons();
    updateDrawState();
  }
  function endDrawingMode() {
    state.drawing = null;
    $("#map").classList.remove("crosshair");
    syncDrawToolButtons();
    updateDrawState();
  }
  /** highlight the toolbar draw button matching the active drawing mode */
  function syncDrawToolButtons() {
    $$("#draw-tools button").forEach(function (b) {
      b.classList.toggle("is-on", !!state.drawing && state.drawing.mode === b.getAttribute("data-draw"));
    });
  }
  function endDrawing(commit) {
    var d = state.drawing;
    state.drawing = null;
    $("#map").classList.remove("crosshair");
    if (map && map.doubleClickZoom) map.doubleClickZoom.enable();
    syncDrawToolButtons();
    updateDrawState();
    if (!d) return;
    if (commit && d.points.length >= 3) {
      var ring = d.points.map(function (p) { return [p[1], p[0]]; }); // [lat,lng] → [lon,lat]
      if (ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring.pop();
      ring.push(ring[0].slice());
      var fc = { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }] };
      var area = G.geometryAreaM2(fc.features[0].geometry);
      setAoi({ kind: "draw", name: t("ws.aoi.kinds.draw"), fc: fc, areaM2: area, parcels: [{ name: t("ws.aoi.kinds.draw"), areaM2: area, properties: {} }], crsLabel: "WGS84", warnings: [] });
    } else drawLayer.clearLayers();
  }
  function updateDrawState() {
    var fb = $("#draw-finish");
    if (fb) fb.hidden = !(state.drawing && state.drawing.mode === "poly" && state.drawing.points.length >= 3);
    var node = $("#draw-state"); if (!node) return;
    if (!state.drawing) { node.textContent = ""; return; }
    var mode = state.drawing.mode;
    if (mode === "circle") node.textContent = state.drawing.center
      ? t("ws.draw.circleEdge")
      : t("ws.draw.circleCenter");
    else if (mode === "triangle") node.textContent = state.drawing.points.length >= 2
      ? t("ws.draw.triangleClose")
      : t("ws.draw.triangleHint");
    else if (mode === "rect") node.textContent = t("ws.draw.hint");
    else node.textContent = state.drawing.points.length
      ? t("ws.draw.first")
      : t("ws.draw.hint");
  }

  function onMapClick(ev) {
    if (state.picking) { addSamplePoint(ev.latlng); return; }
    if (!state.drawing) {
      // live mode: clicking the map draws the NDVI time series at that point
      if (isLive()) ndviPointPopup(ev.latlng);
      return;
    }
    var d = state.drawing;
    if (d.mode === "triangle") {
      // three clicks: the third click closes the triangle automatically
      d.points.push([ev.latlng.lat, ev.latlng.lng]);
      L.circleMarker(ev.latlng, { radius: 5, color: "#151515", fillColor: "#c6f24e", fillOpacity: 1 }).addTo(drawLayer);
      if (d.points.length >= 2) {
        if (d._line) drawLayer.removeLayer(d._line);
        d._line = L.polyline(d.points.map(function (p) { return [p[0], p[1]]; }), { color: "#151515", weight: 2, dashArray: "6 6" }).addTo(drawLayer);
      }
      if (d.points.length >= 3) { endDrawing(true); }
      else updateDrawState();
    } else if (d.mode === "circle") {
      if (!d.center) {
        d.center = [ev.latlng.lat, ev.latlng.lng];
        L.circleMarker(ev.latlng, { radius: 5, color: "#151515", fillColor: "#c6f24e", fillOpacity: 1 }).addTo(drawLayer);
        updateDrawState();
      } else {
        // second click sets the radius from the centre
        var R = 6371000, latR = d.center[0] * Math.PI / 180;
        var dy = (ev.latlng.lat - d.center[0]) * Math.PI / 180 * R;
        var dx = (ev.latlng.lng - d.center[1]) * Math.PI / 180 * R * Math.cos(latR);
        var radiusKm = Math.sqrt(dy * dy + dx * dx) / 1000;
        if (radiusKm < 0.05) radiusKm = 0.05;
        if (radiusKm > 500) radiusKm = 500;
        commitCircle(d.center[1], d.center[0], radiusKm);
      }
    } else if (d.mode === "circle_preview") { /* handled by mousemove */ }
    else if (d.mode === "poly") {
      // close when clicking NEAR the first corner (20px snap) — exact
      // coordinate equality never happens from a mouse click, which left
      // drawn polygons impossible to finish on any city
      if (d.points.length >= 3 && map) {
        var fp = map.latLngToContainerPoint([d.points[0][0], d.points[0][1]]);
        var cp = map.latLngToContainerPoint(ev.latlng);
        if (Math.hypot(fp.x - cp.x, fp.y - cp.y) <= 20) { endDrawing(true); return; }
      }
      d.points.push([ev.latlng.lat, ev.latlng.lng]);
      L.circleMarker(ev.latlng, { radius: 5, color: "#151515", fillColor: "#c6f24e", fillOpacity: 1 }).addTo(drawLayer);
      if (d.points.length >= 2) {
        var pts = d.points.slice();
        if (d._line) drawLayer.removeLayer(d._line);
        d._line = L.polyline(pts.map(function (p) { return [p[0], p[1]]; }), { color: "#151515", weight: 2, dashArray: "6 6" }).addTo(drawLayer);
      }
      updateDrawState();
    } else if (d.mode === "rect") {
      if (!d.points.length) {
        d.points.push([ev.latlng.lat, ev.latlng.lng]);
        L.circleMarker(ev.latlng, { radius: 5, color: "#151515", fillColor: "#c6f24e", fillOpacity: 1 }).addTo(drawLayer);
      } else {
        var a = d.points[0], b = [ev.latlng.lat, ev.latlng.lng];
        var ring = [[a[1], a[0]], [b[1], a[0]], [b[1], b[0]], [a[1], b[0]], [a[1], a[0]]];
        var fc = { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }] };
        var area = G.geometryAreaM2(fc.features[0].geometry);
        drawLayer.clearLayers();
        setAoi({ kind: "draw", name: t("ws.aoi.kinds.draw"), fc: fc, areaM2: area, parcels: [{ name: t("ws.aoi.kinds.draw"), areaM2: area, properties: {} }], crsLabel: "WGS84", warnings: [] });
        endDrawingMode();
      }
    }
  }

  function circleRing(lon, lat, radiusKm, n) {
    n = n || 96;
    var ring = [], latR = lat * Math.PI / 180;
    var d = radiusKm * 1000, R = 6371000;
    for (var i = 0; i < n; i++) {
      var brg = 2 * Math.PI * i / n;
      var dY = d * Math.cos(brg), dX = d * Math.sin(brg);
      var lat2 = lat + dY / R * 180 / Math.PI;
      var lon2 = lon + dX / (R * Math.cos(latR)) * 180 / Math.PI;
      ring.push([lon2, lat2]);
    }
    ring.push(ring[0].slice());
    return ring;
  }

  function commitCircle(lon, lat, radiusKm) {
    var ring = circleRing(lon, lat, radiusKm);
    var fc = { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }] };
    var area = G.geometryAreaM2(fc.features[0].geometry);
    setAoi({ kind: "circle", name: t("ws.aoi.kinds.circle"), fc: fc, areaM2: area, parcels: [{ name: t("ws.aoi.kinds.circle"), areaM2: area, properties: {} }], crsLabel: "WGS84", warnings: [] });
    endDrawingMode();
  }
  function applyCircle() {
    var lon = parseFloat($("#circle-lon").value), lat = parseFloat($("#circle-lat").value), r = parseFloat($("#circle-radius").value);
    if (!isFinite(lon) || !isFinite(lat) || !isFinite(r) || lon < -180 || lon > 180 || lat < -90 || lat > 90) { toast(t("ws.invalidCoords"), true); return; }
    if (r <= 0 || r > 500) { toast(t("ws.invalidRadius"), true); return; }
    var ring = circleRing(lon, lat, r);
    var fc = { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }] };
    var area = G.geometryAreaM2(fc.features[0].geometry);
    setAoi({ kind: "circle", name: t("ws.aoi.kinds.circle"), fc: fc, areaM2: area, parcels: [{ name: t("ws.aoi.kinds.circle"), areaM2: area, properties: {} }], crsLabel: "WGS84", warnings: [] });
  }
  function applyBbox() {
    var mnLon = parseFloat($("#bb-minlon").value), mnLat = parseFloat($("#bb-minlat").value);
    var mxLon = parseFloat($("#bb-maxlon").value), mxLat = parseFloat($("#bb-maxlat").value);
    var nums = [mnLon, mnLat, mxLon, mxLat];
    if (nums.some(function (v) { return !isFinite(v); }) || mnLon >= mxLon || mnLat >= mxLat || mnLon < -180 || mxLon > 180 || mnLat < -90 || mxLat > 90) { toast(t("ws.invalidCoords"), true); return; }
    var ring = [[mnLon, mnLat], [mxLon, mnLat], [mxLon, mxLat], [mnLon, mxLat], [mnLon, mnLat]];
    var fc = { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } }] };
    var area = G.geometryAreaM2(fc.features[0].geometry);
    setAoi({ kind: "bbox", name: t("ws.aoi.kinds.bbox"), fc: fc, areaM2: area, parcels: [{ name: t("ws.aoi.kinds.bbox"), areaM2: area, properties: {} }], crsLabel: "WGS84", warnings: [] });
  }

  function renderAoiSummary() {
    tx2SyncWorkspace();
    var box = $("#aoi-summary");
    if (!state.aoi) { box.hidden = true; box.innerHTML = ""; return; }
    box.hidden = false; box.innerHTML = "";
    var km2 = G.m2ToKm2(state.aoi.areaM2);
    var big = el("div", "area-big num", feddan(state.aoi.areaM2) + " ");
    big.appendChild(el("small", null, t("units.feddan")));
    box.appendChild(big);
    box.appendChild(el("div", "area-sub num", t("ws.aoi.total", { feddan: feddan(state.aoi.areaM2), km2: fmt(km2, 2) })));
    var kv = el("dl", "kv");
    function row(k, v) { var dt = el("dt", null, k); var dd = el("dd", null, v); kv.appendChild(dt); kv.appendChild(dd); }
    row(t("ws.upload.layer"), state.aoi.name || "—");
    row(t("ws.upload.crs"), state.aoi.crsLabel || "WGS84");
    if (state.aoi.parcels && state.aoi.parcels.length > 1) row(t("ws.upload.parcels"), t("ws.aoi.perParcel", { n: fmt(state.aoi.parcels.length, 0) }));
    if (state.aoi.nFeatures) row(t("ws.upload.features"), t("ws.upload.features", { n: fmt(state.aoi.nFeatures, 0) }));
    box.appendChild(kv);
    if (state.aoi.warnings && state.aoi.warnings.length) {
      var ul = el("ul", "warn-list");
      state.aoi.warnings.forEach(function (w) { ul.appendChild(el("li", null, t("warns." + w))); });
      box.appendChild(ul);
    }
    var clearBtn = el("button", "btn btn-danger btn-sm", t("ws.aoi.clear"));
    clearBtn.type = "button";
    clearBtn.addEventListener("click", clearAoi);
    box.appendChild(clearBtn);
  }

  // ---------------------------------------------------------------- season / algorithm / params UI
  function renderWorkspaceChrome() {
    // classification level (Level 1 land cover / Level 2 crop type)
    $$("#level-seg .level-btn").forEach(function (b) {
      var on = b.getAttribute("data-scheme") === currentScheme();
      b.classList.toggle("is-on", on);
      b.setAttribute("aria-selected", String(on));
    });
    $("#level-hint").textContent = currentScheme() === "general" ? t("ws.level.generalHint") : t("ws.level.cropsHint");

    // season / period preset tabs
    $$("#season-tabs .tab").forEach(function (b) {
      var key = b.getAttribute("data-season");
      b.classList.toggle("is-on", key === state.season);
      // the full-year preset exists for the land-cover level only
      b.disabled = key === "full" && currentScheme() === "crops";
      b.title = b.disabled ? t("ws.season.fullNote") : "";
    });
    var yearSel = $("#year-select");
    if (!yearSel.options.length) {
      I.YEARS.forEach(function (y) { var o = el("option", null, String(y)); o.value = String(y); yearSel.appendChild(o); });
      yearSel.addEventListener("change", function () { state.year = parseInt(yearSel.value, 10); updateSeasonInfo(); savePrefs(); });
    }
    yearSel.value = String(state.year);

    // custom range: the From/To fields always carry the ACTIVE preset's dates —
    // switching to "custom detection" starts from exactly what is on screen,
    // and a stale reversed pair can never survive a reload
    var cf = $("#custom-from"), ct = $("#custom-to");
    if (cf && !cf._wired) {
      cf._wired = ct._wired = true;
      cf.addEventListener("change", function () {
        state.customFrom = cf.value || null;
        syncCustomOrder();
      });
      ct.addEventListener("change", function () {
        state.customTo = ct.value || null;
        syncCustomOrder();
      });
    }
    if (cf) {
      var perNow = currentPeriod();
      if (state.season !== "custom" || !state.customFrom || !state.customTo) {
        state.customFrom = perNow.dateFrom;
        state.customTo = perNow.dateTo;
      }
      if (state.customFrom && state.customTo && state.customFrom > state.customTo) {
        var swap = state.customFrom; state.customFrom = state.customTo; state.customTo = swap;
      }
      cf.value = state.customFrom || "";
      ct.value = state.customTo || "";
    }
    var clearBtn = $("#custom-clear");
    if (clearBtn) clearBtn.hidden = state.season !== "custom";

    // algorithm select
    var algoSel = $("#algorithm-select");
    algoSel.innerHTML = "";
    I.ALGORITHMS.forEach(function (a) {
      var o = el("option", null, t("algo.names." + a.key));
      o.value = a.key; algoSel.appendChild(o);
    });
    algoSel.value = state.algorithm;
    algoSel.onchange = function () { state.algorithm = algoSel.value; renderParams(); updateSamplesUI(); savePrefs(); };

    renderParams();
    updateSeasonInfo();
    renderAoiSummary();
    renderSamples();
    updateSamplesUI();
    renderResults();
    tx2SyncWorkspace();
  }

  /** enforce From < To on the custom inputs: an inverted pair is swapped back
   *  into order immediately (and re-synced to the fields) */
  function syncCustomOrder() {
    var cf = $("#custom-from"), ct = $("#custom-to");
    if (!cf || !ct) return;
    var from = cf.value, to = ct.value;
    if (from && to && from >= to) {
      cf.value = to; ct.value = from;
      state.customFrom = to; state.customTo = from;
      toast(t("errors.bad_date_range"), true);
    }
  }
  function updateSeasonInfo() {
    var per = currentPeriod();
    $("#season-period").textContent = state.season === "custom"
      ? t("ws.season.period", { from: per.dateFrom || "—", to: per.dateTo || "—" })
      : t("ws.season.period", { from: per.dateFrom, to: per.dateTo });
    // a preset click (or a year change) immediately carries the preset's
    // exact dates into the From/To fields, so they never lag one preset
    // behind the season shown on screen
    if (state.season !== "custom") {
      var cfq = $("#custom-from"), ctq = $("#custom-to");
      if (cfq && ctq) {
        state.customFrom = per.dateFrom;
        state.customTo = per.dateTo;
        cfq.value = per.dateFrom || "";
        ctq.value = per.dateTo || "";
      }
    }
    var family = currentFamily();
    var act = currentActiveClasses();
    var names = act.map(function (c) { return className(c); });

    // the seasonal-filter badge: active classes + point counts vs excluded classes
    var pts = 0;
    if (D.REFERENCE_POINTS && D.REFERENCE_POINTS.points) {
      var activeIds = act.map(function (c) { return c.id; });
      D.REFERENCE_POINTS.points.forEach(function (p) {
        var id = currentScheme() === "crops" ? p[0] : mapClassId(p[0]);
        if (activeIds.indexOf(id) >= 0) pts++;
      });
    }
    var badge = $("#season-badge");
    if (badge) {
      badge.hidden = false;
      var sbA = $("#sb-active");
      sbA.textContent = t("ws.season.badgeActive", { n: act.length, points: fmt(pts, 0) });
      var sbE = $("#sb-excluded");
      if (currentScheme() === "crops") {
        var excluded = I.classesOf("crops").filter(function (c) { return c.family !== "all" && c.family !== "both" && c.family !== family; });
        sbE.hidden = !excluded.length;
        sbE.textContent = excluded.length
          ? t("ws.season.badgeExcluded", { classes: excluded.map(function (c) { return className(c); }).join(state.lang === "ar" ? "، " : ", ") })
          : "";
      } else sbE.hidden = true;
      var sbD = $("#sb-detected");
      sbD.hidden = state.season !== "custom";
      if (state.season === "custom") sbD.textContent = t("ws.season.detected", { family: t("ws.season.family." + family) });
    }
    var fullNote = $("#season-full-note");
    if (fullNote) fullNote.hidden = !(currentScheme() === "crops" && state.season === "full");
    $("#season-competing").textContent = t("ws.season.competing", { classes: names.join(" · ") });
  }

  function renderParams() {
    var box = $("#param-controls"); box.innerHTML = "";
    var algo = I.algorithmByKey(state.algorithm);
    var defs = I.defaults();
    algo.params.forEach(function (pk) {
      var p = I.PARAMS[pk];
      var row = el("div", "param-row");
      var lab = el("label", null, t("ws.algorithm." + pk));
      lab.className = "field-hint";
      var wrap = el("div");
      var range = el("input"); range.type = "range";
      range.min = String(p.min); range.max = String(p.max); range.step = String(p.step);
      range.value = String(state.params[pk] != null ? state.params[pk] : p.def);
      var out = el("output", "num", range.value);
      range.addEventListener("input", function () { out.textContent = range.value; state.params[pk] = parseFloat(range.value); savePrefs(); });
      lab.appendChild(range);
      lab.appendChild(out);
      row.appendChild(lab); row.appendChild(out);
      wrap.appendChild(row);
      box.appendChild(wrap);
    });
    // cloud slider for every algorithm (scene filter)
    var p = I.PARAMS.cloudMax;
    var row = el("div", "param-row");
    var lab = el("label", null, t("ws.algorithm.cloud"));
    lab.className = "field-hint";
    var range = el("input"); range.type = "range";
    range.min = String(p.min); range.max = String(p.max); range.step = String(p.step);
    range.value = String(state.params.cloudMax != null ? state.params.cloudMax : p.def);
    var out = el("output", "num", range.value);
    range.addEventListener("input", function () { out.textContent = range.value; state.params.cloudMax = parseFloat(range.value); savePrefs(); });
    lab.appendChild(range); lab.appendChild(out);
    row.appendChild(lab); row.appendChild(out);
    box.appendChild(row);
  }

  // ---------------------------------------------------------------- samples
  function resolveClassId(raw) {
    var s = String(raw).trim();
    if (/^\d+$/.test(s)) {
      var n = parseInt(s, 10);
      return (I.classById(n, "crops") || I.classById(n, "general")) ? n : null;
    }
    var up = s.toUpperCase();
    for (var sch = 0; sch < 2; sch++) {
      var list = I.classesOf(sch === 0 ? "crops" : "general");
      for (var i = 0; i < list.length; i++) if (list[i].code === up) return list[i].id;
      for (var j = 0; j < list.length; j++) {
        if (list[j].en.toLowerCase() === s.toLowerCase() || list[j].ar === s) return list[j].id;
      }
    }
    return null;
  }

  function activeIds() { return currentActiveClasses().map(function (c) { return c.id; }); }

  function addSamplePoint(latlng) {
    if (!state.picking) return;
    var classId = parseInt($("#sample-class").value, 10);
    var c = classById(classId) || sampleClass(classId);
    state.samples.push({ lon: latlng.lng, lat: latlng.lat, classId: classId });
    var mark = L.circleMarker(latlng, { radius: 6, color: "#151515", weight: 1.5, fillColor: c.color, fillOpacity: 1 });
    mark.bindTooltip(c.code + " · " + className(c));
    mark.on("click", function (ev) {
      L.DomEvent.stopPropagation(ev);
      var idx = -1;
      for (var i = 0; i < state.samples.length; i++) if (state.samples[i]._marker === mark) { idx = i; break; }
      if (idx >= 0) { state.samples.splice(idx, 1); samplesLayer.removeLayer(mark); renderSamples(); }
    });
    state.samples[state.samples.length - 1]._marker = mark;
    mark.addTo(samplesLayer);
    renderSamples();
  }

  function renderSamples() {
    var list = $("#samples-list");
    var byClass = {};
    state.samples.forEach(function (s) { var k = s.classId; byClass[k] = (byClass[k] || 0) + 1; });
    var keys = Object.keys(byClass).map(Number).sort(function (a, b) { return b - a; });
    if (!keys.length) { list.hidden = true; list.innerHTML = ""; updateSamplesState(); return; }
    list.hidden = false; list.innerHTML = "";
    keys.forEach(function (id) {
      var c = sampleClass(id);
      if (!c) return;
      var li = el("li", null);
      li.appendChild(el("span", "swatch"));
      li.lastChild.style.background = c.color;
      li.appendChild(el("span", "name", className(c) + " (" + c.code + ")"));
      li.appendChild(el("span", "n", String(byClass[id])));
      var rm = el("button", null);
      rm.type = "button";
      rm.title = t("ws.aoi.removePoint");
      rm.innerHTML = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>';
      rm.addEventListener("click", function () {
        state.samples = state.samples.filter(function (s) { return s.classId !== id; });
        refreshSampleMarkers();
        renderSamples();
      });
      li.appendChild(rm);
      list.appendChild(li);
    });
    updateSamplesState();
  }
  function refreshSampleMarkers() {
    samplesLayer.clearLayers();
    state.samples.forEach(function (s) {
      var c = sampleClass(s.classId);
      if (!c) return;
      var mark = L.circleMarker([s.lat, s.lon], { radius: 6, color: "#151515", weight: 1.5, fillColor: c.color, fillOpacity: 1 });
      s._marker = mark;
      mark.addTo(samplesLayer);
    });
  }
  function updateSamplesState() {
    var node = $("#samples-state"); if (!node) return;
    var algo = I.algorithmByKey(state.algorithm);
    if (algo.group !== "supervised") { node.textContent = t("ws.samples.unused"); return; }
    if (!state.samples.length) { node.textContent = t("ws.samples.none"); return; }
    var k = {}; state.samples.forEach(function (s) { k[s.classId] = 1; });
    var nCls = Object.keys(k).length;
    node.textContent = state.samples.length >= 20 && nCls >= 2
      ? t("ws.samples.ok", { n: fmt(state.samples.length, 0), k: fmt(nCls, 0) })
      : t("ws.samples.few", { n: fmt(state.samples.length, 0), k: fmt(nCls, 0) });
  }
  function updateSamplesUI() {
    var sel = $("#sample-class");
    sel.innerHTML = "";
    var act = currentActiveClasses();
    act.forEach(function (c) {
      var o = el("option", null, className(c) + " · " + c.code);
      o.value = String(c.id); sel.appendChild(o);
    });
    updateSamplesState();
  }
  function initSamples() {
    $("#sample-pick").addEventListener("click", function () {
      state.picking = !state.picking;
      var b = $("#sample-pick");
      b.classList.toggle("is-on", state.picking);
      b.textContent = state.picking ? t("ws.samples.stop") : t("ws.samples.pick");
      var hint = $("#samples-state");
      if (state.picking) {
        var c = classById(parseInt($("#sample-class").value, 10));
        hint.textContent = t("ws.samples.pickHint", { class: className(c) });
      } else updateSamplesState();
    });
    $("#samples-clear").addEventListener("click", function () {
      state.samples = []; samplesLayer.clearLayers(); state.picking = false;
      var b = $("#sample-pick"); b.classList.remove("is-on"); b.textContent = t("ws.samples.pick");
      renderSamples();
    });
    var input = $("#samples-csv");
    input.addEventListener("change", function () {
      if (!input.files || !input.files.length) return;
      var file = input.files[0];
      file.text().then(function (text) {
        try {
          var res = G.parseSamplesCsv(text, resolveClassId);
          // keep every valid sample — the engine applies the seasonal filter
          // per run; the seasonal badge shows what is in season right now
          state.samples = state.samples.concat(res.samples);
          refreshSampleMarkers();
          renderSamples();
          toast(t("ws.samples.loaded", { n: fmt(res.samples.length, 0) }) + (res.skipped ? t("ws.samples.skipped", { n: fmt(res.skipped, 0) }) : ""));
        } catch (err) { toast(errorText(err), true); }
      });
      input.value = "";
    });
  }

  // ---------------------------------------------------------------- preview backend adapter
  // Swap this object for a request to your Earth Engine run endpoint; the workspace
  // and the results panel only speak this RunResult-shaped interface.
  var DVBackend = {
    mode: "preview",
    seedOf: function (input) {
      var s = input.algorithm + "|" + input.scheme + "|" + input.season + "|" + (input.year || "") + "|" + (input.dateFrom || "") + "|" + (input.dateTo || "") + "|" + JSON.stringify(input.params || {}) + "|" + (input.samplePoints ? input.samplePoints.length : 0);
      var h = 0;
      for (var i = 0; i < s.length; i++) { h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; }
      return (h >>> 0) % 100000;
    },
    run: function (input) {
      var algo = I.algorithmByKey(input.algorithm);
      var per = input.season === "custom"
        ? { dateFrom: input.dateFrom, dateTo: input.dateTo }
        : I.period(input.season, input.year || I.DEFAULT_YEAR);
      var scheme = input.scheme === "crops" ? "crops" : "general";
      var family = I.seasonFamily(input.season, input.dateFrom, input.dateTo);
      var res;
      if (algo.key === "kmeans") {
        var k = input.params && input.params.kClusters != null ? input.params.kClusters : I.PARAMS.kClusters.def;
        res = G.buildClusterGrid(input.aoiGeo, k, this.seedOf(input));
        res.isKmeans = true;
        res.kClusters = k;
      } else {
        // preview grid over the scheme's active classes, weighted by the
        // class share of the reference sample set (D.SCHEMES priors)
        var priors = (D.SCHEMES[scheme].priors[family] || D.SCHEMES[scheme].priors.full) || {};
        var classes = I.activeClasses(scheme, family).map(function (c) {
          return { id: c.id, weight: priors[c.id] != null ? priors[c.id] : 0.05 };
        });
        res = G.buildPreviewGrid(input.aoiGeo, classes, this.seedOf(input));
      }
      var shares = G.previewShares(res);
      var gridArea = G.gridAreaM2(res);
      var exact = state.aoi.areaM2; // geodesic polygon area (the quantity a real run would report)
      var classes = shares.map(function (s) {
        var c = classById(s.classId, scheme);
        return {
          classId: s.classId, code: c ? c.code : null, en: c ? c.en : "", ar: c ? c.ar : "", color: c ? c.color : "#cccccc",
          name: className(c),
          share: s.share, percent: s.share * 100,
          areaM2: s.share * exact,
          nameCluster: null
        };
      });
      if (res.isKmeans) {
        classes = classes.map(function (c) {
          return {
            classId: c.classId, code: null, name: t("ws.results.cluster", { n: c.classId }),
            color: clusterColor(c.classId), share: c.share, percent: c.percent, areaM2: c.areaM2
          };
        });
      }
      var samplesInfo = null;
      if (algo.group === "supervised") {
        samplesInfo = input.samplePoints && input.samplePoints.length >= 20 && distinctClasses(input.samplePoints) >= 2
          ? { source: "manual", n: input.samplePoints.length }
          : { source: "builtin", n: D.REFERENCE_POINTS ? D.REFERENCE_POINTS.n : 795 };
      }
      return {
        mode: "preview",
        algorithm: algo.key, algorithmName: t("algo.names." + algo.key),
        scheme: scheme, family: family,
        activeClassIds: I.activeClassIds(scheme, family),
        excludedClassIds: scheme === "crops" ? I.classesOf("crops").map(function (c) { return c.id; }).filter(function (id) { return I.activeClassIds(scheme, family).indexOf(id) < 0; }) : [],
        season: input.season, dateFrom: per.dateFrom, dateTo: per.dateTo,
        tileUrl: null,
        previewImage: G.gridToDataUrl(res, colorOf, 0.85),
        grid: res,
        oa: null, kappa: null,
        classes: classes,
        nImages: null, nTrain: null, nVal: null,
        sampleSource: samplesInfo ? samplesInfo.source : null,
        nReferencePoints: samplesInfo ? samplesInfo.n : null,
        durationMs: 0,
        noteCodes: [res.isKmeans ? "kmeans_no_accuracy" : (algo.key === "signature" ? "instant_estimate" : null), "preview"].filter(Boolean),
        areaKm2: G.m2ToKm2(exact)
      };
    }
  };
  function distinctClasses(points) {
    var seen = {};
    points.forEach(function (p) { seen[p.classId] = 1; });
    return Object.keys(seen).length;
  }
  function colorOf(classId) {
    var c = classById(classId);
    return hexToRgb(c ? c.color : "#cccccc");
  }
  function clusterColor(n) {
    var KMEANS = ["e6194b", "3cb44b", "ffe119", "4363d8", "f58231", "911eb4", "46f0f0", "f032e6",
      "d2f53c", "fabebe", "008080", "e6beff", "9a6324", "fffac8", "800000", "aaffc3",
      "808000", "ffd8b1", "000080", "808080", "ffffff", "000000", "9a6324", "ffd700",
      "4363d8", "469990", "9a11f0", "e6194b", "3cb44b", "ffe119"];
    return "#" + KMEANS[(n - 1) % KMEANS.length];
  }
  function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex);
    return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)];
  }

  // ---------------------------------------------------------------- live backend (Earth Engine)
  // Two ways to go live:
  //  1. automatic — the server exposes /api/gee/* with a real GEE service-account key;
  //     the app probes /api/gee/health at boot and switches every run to it.
  //  2. explicit — a <script> setting window.DV_BACKEND_URL (or ?backend=https://…/api/run)
  //     pointing at any RunResult-shaped endpoint.
  // The endpoint receives the engine's RunInput JSON (aoiGeo + algorithm + season + params +
  // samplePoints) and answers with a RunResult: { mode:"live", tileUrl, oa, kappa, classes:[…],
  // confusion, dateFrom, dateTo, nImages, nTrain, nVal, sampleSource, durationMs, downloadUrl }.
  // Class areas then come from Earth Engine itself (areaKm2 per class), not from the local grid.
  function backendUrl() {
    // runtime override wins: window.DV_BACKEND_URL = "https://…/api/run" (also ?backend=… on load)
    if (typeof window.DV_BACKEND_URL === "string" && window.DV_BACKEND_URL) return window.DV_BACKEND_URL;
    try {
      var q = new URLSearchParams(location.search).get("backend");
      if (q) return q;
    } catch (e) { /* older browsers */ }
    return null;
  }
  function isLive() { return !!backendUrl() || state.gee.live; }
  function liveUrl() { return backendUrl() || (state.gee.live ? state.gee.url : null); }

  /** ONE authoritative health check at boot; its verdict propagates to the
   *  badge, the banner, the run labels and the saved history. Only the SERVER
   *  saying "no key" (demo / engine_error) is treated as preview mode — a
   *  network failure is "checking", never a false preview banner; and a
   *  successful live run reconciles the state (markGeeLive). */
  function geeProbe() {
    if (!(S && S.geeHealth)) { state.gee.checked = true; renderGeeBadge(); return Promise.resolve(false); }
    return S.geeHealth().then(function (h) {
      state.gee.checked = true;
      state.gee.live = !!(h && h.mode === "live");
      state.gee.demoConfirmed = !!(h && (h.mode === "demo" || h.mode === "engine_error"));
      state.gee.unsure = !!(h && (h.mode === "unreachable" || h.mode === "error"));
      state.gee.url = S.apiBase() + "/api/gee/run";
      renderGeeBadge();
      if (state.gee.live && state.aoi) {
        // once per browser session — every visitor prewarming on every
        // load would stampede Earth Engine's per-user quota
        try {
          if (!sessionStorage.getItem("tx_prewarm")) {
            sessionStorage.setItem("tx_prewarm", "1");
            prewarm(buildRunInput(state.algorithm));
          }
        } catch (e) { /* best-effort */ }
      }
      return state.gee.live;
    }, function () {
      state.gee.checked = true; state.gee.live = false; state.gee.unsure = true; renderGeeBadge();
      return false;
    });
  }
  /** A live run completing is the strongest possible evidence that Earth
   *  Engine is configured — if the boot health probe had failed (timeout on a
   *  cold auth), reconcile every mode indicator instead of showing a preview
   *  banner over live results. */
  function markGeeLive() {
    if (state.gee.live) return;
    state.gee.live = true;
    state.gee.checked = true;
    renderGeeBadge();
  }
  function renderGeeBadge() {
    var b = $("#gee-badge");
    if (b) {
      if (!state.gee.checked && !backendUrl()) { b.textContent = t("ws.gee.checking"); b.className = "chip"; }
      else if (isLive()) { b.textContent = t("ws.gee.live"); b.className = "chip is-live"; }
      else if (state.gee.unsure && state.gee.checked) { b.textContent = t("ws.gee.unsure"); b.className = "chip"; }
      else { b.textContent = t("ws.gee.preview"); b.className = "chip"; }
    }
    var lb = $("#league-btn"); if (lb) lb.hidden = !isLive();
    var ss = $("#scene-seg"); if (ss) ss.hidden = !isLive();
    applyModeBadge(); // the header's preview/live badge follows the same state
  }

  /** POST JSON with a long abort timeout (cold Earth Engine graphs run for minutes). */
  function liveFetch(url, body, timeoutMs) {
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, timeoutMs || 330000) : null;
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctl ? ctl.signal : undefined
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      if (!res.ok) {
        return res.text().then(function (tx) {
          var code = "BACKEND_" + res.status;
          try { var j = JSON.parse(tx); if (j && j.error) code = j.error; } catch (e) { /* keep HTTP code */ }
          throw { code: code, message: String(tx).slice(0, 300) };
        });
      }
      return res.json();
    }, function (err) {
      if (timer) clearTimeout(timer);
      throw { code: "BACKEND", message: String(err && err.message || err) };
    });
  }

  /** Engine RunResult → the shape this UI's renderer speaks. */
  function normalizeLiveResult(jr, input) {
    if (!jr || !jr.classes) throw { code: "BACKEND_BAD" };
    var scheme = jr.scheme === "crops" || (input && input.scheme) === "crops" ? "crops" : "general";
    var classes = jr.classes.map(function (c) {
      var cls = classById(c.classId, scheme);
      return {
        classId: c.classId, code: c.code != null ? c.code : (cls ? cls.code : null),
        en: c.en != null ? c.en : (cls ? cls.en : ""), ar: c.ar != null ? c.ar : (cls ? cls.ar : ""),
        color: c.color || (cls ? cls.color : "#cccccc"),
        name: c.name != null ? c.name : className(cls),
        share: c.percent != null ? c.percent / 100 : (c.areaKm2 != null && jr.areaKm2 ? c.areaKm2 / jr.areaKm2 : 0),
        percent: c.percent != null ? c.percent : (c.areaKm2 != null && jr.areaKm2 ? c.areaKm2 / jr.areaKm2 * 100 : 0),
        areaM2: c.areaKm2 != null ? c.areaKm2 * 1e6 : (c.areaFeddan != null ? c.areaFeddan * 4200 : 0),
        pa: typeof c.pa === "number" ? c.pa : null,
        ua: typeof c.ua === "number" ? c.ua : null,
        f1: typeof c.f1 === "number" ? c.f1 : null,
        support: c.support || 0
      };
    });
    if (jr.confusion && jr.confusion.rows && jr.confusion.total == null) {
      jr.confusion.total = jr.confusion.rows.reduce(function (s2, row) { return s2 + row.reduce(function (s3, v) { return s3 + v; }, 0); }, 0);
    }
    var algo = (input && input.algorithm) || jr.algorithm;
    var noteCodes = (jr.notes && jr.notes.length ? jr.notes.slice() : (jr.noteCode ? [jr.noteCode] : [])).slice();
    // honest insight: weak measured accuracy at the crop level
    if (typeof jr.oa === "number" && scheme === "crops" && jr.oa < 0.55 && noteCodes.indexOf("weak_accuracy") < 0) noteCodes.push("weak_accuracy");
    // NOTE: no builtin_/manual_training notes — the dedicated training-set
    // line under Results is the single provenance (it used to render twice)
    return {
      mode: "live",
      algorithm: algo, algorithmName: t("algo.names." + algo),
      scheme: scheme,
      family: jr.family || (input && input.family) || null,
      activeClassIds: jr.activeClassIds || null,
      excludedClassIds: jr.excludedClassIds || [],
      season: (input && input.season) || jr.season,
      dateFrom: jr.dateFrom || (input && input.dateFrom), dateTo: jr.dateTo || (input && input.dateTo),
      tileUrl: jr.tileUrl || null,
      overlayUrl: jr.overlayUrl || null, overlayBounds: jr.overlayBounds || null,
      timings: jr.timings || null,
      previewImage: null, grid: null,
      oa: typeof jr.oa === "number" ? jr.oa : null,
      kappa: typeof jr.kappa === "number" ? jr.kappa : null,
      classes: classes,
      confusion: jr.confusion || null,
      nValPoints: jr.nValPoints != null ? jr.nValPoints : null,
      nTrainPoints: jr.nTrainPoints != null ? jr.nTrainPoints : null,
      nImages: jr.nImages != null ? jr.nImages : null,
      nTrain: jr.nTrain != null ? jr.nTrain : null,
      nVal: jr.nVal != null ? jr.nVal : null,
      downloadScaleM: jr.downloadScaleM != null ? jr.downloadScaleM : null,
      cached: jr.cached === true,
      sampleSource: jr.sampleSource || null,
      sampleClassCounts: jr.sampleClassCounts || null,
      nReferencePoints: jr.nReferencePoints != null ? jr.nReferencePoints : null,
      durationMs: jr.durationMs || null,
      noteCodes: noteCodes,
      featureStack: jr.featureStack || null,   // v3 S1+S2 fusion indicator (48+24 bands)
      downloadUrl: jr.downloadUrl || null,
      areaKm2: jr.areaKm2 != null ? jr.areaKm2 : G.m2ToKm2(state.aoi ? state.aoi.areaM2 : 0)
    };
  }

  function runLive(input, fresh) {
    var body = JSON.parse(JSON.stringify(input)); // drop marker functions, if any
    if (fresh) body.fresh = true;                  // bypass the server result cache
    return liveFetch(liveUrl(), body, 330000).then(function (jr) {
      var res = normalizeLiveResult(jr, input);
      if (!res.tileUrl) throw { code: "BACKEND_BAD" };
      return res;
    });
  }

  // ---------------------------------------------------------------- run + results
  /* Client-side run cache: a completed live run is kept keyed by the full
   * input signature, so switching back to an already-computed algorithm,
   * preset or level renders in <200 ms (plus the server-side cache behind
   * /api/gee/run for other devices / cold starts). "Re-run fresh" bypasses
   * both. Entries also come from the saved run history (Neon) at login. */
  var runCache = new Map();       // key → normalized result
  var runCacheKey = function (input) {
    var parts = [
      "v" + (D.SCHEME_VERSION || 4),   // palette / active-set revision: old cached runs miss once
      input.scheme, input.algorithm, input.season,
      input.season === "custom" ? (input.dateFrom + ".." + input.dateTo) : String(input.year || ""),
      JSON.stringify(input.params || {}),
      String(input.cloudMax != null ? input.cloudMax : ""),
      (input.samplePoints || []).map(function (p) { return p.classId + "," + (+p.lon).toFixed(5) + "," + (+p.lat).toFixed(5); }).sort().join(";"),
      JSON.stringify(input.aoiGeo ? { t: input.aoiGeo.type, n: (input.aoiGeo.coordinates || []).length } : "borj") + "|" + aoiHash(input.aoiGeo),
    ];
    // NOTE: aoiName is deliberately NOT in the key — the geometry hash IS
    // the AOI's identity. A custom AOI uploaded with the same display name
    // ("GeoJSON area") must never hit a cached run of another geometry.
    return parts.join("|");
  };
  function aoiHash(aoiGeo) {
    if (!aoiGeo) return "borj";
    var str = JSON.stringify(aoiGeo);
    var h = 0;
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }
  /** Douglas-Peucker ring simplification (metres-driven tolerance): keep the
   *  shape while cutting a huge uploaded boundary (a whole governorate can
   *  carry thousands of vertices) under the payload/geometry limits. */
  function dpSimplifyRing(ring, tolM) {
    if (!ring || ring.length < 4) return ring;
    var R = 6371000;
    var toXY = function (p) { return [p[0] * Math.PI / 180 * R, p[1] * Math.PI / 180 * R]; };   // equirectangular on the ring's own scale
    var pts = ring.map(toXY);
    // perpendicular distance (m) from pts[i] to the segment a-b
    var segDist = function (a, b, p) {
      var dx = b[0] - a[0], dy = b[1] - a[1];
      var l2 = dx * dx + dy * dy;
      if (l2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
      var t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
      return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
    };
    var keep = new Array(pts.length).fill(false);
    keep[0] = keep[pts.length - 1] = true;
    var stack = [[0, pts.length - 1]];
    while (stack.length) {
      var seg = stack.pop();
      var a = seg[0], b = seg[1], iMax = -1, dMax = 0;
      for (var i = a + 1; i < b; i++) {
        var d = segDist(pts[a], pts[b], pts[i]);
        if (d > dMax) { dMax = d; iMax = i; }
      }
      if (dMax > tolM && iMax > 0) {
        keep[iMax] = true;
        stack.push([a, iMax], [iMax, b]);
      }
    }
    return ring.filter(function (_, i) { return keep[i]; });
  }
  var AOI_MAX_VERTICES = 500;
  /** simplify the AOI's geometry when it exceeds the vertex budget. The
   *  tolerance starts at ~0.1 % of the bbox diagonal and is HALVED until the
   *  result fits the budget AND the authalic area drift stays within 1 % —
   *  shape preservation is verified, not assumed (a pathological wiggly
   *  boundary needs a finer tolerance than a smooth governorate ring).
   *  Holes get the coarser tolerance; the outer ring drives the shape. */
  function simplifyAoiGeometry(fc) {
    if (!fc || !fc.features) return fc;
    var b = G.collectionBbox(fc);
    if (!b) return fc;
    var diagM = Math.hypot((b[2] - b[0]) * 111320, (b[3] - b[1]) * 111320 * Math.cos(((b[1] + b[3]) / 2) * Math.PI / 180));
    var countVertices = function (geometry) {
      if (!geometry) return 0;
      var rings = geometry.type === "Polygon" ? geometry.coordinates
        : geometry.type === "MultiPolygon" ? [].concat.apply([], geometry.coordinates) : [];
      return rings.reduce(function (s, r) { return s + r.length; }, 0);
    };
    var areaM2 = function (fcol) {
      return fcol.features.reduce(function (s, f) {
        return s + (f.geometry ? G.geometryAreaM2(f.geometry) : 0);
      }, 0);
    };
    var total = fc.features.reduce(function (s, f) { return s + countVertices(f.geometry); }, 0);
    if (total <= AOI_MAX_VERTICES) return fc;   // small enough — ship the exact geometry
    var before = areaM2(fc);
    var tol0 = Math.max(50, diagM * 0.001);   // start: ~0.1 % of the bbox diagonal, ≥ 50 m
    var simplifyGeometry = function (geometry, tolM) {
      if (!geometry) return geometry;
      var mapRings = function (rings, tolOuter, tolHole) {
        return rings.map(function (r, ri) { return dpSimplifyRing(r, ri === 0 ? tolOuter : tolHole); });
      };
      if (geometry.type === "Polygon") return { type: "Polygon", coordinates: mapRings(geometry.coordinates, tolM, tolM * 4) };
      if (geometry.type === "MultiPolygon") return {
        type: "MultiPolygon",
        coordinates: geometry.coordinates.map(function (poly) { return mapRings(poly, tolM, tolM * 4); })
      };
      return geometry;
    };
    var best = null;
    for (var tol = tol0; tol >= 5; tol = tol / 2) {
      var feats = fc.features.map(function (f) { return { type: "Feature", properties: f.properties || {}, geometry: simplifyGeometry(f.geometry, tol) }; });
      var out = { type: "FeatureCollection", features: feats };
      var after = feats.reduce(function (s, f) { return s + countVertices(f.geometry); }, 0);
      var drift = before > 0 ? Math.abs(areaM2(out) - before) / before : 0;
      // keep the best-so-far: shape-preserved results win; among those the
      // coarsest (fewest vertices) that still fits the budget. A drifted
      // result only serves as fallback while nothing better exists, and a
      // finer pass with a smaller drift ALWAYS replaces it.
      if (!best || drift < best.drift || (drift <= 0.01 && after <= AOI_MAX_VERTICES)) {
        best = { fc: out, drift: drift, after: after };
      }
      if (drift <= 0.01 && after <= AOI_MAX_VERTICES) break;   // shape + budget both satisfied
    }
    var simplified = best ? best.fc : null;
    if (!simplified) {
      // no tolerance preserved the shape well enough: use the finest one
      feats = fc.features.map(function (f) { return { type: "Feature", properties: f.properties || {}, geometry: simplifyGeometry(f.geometry, 5) }; });
      simplified = { type: "FeatureCollection", features: feats };
    }
    var afterFinal = simplified.features.reduce(function (s, f) { return s + countVertices(f.geometry); }, 0);
    if (afterFinal > AOI_MAX_VERTICES) {
      // still over budget: stride-thin every ring (keeps first/last so rings stay closed)
      simplified.features.forEach(function (f) {
        var g = f.geometry;
        if (!g) return;
        var thin = function (r) {
          if (r.length < 8) return r;
          var stride = Math.ceil(r.length / Math.max(8, Math.floor(AOI_MAX_VERTICES * r.length / afterFinal)));
          var out = r.filter(function (_, i) { return i % stride === 0 || i === r.length - 1; });
          return out.length >= 4 ? out : r;
        };
        if (g.type === "Polygon") g.coordinates = g.coordinates.map(function (r, ri) { return ri === 0 ? thin(r) : r; });
        else if (g.type === "MultiPolygon") g.coordinates = g.coordinates.map(function (poly) { return poly.map(function (r, ri) { return ri === 0 ? thin(r) : r; }); });
      });
    }
    return simplified;
  }
  /** the GeoJSON the run requests carry: the ACTIVE AOI geometry,
   *  simplified when huge so a governorate upload never exceeds the
   *  Vercel/GEE payload limits. The map keeps drawing the exact outline;
   *  only the request geometry is simplified. */
  function runAoiGeo() {
    return state.aoi ? simplifyAoiGeometry(state.aoi.fc) : undefined;
  }

  /* live-run stage progress: data-driven — the bar advances over the elapsed
   * share of the LAST live run's measured duration (localStorage), cycling
   * the three stage labels; rAF only, no blocking renders. */
  var progressTimer = null;
  function showRunProgress() {
    var box = $("#run-progress"), label = $("#run-progress-label");
    if (!box || !label) return;
    var expected = 15000;
    try { expected = Math.max(6000, +localStorage.getItem("dv_last_live_ms") || 15000); } catch (e) { /* keep default */ }
    var t0 = Date.now();
    var bar = box.querySelector(".run-progress-bar i");
    box.hidden = false;
    if (progressTimer) cancelAnimationFrame(progressTimer);
    var tick = function () {
      var pct = Math.min(96, (Date.now() - t0) / expected * 100);
      if (bar) bar.style.width = pct + "%";
      label.textContent = t(pct < 34 ? "ws.results.stageFetch" : pct < 72 ? "ws.results.stageTrain" : "ws.results.stageRender");
      progressTimer = requestAnimationFrame(tick);
    };
    tick();
  }
  function hideRunProgress() {
    var box = $("#run-progress");
    if (box) box.hidden = true;
    if (progressTimer) { cancelAnimationFrame(progressTimer); progressTimer = null; }
  }

  /** the exact /api/gee/run input for the current workspace state */
  function buildRunInput(algoKey, schemeOverride) {
    var algo = I.algorithmByKey(algoKey || state.algorithm);
    var per = currentPeriod();
    return {
      kind: "run",
      scheme: schemeOverride || currentScheme(),
      algorithm: algo.key,
      season: state.season,
      year: state.season === "custom" ? undefined : state.year,
      dateFrom: state.season === "custom" ? per.dateFrom : undefined,
      dateTo: state.season === "custom" ? per.dateTo : undefined,
      cloudMax: state.params.cloudMax,
      params: pickParams(algo),
      samplePoints: state.samples.map(function (s) { return { classId: s.classId, lon: s.lon, lat: s.lat }; }),
      aoiGeo: runAoiGeo(),
      aoiName: state.aoi ? state.aoi.name : undefined
    };
  }
  /* Background prewarm: compute a combination BEFORE the user asks for it
   * (the default preset on workspace entry; the other classification level
   * after a run), so the click lands on the client+server cache and EE's
   * tile cache instead of a cold 15–60 s graph. Silent, one at a time,
   * never blocks or toasts. */
  var prewarmBusy = false, prewarmQueue = [];
  function prewarm(input) {
    if (!isLive() || !input) return;
    var key = runCacheKey(input);
    if (runCache.has(key)) return;
    if (prewarmQueue.some(function (q) { return q.key === key; })) return;
    prewarmQueue.push({ key: key, input: input });
    pumpPrewarm();
  }
  function pumpPrewarm() {
    if (prewarmBusy || !prewarmQueue.length) return;
    var job = prewarmQueue.shift();
    if (runCache.has(job.key)) { pumpPrewarm(); return; }
    prewarmBusy = true;
    setTimeout(function () {
      runLive(job.input, false).then(function (res) {
        runCache.set(job.key, res);
        if (runCache.size > 24) runCache.delete(runCache.keys().next().value);
        warmTiles(res);
      }, function () { /* silent */ }).then(function () {
        prewarmBusy = false; pumpPrewarm();
      });
    }, 1200);
  }
  /** fetch the preview-zoom tiles once so EE caches them server-side —
   *  the user's first paint then comes from warm tiles (~0.5 s, measured)
   *  instead of cold per-tile graph renders (6–18 s each, measured) */
  function warmTiles(res) {
    if (!res || !res.tileUrl || !state.aoi) return;
    try {
      var b = G.collectionBbox(state.aoi.fc);
      var z = 11, grid = tileGridFor(b, z);
      if (grid.nx * grid.ny > 16) { z = 10; grid = tileGridFor(b, z); }
      for (var i = 0; i < grid.nx * grid.ny; i++) {
        var img = new Image();
        img.src = res.tileUrl.replace("{z}", z)
          .replace("{x}", String(grid.x0 + (i % grid.nx)))
          .replace("{y}", String(grid.y0 + Math.floor(i / grid.nx)));
      }
      if (res.overlayUrl) { var ov = new Image(); ov.src = res.overlayUrl; }
    } catch (e) { /* best-effort */ }
  }

  function runPreview(algorithmKey, opts) {
    opts = opts || {};
    if (!state.aoi) { toast(t("ws.needAoi"), true); return; }
    var algo = I.algorithmByKey(algorithmKey || state.algorithm);
    var btn = $("#run-btn");
    var input = buildRunInput(algo.key);
    var cacheKey = runCacheKey(input);
    btn.disabled = true; btn.dataset.running = "1"; var runLab = btn.querySelector("span"); if (runLab) runLab.textContent = t("ws.running");
    var done = function () { delete btn.dataset.running; btn.disabled = !state.aoi; var l2 = btn.querySelector("span"); if (l2) l2.textContent = t("tx2.workspace.run"); hideRunProgress(); };
    var finish = function (res, fromCache) {
      state.results = res;
      state.results._input = input;   // the export endpoint replays exactly this
      state.results.algorithm = algo.key;
      state.resultsParams = { params: pickParams(algo), cloudMax: state.params.cloudMax };
      if (fromCache) res.fromCache = true; else res.fromCache = false;
      if (!fromCache && res.mode === "live" && res.durationMs) {
        try { localStorage.setItem("dv_last_live_ms", String(res.durationMs)); } catch (e) { /* ignore */ }
      }
      recordCompare(res);            // the compare table shows every measured run
      if (res.mode === "live") markGeeLive();  // one source of truth: a live run means live mode
      showOverlay();
      renderResults();
      renderLegend();
      if (!fromCache) {
        runCache.set(cacheKey, res);  // instant on the way back
        if (runCache.size > 24) runCache.delete(runCache.keys().next().value);
        saveRunSnapshot(input, res);  // server history (no-op when offline / not signed in via server)
      }
      done();
    };
    if (isLive()) {
      // cached result for this exact input → instant, with a fresh re-run chip
      if (!opts.fresh) {
        var cached = runCache.get(cacheKey);
        if (cached) { finish(cached, true); return; }
      }
      showRunProgress();
      // map-first phase in parallel: tileUrl arrives in seconds and the
      // classification starts coloring while areas/accuracy still compute
      var runToken = (state._runToken = (state._runToken || 0) + 1);
      if (!opts.fresh) {
        var mapBody = JSON.parse(JSON.stringify(input)); mapBody.mapOnly = true;
        liveFetch(liveUrl(), mapBody, 120000).then(function (jr) {
          if (state._runToken !== runToken || !jr || !jr.tileUrl || jr.classes && jr.classes.length) return;
          showEarlyOverlay(jr.tileUrl);
        }, function () { /* the full run is authoritative */ });
      }
      runLive(input, opts.fresh).then(function (res) {
        state.lastRunError = null; finish(res, false);
        // prewarm the other level for this AOI/season/algorithm — the
        // Land cover ⇄ Crop type switch then answers from cache
        prewarm(buildRunInput(algo.key, input.scheme === "crops" ? "general" : "crops"));
      }, function (err) {
        state.lastRunError = errorText(err);
        toast(state.lastRunError, true);
        state.results = null;
        renderResults(); renderLegend();
        done();
      });
    } else {
      setTimeout(function () {
        try { finish(DVBackend.run(input), false); }
        catch (err) {
          toast(errorText(err), true);
          state.results = null;
          renderResults();
        } finally { done(); }
      }, 30);
    }
  }
  function pickParams(algo) {
    var out = {};
    algo.params.forEach(function (pk) { out[pk] = state.params[pk] != null ? state.params[pk] : I.PARAMS[pk].def; });
    return out;
  }

  /** mount the map-first tile layer while stats compute (replaced by
   *  showOverlay when the full result lands) */
  function showEarlyOverlay(tileUrl) {
    if (!map || !tileUrl) return;
    if (overlayPreviewLayer) { map.removeLayer(overlayPreviewLayer); overlayPreviewLayer = null; }
    if (bakedOverlay) { map.removeLayer(bakedOverlay); bakedOverlay = null; }
    var opEl = $("#overlay-opacity");
    overlayPreviewLayer = L.tileLayer(tileUrl, geeTileOpts({ maxNativeZoom: 11, opacity: opEl ? parseFloat(opEl.value) : 0.8, zIndex: 400 }));
    attachTileRetry(overlayPreviewLayer);
    overlayLayer = overlayPreviewLayer;
    if (state.layers.overlay !== false) overlayPreviewLayer.addTo(map);
  }
  function showOverlay() {
    if (overlayLayer) { map.removeLayer(overlayLayer); overlayLayer = null; }
    if (overlayPreviewLayer) { map.removeLayer(overlayPreviewLayer); overlayPreviewLayer = null; }
    if (bakedOverlay) { map.removeLayer(bakedOverlay); bakedOverlay = null; }
    bakedCanvas = null; bakePromise = null; bakeSettled = true;   // a new run bakes a new raster
    if (!state.results) return;
    var opEl = $("#overlay-opacity");
    if (opEl && parseFloat(opEl.value) < 0.2) { opEl.value = "0.8"; opEl.dispatchEvent(new Event("input")); }
    if (state.results.tileUrl) {
      // fastest paint first: the server-rendered single overlay image
      // (already fetched/verified server-side) mounts instantly; without
      // it, the z11 tile preview. Either way the z12 bake runs in the
      // background and replaces the preview when ready.
      var op = parseFloat($("#overlay-opacity").value);
      if (state.results.overlayUrl && state.results.overlayBounds) {
        var ob = state.results.overlayBounds;
        overlayPreviewLayer = L.imageOverlay(state.results.overlayUrl, [[ob[1], ob[0]], [ob[3], ob[2]]],
          { opacity: op, interactive: false, zIndex: 400, className: "dv-baked" });
        overlayPreviewLayer.on("error", function () {
          // expired overlay URL → tile preview takes over, never a blank map
          if (overlayPreviewLayer) map.removeLayer(overlayPreviewLayer);
          overlayPreviewLayer = L.tileLayer(state.results.tileUrl, geeTileOpts({ maxNativeZoom: 11, opacity: op, zIndex: 400 }));
          attachTileRetry(overlayPreviewLayer);
          overlayLayer = overlayPreviewLayer;
          if (state.layers.overlay !== false) overlayPreviewLayer.addTo(map);
        });
      } else {
        overlayPreviewLayer = L.tileLayer(state.results.tileUrl, geeTileOpts({ maxNativeZoom: 11, opacity: op, zIndex: 400 }));
        attachTileRetry(overlayPreviewLayer);
      }
      overlayLayer = overlayPreviewLayer;   // opacity/AB handlers target it while it lives
      if (state.layers.overlay !== false) overlayPreviewLayer.addTo(map);
      bakeOverlay(state.results).catch(function (e) {
        // bake refused (all retries exhausted): the z11 preview stays on
        // screen, and the PNG export falls back to the server raster
        try { console.warn("dv: classification bake failed", (e && e.code) || e); } catch (x) { /* noop */ }
      });
    } else if (state.results.previewImage) {
      var b = state.results.grid.bounds;
      overlayLayer = L.imageOverlay(state.results.previewImage, [[b[1], b[0]], [b[3], b[2]]], { opacity: parseFloat($("#overlay-opacity").value), interactive: false, zIndex: 400 });
    } else return;
    if (state.layers.overlay !== false && !overlayPreviewLayer) overlayLayer.addTo(map);
    if (abOn) setAbMode(true);   // re-clip the fresh overlay layer
  }
  /** Bake the live classification into ONE image overlay. The AOI's z12
   *  tiles (typically 9–25 for a study area the size of Borj El Arab) are
   *  fetched with a strict concurrency limit of 3 and up to five retries
   *  with exponential backoff until 100 % of them succeed — a single
   *  exhausted tile fails the bake rather than leaving a hole. They are
   *  stitched onto an offscreen canvas clipped exactly to the AOI bounds,
   *  converted to a Blob URL and mounted as an L.imageOverlay with
   *  image-rendering: pixelated. From then on, zooming to any level is
   *  purely local: Leaflet scales the baked image, so no Earth Engine
   *  request is issued on zoom and no blank hole can ever appear. The
   *  clipped canvas is also the export raster, which makes the PNG export
   *  instant. Completion is measured by scanning the grid, and the stitch
   *  refuses to run unless 100 % of the tiles are present — the promise
   *  resolves only with a fully verified raster, so the export and the
   *  print report can never composite a partial grid. On failure the z11
   *  preview layer simply stays on screen. */
  /** Bake zoom from the AOI's bounding box — the tile count must land in
   *  [9, 25] whatever the AOI size: a whole governorate bakes at z8–z9 (a
   *  dozen tiles), a district at z10–z11, a farm at z12–z13. Fixed z12
   *  needed hundreds of tiles for a governorate (rate-limit storm) and
   *  starved a tiny box of detail. */
  function dynamicBakeZoom(bbox) {
    var z = 12, grid = tileGridFor(bbox, z), n = grid.nx * grid.ny;
    while (n > 25 && z > 3) { z--; grid = tileGridFor(bbox, z); n = grid.nx * grid.ny; }   // governorates step down
    while (n < 9 && z < 18) { z++; grid = tileGridFor(bbox, z); n = grid.nx * grid.ny; }    // small boxes step up (sub-tile AOIs cross a tile boundary only by z16+)
    return z;
  }
  function bakeOverlay(r) {
    if (bakePromise) return bakePromise;
    bakeSettled = false;   // export buttons show "Preparing full map…" until the bake settles
    bakePromise = new Promise(function (resolve, reject) {
      var b = G.collectionBbox(state.aoi.fc);
      var z = dynamicBakeZoom(b);
      var grid = tileGridFor(b, z);
      var total = grid.nx * grid.ny;
      var tiles = new Array(total);
      var launched = new Array(total);   // true while a fetch for that tile is in flight
      var idx = 0, inFlight = 0, failed = false;
      var bakeAttempt = 0;      // whole-bake re-attempts across throttle windows
      var cooldownPending = false;   // one cooldown scheduled per throttle window
      var COOLDOWNS = [10000, 25000];   // s to wait before re-attempting the bake
      // completion is MEASURED by scanning the grid, never counted
      // incrementally: a cooldown re-attempt restarts the scan at tile 0,
      // and an incremental counter re-counts every already-loaded tile it
      // walks past, crosses "total" while tiles are still missing and
      // stitches a grid with holes — exactly how the southern tail of the
      // AOI was once exported as transparent rectangles
      var allLoaded = function () {
        for (var i = 0; i < total; i++) if (!tiles[i]) return false;
        return true;
      };
      var next = function () {
        while (idx < total && inFlight < 5 && !failed) {
          (function (i) {
            // rescan (after a cooldown): skip what is loaded or already in
            // flight — a duplicate fetch of an in-flight tile is a wasted
            // Earth Engine request
            if (tiles[i] || launched[i]) { if (allLoaded()) stitch(); return; }
            launched[i] = true; inFlight++;
            var url = r.tileUrl.replace("{z}", z).replace("{x}", String(grid.x0 + (i % grid.nx))).replace("{y}", String(grid.y0 + Math.floor(i / grid.nx)));
            loadTile(url, 5).then(function (img) {
              launched[i] = false; tiles[i] = img; inFlight--;
              if (failed) return;
              // NOTE: a measured scan, never tiles.every(Boolean) — every()
              // skips the holes of new Array(n) and is vacuously true after
              // the very first tile, which would stitch an empty grid
              if (allLoaded()) stitch(); else next();
            }, function () {
              launched[i] = false; inFlight--;
              if (failed) return;
              // a tile exhausted its five retries: Earth Engine is
              // throttling the whole burst. Cool down and re-attempt the
              // bake — already-loaded tiles are kept, only the missing
              // ones are fetched again. The cooldown is per WINDOW, not
              // per exhausted tile: every tile that gives up while a
              // cooldown is already scheduled waits for that same
              // re-attempt (per-tile consumption rejected bakes that a
              // single shared retry would have recovered)
              if (bakeAttempt < COOLDOWNS.length) {
                if (!cooldownPending) {
                  cooldownPending = true;
                  idx = 0;   // the re-attempt rescans the grid from tile 0
                  var wait = COOLDOWNS[bakeAttempt++];
                  setTimeout(function () { cooldownPending = false; next(); }, wait);
                }
              } else if (!cooldownPending) {
                failed = true;                    // 100 % of tiles or no bake
                bakeSettled = true;
                reject({ code: "bake_failed" });
              }
            });
          })(idx++);
        }
      };
      // start after a short delay: the z11 preview's own tile burst goes
      // first, so the two never stampede Earth Engine together
      setTimeout(next, 300);
      var stitch = function () {
        // hard gate before compositing: 100 % of the AOI-intersecting tiles
        // must actually be present. PNG export and the print report await
        // this very promise, so it must never resolve with a partial grid —
        // refuse instead of stitching blank rectangles over the map
        var missing = 0;
        for (var i = 0; i < total; i++) if (!tiles[i]) missing++;
        if (missing) { bakeSettled = true; reject({ code: "bake_incomplete", missing: missing, total: total }); return; }
        var W = grid.nx * 256, H = grid.ny * 256;
        var cv = document.createElement("canvas");
        cv.width = W; cv.height = H;
        var ctx = cv.getContext("2d");
        tiles.forEach(function (img, i) {
          ctx.drawImage(img, (i % grid.nx) * 256, Math.floor(i / grid.nx) * 256, 256, 256);
        });
        // clip exactly to the AOI bounds: fractional tile coords → pixels
        var tl = ll2tile(b[0], b[3], z), br = ll2tile(b[2], b[1], z);
        var fx = (tl[0] - grid.x0) * 256, fy = (tl[1] - grid.y0) * 256;
        var fw = (br[0] - tl[0]) * 256, fh = (br[1] - tl[1]) * 256;
        var cw = Math.max(2, Math.round(fw)), ch = Math.max(2, Math.round(fh));
        var out = document.createElement("canvas");
        out.width = cw; out.height = ch;
        out.getContext("2d").drawImage(cv, fx, fy, fw, fh, 0, 0, cw, ch);
        bakedCanvas = out;                       // the export raster
        out.toBlob(function (blob) {
          if (!blob) { bakeSettled = true; reject({ code: "bake_blob" }); return; }
          if (bakedUrl) { try { URL.revokeObjectURL(bakedUrl); } catch (e) { /* noop */ } }
          bakedUrl = URL.createObjectURL(blob);
          bakedOverlay = L.imageOverlay(bakedUrl, [[b[1], b[0]], [b[3], b[2]]], {
            opacity: parseFloat($("#overlay-opacity").value), interactive: false, zIndex: 400, className: "dv-baked"
          });
          if (state.layers.overlay !== false) bakedOverlay.addTo(map);
          if (overlayPreviewLayer) { map.removeLayer(overlayPreviewLayer); overlayPreviewLayer = null; overlayLayer = bakedOverlay; }
          if (abOn) setAbMode(true);
          bakeSettled = true;
          resolve(out);
        }, "image/png");
      };
    });
    return bakePromise;
  }

  // ---------------------------------------------------------------- live scene layers (Sentinel-2)
  /** Toggle a true-colour / NDVI / NDWI scene layer under the classification overlay. */
  function setSceneLayer(layer) {
    if (!isLive() || !map) return;
    if (sceneActive === layer) { // click again → remove
      if (sceneLayer) { map.removeLayer(sceneLayer); sceneLayer = null; }
      sceneActive = null;
      $$("#scene-seg button").forEach(function (b) { b.classList.remove("is-on"); });
      return;
    }
    sceneActive = layer;
    $$("#scene-seg button").forEach(function (b) { b.classList.toggle("is-on", b.getAttribute("data-scene") === layer); });
    var per = currentPeriod();
    liveFetch((backendUrl() ? backendUrl().replace(/\/api\/gee\/run$/, "") : S.apiBase()) + "/api/gee/scene", {
      layer: layer, season: state.season, year: state.season === "custom" ? undefined : state.year,
      dateFrom: per.dateFrom, dateTo: per.dateTo,
      cloudMax: state.params.cloudMax != null ? state.params.cloudMax : I.PARAMS.cloudMax.def
    }, 130000).then(function (j) {
      if (!j || !j.tileUrl) throw { code: "scene_failed" };
      if (sceneLayer) map.removeLayer(sceneLayer);
      sceneLayer = L.tileLayer(j.tileUrl, geeTileOpts({ opacity: 0.9, zIndex: 300 }));
      attachTileRetry(sceneLayer);
      sceneLayer.addTo(map);
    }, function (err) {
      sceneActive = null;
      $$("#scene-seg button").forEach(function (b) { b.classList.remove("is-on"); });
      toast(errorText(err), true);
    });
  }

  /** NDVI time-series popup at a clicked point (live mode). */
  function ndviPointPopup(latlng) {
    if (!map) return;
    var per = currentPeriod();
    var pop = L.popup({ className: "ndvi-pop", maxWidth: 320 })
      .setLatLng(latlng)
      .setContent('<h4>' + esc(t("ws.ndvi.loading")) + '</h4><p class="num" style="font-size:.75rem">' + latlng.lat.toFixed(5) + ", " + latlng.lng.toFixed(5) + '</p>')
      .openOn(map);
    var base = backendUrl() ? backendUrl().replace(/\/api\/gee\/run$/, "") : (S ? S.apiBase() : "");
    liveFetch(base + "/api/gee/ndvi-point", {
      lon: +latlng.lng.toFixed(6), lat: +latlng.lat.toFixed(6),
      season: state.season, year: state.season === "custom" ? undefined : state.year,
      dateFrom: per.dateFrom, dateTo: per.dateTo,
      cloudMax: state.params.cloudMax != null ? state.params.cloudMax : I.PARAMS.cloudMax.def
    }, 130000).then(function (j) {
      var series = (j && j.series) || [];
      if (!series.length) {
        pop.setContent('<h4>' + esc(t("ws.ndvi.title")) + '</h4><p class="num" style="font-size:.75rem">' + latlng.lat.toFixed(5) + ", " + latlng.lng.toFixed(5) + '</p><p>' + esc(t("ws.ndvi.empty")) + '</p>');
        return;
      }
      pop.setContent('<h4>' + esc(t("ws.ndvi.title")) + '</h4><p class="num" style="font-size:.75rem">' + latlng.lat.toFixed(5) + ", " + latlng.lng.toFixed(5) + '</p>' + ndviChartSvg(series));
    }, function () {
      pop.setContent('<h4>' + esc(t("ws.ndvi.title")) + '</h4><p>' + esc(t("errors.ndvi_failed")) + '</p>');
    });
  }

  /** Small inline SVG line chart of the NDVI series. */
  function ndviChartSvg(series) {
    var w = 280, h = 120, padL = 30, padB = 16, padT = 8;
    var n = series.length;
    var xs = series.map(function (p, i) { return padL + (n > 1 ? (w - padL - 6) * i / (n - 1) : 0); });
    var ys = series.map(function (p) {
      var v = Math.max(-0.5, Math.min(1, p.v == null ? 0 : p.v));
      return padT + (1 - (v + 0.5) / 1.5) * (h - padT - padB);
    });
    var path = xs.map(function (x, i) { return (i ? "L" : "M") + x.toFixed(1) + "," + ys[i].toFixed(1); }).join("");
    var dots = xs.map(function (x, i) {
      return '<circle cx="' + x.toFixed(1) + '" cy="' + ys[i].toFixed(1) + '" r="2.6" fill="#3e8f29"><title>'
        + esc(series[i].d + " · " + (series[i].v == null ? "—" : series[i].v.toFixed(2))) + '</title></circle>';
    }).join("");
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto" role="img">'
      + '<line x1="' + padL + '" y1="0" x2="' + padL + '" y2="' + (h - padB) + '" stroke="#ccc"/>'
      + '<text x="2" y="' + (padT + 4) + '" font-size="9" fill="#666">1.0</text>'
      + '<text x="2" y="' + (h - padB) + '" font-size="9" fill="#666">-0.5</text>'
      + '<line x1="' + padL + '" y1="' + (h - padB) + '" x2="' + (w - 4) + '" y2="' + (h - padB) + '" stroke="#ccc"/>'
      + '<path d="' + path + '" fill="none" stroke="#3e8f29" stroke-width="2"/>' + dots
      + '<text x="' + padL + '" y="' + (h - 4) + '" font-size="9" fill="#666">' + esc(series[0].d) + '</text>'
      + '<text x="' + (w - 4) + '" y="' + (h - 4) + '" font-size="9" fill="#666" text-anchor="end">' + esc(series[n - 1].d) + '</text>'
      + '</svg>';
  }

  // ---------------------------------------------------------------- accuracy league (live compare-all)
  function initLeague() {
    var dlg = $("#league-dialog");
    if (!dlg || !dlg.showModal) { var lb0 = $("#league-btn"); if (lb0) lb0.hidden = true; return; }
    $("#league-btn").addEventListener("click", function () {
      if (!state.aoi) { toast(t("ws.needAoi"), true); return; }
      runLeague();
    });
    $("#league-close").addEventListener("click", function () { dlg.close(); });
  }

  function leaguePayload() {
    var algo = I.algorithmByKey(state.algorithm);
    var per = currentPeriod();
    return {
      kind: "compare",
      scheme: currentScheme(),
      season: state.season,
      year: state.season === "custom" ? undefined : state.year,
      dateFrom: state.season === "custom" ? per.dateFrom : undefined,
      dateTo: state.season === "custom" ? per.dateTo : undefined,
      cloudMax: state.params.cloudMax,
      params: pickParams(algo),
      samplePoints: state.samples.map(function (s) { return { classId: s.classId, lon: s.lon, lat: s.lat }; }),
      aoiGeo: runAoiGeo(),
      aoiName: state.aoi.name
    };
  }

  function runLeague() {
    var dlg = $("#league-dialog"), status = $("#league-status"), tbl = $("#league-table"), bestBtn = $("#league-best-btn");
    if (!isLive()) { toast(t("errors.gee_not_configured"), true); return; }
    status.textContent = t("ws.league.running");
    bestBtn.hidden = true;
    tbl.innerHTML = "";
    dlg.showModal();
    var input = leaguePayload();
    liveFetch(liveUrl(), input, 330000).then(function (j) {
      if (!j || !Array.isArray(j.summary) || !j.best) throw { code: "BACKEND_BAD" };
      status.textContent = "";
      var thead = el("thead"), trh = el("tr");
      [t("ws.league.cols.algo"), t("ws.league.cols.oa"), t("ws.league.cols.kappa")].forEach(function (h) { trh.appendChild(el("th", null, h)); });
      thead.appendChild(trh); tbl.appendChild(thead);
      var tbody = el("tbody");
      var bestIdx = 0;
      j.summary.forEach(function (row, i) {
        // the engine returns the summary sorted by OA (desc) — the winner is the first scored row
        if (row.oa != null && j.summary[bestIdx].oa == null) bestIdx = i;
        var tr = el("tr");
        var td0 = el("td", "wrap", t("algo.names." + row.algorithm));
        if (row.oa != null) {
          var tag = el("span", "chip", " " + t("ws.league.winner") + " ");
          tag.style.fontSize = ".68rem";
          if (i === bestIdx) td0.appendChild(tag);
        }
        tr.appendChild(td0);
        var oaCell = td(tr, row.oa != null ? fmt(row.oa * 100, 1) + "%" : t("ws.league.failed"), "num");
        if (row.oa == null && row.error) { oaCell.title = row.error; tr.title = row.error; }
        td(tr, row.kappa != null ? fmt(row.kappa, 3) : "—", "num");
        tbody.appendChild(tr);
      });
      tbl.appendChild(tbody);
      bestBtn.hidden = false;
      bestBtn.onclick = function () {
        dlg.close();
        try {
          var res = normalizeLiveResult(j.best, { algorithm: j.best.algorithm, scheme: input.scheme, season: input.season, year: input.year });
          if (!res.tileUrl) throw { code: "BACKEND_BAD" };
          state.results = res;
          state.resultsParams = { params: pickParams(I.algorithmByKey(j.best.algorithm)), cloudMax: state.params.cloudMax };
          state.algorithm = j.best.algorithm; savePrefs();
          showOverlay(); renderResults(); renderLegend();
          saveRunSnapshot({ kind: "run", algorithm: j.best.algorithm, scheme: input.scheme, season: input.season, year: input.year, cloudMax: input.cloudMax, params: input.params, samplePoints: input.samplePoints, aoiGeo: input.aoiGeo, aoiName: input.aoiName }, res);
        } catch (err) { toast(errorText(err), true); }
      };
    }, function (err) {
      status.textContent = errorText(err);
      toast(errorText(err), true);
    });
  }

  function renderResults() {
    tx2SyncWorkspace();
    var body = $("#results-body"), empty = $("#results-empty");
    if (!state.results) { body.hidden = true; empty.hidden = false; renderLegend(); return; }
    body.hidden = false; empty.hidden = true;

    var r = state.results;
    var algoName = t("algo.names." + r.algorithm);
    var seasonName = t("ws.season." + r.season);
    var levelName = r.scheme === "crops" ? t("ws.level.crops") : t("ws.level.general");
    $("#results-run").textContent = t("ws.results.run", { algo: algoName, season: seasonName, period: r.dateFrom + " → " + r.dateTo })
      + " · " + t("ws.results.level", { level: r.scheme === "crops" ? "2" : "1", name: levelName });
    renderFeatureStack(r);
    // cached render → a subtle chip to recompute from scratch
    var oldChip = document.getElementById("rerun-chip"); if (oldChip) oldChip.remove();
    if (r.fromCache) {
      var chip = el("button", "rerun-chip");
      chip.type = "button";
      chip.id = "rerun-chip";
      chip.textContent = "↻ " + t("ws.results.rerun");
      chip.title = t("ws.results.fromCache");
      chip.addEventListener("click", function () { runPreview(r.algorithm, { fresh: true }); });
      var runLine = $("#results-run");
      if (runLine && runLine.parentNode) runLine.parentNode.insertBefore(chip, runLine.nextSibling);
    }
    renderTrainingSetLine(r);

    // stat cards — ONE source of truth for the total: the live run's geodesic
    // AOI area (the class table sums to exactly it), never a second formula
    var row = $("#stat-row"); row.innerHTML = "";
    var totalM2 = totalAreaM2(r);
    statCard(row, feddan(totalM2) + " ", t("ws.results.total"), t("units.feddan"));
    statCard(row, fmt(G.m2ToKm2(totalM2)) + " ", t("units.km2"), "");
    statCard(row, fmt(state.aoi.parcels ? state.aoi.parcels.length : 0, 0) + " ", t("ws.results.parcels"), "");
    var acard = el("div", "stat-card");
    if (r.mode === "live" && typeof r.oa === "number" && typeof r.kappa === "number") {
      var b1 = el("b", "num", fmt(r.oa * 100, 1) + "% ");
      b1.appendChild(el("small", null, "OA"));
      acard.appendChild(b1);
      acard.appendChild(el("span", null, t("ws.results.oa") + " " + fmt(r.oa * 100, 1) + "% · " + t("ws.results.kappa") + " " + fmt(r.kappa, 3)));
    } else {
      acard.innerHTML = "<b>— <small>" + esc(t("ws.results.notComputed")) + "</small></b><span>" + esc(t("ws.results.oa")) + " · " + esc(t("ws.results.kappa")) + "</span>";
    }
    row.appendChild(acard);

    // class table (live supervised runs add PA / UA / F1 columns)
    var liveAcc = r.mode === "live" && r.classes.some(function (c) { return c.pa != null; });
    var table = $("#class-table");
    table.innerHTML = "";
    var thead = el("thead");
    var trh = el("tr");
    var th1 = el("th", null, t("ws.results.class")); th1.className = "wrap";
    var th2 = el("th", null, t("units.feddan")); th2.className = "num";
    var th3 = el("th", null, secondUnitLabel()); th3.className = "num";
    var th4 = el("th", null, t("ws.results.percent")); th4.className = "num";
    trh.appendChild(th1); trh.appendChild(th2); trh.appendChild(th3); trh.appendChild(th4);
    thead.appendChild(trh); table.appendChild(thead);
    var tbody = el("tbody");
    r.classes.forEach(function (c) {
      var tr = el("tr");
      var td0 = el("td", "wrap");
      var cell = el("span", "cell-class");
      cell.appendChild(el("span", "swatch"));
      cell.lastChild.style.background = c.color;
      cell.appendChild(el("span", null, c.name));
      td0.appendChild(cell); tr.appendChild(td0);
      td(tr, feddan(c.areaM2), "num");
      td(tr, secondUnitValue(c.areaM2), "num");
      var tdp = td(tr, fmt(c.percent, 1) + "%", "num share-cell");
      tdp.appendChild(barEl(c.percent, c.color, Math.max.apply(null, r.classes.map(function (x) { return x.percent; }))));
      if (liveAcc) {
        var met = el("small", "class-metrics",
          t("ws.results.pa") + " " + (c.pa != null ? fmt(c.pa * 100, 1) + "%" : "—") + " · " +
          t("ws.results.ua") + " " + (c.ua != null ? fmt(c.ua * 100, 1) + "%" : "—") + " · " +
          t("ws.results.f1") + " " + (c.f1 != null ? fmt(c.f1, 3) : "—"));
        td0.appendChild(met);
      }
      tbody.appendChild(tr);
    });
    var tfoot = el("tfoot");
    var trf = el("tr");
    td(trf, t("ws.results.total"), "");
    td(trf, feddan(totalM2), "num");
    td(trf, secondUnitValue(totalM2), "num");
    td(trf, "100%", "num");
    tfoot.appendChild(trf);
    table.appendChild(tbody); table.appendChild(tfoot);

    // live-run extras: confusion matrix, yield & water DSS, notes, GeoTIFF link
    renderConfusion(r);
    renderDss(r);
    renderRunExtras(r);

    // parcels table
    var pt = $("#parcels-table");
    pt.innerHTML = "";
    var parcels = state.aoi.parcels || [];
    var theadP = el("thead"), trP = el("tr");
    var thp1 = el("th", null, t("ws.results.parcel")); thp1.className = "wrap";
    var thp2 = el("th", null, t("units.feddan")); thp2.className = "num";
    var thp3 = el("th", null, secondUnitLabel()); thp3.className = "num";
    trP.appendChild(thp1); trP.appendChild(thp2); trP.appendChild(thp3);
    theadP.appendChild(trP); pt.appendChild(theadP);
    var tbodyP = el("tbody");
    var show = Math.min(parcels.length, 30);
    parcels.slice(0, show).forEach(function (p) {
      var tr = el("tr");
      var tdp = el("td", "wrap", p.name); tr.appendChild(tdp);
      td(tr, feddan(p.areaM2), "num");
      td(tr, secondUnitValue(p.areaM2), "num");
      tbodyP.appendChild(tr);
    });
    pt.appendChild(tbodyP);
    $("#parcels-csv-btn").hidden = parcels.length < 2;

    // donut
    renderDonut(r.classes);

    // signature chart (the reference statistics for this season family)
    var st = $("#signature-title"), sx = $("#signature-text");
    if (r.algorithm === "kmeans") {
      st.textContent = t("ws.results.clusters");
      sx.textContent = t("ws.notes.kmeans_no_accuracy");
      $("#signature-chart").innerHTML = "";
    } else {
      var fam = r.family || currentFamily();
      st.textContent = t("ws.results.signatureTitle", { season: t("ws.season.family." + fam) });
      sx.textContent = t("ws.results.signatureText");
      renderSignature(fam, r.scheme);
    }
    updateReportHead();
  }
  /** Confusion matrix (live supervised runs): rows = reference, cols = prediction. */
  function renderConfusion(r) {
    var wrap = $("#confusion-wrap"), tbl = $("#confusion-table");
    if (!wrap || !tbl) return;
    var cm = r.confusion;
    if (!(r.mode === "live" && cm && cm.classIds && cm.classIds.length > 1)) { wrap.hidden = true; tbl.innerHTML = ""; return; }
    wrap.hidden = false;
    tbl.innerHTML = "";
    var names = cm.classIds.map(function (id) { var c = classById(id, r.scheme); return c ? className(c) + " (" + c.code + ")" : String(id); });
    var thead = el("thead"), trh = el("tr");
    trh.appendChild(el("th", "rowhead", "↓"));
    names.forEach(function (n) { trh.appendChild(el("th", null, n)); });
    thead.appendChild(trh); tbl.appendChild(thead);
    var tbody = el("tbody");
    cm.rows.forEach(function (row, i) {
      var tr = el("tr");
      tr.appendChild(el("th", "rowhead", names[i]));
      row.forEach(function (v, j) {
        var d = el("td", i === j ? "diag" : "", String(v));
        tr.appendChild(d);
      });
      tbody.appendChild(tr);
    });
    tbl.appendChild(tbody);
    var cap = $("#confusion-caption");
    if (cap) cap.textContent = confusionCaptionText(r);
  }

  /** Yield & water decision support: Egyptian indicative figures per feddan. */
  function renderDss(r) {
    var wrap = $("#dss-wrap"), tbl = $("#dss-table"), totals = $("#dss-totals");
    if (!wrap || !tbl || !totals) return;
    var rows = (r.classes || []).filter(function (c) {
      return c.code && CROP_DSS[c.code] && c.areaM2 > 0;
    });
    if (r.algorithm === "kmeans" || !rows.length) { wrap.hidden = true; tbl.innerHTML = ""; totals.innerHTML = ""; return; }
    wrap.hidden = false;
    var sumYield = 0, sumWater = 0;
    tbl.innerHTML = "";
    var thead = el("thead"), trh = el("tr");
    var th1 = el("th", null, t("ws.results.dssCrop")); th1.className = "wrap";
    var th2 = el("th", null, t("units.feddan")); th2.className = "num";
    var th3 = el("th", null, t("ws.results.dssYield")); th3.className = "num";
    var th4 = el("th", null, t("ws.results.dssWater")); th4.className = "num";
    trh.appendChild(th1); trh.appendChild(th2); trh.appendChild(th3); trh.appendChild(th4);
    thead.appendChild(trh); tbl.appendChild(thead);
    var tbody = el("tbody");
    rows.forEach(function (c) {
      var fed = G.m2ToFeddan(c.areaM2);
      var y = fed * CROP_DSS[c.code].yieldTFed;
      var w = fed * CROP_DSS[c.code].waterM3Fed;
      sumYield += y; sumWater += w;
      var tr = el("tr");
      var td0 = el("td", "wrap");
      var cell = el("span", "cell-class");
      cell.appendChild(el("span", "swatch"));
      cell.lastChild.style.background = c.color;
      cell.appendChild(el("span", null, c.name));
      td0.appendChild(cell); tr.appendChild(td0);
      td(tr, fmt(fed), "num");
      td(tr, fmt(y, 1), "num");
      td(tr, fmt(w, 0), "num");
      tbody.appendChild(tr);
    });
    tbl.appendChild(tbody);
    totals.innerHTML = "";
    statCard(totals, fmt(sumYield, 0) + " ", t("ws.results.dssTotalYield"), t("units.ton"));
    statCard(totals, fmt(sumWater, 0) + " ", t("ws.results.dssTotalWater"), "m³");
  }

  /** Feature-stack line + workspace chip: tells the user, on every live run,
   *  whether the model is pure Sentinel-2 optical or the S1-SAR + S2-optical
   *  fusion stack, with its band and scene counts (results.featureStack). */
  function renderFeatureStack(r) {
    var oldLine = document.getElementById("feature-stack-line"); if (oldLine) oldLine.remove();
    var oldChip = document.getElementById("fusion-chip"); if (oldChip) oldChip.remove();
    if (!r || r.mode !== "live") return;
    var fs = r.featureStack;
    if (!fs || !fs.sar) {
      if (fs && fs.totalBands) {
        var ol = el("p", "hint", t("ws.results.fusionOpticalOnly", { bands: fmt(fs.totalBands, 0) }));
        ol.id = "feature-stack-line";
        var rl = $("#results-run");
        if (rl && rl.parentNode) rl.parentNode.insertBefore(ol, rl.nextSibling);
      }
      return;
    }
    var line = el("p", "hint", t("ws.results.fusionLine", {
      bands: fmt(fs.totalBands, 0),
      optical: fmt(fs.opticalBands, 0),
      sar: fmt(fs.sarBands, 0),
      s1: fmt(fs.nS1Scenes, 0),
      s2: fmt(fs.nS2Scenes, 0)
    }));
    line.id = "feature-stack-line";
    var run = $("#results-run");
    if (run && run.parentNode) run.parentNode.insertBefore(line, run.nextSibling);
    var chip = el("span", "fusion-chip", t("ws.results.fusionChip"));
    chip.id = "fusion-chip";
    chip.title = t("ws.results.fusionLine", {
      bands: fmt(fs.totalBands, 0),
      optical: fmt(fs.opticalBands, 0),
      sar: fmt(fs.sarBands, 0),
      s1: fmt(fs.nS1Scenes, 0),
      s2: fmt(fs.nS2Scenes, 0)
    });
    var card = document.getElementById("card-level");
    if (card) card.appendChild(chip);
  }

  /** Notes strip + GeoTIFF download + accuracy insight for the current run. */
  function renderRunExtras(r) {
    var run = $("#results-run");
    var actions = document.querySelector(".results-actions");
    var old = document.getElementById("run-notes"); if (old) old.remove();
    var oldInsight = document.getElementById("run-insight"); if (oldInsight) oldInsight.remove();
    var oldDl = document.getElementById("geotiff-btn"); if (oldDl) oldDl.remove();
    // the honest accuracy insight: crop types overlap strongly in the signal
    if (r.noteCodes && r.noteCodes.indexOf("weak_accuracy") >= 0 && r.mode === "live") {
      var insight = el("div", "insight-box");
      insight.id = "run-insight";
      insight.appendChild(el("b", null, t("ws.results.insight")));
      run.parentNode.insertBefore(insight, run.nextSibling);
    }
    if (run && r.noteCodes && r.noteCodes.length) {
      var texts = r.noteCodes.filter(function (code) { return code !== "weak_accuracy" && code !== "builtin_training" && code !== "manual_training"; }).map(function (code) { return t("ws.notes." + code); })
        .filter(function (s) { return s && s.indexOf("ws.notes.") !== 0; });
      if (texts.length) {
        var p = el("p", "hint", texts.join(" · "));
        p.id = "run-notes";
        var anchor = document.getElementById("run-insight") || run;
        run.parentNode.insertBefore(p, anchor.nextSibling);
      }
    }
    if (actions && r.downloadUrl) {
      var dl = el("button", "btn btn-ghost btn-sm", t("ws.results.download") + (r.downloadScaleM ? " · " + r.downloadScaleM + " m" : ""));
      dl.type = "button";
      dl.id = "geotiff-btn";
      dl.addEventListener("click", exportGeotiff);
      actions.appendChild(dl);
    }
  }

  function td(tr, text, cls) { var d = el("td", cls || "", text == null ? "—" : String(text)); tr.appendChild(d); return d; }

  /** one-line provenance of the training set behind the current run:
   *  the professor's dedicated split (455 train / 340 validation, 20
   *  coordinate overlaps removed) for built-in runs, 70/30 for manual
   *  points — the exact counts stay visible at every level and season */
  function renderTrainingSetLine(r) {
    var old = document.getElementById("training-set-line"); if (old) old.remove();
    if (!r) return;
    if (r.mode !== "live" && r.mode !== "preview") return;
    var algo = I.algorithmByKey(r.algorithm);
    if (algo.group !== "supervised") return;
    var builtin = r.sampleSource !== "manual";
    var src = builtin ? t("ws.notes.builtin_training") : t("ws.notes.manual_training");
    var val = r.nValPoints != null ? r.nValPoints : (r.confusion && r.confusion.nValPoints);
    if (val == null) val = r.nVal;
    var train = r.nTrainPoints != null ? r.nTrainPoints
      : (r.nReferencePoints != null && val != null ? r.nReferencePoints - val : null);
    if (train == null) train = builtin ? 455 : 0;
    var line = el("p", "hint", t("ws.results.trainingSet", {
      source: src,
      train: fmt(train, 0),
      val: fmt(val != null ? val : 0, 0),
      k: fmt(r.activeClassIds ? r.activeClassIds.length : (r.classes || []).length, 0),
      split: builtin ? t("ws.results.trainingSplitBuiltin") : t("ws.results.trainingSplitManual")
    }));
    line.id = "training-set-line";
    var run = $("#results-run");
    if (run && run.parentNode) run.parentNode.insertBefore(line, run.nextSibling);
  }
  function statCard(row, big, label, unit) {
    var c = el("div", "stat-card");
    var b = el("b", "num", big);
    if (unit) b.appendChild(el("small", null, unit));
    c.appendChild(b);
    c.appendChild(el("span", null, label));
    row.appendChild(c);
  }
  function barEl(percent, color, maxPercent) {
    var b = el("span", "bar");
    var scaled = maxPercent > 0 ? percent / maxPercent * 100 : percent;
    var i = el("i"); i.style.width = Math.max(3, Math.min(100, scaled)) + "%";
    if (color) i.style.background = color;
    b.appendChild(i);
    return b;
  }
  function secondUnitLabel() { return t("units." + state.secondUnit); }
  function secondUnitValue(m2) {
    if (state.secondUnit === "km2") return fmt(G.m2ToKm2(m2));
    if (state.secondUnit === "ha") return fmt(m2 / 10000);
    return fmt(m2, 0);
  }

  // ---------------------------------------------------------------- donut
  function renderDonut(classes) {
    var box = $("#donut"); box.innerHTML = "";
    var size = 220, r = 78, cx = size / 2, cy = size / 2, lw = 26;
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 " + size + " " + size);
    svg.setAttribute("role", "img");
    var acc = 0;
    var total = classes.reduce(function (a, c) { return a + c.share; }, 0);
    classes.forEach(function (c) {
      var frac = total > 0 ? c.share / total : 0;
      var a0 = acc * 2 * Math.PI - Math.PI / 2, a1 = (acc + frac) * 2 * Math.PI - Math.PI / 2;
      acc += frac;
      if (frac <= 0) return;
      var large = frac > 0.5 ? 1 : 0;
      var p0 = [cx + r * Math.cos(a0), cy + r * Math.sin(a0)];
      var p1 = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)];
      var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", "M " + p0[0] + " " + p0[1] + " A " + r + " " + r + " 0 " + large + " 1 " + p1[0] + " " + p1[1]);
      path.setAttribute("stroke", c.color);
      path.setAttribute("stroke-width", String(lw));
      path.setAttribute("fill", "none");
      svg.appendChild(path);
    });
    var hole = document.createElementNS("http://www.w3.org/2000/svg", "text");
    hole.setAttribute("x", String(cx)); hole.setAttribute("y", String(cy - 6));
    hole.setAttribute("text-anchor", "middle");
    hole.setAttribute("style", "font:600 26px var(--font);fill:#fff");
    hole.textContent = fmt(classes.length, 0);
    svg.appendChild(hole);
    var sub = document.createElementNS("http://www.w3.org/2000/svg", "text");
    sub.setAttribute("x", String(cx)); sub.setAttribute("y", String(cy + 18));
    sub.setAttribute("text-anchor", "middle");
    sub.setAttribute("style", "font:12px var(--font);fill:var(--muted)");
    sub.textContent = state.results && state.results.isKmeans ? t("ws.results.clusters") : t("ws.results.tableTitle");
    svg.appendChild(sub);
    box.appendChild(svg);
    var cap = el("figcaption", "donut-caption", t("ws.results.mode") + ": " + (state.results && state.results.mode === "live" ? t("ws.results.modeLive") : t("ws.results.modePreview")));
    box.appendChild(cap);
  }

  // ---------------------------------------------------------------- signature chart
  function renderSignature(family, schemeKey) {
    var box = $("#signature-chart"); box.innerHTML = "";
    var scheme = schemeKey === "crops" ? "crops" : "general";
    var fam = family || currentFamily();
    var classes = I.activeClasses(scheme, fam);
    if (!classes.length) classes = I.classesOf(scheme);
    var W = 640, H = 300, ML = 40, MB = 34, MT = 10, MR = 8;
    var sigs = (D.SCHEMES[scheme] && D.SCHEMES[scheme].signatures) || {};
    var rows = classes.map(function (c) {
      var sig = sigs[fam] ? sigs[fam][c.id] : null;
      if (!sig) { // "full" family or a missing table: average the winter/summer stats
        var w = sigs.winter && sigs.winter[c.id], s = sigs.summer && sigs.summer[c.id];
        if (w && s) sig = [(w[0] + s[0]) / 2, (w[1] + s[1]) / 2, (w[2] + s[2]) / 2];
        else sig = w || s;
      }
      if (!sig) return null;
      return { c: c, mean: sig[0], p10: sig[1], p90: sig[2] };
    }).filter(Boolean);
    if (!rows.length) return;
    var yMin = -0.2, yMax = 1.0;
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    var x = function (i) { return ML + i * (W - ML - MR) / Math.max(1, rows.length - 1); };
    var y = function (v) { return H - MB - (v - yMin) * (H - MB - MT) / (yMax - yMin); };
    // grid lines at -0.2, 0, 0.5, 1.0
    [-0.2, 0, 0.5, 1].forEach(function (v) {
      var ln = document.createElementNS("http://www.w3.org/2000/svg", "line");
      ln.setAttribute("x1", String(ML)); ln.setAttribute("x2", String(W - MR));
      ln.setAttribute("y1", String(y(v))); ln.setAttribute("y2", String(y(v)));
      ln.setAttribute("class", "sig-axis");
      if (v !== 0) ln.setAttribute("stroke-dasharray", "3 4");
      svg.appendChild(ln);
      var tx = document.createElementNS("http://www.w3.org/2000/svg", "text");
      tx.setAttribute("x", String(ML - 6)); tx.setAttribute("y", String(y(v) + 4));
      tx.setAttribute("text-anchor", "end");
      tx.textContent = String(v);
      svg.appendChild(tx);
    });
    rows.forEach(function (r2, i) {
      if (r2.p10 != null && r2.p90 != null) {
        var band = document.createElementNS("http://www.w3.org/2000/svg", "line");
        band.setAttribute("x1", String(x(i))); band.setAttribute("x2", String(x(i)));
        band.setAttribute("y1", String(y(r2.p90))); band.setAttribute("y2", String(y(r2.p10)));
        band.setAttribute("stroke", r2.c.color); band.setAttribute("stroke-width", "10");
        band.setAttribute("stroke-linecap", "round");
        band.setAttribute("class", "sig-range");
        band.setAttribute("opacity", "0.55");
        svg.appendChild(band);
      }
      var dot = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      dot.setAttribute("cx", String(x(i))); dot.setAttribute("cy", String(y(r2.mean)));
      dot.setAttribute("r", "5"); dot.setAttribute("fill", r2.c.color);
      dot.setAttribute("stroke", "#151515"); dot.setAttribute("stroke-width", "1.5");
      svg.appendChild(dot);
      var lb = document.createElementNS("http://www.w3.org/2000/svg", "text");
      lb.setAttribute("x", String(x(i))); lb.setAttribute("y", String(H - 12));
      lb.setAttribute("text-anchor", "middle");
      lb.textContent = r2.c.code;
      svg.appendChild(lb);
    });
    box.appendChild(svg);
  }

  // ---------------------------------------------------------------- map exports
  /* Full-frame classified PNG: stitch the run's Earth Engine tiles at the
   * highest native zoom (z14 ≈ 10 m/px; z15+ only upscales), composite over a
   * white canvas with the title, the ACTIVE seasonal legend and a caption
   * (OA, kappa, period, study area) — client-side, so Arabic RTL and English
   * both render with the page fonts and no serverless timeout can hit. */
  function ll2tile(lon, lat, z) {
    var n = Math.pow(2, z);
    var x = ((lon + 180) / 360) * n;
    var latR = lat * Math.PI / 180;
    var y = (1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2 * n;
    return [x, y];   // fractional tile coords
  }
  /** the Export-PNG / Print-Report buttons while the full z12 bake is
   *  awaited: label swapped to "Preparing full map…", disabled and marked
   *  aria-busy, so the button itself tells the user the raster is still
   *  incomplete and a second click cannot race the awaited promise. The
   *  label is restored through the i18n key, so it survives a language
   *  switch made while the bake was running. */
  function exportBusy(sel, on) {
    var el = $(sel); if (!el) return;
    if (on) {
      el.disabled = true; el.setAttribute("aria-busy", "true");
      el.textContent = t("ws.results.pngPreparing");
    } else {
      el.disabled = false; el.removeAttribute("aria-busy");
      var key = el.getAttribute("data-i18n");
      if (key) { try { el.textContent = t(key); } catch (e) { /* keep the busy label */ } }
    }
  }
  /** true while the baked raster is still incomplete: export and print must
   *  await the full tile grid, never composite a partial one */
  function bakePending() {
    return !!(bakePromise && !bakeSettled);
  }
  function exportPng() {
    var r = state.results;
    if (!r) { toast(t("ws.results.empty"), true); return; }
    if (!r.tileUrl && !r.previewImage) { toast(t("ws.results.pngNoTiles"), true); return; }
    // a live export awaits the FULL bake: while the grid is still loading
    // the button says so and blocks — the raster that lands here can only
    // be a verified 100 %-tile composite (or an explicit error)
    var waiting = bakePending() && !!r.tileUrl && isLive();
    if (waiting) exportBusy("#png-btn", true);
    toast(t(waiting ? "ws.results.pngPreparing" : "ws.results.pngStitching"));
    buildExportRaster(r).then(function (work) {
      exportBusy("#png-btn", false);
      return (document.fonts && document.fonts.ready ? document.fonts.ready.then(function () { return work; }) : Promise.resolve(work));
    }).then(function (work) {
      var out = buildComposedCanvas(work, r);
      out.toBlob(function (blob) {
        if (!blob) { toast(t("ws.results.pngFailed", { err: "toBlob" }), true); return; }
        downloadBlob("terrax_map_" + stamp() + ".png", blob, "image/png");
        toast(t("common.download") + " · PNG " + out.width + "×" + out.height + " px");
      }, "image/png");
    }, function (err) {
      exportBusy("#png-btn", false);
      toast(t("ws.results.pngFailed", { err: (err && err.code) || err }), true);
    });
  }
  /** the classified raster for export. Live runs reuse the exact canvas
   *  the map already displays — the baked z12 overlay (clipped to the AOI,
   *  every tile present, verified at stitch time) upscaled to >= 2000 px
   *  with nearest-neighbour — so the export is a local canvas composite,
   *  effectively instant and immune to Earth Engine rate limits. If the
   *  bake is still running, its promise is awaited here — a partial tile
   *  grid is NEVER composited; if it failed (throttle or an incomplete
   *  grid refused at the stitch gate), a server-rendered thumbnail (a
   *  single synchronous EE request) is the fallback, and the direct
   *  tile-stitch is the last resort. Preview mode draws its own preview
   *  image. */
  function buildExportRaster(r) {
    if (!r.tileUrl || !isLive()) {
      return r.previewImage ? buildClassifiedCanvas(r) : Promise.reject({ code: "pngNoTiles" });
    }
    if (bakePromise) {
      return bakePromise.then(function (cv) { return canvasToWork(cv); }, function () { return serverExportRaster(r); });
    }
    return serverExportRaster(r);
  }
  /** fallback raster when no baked canvas exists: the server-side Earth
   *  Engine thumbnail, then the direct tile-stitch as last resort */
  function serverExportRaster(r) {
    var url = liveUrl().replace(/\/api\/gee\/run$/, "/api/gee/export-png");
    var body = JSON.stringify(Object.assign({}, (r._input || currentRunInput(r.algorithm)), { kind: "run", thumbDim: 1400 }));
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 95000) : null;
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body,
      signal: ctl ? ctl.signal : undefined
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.blob();
    }).then(function (blob) {
      return blobToWork(blob);
    }).catch(function (err) {
      if (timer) clearTimeout(timer);
      // endpoint or Earth Engine refused → the tile-stitch fallback
      return buildClassifiedCanvas(r);
    });
  }
  /** canvas → >= 2000 px work raster; nearest-neighbour keeps the class
   *  pixels crisp instead of blurring them into each other */
  function canvasToWork(cv) {
    var W = cv.width, H = cv.height, longSide = Math.max(W, H);
    var k = longSide < 2000 ? 2000 / longSide : 1;
    var out = document.createElement("canvas");
    out.width = Math.round(W * k); out.height = Math.round(H * k);
    var ctx = out.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(cv, 0, 0, out.width, out.height);
    return { img: out, w: out.width, h: out.height, ctx: ctx };
  }
  /** EE thumbnail blob → a >= 2000 px work raster (nearest-neighbour keeps
   *  the class pixels crisp instead of blurring them into each other) */
  function blobToWork(blob) {
    return createImageBitmap(blob).then(function (bmp) {
      var W = bmp.width, H = bmp.height, longSide = Math.max(W, H);
      var k = longSide < 2000 ? 2000 / longSide : 1;
      var cv = document.createElement("canvas");
      cv.width = Math.round(W * k); cv.height = Math.round(H * k);
      var ctx = cv.getContext("2d");
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
      return { img: cv, w: cv.width, h: cv.height, ctx: ctx };
    });
  }
  /** the run input for the current UI state (used when a replayed result
   *  carries no stored input) */
  function currentRunInput(algorithmKey) {
    var algo = I.algorithmByKey(algorithmKey || state.algorithm);
    var per = currentPeriod();
    return {
      kind: "run",
      scheme: currentScheme(),
      algorithm: algo.key,
      season: state.season,
      year: state.season === "custom" ? undefined : state.year,
      dateFrom: state.season === "custom" ? per.dateFrom : undefined,
      dateTo: state.season === "custom" ? per.dateTo : undefined,
      cloudMax: state.params.cloudMax,
      params: pickParams(algo),
      samplePoints: state.samples.map(function (sx) { return { classId: sx.classId, lon: sx.lon, lat: sx.lat }; }),
      aoiGeo: runAoiGeo(),
      aoiName: state.aoi ? state.aoi.name : undefined
    };
  }
  function canvasFont() {
    return '"Tajawal", "Segoe UI", system-ui, sans-serif';
  }
  /** the publication composite: classified raster + title + ACTIVE legend +
   *  caption (OA, kappa, period, study area) — RTL for Arabic, LTR otherwise */
  function buildComposedCanvas(work, r) {
    var img = work.img, W = work.w, H = work.h;
    var isAr = state.lang === "ar";
    var pad = Math.round(W * 0.024) + 10;
    var titleSize = Math.max(22, Math.round(W * 0.026));
    var capSize = Math.max(14, Math.round(W * 0.016));
    var legSize = Math.max(15, Math.round(W * 0.018));
    var bands = Math.round(titleSize * 1.8) + pad;
    var capH = Math.round(capSize * 2.4);
    // active seasonal legend entries: EVERY active class of the run — the
    // class rows can miss a zero-area class, but the palette on the map
    // still shows it, so the legend must too (a 9-class winter must show 9)
    var entries = (function () {
      var byId = {};
      (r.classes || []).forEach(function (c) { byId[c.classId] = c; });
      var ids = (r.activeClassIds && r.activeClassIds.length)
        ? r.activeClassIds.slice()
        : (r.classes || []).map(function (c) { return c.classId; });
      ids.forEach(function (id) {
        if (byId[id]) return;
        var cls = classById(id, r.scheme);
        if (cls) byId[id] = { classId: id, name: className(cls), color: cls.color, percent: null };
      });
      return ids.map(function (id) { return byId[id]; }).filter(Boolean);
    })();
    // pack entries into rows by the MEASURED text width (up to 4 per row)
    // and size the legend area from the actual row count — the height can
    // never clip a class again, whatever the active count (8, 9, 11)
    var measure = document.createElement("canvas").getContext("2d");
    measure.font = "600 " + legSize + "px " + canvasFont();
    var sw = Math.round(legSize * 1.1), gapX = Math.round(legSize * 1.1);
    var maxW = W - 2 * pad;
    var packed = [[]], rowW = 0;
    entries.forEach(function (cl) {
      var label = cl.name + (cl.percent != null ? " · " + fmt(cl.percent, 1) + "%" : "");
      var w = sw + 8 + measure.measureText(label).width + gapX;
      var row = packed[packed.length - 1];
      if (row.length && (row.length >= 4 || rowW + w > maxW)) { packed.push([]); rowW = 0; row = packed[packed.length - 1]; }
      row.push({ cl: cl, label: label, w: w });
      rowW += w;
    });
    var rowH = Math.round(legSize * 2.1);
    var legendH = packed.length * rowH + Math.round(pad * 0.75);
    var out = document.createElement("canvas");
    out.width = W;
    out.height = bands + H + legendH + capH;
    var c2 = out.getContext("2d");
    c2.fillStyle = "#ffffff";
    c2.fillRect(0, 0, out.width, out.height);
    c2.drawImage(img, 0, bands, W, H);
    c2.textBaseline = "alphabetic";
    c2.direction = isAr ? "rtl" : "ltr";
    // title: level · season · period · algorithm
    var levelName = r.scheme === "crops" ? t("ws.level.crops") : t("ws.level.general");
    var seasonName = t("ws.season." + (r.season || "winter"));
    var algoName = t("algo.names." + r.algorithm);
    var title = r.season === "custom"
      ? levelName + " · " + (r.dateFrom || "") + "→" + (r.dateTo || "") + " · " + algoName
      : levelName + " · " + seasonName + " · " + (r.dateFrom || "") + "→" + (r.dateTo || "") + " · " + algoName;
    c2.textAlign = isAr ? "right" : "left";
    c2.fillStyle = "#151515";
    c2.font = "700 " + titleSize + "px " + canvasFont();
    c2.fillText(title, isAr ? out.width - pad : pad, Math.round(titleSize * 1.35));
    // active seasonal legend: swatch + class name (+ share), laid out from
    // the packed rows — every active class, nothing clipped, RTL flows right
    c2.font = "600 " + legSize + "px " + canvasFont();
    packed.forEach(function (row, ri) {
      var y = bands + H + Math.round(legSize * (1.35 + ri * 2.1));
      var x = isAr ? out.width - pad : pad;
      row.forEach(function (it) {
        c2.fillStyle = it.cl.color;
        c2.fillRect(isAr ? x - sw : x, y - sw, sw, sw);
        c2.fillStyle = "#333";
        c2.textAlign = isAr ? "right" : "left";
        c2.fillText(it.label, isAr ? x - sw - 8 : x + sw + 8, y);
        x = isAr ? x - it.w : x + it.w;
      });
    });
    // caption
    var bits = [];
    if (r.oa != null && r.kappa != null) bits.push("OA " + fmt(r.oa * 100, 1) + "% · kappa " + fmt(r.kappa, 3));
    bits.push((r.dateFrom || "") + " → " + (r.dateTo || ""));
    if (state.aoi && state.aoi.name) bits.push(state.aoi.name);
    bits.push("TerraX · Sentinel-2");
    c2.font = "500 " + capSize + "px " + canvasFont();
    c2.fillStyle = "#555";
    c2.fillText(bits.filter(Boolean).join("  ·  "), isAr ? out.width - pad : pad, out.height - Math.round(capSize * 0.9));
    return out;
  }
  /** ONE source of truth for the total area: the live run's geodesic AOI area
   *  (server-computed, identical to the rescaled class sum); preview falls
   *  back to the client geometry area */
  function totalAreaM2(r) {
    if (r && r.mode === "live" && r.areaKm2 != null && r.areaKm2 > 0) return r.areaKm2 * 1e6;
    return state.aoi ? state.aoi.areaM2 : 0;
  }
  /** the confusion-matrix caption: pixel total + withheld test points */
  function confusionCaptionText(r) {
    var cm = r && r.confusion;
    if (!cm) return "";
    var total = cm.total;
    if (total == null) total = cm.rows.reduce(function (s, row) { return s + row.reduce(function (s2, v) { return s2 + v; }, 0); }, 0);
    var pts = cm.nValPoints != null ? cm.nValPoints : (r.nValPoints != null ? r.nValPoints : r.nVal);
    // the withheld side differs: the professor's dedicated validation set for
    // built-in runs, the grouped 70/30 split for manually drawn points — the
    // caption states which, so the matrix never misreads its own provenance
    var split = r.sampleSource === "manual" ? t("ws.results.trainingSplitManual") : t("ws.results.confusionSplitBuiltin");
    return pts ? t("ws.results.confusionCaption", { pixels: fmt(total, 0), points: fmt(pts, 0), split: split })
               : t("ws.results.confusionNoPoints", { pixels: fmt(total, 0) });
  }
  /** the classified raster on a canvas: live runs stitch EE tiles at z14
   *  (≥2000 px on the long side for Borj-sized AOIs; small AOIs step up the
   *  zoom until the long side reaches 2000 px), preview runs draw the
   *  preview image directly. Live stitching requires every tile: a single
   *  missing tile fails the export instead of leaving a blank rectangle. */
  function buildClassifiedCanvas(r) {
    if (!r.tileUrl) {           // preview mode: the already-rendered dataURL
      return new Promise(function (resolve, reject) {
        var img = new Image();
        img.onload = function () { resolve({ img: img, w: img.width, h: img.height, ctx: null }); };
        img.onerror = function () { reject({ code: "preview_image" }); };
        img.src = r.previewImage;
      });
    }
    var b = G.collectionBbox(state.aoi.fc);
    // Stitch zoom is picked from the AOI size so the whole grid stays within
    // 9–30 tiles — deep enough to be sharp, small enough that Earth Engine
    // renders them all quickly (and most are already warm from the map, which
    // caps its own native zoom at 13). Borj El Arab lands on z12/z13.
    var z = dynamicBakeZoom(b);   // same size-driven zoom as the bake (9–25 tiles)
    var grid = tileGridFor(b, z);
    while (grid.nx * grid.ny > 30 && z > 8) { z--; grid = tileGridFor(b, z); }
    while (grid.nx * grid.ny < 9 && z < 17) { z++; grid = tileGridFor(b, z); }
    var total = grid.nx * grid.ny;
    toast(t("ws.results.pngTiles", { n: total }));
    var tiles = new Array(total);
    var idx = 0, done = 0, failures = 0, inFlight = 0;
    return new Promise(function (resolve, reject) {
      var next = function () {
        while (idx < total && inFlight < 3) {
          (function (i) {
            inFlight++;
            var url = r.tileUrl.replace("{z}", z).replace("{x}", String(grid.x0 + (i % grid.nx))).replace("{y}", String(grid.y0 + Math.floor(i / grid.nx)));
            loadTile(url, 4).then(function (img) {
              tiles[i] = img; done++; inFlight--;
              if (done === total) finish();
              else next();
            }, function () {
              tiles[i] = null; done++; failures++; inFlight--;
              if (done === total) finish();
              else next();
            });
          })(idx++);
        }
      };
      var finish = function () {
        // zero tolerance: an export must never composite a partial tile
        // grid (white rectangles where tiles failed) — it either renders
        // 100 % of the AOI-intersecting tiles or fails explicitly
        if (failures > 0) { reject({ code: "tile_errors", missing: failures, total: total }); return; }
        var W = grid.nx * 256, H = grid.ny * 256;
        var cv = document.createElement("canvas");
        cv.width = W; cv.height = H;
        var ctx = cv.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, W, H);
        tiles.forEach(function (img, i) {
          if (img) ctx.drawImage(img, (i % grid.nx) * 256, Math.floor(i / grid.nx) * 256, 256, 256);
        });
        // ≥2000 px on the long side, nearest-neighbour so the classification
        // pixels stay crisp instead of blurring into each other
        var longSide = Math.max(W, H);
        if (longSide < 2000) {
          var k = 2000 / longSide;
          var up = document.createElement("canvas");
          up.width = Math.round(W * k); up.height = Math.round(H * k);
          var uc = up.getContext("2d");
          uc.imageSmoothingEnabled = false;
          uc.drawImage(cv, 0, 0, up.width, up.height);
          cv = up; W = up.width; H = up.height;
        }
        var out = new Image();
        out.onload = function () { resolve({ img: out, w: W, h: H, ctx: null }); };
        out.onerror = function () { reject({ code: "compose" }); };
        out.src = cv.toDataURL("image/png");
      };
      next();
    });
  }
  function tileGridFor(bbox, z) {
    var tl = ll2tile(bbox[0], bbox[3], z);   // [x, y] top-left (lon, maxLat)
    var br = ll2tile(bbox[2], bbox[1], z);
    var x0 = Math.floor(tl[0]), x1 = Math.floor(br[0]);
    var y0 = Math.floor(tl[1]), y1 = Math.floor(br[1]);
    return { x0: x0, y0: y0, nx: x1 - x0 + 1, ny: y1 - y0 + 1 };
  }
  /* One map tile, for the bake stitcher. Earth Engine dynamic maps
   * rate-limit bursts with 429, so the stitcher keeps a strict concurrency
   * of 3 and this helper retries up to five times with exponential backoff
   * (0.5 s → 1 s → 2 s → 4 s → 8 s; 0.4 s for plain network hiccups).
   * The bake requires every tile: no missing tiles, no holes. */
  function loadTile(url, retries) {
    return fetch(url, { mode: "cors" }).then(function (res) {
      if (!res.ok) throw Object.assign(new Error("HTTP " + res.status), { status: res.status });
      return res.blob();
    }).then(function (blob) {
      return createImageBitmap(blob);
    }).catch(function (e) {
      var status = e && e.status;
      if (retries > 0) {
        var backoff = status === 429 ? 500 * Math.pow(2, 5 - retries) : 400;
        return new Promise(function (r) { setTimeout(r, backoff); }).then(function () {
          return loadTile(url, retries - 1);
        });
      }
      throw e;
    });
  }
  function downloadBlob(name, blob, mime) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 600);
  }
  function fmtBytes(n) {
    if (n > 1048576) return (n / 1048576).toFixed(1) + " MB";
    if (n > 1024) return Math.round(n / 1024) + " KB";
    return n + " B";
  }

  /* GeoTIFF: fetch the URL as a blob (EE serves CORS headers) so the browser
   * download carries the real file size, reported in the toast together with
   * the export scale. */
  function exportGeotiff() {
    var r = state.results;
    if (!r || !r.downloadUrl) { toast(t("ws.results.pngNoTiles"), true); return; }
    fetch(r.downloadUrl, { mode: "cors" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.blob();
    }).then(function (blob) {
      downloadBlob("terrax_" + (r.scheme === "crops" ? "crops" : "landcover") + "_" + r.algorithm + "_" + stamp() + ".tif", blob, "image/tiff");
      toast(t("ws.results.tifOk", { size: fmtBytes(blob.size), scale: r.downloadScaleM || 30 }));
    }).catch(function (e) {
      // CORS or a stale token: fall back to a plain navigation download
      var a = document.createElement("a");
      a.href = r.downloadUrl;
      a.target = "_blank";
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast(t("ws.results.tifOk", { size: "—", scale: r.downloadScaleM || 30 }));
    });
  }

  /* GeoJSON export of the ACTIVE AOI with properties (name, areas, level). */
  function exportGeojson() {
    if (!state.aoi || !state.aoi.fc || !state.aoi.fc.features.length) { toast(t("ws.results.geojsonEmpty"), true); return; }
    var r = state.results;
    var fc = {
      type: "FeatureCollection",
      features: state.aoi.fc.features.map(function (f, i) {
        var props = Object.assign({}, f.properties || {});
        props.name = props.name || props.NAME || (state.aoi.name || "AOI") + " #" + (i + 1);
        props.area_feddan = +feddan(G.geometryAreaM2(f.geometry)).replace(/,/g, "");
        props.area_km2 = +G.m2ToKm2(G.geometryAreaM2(f.geometry)).toFixed(3);
        props.dv_study_area = state.aoi.name || "";
        if (r) {
          props.dv_level = r.scheme === "crops" ? 2 : 1;
          props.dv_algorithm = r.algorithm || "";
          props.dv_period = (r.dateFrom || "") + ".." + (r.dateTo || "");
        }
        return { type: "Feature", properties: props, geometry: f.geometry };
      })
    };
    var blob = new Blob([JSON.stringify(fc)], { type: "application/geo+json" });
    downloadBlob("terrax_aoi_" + stamp() + ".geojson", blob, "application/geo+json");
    var total = feddan(state.aoi.areaM2);
    toast(t("ws.results.geojsonOk", { n: fc.features.length, area: total }));
  }

  /* Print report: a dedicated print window with the full-frame classified
   * PNG, the class-area table and the confusion matrix — real Save-as-PDF
   * output instead of printing the whole app shell. */
  function printReport() {
    var r = state.results;
    if (!r) { toast(t("ws.results.empty"), true); return; }
    // the print window opens only once the FULL bake has resolved — while
    // the grid is still loading the button says so and blocks, so a
    // partial raster can never reach the printed page
    var waiting = bakePending() && !!r.tileUrl && isLive();
    if (waiting) exportBusy("#print-btn", true);
    buildExportRaster(r).then(function (work) {
      exportBusy("#print-btn", false);
      var isAr = state.lang === "ar";
      var png = composeExportCanvas(work, r);       // same composite as the PNG export
      var dataUrl = png.toDataURL("image/png");
      var levelName = r.scheme === "crops" ? t("ws.level.crops") : t("ws.level.general");
      var rows = r.classes.map(function (c) {
        return "<tr><td>" + esc(c.name) + "</td><td class='n'>" + feddan(c.areaM2) + "</td><td class='n'>" + fmt(G.m2ToKm2(c.areaM2)) + "</td><td class='n'>" + fmt(c.percent, 1) + "%</td>"
          + (c.pa != null ? "<td class='n'>" + fmt(c.pa * 100, 1) + "%</td><td class='n'>" + fmt(c.ua * 100, 1) + "%</td><td class='n'>" + fmt(c.f1, 3) + "</td>" : "") + "</tr>";
      }).join("");
      var cmHtml = "";
      if (r.confusion && r.confusion.classIds && r.confusion.classIds.length > 1) {
        var names = r.confusion.classIds.map(function (id) { var c = classById(id, r.scheme); return c ? esc(className(c)) : String(id); });
        cmHtml = "<section><h2>" + esc(t("ws.results.confusionTitle")) + "</h2><table class='cm'>"
          + "<tr><th></th>" + names.map(function (n) { return "<th>" + n + "</th>"; }).join("") + "</tr>"
          + r.confusion.rows.map(function (row, i) {
            return "<tr><th>" + names[i] + "</th>" + row.map(function (v, j) { return "<td" + (i === j ? " class='d'" : "") + ">" + v + "</td>"; }).join("") + "</tr>";
          }).join("") + "</table>"
          + "<p class='cap'>" + esc(confusionCaptionText(r)) + "</p></section>";
      }
      var acc = r.oa != null ? "<b>OA " + fmt(r.oa * 100, 1) + "%</b> · kappa " + fmt(r.kappa, 3) : "";
      var html = "<!doctype html><html lang='" + state.lang + "' dir='" + (isAr ? "rtl" : "ltr") + "'><head><meta charset='utf-8'>"
        + "<title>" + esc(t("ws.results.printTitle")) + "</title><style>"
        + "body{font-family:" + (isAr ? "'Tajawal','Segoe UI'" : "'Segoe UI'") + ",system-ui,sans-serif;margin:0;color:#151515;background:#fff}"
        + "header{padding:14px 18px;border-bottom:2px solid #151515}header h1{margin:0;font-size:20px}header p{margin:4px 0 0;color:#555;font-size:12px}"
        + "img.map{width:100%;display:block;margin:12px 0}table{width:100%;border-collapse:collapse;font-size:12px;margin:6px 0 18px}"
        + "th,td{border:1px solid #ccc;padding:5px 8px;text-align:start}td.n,th.n{text-align:end}tr td:last-child, table.cm td{text-align:center}"
        + "table.cm th{background:#f2f2f2}table.cm td.d{background:#e5f2d8;font-weight:600}"
        + "h2{font-size:15px;margin:18px 0 6px;break-after:avoid;page-break-after:avoid}"
        + "p.cap{color:#555;font-size:11px}footer{padding:10px 18px;border-top:1px solid #ccc;color:#777;font-size:11px}"
        // the Classes section never splits: its header row travels with the
        // body rows (a section that does not fit the remaining page space
        // moves whole to the next page instead of orphaning its header)
        + "section{break-inside:avoid;page-break-inside:avoid}tr{break-inside:avoid;page-break-inside:avoid}"
        + "@media print{header{padding:8px 10px}img.map{margin:6px 0}}"
        + "</style></head><body>"
        + "<header><h1>" + esc(t("ws.results.printTitle")) + "</h1><p>" + esc(levelName + " · " + t("ws.season." + (r.season || "winter")) + " · " + (r.dateFrom || "") + " → " + (r.dateTo || "")) + " · " + esc(state.aoi ? state.aoi.name : "") + " · " + acc + (r.featureStack && r.featureStack.sar ? " · " + esc(t("ws.results.fusionChip")) : "") + "</p></header>"
        + "<img class='map' src='" + dataUrl + "' alt=''>"
        + "<section class='classes'><h2>" + esc(t("ws.results.tableTitle")) + "</h2><table><tr><th>" + esc(t("ws.results.class")) + "</th><th class='n'>" + esc(t("units.feddan")) + "</th><th class='n'>km²</th><th class='n'>%</th>"
        + (r.classes.some(function (c) { return c.pa != null; }) ? "<th class='n'>PA</th><th class='n'>UA</th><th class='n'>F1</th>" : "") + "</tr>" + rows
        + "<tr><th>" + esc(t("ws.results.total")) + "</th><th class='n'>" + feddan(totalAreaM2(r)) + "</th><th class='n'>" + fmt(G.m2ToKm2(totalAreaM2(r))) + "</th><th class='n'>100%</th></tr></table></section>"
        + cmHtml
        + "<footer>" + esc(t("ws.results.printIntro")) + " · " + esc(t("report.disclaimer")) + "</footer>"
        + "</body></html>";
      var w = window.open("", "_blank");
      if (!w) { toast(t("errors.popup_blocked"), true); return; }
      w.document.write(html);
      w.document.close();
      var fire = function () { setTimeout(function () { try { w.focus(); w.print(); } catch (e) { /* the user can print manually */ } }, 250); };
      if (w.document.readyState === "complete") fire();
      else w.onload = fire;
    }, function (err) {
      exportBusy("#print-btn", false);
      toast(t("ws.results.pngFailed", { err: (err && err.code) || err }), true);
    });
  }
  /** the composite canvas (image + title + legend + caption) shared by the
   *  PNG export and the print report */
  function composeExportCanvas(work, r) { return buildComposedCanvas(work, r); }

  // ---------------------------------------------------------------- CSV exports
  function csvCell(v) { v = String(v == null ? "" : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function downloadText(name, text, mime) {
    var blob = new Blob([text], { type: (mime || "text/csv") + ";charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 400);
  }
  function stamp() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate());
  }
  function classesCsv() {
    var r = state.results;
    if (!r) return;
    var per = r.season === "custom" ? { dateFrom: r.dateFrom, dateTo: r.dateTo } : I.period(r.season, state.year);
    var head = ["class_id", "code", "class_en", "class_ar", "area_feddan", "area_km2", "share_percent"];
    var lines = [head.join(",")];
    r.classes.forEach(function (c) {
      lines.push([c.classId, c.code == null ? "" : c.code, c.en == null ? "" : c.en, c.ar == null ? "" : c.ar, feddan(c.areaM2), fmt(G.m2ToKm2(c.areaM2), 4), fmt(c.percent, 2)].map(csvCell).join(","));
    });
    lines.push(["", "", "", "", feddan(state.aoi.areaM2), fmt(G.m2ToKm2(state.aoi.areaM2), 4), "100"].map(csvCell).join(","));
    var meta = [
      ["algorithm", r.algorithm], ["scheme", r.scheme || "general"], ["season", r.season],
      ["period", (per.dateFrom || r.dateFrom) + ".." + (per.dateTo || r.dateTo)],
      ["study_area", state.aoi.name || ""], ["mode", state.results && state.results.mode === "live" ? "live" : "preview"], ["exported", new Date().toISOString()]
    ].map(function (kv) { return csvCell("# " + kv[0] + ": " + kv[1]); });
    downloadText("terrax_" + (r.scheme === "crops" ? "crops" : "landcover") + "_" + r.algorithm + "_" + stamp() + ".csv", "\ufeff" + meta.concat(lines).join("\n"), "text/csv");
    toast(t("common.download"));
  }
  function parcelsCsv() {
    var parcels = state.aoi.parcels || [];
    if (!parcels.length) return;
    var lines = ["parcel,area_feddan,area_km2"].concat(parcels.map(function (p) {
      return [csvCell(p.name), feddan(p.areaM2), fmt(G.m2ToKm2(p.areaM2), 4)].join(",");
    }));
    downloadText("terrax_parcels_" + stamp() + ".csv", "\ufeff" + lines.join("\n"), "text/csv");
    toast(t("common.download"));
  }
  function templateCsv() {
    var lines = ["lon,lat,class"];
    var demo = [[29.81, 30.88, "WHT"], [29.83, 30.89, "Wheat"], [29.86, 30.87, 1], [29.87, 30.90, "Sugar Beet"], [29.90, 30.88, 10]];
    lines = lines.concat(demo.map(function (r) { return r.join(","); }));
    lines.push("# " + t("ws.samples.csvHint"));
    downloadText("terrax_samples_template.csv", "\ufeff" + lines.join("\n"), "text/csv");
  }
  function updateReportHead() {
    var rh = $("#report-head"); if (!rh) return;
    rh.innerHTML = "";
    var h = el("h1", null, t("report.title"));
    rh.appendChild(h);
    var r = state.results;
    var per = currentPeriod();
    var dl = el("dl");
    function ddRow(k, v) { dl.appendChild(el("dt", null, k)); dl.appendChild(el("dd", null, v)); }
    ddRow(t("report.studyArea"), (state.aoi ? state.aoi.name : "—"));
    ddRow(t("report.level"), r && r.scheme === "crops" ? t("ws.results.level", { level: "2", name: t("ws.level.crops") }) : t("ws.results.level", { level: "1", name: t("ws.level.general") }));
    ddRow(t("report.period"), per.dateFrom + " → " + per.dateTo);
    ddRow(t("report.algorithm"), t("algo.names." + state.algorithm));
    ddRow(t("report.params"), paramsText());
    ddRow(t("report.generated"), new Date().toLocaleString(state.lang === "ar" ? "ar-EG" : "en-GB"));
    rh.appendChild(dl);
    rh.appendChild(el("p", null, t("report.disclaimer")));
  }
  function paramsText() {
    var algo = I.algorithmByKey(state.algorithm);
    var parts = algo.params.map(function (pk) { return t("ws.algorithm." + pk) + ": " + (state.params[pk] != null ? state.params[pk] : I.PARAMS[pk].def); });
    parts.push(t("ws.algorithm.cloud") + ": " + (state.params.cloudMax != null ? state.params.cloudMax : I.PARAMS.cloudMax.def));
    return parts.join(" · ") || t("algo.labels.fixed");
  }

  // ---------------------------------------------------------------- compare dialog
  /* every completed run's measured accuracy, keyed by level × season family —
   * the compare dialog shows these immediately instead of "not computed" */
  var compareMetrics = {};        // "scheme|family" → { algoKey: {oa, kappa} }
  function recordCompare(res) {
    if (!res || res.mode !== "live" || res.oa == null) return;
    var key = (res.scheme || "general") + "|" + (res.family || currentFamily());
    (compareMetrics[key] = compareMetrics[key] || {})[res.algorithm] = { oa: res.oa, kappa: res.kappa };
  }
  function compareCell(algo) {
    var m = (compareMetrics[(currentScheme()) + "|" + (currentFamily())] || {})[algo];
    return m ? t("ws.compare.computed", { oa: (m.oa * 100).toFixed(1), k: m.kappa.toFixed(3) }) : null;
  }
  function initCompare() {
    var dlg = $("#compare-dialog");
    if (!dlg.showModal) { dlg.hidden = true; return; }
    $("#compare-btn").addEventListener("click", function () {
      if (!state.aoi) { toast(t("ws.needAoi"), true); return; }
      renderCompareTable();
      dlg.showModal();
    });
    $("#compare-close").addEventListener("click", function () { dlg.close(); });
    dlg.addEventListener("click", function (ev) { if (ev.target === dlg) dlg.close(); });
  }
  // ---------------------------------------------------------------- run history (server)
  // A snapshot stores the RunInput (aoiGeo, algorithm, season, params, samplePoints) plus the
  // compact results (classes/areas/mode) — NOT the preview image (too big); reopening re-runs
  // the local preview deterministically (seeded by the same input) and restores the numbers.
  function snapshotResults(r) {
    return {
      algorithm: r.algorithm, season: r.season, dateFrom: r.dateFrom, dateTo: r.dateTo,
      mode: r.mode || "preview", oa: r.oa != null ? r.oa : null, kappa: r.kappa != null ? r.kappa : null,
      isKmeans: !!r.isKmeans, nImages: r.nImages || null, nTrain: r.nTrain || null, nVal: r.nVal || null,
      nValPoints: r.nValPoints != null ? r.nValPoints : null,
      sampleSource: r.sampleSource || null, durationMs: r.durationMs || null,
      scheme: r.scheme || null, family: r.family || null,
      activeClassIds: r.activeClassIds || null, excludedClassIds: r.excludedClassIds || [],
      noteCodes: (r.noteCodes || []).slice(),
      featureStack: r.featureStack || null,   // v3 S1+S2 fusion: survives the history round-trip
      areaKm2: r.areaKm2 != null ? r.areaKm2 : null,
      tileUrl: r.tileUrl || null,
      downloadUrl: r.downloadUrl || null, downloadScaleM: r.downloadScaleM != null ? r.downloadScaleM : null,
      confusion: r.confusion || null,
      classes: r.classes.map(function (c) {
        return { classId: c.classId, code: c.code, en: c.en, ar: c.ar, color: c.color, name: c.name,
                 percent: c.percent, areaM2: c.areaM2, pa: c.pa, ua: c.ua, f1: c.f1, support: c.support };
      })
    };
  }
  var suppressSave = false;   // set while reopening a historical run (no duplicate row)

  function saveRunSnapshot(input, res) {
    if (!S || !S.isServer()) return;   // local-only build or offline: history is a server feature
    if (suppressSave) { suppressSave = false; return; }
    S.saveRun({
      algorithm: input.algorithm, scheme: input.scheme, season: input.season, year: input.year,
      mode: res.mode === "live" ? "live" : "preview",
      aoiName: input.aoiName || "", aoiGeo: input.aoiGeo,
      samplePoints: input.samplePoints || [], params: input.params || {},
      results: snapshotResults(res)
    }).then(function (r) { if (r && r.ok) updateHistoryButton(); }, function () { /* silent: history is best-effort */ });
  }

  function updateHistoryButton() {
    var btn = $("#history-btn");
    if (!btn) return;
    btn.hidden = !S;                       // no adapter (pure local file) → no history
    if (S) S.listRuns().then(function (r) {
      btn.hidden = !(r && r.ok && r.runs && r.runs.length);
    }, function () { btn.hidden = true; });
  }

  function initHistory() {
    var dlg = $("#history-dialog");
    if (!dlg) return;
    $("#history-close").addEventListener("click", function () { dlg.close(); });
    dlg.addEventListener("click", function (ev) { if (ev.target === dlg) dlg.close(); });
    $("#history-btn").addEventListener("click", function () {
      dlg.showModal();
      renderHistoryTable();
    });
  }

  function renderHistoryTable() {
    var table = $("#history-table"), empty = $("#history-empty");
    table.innerHTML = "";
    empty.hidden = true;
    var thead = el("thead"), trh = el("tr");
    [t("ws.history.when"), t("ws.history.algo"), t("ws.history.area"), t("ws.history.mode"), ""].forEach(function (h, i) {
      var th = el("th", null, h);
      if (i === 1 || i === 2) th.className = "wrap";
      trh.appendChild(th);
    });
    thead.appendChild(trh); table.appendChild(thead);
    var tbody = el("tbody");
    table.appendChild(tbody);
    if (!S) { empty.hidden = false; tbody.appendChild(el("tr", null, el("td", "wrap", t("ws.history.empty")))); return; }
    S.listRuns().then(function (r) {
      if (!r || !r.ok || !r.runs || !r.runs.length) {
        empty.hidden = false;
        var tb = table.querySelector("tbody");
        if (tb) tb.innerHTML = "";
        return;
      }
      r.runs.forEach(function (run) {
        var tr = el("tr");
        td(tr, whenLabel(run.createdAt), "wrap");
        td(tr, t("algo.names." + run.algorithm) !== "algo.names." + run.algorithm ? t("algo.names." + run.algorithm) : run.algorithm, "wrap");
        td(tr, run.aoiName || "—", "wrap");
        var modeTd = td(tr, "", "wrap");
        modeTd.appendChild(el("span", "preview-badge" + (run.mode === "live" ? " is-live" : ""), run.mode === "live" ? "Earth Engine" : t("ws.results.modePreview")));
        var act = el("td", "wrap");
        var open = el("button", "btn btn-sm btn-lime", t("ws.history.open"));
        open.type = "button";
        open.addEventListener("click", function () { openRun(run.id); });
        var del = el("button", "btn btn-sm btn-ghost", t("ws.history.delete"));
        del.type = "button";
        del.addEventListener("click", function () {
          S.deleteRun(run.id).then(function () {
            toast(t("ws.history.deleted"));
            renderHistoryTable(); updateHistoryButton();
          }, function () { toast(t("ws.history.error"), true); });
        });
        act.appendChild(open); act.appendChild(document.createTextNode(" "));
        act.appendChild(del);
        tr.appendChild(act);
        tbody.appendChild(tr);
      });
    }, function () { empty.hidden = false; });
  }

  function whenLabel(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    var now = new Date(), sameDay = d.toDateString() === now.toDateString();
    var hm = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
    if (state.lang === "ar") return d.toLocaleDateString("ar-EG") + " " + hm;
    return (sameDay ? "today " : d.toLocaleDateString("en-GB") + " ") + hm;
  }

  function openRun(id) {
    if (!S) return;
    S.getRun(id).then(function (run) {
      if (!run) { toast(t("ws.history.error"), true); return; }
      $("#history-dialog").close();
      // restore the AOI exactly as the upload flow does
      var aoi = {
        kind: "history",
        name: run.aoiName || "",
        fc: run.aoiGeo,
        areaM2: 0, parcels: [], crsLabel: "WGS84", warnings: []
      };
      var area = 0, parcels = [];
      run.aoiGeo.features.forEach(function (f) {
        var a = G.geometryAreaM2(f.geometry);
        area += a;
        parcels.push({ name: (f.properties && (f.properties.name || f.properties.NAME)) || (run.aoiName || "AOI"), areaM2: a, properties: f.properties || {} });
      });
      aoi.areaM2 = area; aoi.parcels = parcels;
      setAoi(aoi);
      // restore scheme/season/year/algorithm/params/samples
      if (run.scheme) state.scheme = run.scheme === "crops" ? "crops" : "general";
      state.season = run.season; state.year = run.year || state.year;
      state.algorithm = run.algorithm;
      if (run.params) Object.keys(run.params).forEach(function (k) { if (state.params[k] != null || I.PARAMS[k]) state.params[k] = run.params[k]; });
      renderWorkspaceChrome();
      // restore samples markers
      state.samples = (run.samplePoints || []).map(function (sp) { return { classId: sp.classId, lon: sp.lon, lat: sp.lat }; });
      renderSamples();
      toast(t("ws.history.loaded"));
      if (run.results && run.results.mode === "live" && run.results.tileUrl) {
        // a live row carries its full result: restore it directly (instant)
        var rr = run.results;
        var res = {
          mode: "live", algorithm: run.algorithm, algorithmName: t("algo.names." + run.algorithm),
          scheme: rr.scheme || run.scheme || "general", family: rr.family || null,
          activeClassIds: rr.activeClassIds || null, excludedClassIds: rr.excludedClassIds || [],
          season: rr.season, dateFrom: rr.dateFrom, dateTo: rr.dateTo,
          tileUrl: rr.tileUrl, previewImage: null, grid: null,
          oa: rr.oa != null ? rr.oa : null, kappa: rr.kappa != null ? rr.kappa : null,
          classes: (rr.classes || []).map(function (c) {
            var cls = classById(c.classId, rr.scheme || "general");
            return { classId: c.classId, code: c.code != null ? c.code : (cls ? cls.code : null),
                     en: c.en, ar: c.ar, color: c.color || (cls ? cls.color : "#ccc"),
                     name: c.name != null ? c.name : className(cls), share: (c.percent || 0) / 100,
                     percent: c.percent, areaM2: c.areaM2, pa: c.pa, ua: c.ua, f1: c.f1, support: c.support || 0 };
          }),
          confusion: rr.confusion || null, nValPoints: rr.nValPoints != null ? rr.nValPoints : null,
          nImages: rr.nImages || null, nTrain: rr.nTrain || null, nVal: rr.nVal || null,
          sampleSource: rr.sampleSource || null, durationMs: rr.durationMs || null,
          noteCodes: (rr.noteCodes || []).slice(),
          featureStack: rr.featureStack || null,   // restored runs keep the S1+S2 fusion indicator
          downloadUrl: rr.downloadUrl || null, downloadScaleM: rr.downloadScaleM != null ? rr.downloadScaleM : null,
          areaKm2: rr.areaKm2 != null ? rr.areaKm2 : (state.aoi ? G.m2ToKm2(state.aoi.areaM2) : null),
          fromHistory: true
        };
        state.results = res;
        state.resultsParams = { params: run.params || {}, cloudMax: state.params.cloudMax };
        recordCompare(res);
        showOverlay();
        renderResults();
        renderLegend();
      } else {
        // preview row: re-run the local preview (deterministic: same input → same seed)
        suppressSave = true;
        runPreview(run.algorithm);
      }
    }, function () { toast(t("ws.history.error"), true); });
  }

  function renderCompareTable() {
    var table = $("#compare-table");
    table.innerHTML = "";
    var thead = el("thead"), tr = el("tr");
    [t("ws.compare.cols.algo"), t("ws.compare.cols.family"), t("ws.compare.cols.samples"), t("ws.compare.cols.accuracy"), t("ws.compare.cols.params"), t("ws.compare.cols.choose")].forEach(function (h) {
      var th = el("th", null, h); tr.appendChild(th);
    });
    thead.appendChild(tr); table.appendChild(thead);
    var tbody = el("tbody");
    I.ALGORITHMS.forEach(function (a) {
      var tr = el("tr");
      var td0 = el("td", "wrap");
      var btn = el("button", null, t("algo.names." + a.key));
      btn.type = "button";
      btn.addEventListener("click", function () {
        $("#compare-dialog").close();
        state.algorithm = a.key;
        renderWorkspaceChrome();
        runPreview(a.key);
      });
      td0.appendChild(btn); tr.appendChild(td0);
      td(tr, t("algo.group." + a.group), "");
      td(tr, a.group === "supervised" ? t("algo.labels.yes") : t("algo.labels.no"), "wrap");
      td(tr, a.key === "kmeans" || a.key === "signature"
        ? t("algo.labels.none")
        : (compareCell(a.key) || t("ws.results.notComputed")), "wrap");
      td(tr, a.params.length ? a.params.map(function (pk) { return t("ws.algorithm." + pk); }).join(" · ") : t("algo.labels.fixed"), "wrap");
      var tdc = el("td", "num", "↖");
      tdc.className = "icon-dir";
      tr.appendChild(tdc);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
  }

  // ---------------------------------------------------------------- algorithms page
  function renderAlgorithmPage() {
    var box = $("#algo-groups"); box.innerHTML = "";
    var groups = ["supervised", "unsupervised", "knowledge"];
    groups.forEach(function (g) {
      var sect = el("section", "algo-group");
      var head = el("div", "algo-group-head");
      head.appendChild(el("h2", null, t("algo.group." + g)));
      head.appendChild(el("p", null, t("algo.groupText." + g)));
      sect.appendChild(head);
      var grid = el("div", "algo-grid");
      I.ALGORITHMS.filter(function (a) { return a.group === g; }).forEach(function (a) {
        var card = el("article", "card algo-card reveal");
        var top = el("div", "algo-top");
        top.appendChild(el("span", "algo-code", a.key));
        card.appendChild(top);
        card.appendChild(el("h3", null, t("algo.names." + a.key)));
        card.appendChild(el("p", null, t("algo.text." + a.key)));
        var meta = el("dl", "meta");
        function row(k, v) { meta.appendChild(el("dt", null, k)); meta.appendChild(el("dd", null, v)); }
        row(t("algo.labels.needs"), a.group === "supervised" ? t("algo.labels.yes") : t("algo.labels.no"));
        row(t("algo.labels.accuracy"), a.key === "kmeans" || a.key === "signature" ? t("algo.labels.none") : t("algo.labels.measured"));
        row(t("algo.labels.params"), a.params.length ? a.params.map(function (pk) { return t("ws.algorithm." + pk); }).join(" · ") : t("algo.labels.fixed"));
        card.appendChild(meta);
        grid.appendChild(card);
      });
      sect.appendChild(grid);
      box.appendChild(sect);
    });
    var proto = $("#algo-protocol"); proto.innerHTML = "";
    t("algo.protocol.items").forEach(function (it) {
      var li = el("li", "reveal");
      li.appendChild(el("b", null, it.title));
      li.appendChild(el("p", null, it.text));
      proto.appendChild(li);
    });
  }

  // ---------------------------------------------------------------- upload page
  var uploadedShp = null, uploadedCsv = null;
  function renderUploadPage() {
    var box = $("#upload-summary");
    if (!uploadedShp && !uploadedCsv) { box.hidden = true; box.innerHTML = ""; return; }
    box.hidden = false; box.innerHTML = "";
    box.appendChild(el("h2", "card-title", t("upload.summaryTitle")));
    if (uploadedCsv) {
      var csvCard = el("div", "card");
      csvCard.appendChild(el("h3", null, t("upload.csvTitle")));
      csvCard.appendChild(el("p", "hint", t("ws.samples.loaded", { n: fmt(uploadedCsv.samples.length, 0) }) + (uploadedCsv.skipped ? t("ws.samples.skipped", { n: fmt(uploadedCsv.skipped, 0) }) : "")));
      box.appendChild(csvCard);
    }
    if (uploadedShp) {
      var shpCard = el("div", "card");
      shpCard.appendChild(el("h3", null, t("upload.shpTitle")));
      var kv = el("dl", "kv");
      function row(k, v) { kv.appendChild(el("dt", null, k)); kv.appendChild(el("dd", null, v)); }
      row(t("ws.upload.layer"), uploadedShp.name);
      row(t("ws.upload.features"), t("ws.upload.features", { n: fmt(uploadedShp.nFeatures, 0) }));
      row(t("ws.upload.geometry"), (uploadedShp.geometryTypes || []).join(", "));
      row(t("ws.upload.crs"), uploadedShp.crsLabel);
      row(t("ws.upload.area"), feddan(uploadedShp.areaM2) + " " + t("units.feddan"));
      shpCard.appendChild(kv);
      if (uploadedShp.attributes && uploadedShp.attrRows) {
        shpCard.appendChild(el("h3", null, t("upload.attributes")));
        var cap = el("p", "hint", t("upload.rows", { n: fmt(Math.min(uploadedShp.attrRows.length, 20), 0), total: fmt(uploadedShp.attrRows.length, 0) }));
        shpCard.appendChild(cap);
        var wrapEl = el("div", "attr-wrap table-wrap");
        var table = el("table", "dv-table");
        var thead = el("thead"), trh = el("tr");
        uploadedShp.attributes.forEach(function (f) { trh.appendChild(el("th", null, f.name)); });
        thead.appendChild(trh); table.appendChild(thead);
        var tbody = el("tbody");
        uploadedShp.attrRows.slice(0, 20).forEach(function (rec) {
          var tr = el("tr");
          uploadedShp.attributes.forEach(function (f) { var c = td(tr, rec[f.name] == null ? "" : String(rec[f.name]), "wrap"); });
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        wrapEl.appendChild(table);
        shpCard.appendChild(wrapEl);
      }
      box.appendChild(shpCard);
    }
    box.appendChild(el("p", "fineprint", t("upload.kept")));
  }
  function initUploadPage() {
    var input = $("#up-shp-input"), drop = $("#up-shp-drop");
    async function handle(files) {
      try {
        var res = await loadShapefileFiles(files, "auto");
        var aoi = describeShp(res);
        aoi.buffers = res.buffers;
        uploadedShp = aoi;
        pendingAoi = aoi;
        renderUploadPage();
        toast(t("ws.upload.applied"));
      } catch (err) { toast(errorText(err), true); }
    }
    input.addEventListener("change", function () { if (input.files.length) handle(input.files); input.value = ""; });
    ["dragover", "dragenter"].forEach(function (n) { drop.addEventListener(n, function (ev) { ev.preventDefault(); drop.classList.add("is-over"); }); });
    ["dragleave", "drop"].forEach(function (n) { drop.addEventListener(n, function (ev) { ev.preventDefault(); drop.classList.remove("is-over"); }); });
    drop.addEventListener("drop", function (ev) { if (ev.dataTransfer && ev.dataTransfer.files.length) handle(ev.dataTransfer.files); });

    var csvInput = $("#up-csv-input"), csvDrop = $("#up-csv-drop");
    function handleCsv(file) {
      file.text().then(function (text) {
        try {
          var res = G.parseSamplesCsv(text, resolveClassId);
          uploadedCsv = res;
          pendingSamples = res.samples;
          renderUploadPage();
          toast(t("ws.samples.loaded", { n: fmt(res.samples.length, 0) }) + (res.skipped ? t("ws.samples.skipped", { n: fmt(res.skipped, 0) }) : ""));
        } catch (err) { toast(errorText(err), true); }
      });
    }
    csvInput.addEventListener("change", function () { if (csvInput.files.length) handleCsv(csvInput.files[0]); csvInput.value = ""; });
    ["dragover", "dragenter"].forEach(function (n) { csvDrop.addEventListener(n, function (ev) { ev.preventDefault(); csvDrop.classList.add("is-over"); }); });
    ["dragleave", "drop"].forEach(function (n) { csvDrop.addEventListener(n, function (ev) { ev.preventDefault(); csvDrop.classList.remove("is-over"); }); });
    csvDrop.addEventListener("drop", function (ev) { if (ev.dataTransfer && ev.dataTransfer.files.length) handleCsv(ev.dataTransfer.files[0]); });

    $("#csv-template-btn").addEventListener("click", templateCsv);
    $("#upload-open-btn").addEventListener("click", function () {
      if (pendingAoi) setAoi(pendingAoi);
      if (pendingSamples && pendingSamples.length) {
        state.samples = state.samples.concat(pendingSamples);
        refreshSampleMarkers();
      }
      pendingAoi = null; pendingSamples = null;
      location.hash = "#/workspace";
      initMap();
      setTimeout(function () { map.invalidateSize(); fitAoi(); }, 80);
    });
  }
  var pendingAoi = null, pendingSamples = null;

  // ---------------------------------------------------------------- guide page
  function renderGuidePage() {
    var steps = $("#guide-steps"); steps.innerHTML = "";
    t("guide.steps").forEach(function (s, i) {
      var d = el("div", "guide-step");
      var body = el("div");
      body.appendChild(el("h3", null, s.title));
      body.appendChild(el("p", null, s.text));
      d.appendChild(body);
      steps.appendChild(d);
    });
    var faq = $("#guide-faq"); faq.innerHTML = "";
    t("guide.faq").forEach(function (f) {
      var det = el("details", null);
      var sum = el("summary", null, f.q);
      det.appendChild(sum);
      det.appendChild(el("p", null, f.a));
      faq.appendChild(det);
    });
  }


  // ---------------------------------------------------------------- TerraX pages (About / Help / Settings)
  var KEY_SETTINGS = "tx_settings";
  function txSettings() { try { return JSON.parse(localStorage.getItem(KEY_SETTINGS) || "{}") || {}; } catch (e) { return {}; } }
  function renderTxPages() {
    var stepsNode = $("#about-steps");
    if (stepsNode) {
      stepsNode.innerHTML = "";
      String(t("tx.aboutSteps")).split("|").forEach(function (txt, i) {
        var li = el("li", "tx-step");
        li.appendChild(el("span", "step-num num", String(i + 1)));
        li.appendChild(el("span", null, txt));
        stepsNode.appendChild(li);
      });
    }
    var team = $("#about-team");
    if (team) {
      team.innerHTML = "";
      String(t("tx.aboutMembers")).split("|").forEach(function (entry, i) {
        var parts = entry.split("~");
        var c = el("div", "tx-member" + (i === 0 ? " tx-member-lead" : ""));
        c.appendChild(el("span", "step-num num", String(i + 1)));
        var body = el("span", "tx-member-body");
        body.appendChild(el("b", null, parts[0] || ""));
        if (parts[1]) body.appendChild(el("small", null, parts[1]));
        c.appendChild(body);
        team.appendChild(c);
      });
    }
    var hs = $("#help-steps");
    if (hs) {
      hs.innerHTML = "";
      t("guide.steps").forEach(function (st) {
        var d = el("div", "guide-step");
        var body = el("div");
        body.appendChild(el("h3", null, st.title));
        body.appendChild(el("p", null, st.text));
        d.appendChild(body);
        hs.appendChild(d);
      });
    }
    var hf = $("#help-faq");
    if (hf) {
      hf.innerHTML = "";
      t("guide.faq").forEach(function (f, i) {
        var det = el("details", null);
        if (i === 0) det.setAttribute("open", "");
        det.appendChild(el("summary", null, f.q));
        det.appendChild(el("p", null, f.a));
        hf.appendChild(det);
      });
    }
    initSettingsForm();
    tx2SettingsSyncFromLegacy();
    tx2RenderOutput(0);
  }
  function initSettingsForm() {
    var algoSel = $("#set-algo");
    if (!algoSel) return;
    var first = !algoSel.dataset.done;
    if (first) {
      algoSel.dataset.done = "1";
      I.ALGORITHMS.forEach(function (a) {
        var o = document.createElement("option");
        o.value = a.key; o.textContent = t("algo.names." + a.key);
        algoSel.appendChild(o);
      });
    }
    var st = txSettings(), sess = authSession();
    var set = function (id, v) { var n = $(id); if (n && v != null) n.value = v; };
    set("#set-name", st.name || (sess && sess.name)); set("#set-role", st.role); set("#set-inst", st.inst || (sess && sess.org));
    set("#set-email", st.email || (sess && sess.email));
    set("#set-lang", state.lang); set("#set-unit", st.unit || state.secondUnit); set("#set-theme", st.theme || "light");
    set("#set-algo", st.algo || state.algorithm);
    set("#set-trees", st.trees != null ? st.trees : state.params.rfTrees);
    set("#set-cloud", st.cloud != null ? st.cloud : state.params.cloudMax);
    set("#set-basemap", st.basemap || "satellite"); set("#set-opacity", st.opacity != null ? st.opacity : 0.85);
    [["#set-n1", st.n1], ["#set-n2", st.n2], ["#set-n3", st.n3]].forEach(function (pair) { var n = $(pair[0]); if (n && pair[1] != null) n.checked = !!pair[1]; });
    if (!first) return;
    $("#set-save").addEventListener("click", saveSettingsForm);
    var exp = $("#set-export");
    if (exp) exp.addEventListener("click", function () {
      var blob = new Blob([JSON.stringify({ settings: txSettings(), prefs: JSON.parse(localStorage.getItem(KEY_PREFS) || "{}") }, null, 2)], { type: "application/json" });
      var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "terrax-settings.json"; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    });
    var clr = $("#set-clear-history");
    if (clr) clr.addEventListener("click", function () { try { localStorage.removeItem("dv_runs"); localStorage.removeItem("dv_history"); } catch (e) { /* ignore */ } if (window.DVSrv && DVSrv.clearHistory) DVSrv.clearHistory(); toast(t("tx.setSaved")); updateHistoryButton(); });
    var out = $("#set-logout");
    if (out) out.addEventListener("click", function () { authLogout(); renderNavAuth(); location.hash = "#/login"; });
  }
  function saveSettingsForm() {
    var val = function (id) { var n = $(id); return n ? n.value : ""; };
    var chk = function (id) { var n = $(id); return n ? !!n.checked : false; };
    var st = { name: val("#set-name"), role: val("#set-role"), inst: val("#set-inst"), email: val("#set-email"),
      unit: val("#set-unit"), theme: val("#set-theme"), algo: val("#set-algo"),
      trees: Math.min(500, Math.max(10, parseInt(val("#set-trees"), 10) || 300)),
      cloud: Math.min(90, Math.max(0, parseInt(val("#set-cloud"), 10) || 60)),
      basemap: val("#set-basemap"), opacity: Math.max(0.2, parseFloat(val("#set-opacity")) || 0.85),
      n1: chk("#set-n1"), n2: chk("#set-n2"), n3: chk("#set-n3") };
    try { localStorage.setItem(KEY_SETTINGS, JSON.stringify(st)); } catch (e) { /* ignore */ }
    state.algorithm = st.algo; state.params.rfTrees = st.trees; state.params.cloudMax = st.cloud;
    if (st.unit) state.secondUnit = st.unit;
    savePrefs(); renderWorkspaceChrome();
    document.body.classList.toggle("tx-theme-dark", st.theme === "dark");
    var op = $("#overlay-opacity"); if (op) { op.value = st.opacity; op.dispatchEvent(new Event("input")); }
    var langSel = val("#set-lang");
    if (langSel && langSel !== state.lang) { state.lang = langSel; I.setLang(langSel); applyTranslations(); renderNavAuth(); renderHome(); renderAlgorithmPage(); renderUploadPage(); renderGuidePage(); renderTxPages(); }
    var status = $("#set-status"); if (status) status.textContent = t("tx.setSaved");
    toast(t("tx.setSaved"));
  }

  // ---------------------------------------------------------------- tabs + wiring
  function initTabs() {
    $("#aoi-tabs").addEventListener("click", function (ev) {
      var b = ev.target.closest(".tab"); if (!b) return;
      var name = b.getAttribute("data-tab");
      $$("#aoi-tabs .tab").forEach(function (x) { x.classList.toggle("is-on", x === b); });
      $$("#card-aoi .tabpanel").forEach(function (p) { p.classList.toggle("is-on", p.id === "panel-" + name); });
      tx2SyncWorkspace();
    });
    $("#season-tabs").addEventListener("click", function (ev) {
      var b = ev.target.closest(".tab"); if (!b || b.disabled) return;
      var next = b.getAttribute("data-season");
      if (next === "custom" && state.season !== "custom") {
        // entering custom detection: start from the preset's exact dates
        var per = I.period(state.season, state.year);
        state.customFrom = per.dateFrom;
        state.customTo = per.dateTo;
      }
      state.season = next;
      $$("#season-tabs .tab").forEach(function (x) { x.classList.toggle("is-on", x === b); });
      updateSeasonInfo();
      updateSamplesUI();
      renderSamples();
      savePrefs();
    });
    // classification level: Level 1 land cover / Level 2 crop type
    $("#level-seg").addEventListener("click", function (ev) {
      var b = ev.target.closest(".level-btn"); if (!b) return;
      var scheme = b.getAttribute("data-scheme");
      if (scheme === state.scheme) return;
      state.scheme = scheme;
      // strict seasonal filtering: the crop scheme has no full-year period
      if (state.scheme === "crops" && state.season === "full") state.season = I.DEFAULT_SEASON;
      renderWorkspaceChrome();
      savePrefs();
    });
    // custom date range → detected season
    $("#custom-apply").addEventListener("click", function () {
      var from = $("#custom-from").value, to = $("#custom-to").value;
      if (!from || !to || from >= to) { toast(t("errors.bad_date_range"), true); return; }
      state.customFrom = from; state.customTo = to; state.season = "custom";
      $$("#season-tabs .tab").forEach(function (x) { x.classList.remove("is-on"); });
      renderWorkspaceChrome();
      savePrefs();
    });
    $("#custom-clear").addEventListener("click", function () {
      state.season = I.DEFAULT_SEASON; state.customFrom = state.customTo = null;
      renderWorkspaceChrome();
      savePrefs();
    });
  }

  // ---------------------------------------------------------------- boot
  function applyModeBadge() {
    var badge = $("#mode-badge");
    if (badge) {
      badge.classList.toggle("is-live", isLive());
      var label = badge.lastElementChild;
      if (label) {
        label.removeAttribute("data-i18n");
        label.textContent = isLive() ? t("ws.results.modeLive") : t("ws.previewBadge");
      }
    }
    // the long preview explanation only belongs to deployments the SERVER
    // confirmed as key-less; a network hiccup at boot must not show it
    var note = document.querySelector(".preview-note");
    if (note) note.hidden = isLive() || !state.gee.demoConfirmed;
  }

  function boot() {
    applyTranslations();
    applyModeBadge();
    renderNavAuth();
    renderHome();
    initAuthForms(); initChat();
    initMap();
    initUploadTab();
    initSamples();
    initCompare();
    initHistory();
    initLeague();
    updateHistoryButton();
    initUploadPage();
    initTabs();
    renderAlgorithmPage();
    renderGuidePage();
    renderTxPages();
    renderWorkspaceChrome();
    renderGeeBadge();
    geeProbe();
    // workspace buttons
    $("#sample-aoi-btn").addEventListener("click", loadSampleAoi);
    $("#draw-poly").addEventListener("click", function () { startDrawing("poly"); });
    $("#draw-rect").addEventListener("click", function () { startDrawing("rect"); });
    $("#draw-clear").addEventListener("click", function () { endDrawing(false); drawLayer.clearLayers(); clearAoi(); });
    var dfb = $("#draw-finish");
    if (dfb) dfb.addEventListener("click", function () { if (state.drawing && state.drawing.points.length >= 3) endDrawing(true); });
    // map-toolbar draw tools: the same drawing engine as the study-area panel,
    // one click away from the map (polygon / rectangle / triangle / circle)
    $$("#draw-tools button").forEach(function (b) {
      b.addEventListener("click", function () {
        var mode = b.getAttribute("data-draw");
        if (state.drawing && state.drawing.mode === mode) { endDrawingMode(); drawLayer.clearLayers(); return; }
        // switch the AOI panel to the draw tab so the hints are visible
        var drawTab = document.querySelector('#aoi-tabs .tab[data-tab="draw"]');
        if (drawTab) drawTab.click();
        startDrawing(mode);
      });
    });
    $("#circle-apply").addEventListener("click", applyCircle);
    $("#bb-apply").addEventListener("click", applyBbox);
    $("#run-btn").addEventListener("click", function () { runPreview(state.algorithm); });
    $("#csv-btn").addEventListener("click", classesCsv);
    $("#parcels-csv-btn").addEventListener("click", parcelsCsv);
    $("#print-btn").addEventListener("click", printReport);
    $("#png-btn").addEventListener("click", exportPng);
    $("#geojson-export-btn").addEventListener("click", exportGeojson);
    $("#unit-second").addEventListener("change", function () { state.secondUnit = this.value; savePrefs(); renderResults(); });
    $("#unit-second").value = state.secondUnit;
    // menu + scroll
    $("#menu-btn").addEventListener("click", function () {
      var open = $("#nav-drawer").classList.toggle("is-open");
      $("#menu-btn").classList.toggle("is-open", open);
      $("#menu-btn").setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", function (ev) {
      var s = ev.target.closest("[data-scroll]");
      if (!s) return;
      var id = s.getAttribute("data-scroll");
      var target = document.getElementById(id === "workspace" ? "view-workspace" : id);
      if (id === "workspace" && !authSession()) { location.hash = "#/login"; return; }
      if (target) {
        if (target.classList.contains("view") && !target.classList.contains("is-on")) location.hash = "#/" + id.replace(/^view-/, "");
        else target.scrollIntoView({ behavior: "smooth" });
      }
    });
    window.addEventListener("scroll", function () {
      $("#nav").classList.toggle("is-scrolled", window.scrollY > 8);
    }, { passive: true });
    initTx2();
    route();
    observeReveals();
    assignImages();
  }


  // ---------------------------------------------------------------- TerraX v2 UI wiring
  var tx2LastResults = null;
  function tx2SyncWorkspace() {
    var step = state.results ? 3 : (state.aoi ? 2 : 1);
    var ws = $("#view-workspace");
    if (ws) {
      if (state.results !== tx2LastResults) { tx2LastResults = state.results; ws.classList.remove("tx2-show-config"); }
      ws.classList.toggle("tx2-step-1", step === 1);
      ws.classList.toggle("tx2-step-2", step === 2);
      ws.classList.toggle("tx2-step-3", step === 3);
      ws.classList.toggle("tx2-has-results", !!state.results);
      var activeTab = document.querySelector("#aoi-tabs .tab.is-on");
      ws.classList.toggle("tx2-aoi-open", !!(activeTab && activeTab.getAttribute("data-tab") !== "upload"));
      var backBtn = $("#tx2-back-results");
      if (backBtn) backBtn.hidden = !(state.results && ws.classList.contains("tx2-show-config"));
    }
    var runBtn = $("#run-btn");
    if (runBtn && !runBtn.dataset.running) runBtn.disabled = !state.aoi;
    var lab = $("#tx2-step-label"); if (lab) lab.textContent = t("tx2.workspace.step" + step);
    var prog = $("#tx2-progress");
    if (prog) Array.prototype.forEach.call(prog.children, function (s, i) { s.classList.toggle("is-on", i < step); });
    var empty = $("#tx2-map-empty"); if (empty) empty.hidden = !!state.aoi;
    var locked = $("#tx2-locked"); if (locked) locked.classList.toggle("is-unlocked", !!state.aoi);
    var cfg = $("#tx2-config-cards"); if (cfg) cfg.hidden = !state.aoi;
    var toastEl = $("#tx2-located-toast"); if (toastEl) toastEl.hidden = !state.aoi;
    if (state.aoi) {
      var fd = $("#tx2-area-fd"), km = $("#tx2-area-km"), loc = $("#tx2-located"), gov = $("#tx2-gov");
      if (fd) fd.textContent = feddan(state.aoi.areaM2) + " fd";
      if (km) km.textContent = fmt(G.m2ToKm2(state.aoi.areaM2), 2) + " km²";
      if (loc) loc.textContent = state.aoi.kind === "sample" ? t("tx2.workspace.qesmBorg") : (state.aoi.name || t("tx2.workspace.qesmBorg"));
      if (gov) gov.textContent = t("tx2.workspace.alexandria");
      var fc = $("#tx2-file-card");
      if (fc) {
        fc.hidden = false;
        var fn = fc.querySelector("b");
        if (fn) fn.textContent = state.aoi.kind === "sample" ? "Borg_El_Arab" : (state.aoi.name || "");
        var ext = (String(state.aoi.name || "").match(/\.([a-z0-9]+)$/i) || [])[1];
        var extEl = fc.querySelector(".tx2-file-ext");
        if (extEl) extEl.textContent = state.aoi.kind === "sample" ? "AOI" : (ext ? ext.toUpperCase() : "AOI");
      }
    }
    var per = currentPeriod();
    var sr = $("#tx2-season-range");
    if (sr && per) sr.textContent = t("tx2.workspace.dateRange", { from: per.dateFrom, to: per.dateTo });
    var r = state.results;
    ["#tx2-insight", "#tx2-kpi-grid", "#tx2-season-window", "#tx2-results-title", "#tx2-results-top"].forEach(function (id) {
      var n = $(id); if (n) n.hidden = !r;
    });
    if (r) {
      var totalM2 = totalAreaM2(r);
      var ka = $("#tx2-kpi-area"); if (ka) ka.textContent = feddan(totalM2, 0);
      var ko = $("#tx2-kpi-oa"); if (ko) ko.textContent = typeof r.oa === "number" ? fmt(r.oa * 100, 1) + "%" : "—";
      var kk = $("#tx2-kpi-kappa"); if (kk) kk.textContent = typeof r.kappa === "number" ? fmt(r.kappa, 3) : "—";
      var low = $("#tx2-low-badge"); if (low) low.hidden = !(typeof r.oa === "number" && r.oa < 0.6);
      var sorted = r.classes.slice().sort(function (a, b) { return b.percent - a.percent; });
      var ins = $("#tx2-insight p");
      if (ins && sorted.length > 1) {
        var lowAcc = typeof r.oa === "number" && r.oa < 0.6;
        ins.textContent = t(lowAcc ? "tx2.workspace.insight" : "tx2.workspace.insightGood", {
          first: sorted[0].name, firstPct: fmt(sorted[0].percent, 1),
          second: sorted[1].name, secondPct: fmt(sorted[1].percent, 1),
          season: t("ws.season." + r.season)
        });
      }
      var isSample = state.aoi && state.aoi.kind === "sample";
      var areaName = isSample ? t("tx2.workspace.borgElArab")
        : ((state.aoi && state.aoi.name) ? state.aoi.name.replace(/\.[a-z0-9]+$/i, "") : t("tx2.workspace.borgElArab"));
      var rt = $("#tx2-results-title");
      if (rt) rt.textContent = r.scheme === "crops"
        ? t("tx2.workspace.resultsTitle", { area: areaName, season: t("ws.season." + r.season) })
        : areaName + " · " + t("tx2.workspace.landCover");
      var rm = $("#tx2-results-meta");
      if (rm) rm.textContent = t("algo.names." + r.algorithm) + " · " +
        (r.scheme === "crops" ? t("tx2.workspace.cropType") : t("tx2.workspace.landCover")) +
        " · " + r.dateFrom + " \u2192 " + r.dateTo;
      var rf = $("#tx2-results-file");
      if (rf) rf.textContent = t("tx2.workspace.resultsFile", { file: isSample ? "Borg_El_Arab" : ((state.aoi && state.aoi.name) || "Borg_El_Arab") });
      var ra = $("#tx2-results-area");
      if (ra) ra.textContent = areaName + " · " + fmt(G.m2ToKm2(totalM2), 2) + " km\u00B2";
      var rex = $("#tx2-results-ext");
      if (rex) { var m2 = String((state.aoi && state.aoi.name) || "").match(/\.([a-z0-9]+)$/i); rex.textContent = isSample ? "AOI" : (m2 ? m2[1].toUpperCase() : "AOI"); }
      var peak = document.querySelector(".tx2-season-peak");
      if (peak) {
        var pd = new Date(r.dateFrom + "T00:00:00"); pd.setMonth(pd.getMonth() + 3);
        peak.textContent = t("tx2.workspace.ndviPeak", { month: pd.toLocaleDateString(state.lang === "ar" ? "ar-EG" : "en-GB", { month: "short" }) });
      }
      $$("#tx2-level-toggle [data-tx2-level]").forEach(function (b) {
        b.classList.toggle("is-on", b.getAttribute("data-tx2-level") === currentScheme());
      });
      var lcm = $("#tx2-level-crop-meta");
      if (lcm) lcm.textContent = (r.scheme === "crops" ? r.classes.length : 9) + " · " + t("ws.season." + r.season);
      var lgT = document.querySelector(".tx2-legend-title");
      if (lgT) lgT.textContent = t("tx2.workspace.legendTitle", { n: r.classes.length });
      var lc = $("#tx2-lc-bar");
      if (lc) {
        var pct = r.scheme === "general" && typeof r.oa === "number" ? r.oa * 100 : 86.1;
        lc.style.setProperty("--tx2-lc", pct + "%");
        var lcv = lc.querySelector("b, .num"); if (lcv) lcv.textContent = fmt(pct, 1) + "%";
      }
      var sw = $("#tx2-season-window");
      if (sw) sw.title = r.dateFrom + " \u2192 " + r.dateTo;
    }
    var navUser = $("#tx2-nav-user");
    if (navUser) navUser.hidden = !!authSession();
  }

  function tx2RenderOutput(idx) {
    var panel = $("#tx2-output-panel"); if (!panel) return;
    var outs = t("tx2.home.outputs");
    if (!Array.isArray(outs) || !outs[idx]) return;
    var o = outs[idx];
    panel.innerHTML = "";
    panel.appendChild(el("span", "kicker", o.kicker));
    panel.appendChild(el("h3", "serif", o.title));
    panel.appendChild(el("p", null, o.text));
    var ul = el("ul", "tx2-check-list");
    (o.points || []).forEach(function (p) { ul.appendChild(el("li", null, p)); });
    panel.appendChild(ul);
    var a = el("a", "btn btn-dark", o.cta); a.href = "#/workspace"; panel.appendChild(a);
    $$("#tx2-output-tabs [data-output]").forEach(function (b, i) {
      b.classList.toggle("is-on", i === idx); b.setAttribute("aria-selected", String(i === idx));
    });
  }

  function tx2SettingsSyncFromLegacy() {
    var map2 = [["#tx2-set-name", "#set-name"], ["#tx2-set-role", "#set-role"], ["#tx2-set-inst", "#set-inst"],
      ["#tx2-set-email", "#set-email"], ["#tx2-set-unit", "#set-unit"], ["#tx2-set-theme", "#set-theme"],
      ["#tx2-set-cloud", "#set-cloud"], ["#tx2-set-basemap", "#set-basemap"], ["#tx2-set-opacity", "#set-opacity"]];
    map2.forEach(function (p) { var a = $(p[0]), b = $(p[1]); if (a && b) { if (b.value) a.value = b.value; else b.value = a.value; } });
    var sess0 = authSession();
    if (sess0 && sess0.email === A.DEMO.email) {
      var em = $("#tx2-set-email"); if (em) em.value = A.DEMO.email;
      var nm = $("#tx2-set-name"); if (nm) nm.value = A.DEMO.name;
    }
    var unitEl = $("#tx2-set-unit"); if (unitEl) unitEl.value = state.secondUnit || "km2";
    var themeEl = $("#tx2-set-theme"); if (themeEl && themeEl.value === "light") themeEl.value = "system";
    var algo = $("#tx2-set-algo");
    if (algo && !algo.options.length) {
      I.ALGORITHMS.forEach(function (al) { var o = el("option", null, t("algo.names." + al.key)); o.value = al.key; algo.appendChild(o); });
    }
    if (algo) algo.value = state.algorithm;
    var lvl = $("#tx2-set-level"); if (lvl) lvl.value = currentScheme();
    var sea = $("#tx2-set-season"); if (sea && sea.querySelector('option[value="' + state.season + '"]')) sea.value = state.season;
    var en = $("#tx2-lang-en"), ar = $("#tx2-lang-ar");
    if (en) en.checked = state.lang === "en"; if (ar) ar.checked = state.lang === "ar";
    [["#tx2-notif-run", "#set-n1"], ["#tx2-notif-low", "#set-n2"], ["#tx2-notif-news", "#set-n3"]].forEach(function (p) {
      var a = $(p[0]), b = $(p[1]); if (a && b) a.checked = b.checked;
    });
    tx2UnsavedUpdate();
  }
  function tx2SettingsDirty() {
    var pairs = [["#tx2-set-name", "#set-name"], ["#tx2-set-role", "#set-role"], ["#tx2-set-inst", "#set-inst"],
      ["#tx2-set-email", "#set-email"], ["#tx2-set-unit", "#set-unit"], ["#tx2-set-theme", "#set-theme"],
      ["#tx2-set-cloud", "#set-cloud"], ["#tx2-set-basemap", "#set-basemap"], ["#tx2-set-opacity", "#set-opacity"]];
    var dirty = [];
    pairs.forEach(function (p) { var a = $(p[0]), b = $(p[1]); if (!a || !b) return; var av = String(a.value), bv = String(b.value); if (p[0] === "#tx2-set-theme" && av === "system" && bv === "light") return; if (p[0] === "#tx2-set-unit" && av === state.secondUnit) return; if (av !== bv) dirty.push(p[0]); });
    var algo = $("#tx2-set-algo"); if (algo && algo.value !== state.algorithm) dirty.push("algo");
    var lvl = $("#tx2-set-level"); if (lvl && lvl.value !== currentScheme()) dirty.push("level");
    var sea = $("#tx2-set-season"); if (sea && sea.value !== state.season) dirty.push("season");
    var wantLang = $("#tx2-lang-ar") && $("#tx2-lang-ar").checked ? "ar" : "en";
    if (wantLang !== state.lang) dirty.push("lang");
    [["#tx2-notif-run", "#set-n1"], ["#tx2-notif-low", "#set-n2"], ["#tx2-notif-news", "#set-n3"]].forEach(function (p) {
      var a = $(p[0]), b = $(p[1]); if (a && b && a.checked !== b.checked) dirty.push(p[0]);
    });
    return dirty;
  }
  function tx2UnsavedUpdate() {
    var bar = $("#tx2-unsaved-bar"); if (!bar) return;
    var dirty = tx2SettingsDirty();
    bar.hidden = !dirty.length;
    var txt = $("#tx2-unsaved-text");
    if (txt && dirty.length) txt.textContent = t(dirty.length === 1 ? "tx2.settings.unsavedOne" : "tx2.settings.unsavedMany", { n: dirty.length, summary: "" });
  }
  function tx2SettingsSave() {
    var pairs = [["#tx2-set-name", "#set-name"], ["#tx2-set-role", "#set-role"], ["#tx2-set-inst", "#set-inst"],
      ["#tx2-set-email", "#set-email"], ["#tx2-set-unit", "#set-unit"], ["#tx2-set-theme", "#set-theme"],
      ["#tx2-set-cloud", "#set-cloud"], ["#tx2-set-basemap", "#set-basemap"], ["#tx2-set-opacity", "#set-opacity"],
      ["#tx2-set-algo", "#set-algo"]];
    pairs.forEach(function (p) { var a = $(p[0]), b = $(p[1]); if (a && b) b.value = a.value; });
    [["#tx2-notif-run", "#set-n1"], ["#tx2-notif-low", "#set-n2"], ["#tx2-notif-news", "#set-n3"]].forEach(function (p) {
      var a = $(p[0]), b = $(p[1]); if (a && b) b.checked = a.checked;
    });
    var lang = $("#set-lang"); if (lang) lang.value = $("#tx2-lang-ar") && $("#tx2-lang-ar").checked ? "ar" : "en";
    var lvl = $("#tx2-set-level"); if (lvl) state.scheme = lvl.value;
    var sea = $("#tx2-set-season"); if (sea) state.season = sea.value;
    var unit = $("#tx2-set-unit");
    if (unit && (unit.value === "ha" || unit.value === "km2")) state.secondUnit = unit.value;
    savePrefs();
    saveSettingsForm();
    tx2SettingsSyncFromLegacy();
    tx2SyncWorkspace();
  }

  function initTx2() {
    $$("#tx2-output-tabs [data-output]").forEach(function (b, i) {
      b.addEventListener("click", function () { tx2RenderOutput(i); });
    });
    tx2RenderOutput(0);
    var draw = $("#tx2-draw-btn");
    if (draw) draw.addEventListener("click", function () {
      var tab = document.querySelector('#aoi-tabs .tab[data-tab="draw"]'); if (tab) tab.click();
      startDrawing("poly");
    });
    var borg = $("#tx2-borg-btn"); if (borg) borg.addEventListener("click", loadSampleAoi);
    var coords = $("#tx2-coords-btn");
    if (coords) coords.addEventListener("click", function () {
      var tab = document.querySelector('#aoi-tabs .tab[data-tab="bbox"]') || document.querySelector('#aoi-tabs .tab[data-tab="circle"]');
      if (tab) tab.click();
      var panel = $("#panel-bbox") || $("#panel-circle"); if (panel) panel.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    var searchForm = $("#tx2-map-search");
    if (searchForm) searchForm.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var q = ($("#tx2-map-search-input") || {}).value || "";
      var m = q.match(/(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/);
      if (m && map) { map.setView([parseFloat(m[1]), parseFloat(m[2])], 12); }
      else if (/borg|borj|برج/i.test(q)) loadSampleAoi();
      else toast(t("tx2.workspace.searchPh"), true);
    });
    var gt = $("#tx2-geotiff-btn"); if (gt) gt.addEventListener("click", function () { exportGeotiff(); });
    $$("#tx2-unit-toggle [data-unit]").forEach(function (b) {
      b.addEventListener("click", function () {
        $$("#tx2-unit-toggle [data-unit]").forEach(function (x) { x.classList.toggle("is-on", x === b); });
        var u = b.getAttribute("data-unit");
        var rc = $("#results-card"); if (rc) rc.setAttribute("data-unit", u);
        if (u === "ha" || u === "km2") { state.secondUnit = u; var sel = $("#unit-second"); if (sel) sel.value = u; savePrefs(); renderResults(); }
      });
    });
    var newBtn = $("#tx2-new-analysis");
    if (newBtn) newBtn.addEventListener("click", function () {
      var w = $("#view-workspace"); if (w) w.classList.add("tx2-show-config");
      var panel = document.querySelector("#view-workspace .tx2-panel"); if (panel) panel.scrollTop = 0;
      tx2SyncWorkspace();
    });
    var backRes = $("#tx2-back-results");
    if (backRes) backRes.addEventListener("click", function () {
      var w = $("#view-workspace"); if (w) w.classList.remove("tx2-show-config");
      tx2SyncWorkspace();
    });
    $$("#tx2-level-toggle [data-tx2-level]").forEach(function (b) {
      b.addEventListener("click", function () {
        var target = document.querySelector('#level-seg .level-btn[data-scheme="' + b.getAttribute("data-tx2-level") + '"]');
        if (target) target.click();
        tx2SyncWorkspace();
      });
    });
    var op = $("#overlay-opacity"), opVal = document.querySelector(".tx2-opacity-value");
    function syncOpacity() { if (op && opVal) opVal.textContent = Math.round(parseFloat(op.value) * 100) + "%"; }
    if (op) { op.addEventListener("input", syncOpacity); syncOpacity(); }
    var play = $("#tx2-season-play");
    if (play) play.addEventListener("click", function () {
      var ndvi = document.querySelector('#scene-seg button[data-scene="ndvi"]');
      if (ndvi && !$("#scene-seg").hidden) ndvi.click(); else toast(t("tx2.workspace.seasonWindow"));
    });
    // Help: search filters FAQ + topics, chips/topics drive the search
    var hs = $("#help-search");
    var TOPIC_FAQ = { "getting-started": 0, "study-areas": 0, "levels-seasons": 2, "algorithms": 4, "accuracy-reports": 3, "account-data": 3 };
    var CHIP_FAQ = { "upload shapefile": 0, "crop accuracy": 1, "export geotiff": 3, "feddan": 6 };
    function normHelp(x) {
      return String(x || "").toLowerCase().replace(/[\u064b-\u0652]/g, "").replace(/إ|أ|آ/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
    }
    function helpFilter(q) {
      var words = normHelp(q).split(/\s+/).filter(Boolean);
      var anyFaq = false;
      $$("#help-faq details").forEach(function (d) {
        var hit = !words.length || words.some(function (w) { return normHelp(d.textContent).indexOf(w) >= 0; });
        d.hidden = !hit; if (hit) anyFaq = true;
      });
      $$("#tx2-help-topics [data-topic]").forEach(function (c) {
        c.hidden = !!words.length && !words.some(function (w) { return normHelp(c.textContent).indexOf(w) >= 0; });
      });
      return anyFaq;
    }
    function openFaq(idx) {
      var items = $$("#help-faq details");
      items.forEach(function (d, i) { d.hidden = false; d.open = i === idx; });
      var target = items[idx];
      if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    if (hs) hs.addEventListener("input", function () { helpFilter(hs.value); });
    var hform = $("#tx2-help-search");
    if (hform) hform.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (helpFilter(hs ? hs.value : "")) {
        var first = $$("#help-faq details").filter(function (d) { return !d.hidden; })[0];
        if (first) { first.open = true; first.scrollIntoView({ behavior: "smooth", block: "center" }); }
      } else toast(t("common.noResults") !== "common.noResults" ? t("common.noResults") : (state.lang === "ar" ? "لا توجد نتائج مطابقة" : "No matching answers"));
    });
    $$("[data-query]").forEach(function (chip) {
      chip.addEventListener("click", function () {
        if (hs) hs.value = chip.textContent.trim();
        openFaq(CHIP_FAQ[chip.getAttribute("data-query")] || 0);
      });
    });
    $$("#tx2-help-topics [data-topic]").forEach(function (card) {
      card.setAttribute("tabindex", "0"); card.setAttribute("role", "button");
      var go = function () { if (hs) hs.value = ""; openFaq(TOPIC_FAQ[card.getAttribute("data-topic")] || 0); };
      card.addEventListener("click", go);
      card.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); go(); } });
    });
    // Settings wiring
    $$("[data-anchor]").forEach(function (a) {
      a.addEventListener("click", function (ev) {
        ev.preventDefault();
        $$("[data-anchor]").forEach(function (x) { x.classList.toggle("is-active", x === a); });
        var target = document.getElementById(a.getAttribute("data-anchor"));
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    $$("#view-settings input, #view-settings select").forEach(function (n) {
      n.addEventListener("input", tx2UnsavedUpdate); n.addEventListener("change", tx2UnsavedUpdate);
    });
    var save = $("#tx2-set-save"); if (save) save.addEventListener("click", tx2SettingsSave);
    var cancel = $("#tx2-set-cancel"); if (cancel) cancel.addEventListener("click", tx2SettingsSyncFromLegacy);
    var exp = $("#tx2-export-all"); if (exp) exp.addEventListener("click", function () { var b = $("#set-export"); if (b) b.click(); });
    var del = $("#tx2-delete-history"); if (del) del.addEventListener("click", function () { var b = $("#set-clear-history"); if (b) b.click(); });
    var out = $("#tx2-logout"); if (out) out.addEventListener("click", function () { var b = $("#set-logout"); if (b) b.click(); else { authLogout(); renderNavAuth(); location.hash = "#/login"; } });
    var chPhoto = $("#tx2-change-photo"); if (chPhoto) chPhoto.addEventListener("click", function () { toast(t("tx2.settings.profile.changePhoto")); });
    var chEmail = $("#tx2-change-email"); if (chEmail) chEmail.addEventListener("click", function () { var e = $("#tx2-set-email"); if (e) { e.focus(); e.select(); } });
    tx2SyncWorkspace();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();


/* =====================================================================
   TX3-IDENTITY-ANIM — Worker A animation module (standalone, DOM-only;
   the main app IIFE above is untouched). Identity: injects the poster
   TerraX lockup into the print-report header + in-page report head.
   Motion: scroll-reveal, counters, nav pill, hero parallax, FAQ,
   dropzone pulse hooks, workspace step fade, results stagger trigger.
   Fail-visible: nothing is hidden unless this module runs with motion
   enabled. Disable with ?noanim=1 or localStorage tx3_noanim=1;
   prefers-reduced-motion is honoured automatically.
   ===================================================================== */
(function () {
  "use strict";
  if (window.__tx3Anim) return;
  window.__tx3Anim = true;
  var root = document.documentElement;
  function each(list, fn) { if (list) Array.prototype.forEach.call(list, fn); }
  function safe(fn) { try { fn(); } catch (e) { /* one broken hook must not kill the rest */ } }
  function closest(node, sel) {
    while (node && node.nodeType === 1) {
      if (node.matches ? node.matches(sel) : node.msMatchesSelector(sel)) return node;
      node = node.parentElement;
    }
    return null;
  }

  var noanim = /[?&#]noanim=1\b/.test(location.href);
  try { if (localStorage.getItem("tx3_noanim") === "1") noanim = true; } catch (e) { /* private mode */ }
  var reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var enabled = !noanim && !reduced;
  if (noanim) root.classList.add("tx3-noanim");

  /* ------------------------------------------------ print identity logo */
  function logoSvgString(prefix) {
    return '<svg viewBox="0 0 180 66" width="168" height="62" role="img" aria-label="TerraX" xmlns="http://www.w3.org/2000/svg">'
      + '<defs>'
      + '<linearGradient id="' + prefix + '-x" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="#8bd10f"/><stop offset=".45" stop-color="#2fa84f"/><stop offset="1" stop-color="#0a7a6b"/></linearGradient>'
      + '<linearGradient id="' + prefix + '-leaf" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#2f9e44"/><stop offset=".55" stop-color="#57b81e"/><stop offset="1" stop-color="#8bd10f"/></linearGradient>'
      + '<linearGradient id="' + prefix + '-swoosh" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7ac70c"/><stop offset=".55" stop-color="#0a7a6b"/><stop offset="1" stop-color="#0a2a6b"/></linearGradient>'
      + '</defs>'
      + '<path d="M12 30C50 5 104-1 142 12" fill="none" stroke="url(#' + prefix + '-swoosh)" stroke-width="5.5" stroke-linecap="round"/>'
      + '<path d="M18 35C54 14 102 7 136 17" fill="none" stroke="#0a2a6b" stroke-width="3" stroke-linecap="round" opacity=".9"/>'
      + '<g transform="translate(9 0) skewX(-4)"><text x="2" y="58" font-family="Poppins,Cairo,sans-serif" font-size="46" font-weight="700" font-style="italic" letter-spacing="-2" textLength="148" lengthAdjust="spacingAndGlyphs">'
      + '<tspan fill="#0a2a6b" stroke="#0a2a6b" stroke-width=".8" stroke-linejoin="round">Terra</tspan>'
      + '<tspan fill="url(#' + prefix + '-x)" stroke="url(#' + prefix + '-x)" stroke-width=".8" stroke-linejoin="round" font-size="57">X</tspan></text></g>'
      + '<path d="M150 24C150 10 160 3 176 2C175 16 165 25 150 24Z" fill="url(#' + prefix + '-leaf)"/>'
      + '<path d="M153 22C160 15 167 9 174 4" fill="none" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>'
      + '</svg>';
  }
  function lockupHtml(prefix) {
    return '<div class="tx3-print-logo" dir="ltr" style="display:flex;align-items:center;gap:16px;margin:0 0 10px">'
      + logoSvgString(prefix)
      + '<div><div style="color:#0a2a6b;font:italic 700 13px Poppins,Cairo,sans-serif">AI-Powered Land &amp; Crop Intelligence</div>'
      + '<div style="display:inline-block;margin-top:6px;padding:4px 14px;border-radius:999px;color:#fff;'
      + 'background:linear-gradient(90deg,#3da35d,#0a7a6b 48%,#0a2a6b);font:italic 700 11.5px Poppins,Cairo,sans-serif;'
      + '-webkit-print-color-adjust:exact;print-color-adjust:exact">Smarter Earth. Smarter Agriculture.</div></div></div>';
  }
  safe(function printWindowLogo() {
    var origOpen = window.open;
    if (!origOpen || origOpen.__tx3) return;
    var wrapped = function () {
      var w = origOpen.apply(window, arguments);
      if (w) {
        var tries = 0;
        var timer = setInterval(function () {
          tries++;
          try {
            if (w.closed || tries > 60) { clearInterval(timer); return; }
            var d = w.document;
            if (!d || d.querySelector(".tx3-print-logo")) { if (d && d.querySelector(".tx3-print-logo")) clearInterval(timer); return; }
            var header = d.querySelector("header");
            /* only the print report: header + classified map/table */
            if (header && d.querySelector("img.map, table")) {
              var holder = d.createElement("div");
              holder.innerHTML = lockupHtml("tx3p");
              header.insertBefore(holder.firstChild, header.firstChild);
              clearInterval(timer);
            }
          } catch (e) { clearInterval(timer); }
        }, 70);
      }
      return w;
    };
    wrapped.__tx3 = true;
    window.open = wrapped;
  });
  safe(function reportHeadLogo() {
    var rh = document.getElementById("report-head");
    if (!rh || !window.MutationObserver) return;
    var inject = function () {
      if (!rh.children.length || rh.querySelector(".tx3-report-logo")) return;
      var holder = document.createElement("div");
      holder.innerHTML = '<div class="tx3-report-logo" dir="ltr">'
        + '<svg viewBox="0 0 180 66" role="img" aria-label="TerraX" focusable="false"><use href="#tx3-logo-light"></use></svg>'
        + '<span class="tx3-brand-copy"><small class="tx3-subtitle">AI-Powered Land &amp; Crop Intelligence</small>'
        + '<small class="tx3-tagline-pill">Smarter Earth. Smarter Agriculture.</small></span></div>';
      rh.insertBefore(holder.firstChild, rh.firstChild);
    };
    new MutationObserver(inject).observe(rh, { childList: true });
    inject();
  });

  if (!enabled) {
    each(document.querySelectorAll(".reveal"), function (n) { n.classList.add("is-in"); });
    return;
  }
  root.classList.add("tx3-anim");
  window.TX3 = {
    disable: function () {
      root.classList.remove("tx3-anim");
      root.classList.add("tx3-noanim");
      each(document.querySelectorAll(".tx3-pre"), function (n) { n.classList.remove("tx3-pre"); n.classList.add("is-in"); });
    }
  };

  /* ------------------------------------------------------ scroll reveal */
  var revealIO = null;
  var revealSeen = typeof WeakSet !== "undefined" ? new WeakSet() : null;
  function revealIn(node) {
    node.classList.add("tx3-in");
    node.classList.add("is-in");
    var delay = parseInt(node.getAttribute("data-tx3-delay") || "0", 10) || 0;
    setTimeout(function () {
      node.classList.remove("tx3-pre");
      node.classList.remove("tx3-in");
      node.style.removeProperty("--tx3-delay");
    }, 800 + delay);
  }
  function scanReveals() {
    var sel = ".reveal, .tx3-reveal, .tx2-step-card, .tx2-level-card, .tx2-band-stat,"
      + " .limit, .tx2-talk-card, .tx2-set-section, .tx2-footer-grid > *,"
      + " .feature-grid > *, .tx2-about-numbers > *";
    var perParent = typeof WeakMap !== "undefined" ? new WeakMap() : null;
    each(document.querySelectorAll(sel), function (node) {
      if (revealSeen && revealSeen.has(node)) return;
      var rect = node.getBoundingClientRect();
      if (!rect.height && !rect.width) return; /* hidden view: rescan on route change */
      if (revealSeen) revealSeen.add(node);
      if (!revealIO || rect.top < window.innerHeight * 0.92) { node.classList.add("is-in"); return; }
      var idx = 0;
      if (perParent && node.parentElement) {
        idx = perParent.get(node.parentElement) || 0;
        perParent.set(node.parentElement, idx + 1);
      }
      var delay = Math.min(idx * 70, 350);
      node.setAttribute("data-tx3-delay", String(delay));
      node.style.setProperty("--tx3-delay", delay + "ms");
      node.classList.add("tx3-pre");
      revealIO.observe(node);
    });
  }
  safe(function initReveal() {
    if ("IntersectionObserver" in window) {
      revealIO = new IntersectionObserver(function (entries) {
        each(entries, function (en) {
          if (en.isIntersecting) { revealIO.unobserve(en.target); revealIn(en.target); }
        });
      }, { rootMargin: "0px 0px -6% 0px", threshold: 0.08 });
    }
    scanReveals();
    /* safety net: anything pre-hidden that is on screen after 3s shows */
    setTimeout(function () {
      each(document.querySelectorAll(".tx3-pre"), function (node) {
        var r = node.getBoundingClientRect();
        if (r.top < window.innerHeight && r.bottom > 0) revealIn(node);
      });
    }, 3000);
  });

  /* ---------------------------------------------------------- counters */
  var counterSeen = typeof WeakSet !== "undefined" ? new WeakSet() : null;
  function formatCount(value, decimals, grouped) {
    var s = value.toFixed(decimals);
    if (grouped) {
      var parts = s.split(".");
      parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
      s = parts.join(".");
    }
    return s;
  }
  function runCounter(node) {
    var original = node.textContent;
    var value, decimals, grouped = false, prefix = "", suffix = "";
    if (node.hasAttribute("data-count")) {
      value = parseFloat(node.getAttribute("data-count"));
      var raw = String(node.getAttribute("data-count"));
      decimals = node.hasAttribute("data-count-decimals")
        ? parseInt(node.getAttribute("data-count-decimals"), 10)
        : (raw.indexOf(".") >= 0 ? raw.split(".")[1].length : 0);
      prefix = node.getAttribute("data-count-prefix") || "";
      suffix = node.getAttribute("data-count-suffix") || "";
      grouped = Math.abs(value) >= 10000;
    } else {
      var groups = original.match(/\d[\d,]*(?:\.\d+)?/g) || [];
      if (groups.length !== 1) return; /* e.g. "4 + 11", "455 / 340" stay as-is */
      var m = original.match(/^(\D*?)([\d,]+(?:\.\d+)?)(\D*)$/);
      if (!m) return;
      prefix = m[1]; suffix = m[3];
      grouped = m[2].indexOf(",") >= 0;
      decimals = m[2].indexOf(".") >= 0 ? m[2].split(".")[1].length : 0;
      value = parseFloat(m[2].replace(/,/g, ""));
    }
    if (!isFinite(value)) return;
    var duration = 900, start = null;
    function frame(ts) {
      if (start === null) start = ts;
      var p = Math.min((ts - start) / duration, 1);
      var eased = 1 - Math.pow(1 - p, 3);
      node.textContent = prefix + formatCount(value * eased, decimals, grouped) + suffix;
      if (p < 1) requestAnimationFrame(frame);
      else node.textContent = original; /* land on the exact published value */
    }
    requestAnimationFrame(frame);
  }
  safe(function initCounters() {
    var sel = "[data-count], .tx2-band-stat b, .tx2-hero-stat b," /* #hero-feddan excluded: exact published area stays stable */
      + " .tx2-oa-card b, .tx2-level-card b.num, .tx2-about-numbers b,"
      + " .tx2-auth-panel-stats b";
    var nodes = [];
    each(document.querySelectorAll(sel), function (node) {
      if (counterSeen && counterSeen.has(node)) return;
      if (counterSeen) counterSeen.add(node);
      nodes.push(node);
    });
    if (!("IntersectionObserver" in window)) return; /* values already correct */
    var io = new IntersectionObserver(function (entries) {
      var batch = 0;
      each(entries, function (en) {
        if (!en.isIntersecting) return;
        io.unobserve(en.target);
        var delay = Math.min(batch++ * 90, 360);
        setTimeout(function () { runCounter(en.target); }, delay);
      });
    }, { threshold: 0.35 });
    each(nodes, function (node) { io.observe(node); });
  });

  /* ------------------------------------------------------------ nav pill */
  var positionPill = function () {};
  safe(function initNavPill() {
    var links = document.getElementById("nav-links");
    if (!links) return;
    var pill = document.createElement("span");
    pill.className = "tx3-nav-pill tx3-pill-init";
    pill.setAttribute("aria-hidden", "true");
    links.appendChild(pill);
    positionPill = function () {
      var active = links.querySelector("a.is-active, a.active, a[aria-current]");
      if (!active || !active.offsetWidth) { pill.style.opacity = "0"; return; }
      pill.style.width = active.offsetWidth + "px";
      pill.style.height = active.offsetHeight + "px";
      pill.style.transform = "translate(" + active.offsetLeft + "px," + active.offsetTop + "px)";
      pill.style.opacity = "1";
    };
    requestAnimationFrame(function () {
      positionPill();
      requestAnimationFrame(function () { pill.classList.remove("tx3-pill-init"); });
    });
    window.addEventListener("resize", positionPill);
    window.addEventListener("load", positionPill);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(positionPill);
    if (window.MutationObserver) {
      new MutationObserver(function () { requestAnimationFrame(positionPill); })
        .observe(links, { attributes: true, attributeFilter: ["class"], subtree: true });
      new MutationObserver(function () {
        setTimeout(positionPill, 80); setTimeout(positionPill, 400);
      }).observe(root, { attributes: true, attributeFilter: ["lang", "dir"] });
    }
  });

  /* ------------------------------------------------------- hero parallax */
  safe(function initParallax() {
    var media = document.querySelector(".tx2-hero-media");
    var img = media && media.querySelector("img");
    if (!img) return;
    var ticking = false;
    function update() {
      ticking = false;
      if (window.innerWidth <= 640) { img.style.removeProperty("--tx3-py"); return; }
      var rect = media.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) return;
      var offset = (rect.top + rect.height / 2 - window.innerHeight / 2) * -0.03;
      offset = Math.max(-14, Math.min(14, offset));
      img.style.setProperty("--tx3-py", offset.toFixed(1) + "px");
    }
    window.addEventListener("scroll", function () {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }, { passive: true });
    window.addEventListener("resize", update);
    update();
  });

  /* ------------------------------------------------------------ FAQ */
  safe(function initFaq() {
    document.addEventListener("click", function (e) {
      var summary = closest(e.target, ".faq summary, #about-steps summary");
      if (!summary) return;
      var det = summary.parentElement;
      var body = det && det.children[1];
      if (!det || !body || det.dataset.tx3Busy || !body.animate) return; /* native toggle */
      e.preventDefault();
      det.dataset.tx3Busy = "1";
      var done = function () {
        body.style.height = ""; body.style.overflow = "";
        delete det.dataset.tx3Busy;
      };
      if (!det.open) {
        det.open = true;
        var h = body.scrollHeight;
        body.style.overflow = "hidden";
        var open = body.animate(
          [{ height: "0px", opacity: 0, transform: "translateY(-4px)" },
           { height: h + "px", opacity: 1, transform: "translateY(0)" }],
          { duration: 340, easing: "cubic-bezier(0.2,0.8,0.2,1)" });
        open.onfinish = done; open.oncancel = done;
      } else {
        var h2 = body.scrollHeight;
        body.style.overflow = "hidden";
        var close = body.animate(
          [{ height: h2 + "px", opacity: 1, transform: "translateY(0)" },
           { height: "0px", opacity: 0, transform: "translateY(-4px)" }],
          { duration: 300, easing: "cubic-bezier(0.2,0.8,0.2,1)" });
        close.onfinish = function () { det.open = false; done(); };
        close.oncancel = done;
      }
    });
  });

  /* --------------------------------------------------------- dropzones */
  safe(function initDropzones() {
    function clearAll() {
      each(document.querySelectorAll(".dropzone.tx3-dragover"), function (n) {
        n.classList.remove("tx3-dragover");
      });
    }
    document.addEventListener("dragenter", function (e) {
      var dz = closest(e.target, ".dropzone");
      if (dz) dz.classList.add("tx3-dragover");
    });
    document.addEventListener("dragleave", function (e) {
      var dz = closest(e.target, ".dropzone");
      if (dz && !(e.relatedTarget && dz.contains(e.relatedTarget))) dz.classList.remove("tx3-dragover");
    });
    document.addEventListener("drop", clearAll);
    document.addEventListener("dragend", clearAll);
  });

  /* ------------------------------------------- workspace step transition */
  safe(function initStepFade() {
    var prog = document.getElementById("tx2-progress");
    var panel = document.querySelector(".tx2-panel");
    if (!prog || !panel || !window.MutationObserver) return;
    function currentStep() {
      var n = 0;
      each(prog.children, function (seg) { if (seg.classList.contains("is-on")) n++; });
      return n || 1;
    }
    var last = currentStep();
    prog.setAttribute("aria-valuenow", String(last));
    var timer = null;
    new MutationObserver(function () {
      var step = currentStep();
      if (step === last) return;
      last = step;
      prog.setAttribute("aria-valuenow", String(step));
      var ws = document.getElementById("view-workspace");
      if (!ws || !ws.classList.contains("is-on")) return;
      panel.classList.remove("tx3-step-in");
      void panel.offsetWidth; /* restart the fade */
      panel.classList.add("tx3-step-in");
      clearTimeout(timer);
      timer = setTimeout(function () { panel.classList.remove("tx3-step-in"); }, 900);
    }).observe(prog, { attributes: true, attributeFilter: ["class"], subtree: true });
  });

  /* ------------------------------------- results / legend stagger trigger */
  safe(function initResults() {
    var card = document.getElementById("results-card");
    var body = document.getElementById("results-body");
    var legendCard = document.getElementById("tx2-legend-card");
    var legend = document.getElementById("legend");
    function inView(node) {
      if (!node) return false;
      var r = node.getBoundingClientRect();
      return r.height > 0 && r.top < window.innerHeight && r.bottom > 0;
    }
    function check() {
      if (card && body && !body.hidden && inView(card)) card.classList.add("tx3-results-in");
      if (legendCard && legend && legend.children.length && inView(legendCard)) {
        legendCard.classList.add("tx3-legend-in");
      }
    }
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(check, { threshold: 0.12 });
      if (card) io.observe(card);
      if (legendCard) io.observe(legendCard);
      each(document.querySelectorAll("[data-tx3-results], .tx3-results"), function (node) {
        new IntersectionObserver(function (entries) {
          each(entries, function (en) {
            if (en.isIntersecting) en.target.classList.add("tx3-results-in");
          });
        }, { threshold: 0.12 }).observe(node);
      });
    }
    if (window.MutationObserver) {
      var queued = false;
      var queue = function () {
        if (queued) return;
        queued = true;
        requestAnimationFrame(function () { queued = false; check(); });
      };
      if (card) new MutationObserver(queue).observe(card, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
      if (legend) new MutationObserver(queue).observe(legend, { childList: true });
    }
    check();
  });

  /* ------------------------------------------------------- route changes */
  window.addEventListener("hashchange", function () {
    requestAnimationFrame(function () {
      safe(scanReveals);
      safe(positionPill);
    });
  });
})();
/* /TX3-IDENTITY-ANIM */
