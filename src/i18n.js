/*
 * TerraX — i18n.js
 * Arabic (default, right-to-left) and English (left-to-right).
 * Domain data lives here too (two classification levels, 11 algorithms, period
 * presets, parameter ranges), mirroring gee_src/scheme.json — the i18n test
 * asserts the two never drift apart.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.DVI18N = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var KEY_LANG = "dv_lang";
  var current = "en"; /* first visit defaults to English; saved choice wins */
  try { var saved = localStorage.getItem(KEY_LANG); if (saved === "ar" || saved === "en") current = saved; } catch (e) { /* no storage: default */ }

  // ------------------------------------------------------------------ domain data
  /** Level 1 "general" = land cover (4 classes). Level 2 "crops" = the 11
   *  crop-type classes of the built-in sample set, filtered by season:
   *  winter family keeps 9 classes (370 training / 279 validation points),
   *  summer keeps 8 (315 / 247) — off-season crops never share one model. */
  var SCHEMES = {
    general: {
      key: "general",
      classes: [
        { id: 1, code: "WTR", en: "Water", ar: "مياه", color: "#2563EB" },
        { id: 2, code: "URB", en: "Urban", ar: "عمران", color: "#EF4444" },
        { id: 3, code: "BAR", en: "Bare Land", ar: "أرض بور", color: "#9CA3AF" },
        { id: 4, code: "CRO", en: "Cropland", ar: "أراضٍ زراعية", color: "#22C55E" }
      ],
      active: { winter: [1, 2, 3, 4], summer: [1, 2, 3, 4], full: [1, 2, 3, 4] }
    },
    crops: {
      key: "crops",
      classes: [
        { id: 1, code: "WHT", en: "Wheat", ar: "قمح", color: "#FACC15", family: "winter" },
        { id: 2, code: "MZE", en: "Maize", ar: "ذرة", color: "#4ADE80", family: "summer" },
        { id: 3, code: "POT", en: "Potato", ar: "بطاطس", color: "#C19A6B", family: "winter" },
        { id: 4, code: "BET", en: "Sugar Beet", ar: "بنجر السكر", color: "#F472B6", family: "winter" },
        { id: 5, code: "VEG", en: "Vegetables", ar: "خضروات", color: "#15803D", family: "both" },
        { id: 6, code: "MED", en: "Medicinal Plants", ar: "نباتات طبية", color: "#06B6D4", family: "both" },
        { id: 7, code: "CIT", en: "Citrus", ar: "موالح", color: "#6B8E23", family: "both" },
        { id: 8, code: "GRP", en: "Grapes", ar: "عنب", color: "#9333EA", family: "summer" },
        { id: 9, code: "BAR", en: "Bare Land", ar: "أرض بور", color: "#9CA3AF", family: "all" },
        { id: 10, code: "URB", en: "Urban", ar: "عمران", color: "#EF4444", family: "all" },
        { id: 11, code: "WTR", en: "Water", ar: "مياه", color: "#2563EB", family: "all" }
      ],
      active: { winter: [1, 3, 4, 5, 6, 7, 9, 10, 11], summer: [2, 5, 6, 7, 8, 9, 10, 11], full: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }
    }
  };
  var SCHEME_KEYS = ["general", "crops"];
  var DEFAULT_SCHEME = "general";
  /** Level 2 alias kept for compatibility with older code/tests. */
  var CLASSES = SCHEMES.crops.classes;

  /** Period presets. Winter family: Nov–Apr, Oct–Jan (early winter / النيلي),
   *  Feb–May (late winter). Summer family: May–Oct, Jun–Sep (peak). "full" is
   *  offered for land cover only. */
  var SEASONS = [
    { key: "winter", family: "winter" },
    { key: "early_winter", family: "winter" },
    { key: "late_winter", family: "winter" },
    { key: "summer", family: "summer" },
    { key: "summer_peak", family: "summer" },
    { key: "full", family: "full" }
  ];
  var YEARS = [2026, 2025, 2024, 2023, 2022, 2021];
  var DEFAULT_YEAR = 2026;
  var DEFAULT_SEASON = "winter";
  var DEFAULT_ALGORITHM = "rf";

  /** group: supervised | unsupervised | knowledge — the same order as the engine's algorithm list. */
  var ALGORITHMS = [
    { key: "rf", group: "supervised", params: ["rfTrees"] },
    { key: "svm", group: "supervised", params: [] },
    { key: "cart", group: "supervised", params: [] },
    { key: "gtb", group: "supervised", params: [] },
    { key: "nb", group: "supervised", params: [] },
    { key: "mlp", group: "supervised", params: ["mlpHidden", "mlpEpochs"] },
    { key: "knn", group: "supervised", params: ["knnK"] },
    { key: "mindist_e", group: "supervised", params: [] },
    { key: "mindist_m", group: "supervised", params: [] },
    { key: "kmeans", group: "unsupervised", params: ["kClusters"] },
    { key: "signature", group: "knowledge", params: [] }
  ];
  /** Parameter ranges of this interface; `def` is the engine's default. */
  var PARAMS = {
    rfTrees: { min: 10, max: 500, step: 10, def: 300 },
    knnK: { min: 1, max: 15, step: 1, def: 5 },
    kClusters: { min: 2, max: 30, step: 1, def: 8 },
    mlpHidden: { min: 4, max: 128, step: 2, def: 24 },
    mlpEpochs: { min: 50, max: 2000, step: 50, def: 400 },
    cloudMax: { min: 0, max: 90, step: 5, def: 60 }
  };

  function classesOf(scheme) {
    return SCHEMES[scheme === "crops" ? "crops" : "general"].classes;
  }
  function classById(id, scheme) {
    var list = classesOf(scheme);
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function algorithmByKey(key) {
    for (var i = 0; i < ALGORITHMS.length; i++) if (ALGORITHMS[i].key === key) return ALGORITHMS[i];
    return ALGORITHMS[0];
  }
  /** class ids of a scheme that compete in a season family */
  function activeClassIds(scheme, family) {
    var s = SCHEMES[scheme === "crops" ? "crops" : "general"];
    return (s.active[family] || s.active.full).slice();
  }
  function activeClasses(scheme, family) {
    var ids = activeClassIds(scheme, family);
    return ids.map(function (id) { return classById(id, scheme); }).filter(Boolean);
  }
  /** season family of a period: preset → its family; custom → detected from the dates */
  function seasonFamily(season, dateFrom, dateTo) {
    for (var i = 0; i < SEASONS.length; i++) if (SEASONS[i].key === season) return SEASONS[i].family;
    return detectFamily(dateFrom, dateTo);
  }
  /** Winter months: Nov–Apr; summer: May–Oct. Majority wins; tie → the family
   *  of the first month — winter and summer crops never mix in one model. */
  function detectFamily(dateFrom, dateTo) {
    var a = new Date(String(dateFrom || "") + "T00:00:00Z");
    var b = new Date(String(dateTo || "") + "T00:00:00Z");
    if (isNaN(a.getTime()) || isNaN(b.getTime()) || b < a) return "winter";
    var isWinter = function (m) { return m === 11 || m === 12 || m <= 4; };
    var winter = 0, summer = 0, n = 0;
    var d = new Date(a.getTime());
    while (d.getTime() <= b.getTime() && n < 48) {
      if (isWinter(d.getUTCMonth() + 1)) winter++; else summer++;
      d.setUTCMonth(d.getUTCMonth() + 1); n++;
    }
    if (winter > summer) return "winter";
    if (summer > winter) return "summer";
    return isWinter(a.getUTCMonth() + 1) ? "winter" : "summer";
  }
  /** Same dates the engine's resolvePeriod() produces (season labelled by the year it ENDS). */
  function period(season, year, dateFrom, dateTo) {
    var y = year || DEFAULT_YEAR;
    if (season === "winter") return { dateFrom: (y - 1) + "-11-01", dateTo: y + "-04-30" };
    if (season === "early_winter") return { dateFrom: (y - 1) + "-10-01", dateTo: y + "-01-31" };
    if (season === "late_winter") return { dateFrom: y + "-02-01", dateTo: y + "-05-31" };
    if (season === "summer") return { dateFrom: y + "-05-01", dateTo: y + "-10-31" };
    if (season === "summer_peak") return { dateFrom: y + "-06-01", dateTo: y + "-09-30" };
    if (season === "full") return { dateFrom: y + "-01-01", dateTo: y + "-12-31" };
    return { dateFrom: dateFrom || "", dateTo: dateTo || "" };
  }
  function defaults() {
    var out = {};
    Object.keys(PARAMS).forEach(function (k) { out[k] = PARAMS[k].def; });
    return out;
  }

  function lookup(dict, path) {
    var parts = path.split(".");
    var node = dict;
    for (var i = 0; i < parts.length; i++) {
      if (node == null) return null;
      node = node[parts[i]];
    }
    return node == null ? null : node;
  }
  function fill(s, vars) {
    if (!vars) return s;
    return s.replace(/\{(\w+)\}/g, function (_, k) { return vars[k] == null ? "" : String(vars[k]); });
  }
  function t(path, vars) {
    var v = lookup(current === "ar" ? ar : en, path);
    if (typeof v === "string") return fill(v, vars);
    if (v && typeof v === "object") return v; // arrays / objects returned raw
    return path;
  }
  function lang() { return current; }
  function dir() { return current === "ar" ? "rtl" : "ltr"; }
  function setLang(l) {
    current = l === "en" ? "en" : "ar";
    try { localStorage.setItem(KEY_LANG, current); } catch (e) { /* no storage */ }
    return current;
  }
  function fmt(n, digits) {
    if (n == null || !isFinite(n)) return "—";
    var d = digits == null ? 2 : digits;
    return Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function unit(n, unitKey, digits) {
    return fmt(n, digits) + " " + (unitKey ? t("units." + unitKey) : "");
  }

  var en = {
    meta: {
      title: "TerraX — AI-Powered Land & Crop Intelligence · land cover and crop maps of Borg El Arab",
      description: "Two-level Sentinel-1 + Sentinel-2 classification of Borg El Arab and Egyptian agricultural lands: 4 land-cover classes and 11 seasonally filtered crop classes, 11 algorithms, areas in feddan."
    },
    brand: { name: "TerraX", tagline: "AI-Powered Land & Crop Intelligence" },
    nav: {
      home: "Home", workspace: "Workspace", algorithms: "Algorithms", upload: "Data upload", guide: "Guide",
      about: "About", help: "Help", settings: "Settings",
      login: "Log in", logout: "Log out", getStarted: "Get started", menu: "Menu", closeMenu: "Close menu", account: "Account", langLabel: "العربية"
    },
    units: { feddan: "feddan", km2: "km²", ha: "hectares", m2: "m²", ton: "t" },
    common: {
      back: "Back", cancel: "Cancel", apply: "Apply", clear: "Clear", remove: "Remove", replace: "Replace", download: "Download", print: "Print",
      loading: "Loading…", preview: "Preview", close: "Close", optional: "optional", error: "Something went wrong", retry: "Try again", unknownError: "Unexpected error ({code}).",
      pages: "Page {n} of {total}", of: "of", prev: "Previous", next: "Next",
      toasts: { signedUp: "Account created. Welcome, {name}!", welcomed: "Welcome back, {name}.", loggedOut: "You are logged out." }
    },
    home: {
      badge: "New — Sentinel-1 + Sentinel-2 · Google Earth Engine · Borg El Arab",
      title: "Crop maps of Borg El Arab, measured in feddan.",
      subtitle: "TerraX classifies Sentinel-2 imagery at two levels trained on the professor's dedicated field sets — 455 training points and 340 strictly disjoint validation points: a reliable land-cover level (Water, Urban, Bare Land, Cropland) and a seasonally filtered crop-type level with the accuracy measured on that withheld validation set — never inflated. Draw a study area or upload your own data, choose a period and an algorithm, and read the result on the map and in the table.",
      ctaPrimary: "Start classifying", ctaSecondary: "How it works",
      chipAlgo: "11 algorithms", chipRes: "10 m pixels", chipShp: "SHP & CSV upload", chipLevels: "2 classification levels",
      heroAlt: "Fields and farmland of Borg El Arab seen from the air",
      floatLabel: "feddan in the built-in Borg El Arab study area",
      stats: [
        { value: "4 + 11", label: "classes on two levels", text: "Level 1 — land cover: Water, Urban, Bare land, Cropland. Level 2 — crop type: the 11 classes of the built-in sample set, seasonally filtered so winter and summer crops never share one model." },
        { value: "238.095", label: "feddan in one square kilometre", text: "One feddan is 4,200 m². Areas are geodesic on the WGS84 ellipsoid — the same quantity Earth Engine reports." }
      ],
      slideAlt: "Photo {n} of {total}",
      slides: [
        { kicker: "From orbit", title: "Borg El Arab, every five days", text: "The two Sentinel-2 satellites revisit each patch of Borg El Arab every five days. TerraX composites the cloud-free scenes of the season into one feature stack per pixel." },
        { kicker: "In the field", title: "Every parcel keeps its identity", text: "Upload the boundaries of your fields, district or command area as a shapefile or GeoJSON. Each parcel is outlined on the map and listed with its own area in feddan." },
        { kicker: "Trained on real points", title: "455 training · 340 validation", text: "Every supervised model trains on the professor's dedicated sets: 455 training points, validated on 340 strictly disjoint points (20 coordinate overlaps between the two files were removed from the validation side). Accuracy is measured on that withheld set, grouped by point, before any number reaches the screen." },
        { kicker: "Winter · November to April", title: "9 winter classes", text: "In the winter family the model competes Wheat, Sugar Beet, Potato, Citrus, Medicinal Plants, Vegetables, Bare Land, Urban and Water — 370 training / 279 validation points. Maize and Grapes are strictly excluded as out of season." },
        { kicker: "Summer · May to October", title: "8 summer classes", text: "In the summer family the model competes Maize, Grapes, Citrus, Medicinal Plants, Vegetables, Bare Land, Urban and Water — 315 training / 247 validation points. Wheat, Sugar Beet and Potato are strictly excluded." }
      ],
      product: {
        kicker: "Outputs", watermark: "Output", title: "What every run delivers",
        text: "Four outputs for each study area: the map, the feddan report, the accuracy report and the boundaries you started from.",
        more: "Open the workspace",
        ask: "All of it works in Arabic and English, on the phone as on the desk.",
        items: [
          { title: "Classification map", text: "Every pixel coloured by class over satellite imagery, with a clickable legend, opacity control and an A/B slider that wipes between image and classification." },
          { title: "Feddan report", text: "Area of every class in feddan, km² and percent, per parcel and for the whole study area — exportable as CSV and printable as a report." },
          { title: "Accuracy report", text: "Overall accuracy, Kappa and per-class PA/UA/F1 from the withheld validation points, plus the full confusion matrix." },
          { title: "Decision support", text: "For crop classes, indicative yield and water figures per feddan — planning numbers, clearly labelled as indicative." }
        ]
      },
      features: {
        title: "Built for the Borg El Arab workflow",
        text: "From imagery to a defensible table in four steps — in Arabic first.",
        cta: "Open the workspace",
        note: "TerraX runs the same pipeline as the graduation-project engine behind it: Sentinel-2 L2A, SCL cloud masking, monthly median composites, and the professor's dedicated train/validation split (455 training / 340 strictly disjoint validation points).",
        items: [
          { title: "Upload a shapefile or GeoJSON", text: ".shp with .dbf, .prj and .cpg, a .zip of them, or a .geojson — parcels are outlined on the map with their own feddan areas." },
          { title: "Pick a period, not just a season", text: "Whole seasons or 4-month agronomic windows (Oct–Jan, Feb–May, Jun–Sep); a custom range detects its dominant season and filters the classes for you." },
          { title: "Choose the level, then the algorithm", text: "Level 1 land cover for a reliable map, Level 2 crop type for seasonal detail — 9 supervised algorithms, K-Means and the instant scan." },
          { title: "Compare algorithms fairly", text: "The league table trains all supervised algorithms on the same split of the same points and ranks them by measured overall accuracy." }
        ]
      },
      steps: {
        title: "From orbit to feddan in four steps",
        items: [
          { title: "Create an account", text: "Sign up, or open the demo account to look around. Accounts and run history live on the server." },
          { title: "Draw or upload a study area", text: "Use the built-in Borg El Arab boundary, draw a rectangle or polygon, type coordinates, or upload a shapefile / GeoJSON." },
          { title: "Choose level, period and algorithm", text: "Land cover or crop type; a season preset or a custom range; one of the eleven algorithms with its parameters." },
          { title: "Read the map and the numbers", text: "Feddan per class, accuracy from the held-out points, the confusion matrix, and a CSV / GeoTIFF export." }
        ]
      },
      cta: {
        title: "Classify your own command area",
        text: "Free to try with the demo account — every algorithm runs for real on Earth Engine.",
        button: "Create an account", login: "I already have one"
      },
      aiNote: "Accuracy figures shown anywhere in the app are measured on the professor's withheld 340-point validation set — never hand-tuned or inflated."
    },

    login: {
      back: "Back", title: "Welcome back", subtitle: "Log in to open the workspace and your run history.",
      email: "E-mail", emailPh: "you@university.edu.eg", password: "Password",
      submit: "Log in", alt: "New here?", toSignup: "Create an account",
      required: "This field is required",
      error: { BAD_CREDENTIALS: "Wrong e-mail or password.", STORAGE: "Could not reach the account service. Try again." },
      demoTitle: "Demo account", demoText: "Look around with the ready-made account — nothing you run is stored.",
      demoEmail: "E-mail", demoPassword: "Password", demoButton: "Open demo"
    },
    signup: {
      back: "Back", title: "Create your account", subtitle: "One minute, and the workspace is yours.",
      name: "Name", namePh: "Your name", org: "Organisation", orgPh: "Company, faculty, co-op…",
      email: "E-mail", emailPh: "you@university.edu.eg", password: "Password", passwordHint: "At least 10 characters, 3 character types.",
      confirm: "Confirm password", confirmPh: "Repeat the password",
      submit: "Create account", alt: "Already registered?", toLogin: "Log in",
      error: {
        name: "Please tell us your name.", email: "This does not look like an e-mail address.",
        password: "At least 8 characters.", confirm: "The two passwords do not match.",
        EMAIL_TAKEN: "This e-mail is already registered.", STORAGE: "Could not reach the account service. Try again."
      },
      note: "Accounts require a verified e-mail. A 6-digit code is sent to your mailbox; unverified accounts cannot sign in."
    },

    ws: {
      title: "Workspace",
      subtitle: "Choose the level, the period and the algorithm — the map and the numbers follow.",
      previewBadge: "Preview mode",
      liveBadge: "Earth Engine live",
      previewText: "This deployment has no Earth Engine key: the map shows an illustrative pattern, not a real classification. Everything else works exactly the same.",
      level: {
        title: "Classification level",
        general: "Land cover",
        generalSub: "4 classes",
        crops: "Crop type",
        cropsSub: "seasonal",
        hint: "Both levels train on the professor's dedicated sets (455 training / 340 validation points). Land cover is the reliable level; crop type shows the real measured seasonal accuracy — spectral overlap between crop types is significant, so always read the accuracy panel.",
        generalHint: "Water · Urban · Bare land · Cropland — the level with the strongest measured accuracy (86.1% measured).",
        cropsHint: "The 11 crop classes of the sample set, strictly filtered by season."
      },
      season: {
        title: "Period",
        winter: "Winter",
        early_winter: "Early winter",
        late_winter: "Late winter",
        summer: "Summer",
        summer_peak: "Summer peak",
        full: "Full year",
        year: "Year",
        period: "Scenes: {from} → {to}",
        custom: "Custom range",
        customFrom: "From", customTo: "To", customApply: "Apply range", customClear: "Back to presets",
        detected: "Detected season: {family}",
        badgeActive: "{n} active classes · {points} points",
        badgeExcluded: "out of season: {classes}",
        fullNote: "The full-year period is available for the land-cover level only — winter and summer crops never share one model.",
        months: { winter: "Nov–Apr", early_winter: "Oct–Jan", late_winter: "Feb–May", summer: "May–Oct", summer_peak: "Jun–Sep", full: "Jan–Dec" },
        family: { winter: "winter", summer: "summer", full: "full year" },
        competing: "Competing classes: {classes}"
      },
      studyArea: "Study area",
      tabs: { upload: "Upload", draw: "Draw", circle: "Circle", bbox: "Box" },
      upload: {
        drop: "Drop the shapefile here", or: "or", browse: "browse",
        hint: ".shp + .dbf + .prj (+ .cpg / .shx), or a .zip / .geojson of them.",
        encoding: "Text encoding", processing: "Reading the shapefile…", applied: "Study area applied.",
        layer: "Layer", crs: "Coordinate system", crsLatLon: "WGS84 (lat/lon)", parcels: "Parcels", features: "{n} features",
        geometry: "Geometry types", area: "Total area", fileTooBig: "A file is larger than 25 MB.", zipOnlyOne: "The .zip must contain exactly one shapefile."
      },
      sample: {
        button: "Use the built-in study area (Borg El Arab)",
        text: "Borg El Arab: {area} feddan, {vertices} vertices, geodesic area."
      },
      draw: { hint: "Click the map to add corners. To finish: click near the first corner, double-click, press Enter, or use Finish area. Esc cancels.", polygon: "Draw polygon", rectangle: "Draw rectangle", clear: "Cancel", finish: "Finish area", first: "Click near the first corner, double-click, or press Finish area to close the polygon." },
      circle: { hint: "Centre and radius in kilometres — a circular AOI is built geodesically.", lon: "Centre longitude", lat: "Centre latitude", radius: "Radius (km)", apply: "Build circle" },
      bbox: { hint: "Two corners of a box in degrees.", minLon: "West", minLat: "South", maxLon: "East", maxLat: "North", apply: "Build box" },
      aoi: {
        kinds: { draw: "Drawn area", circle: "Circle area", bbox: "Box area", geojson: "GeoJSON area" },
        total: "{feddan} feddan · {km2} km²",
        perParcel: "{n} parcels", clear: "Clear the study area", removePoint: "Remove this point",
        outlinesCapped: "Showing {n} of {total} outlines on the map."
      },
      invalidCoords: "Those coordinates are out of range.", invalidRadius: "The radius must be between 0.01 and 500 km.",
      needAoi: "Choose a study area first.",
      algorithm: {
        title: "Algorithm",
        more: "How the algorithms differ",
        rfTrees: "Random-Forest trees", knnK: "k-NN neighbours", kClusters: "K-Means clusters",
        mlpHidden: "MLP hidden units", mlpEpochs: "MLP epochs",
        cloud: "Max cloud cover %"
      },
      samples: {
        title: "Training samples",
        hint: "Built-in: the professor's dedicated sets (455 training / 340 validation points, Borg El Arab area) train every run. Add your own points — at least 20 over 2 classes — to train on them instead.",
        class: "Class",
        pick: "Pick points", stop: "Stop picking", pickHint: "Click the map to add points of class: {class}",
        upload: "Upload CSV", clear: "Clear",
        none: "No manual points — the professor's dedicated sets (455 training / 340 validation) will train the run.",
        few: "{n} points over {k} classes — 20 points over 2 classes are needed before they replace the built-in set.",
        ok: "{n} points over {k} classes — your points replace the built-in set.",
        unused: "This algorithm trains itself: the sample set is not used.",
        loaded: "{n} samples loaded.", skipped: " {n} rows skipped.", inactive: "out of season",
        csvHint: "CSV or semicolon-separated; columns lon/lat/class or POINT_X/POINT_Y/ClassName — class can be the code (WHT), the id (1) or the name (Wheat).",
        groundTruth: "Ground-truth points", gtHint: "Show the 795 built-in reference points on the map, coloured by class (solid = training, hollow = withheld validation).",
        roleTrain: "training point", roleValidation: "validation point"
      },
      run: "Run classification", running: "Running…",
      historyBtn: "History", compareBtn: "Compare algorithms", leagueBtn: "Accuracy league",
      map: {
        aria: "Study area map",
        satellite: "Satellite", streets: "Streets", hybrid: "Hybrid", dark: "Dark",
        scene: { truecolor: "True colour", ndvi: "NDVI", ndwi: "NDWI" },
        opacity: "Overlay opacity",
        fit: "Zoom to AOI", fullscreen: "Fullscreen", latlon: "Cursor: {lat}, {lon}",
        outline: "AOI outline — run a classification to fill it.",
        overlay: "Classification", gt: "Ground truth", aoi: "AOI outline",
        ab: "A/B", abHint: "Drag the handle to wipe between the satellite image and the classification.",
        reset: "Reset to study area", geojson: "GeoJSON",
        none: "Blank basemap", geojsonExport: "Export the study area (GeoJSON)", geojsonImport: "Import GeoJSON area",
        inspectHint: "Click anywhere on the map to inspect that pixel (NDVI series for the selected period)."
      },
      results: {
        title: "Results", empty: "Run a classification to see the map, the feddan table and the accuracy report.",
        run: "{algo} · {season} · {period}",
        level: "Level {level} — {name}",
        total: "Total area", parcels: "Parcels",
        oa: "Overall accuracy", kappa: "Kappa", notComputed: "not computed",
        class: "Class", percent: "Share", pa: "PA (recall)", ua: "UA (precision)", f1: "F1",
        tableTitle: "Classes", parcelsTitle: "Parcels", parcel: "Parcel",
        cluster: "Cluster {n}", clusters: "clusters",
        confusionTitle: "Confusion matrix (rows = reference, columns = prediction)",
        confusionHint: "Read a row as: of the reference pixels of that class, the share predicted into each column.",
        dssTitle: "Decision support — indicative", dssHint: "Indicative Egyptian planning figures per feddan, not measurements.",
        dssCrop: "Crop", dssYield: "Indicative yield (t)", dssWater: "Indicative water (m³)",
        dssTotalYield: "Indicative yield total", dssTotalWater: "Indicative water total",
        clusters: "clusters", mode: "Mode", modeLive: "Earth Engine", modePreview: "Preview",
        export: "Export CSV", parcelsCsv: "Parcels CSV", print: "Print report", download: "GeoTIFF",
        png: "Classified image (PNG)", pngHint: "Export a publication-ready classified map: full AOI, active legend, no basemap",
        pngStitching: "Rendering the classified image…", pngPreparing: "Preparing full map…", pngTiles: "Fetching Earth Engine tiles ({n} tiles)…",
        pngNoTiles: "The classified layer has expired — run the classification again, then export.",
        pngFailed: "The image export failed ({err}).",
        tifOk: "GeoTIFF downloaded: {size} at {scale} m/px", tifFailed: "The GeoTIFF download failed ({err}).",
        printTitle: "TerraX — classification report",
        printIntro: "Full-frame classified map, class areas and validation matrix. Sentinel-1 SAR + Sentinel-2 optical fusion feature stack.",        geojsonOk: "GeoJSON downloaded: {n} features, {area} feddan", geojsonEmpty: "Draw or load a study area first.",
        stageFetch: "Fetching Sentinel-2 imagery…", stageTrain: "Training the model…", stageRender: "Rendering the map…",
        fromCache: "shown from cache", rerun: "Re-run fresh",
        confusionCaption: "Pixel-based validation: {pixels} pixels sampled from {points} withheld validation points ({split}).",
        confusionNoPoints: "Pixel-based validation: {pixels} validation pixels.",
        signatureTitle: "Reference signatures — {season}",
        signatureText: "Mean NDVI and the 10–90 % range of each class, measured at the built-in reference points.",
        insight: "Measured accuracy is low at this level: crop types overlap strongly in the Sentinel-2 signal. Switch to the land-cover level for a reliable map, or add crop-specific samples.",
        trainingSet: "{source} — {train} training · {val} validation ({split}) · {k} classes",
        trainingSplitBuiltin: "20 coordinate overlaps removed", trainingSplitManual: "70/30 by point",
        confusionSplitBuiltin: "the professor's dedicated train/validation split",
        fusionChip: "Sentinel-1 SAR + Sentinel-2 Optical Fusion",
        fusionLine: "Feature stack: Sentinel-1 SAR + Sentinel-2 optical fusion — {bands} bands ({optical} optical + {sar} SAR) · {s1} S1 / {s2} S2 scenes",
        fusionBands: "{n} bands",
        fusionOpticalOnly: "Feature stack: Sentinel-2 optical ({bands} bands)"
      },
      history: {
        title: "Run history", close: "Close", text: "Every finished run of this account, newest first.",
        when: "When", algo: "Algorithm", area: "Study area", mode: "Mode", empty: "No runs yet — the history fills as you work.",
        open: "Open", delete: "Delete", deleted: "Run deleted.", error: "Could not load that run.", loaded: "Run restored."
      },
      compare: {
        title: "Compare algorithms", close: "Close",
        computed: "OA {oa}% · κ {k} (measured)",
        text: "Pick an algorithm to run it now on the same study area, period and level.",
        cols: { algo: "Algorithm", family: "Family", samples: "Needs samples", accuracy: "Accuracy", params: "Parameters", choose: "Run" }
      },
      league: {
        title: "Accuracy league", hint: "All supervised algorithms, trained on the same split of the same reference points, ranked by measured overall accuracy.",
        running: "Training every algorithm on the same split…", winner: "best", failed: "failed",
        loadBest: "Show the winner on the map",
        cols: { algo: "Algorithm", oa: "Overall accuracy", kappa: "Kappa" }
      },
      gee: { checking: "Checking Earth Engine…", live: "Earth Engine live", preview: "Preview mode", unsure: "Earth Engine status not verified" },
      ndvi: { title: "NDVI at this point", loading: "Loading the NDVI series…", empty: "No cloud-free observations at this point in the selected period." },
    notes: {
      preview: "Preview mode: illustrative pattern, not a real classification.",
      no_accuracy: "Too few validation points for an accuracy measurement.",
      kmeans_no_accuracy: "K-Means is unsupervised: no class labels, no accuracy.",
      instant_estimate: "Instant scan: an estimate from the measured reference statistics, not a trained model.",
      samples_far: "The study area lies far from the built-in sample set — treat the result with care.",
      season_detected: "The custom range spans both seasons: the dominant one was used, so winter and summer crops stay separated.",
      weak_accuracy: "Measured accuracy is low at this level: crop types overlap strongly in the Sentinel-2 signal.",
      builtin_training: "Trained on the professor's dedicated field sets",
      manual_training: "Trained on your uploaded points"
    },
    },

    errors: {
      SHP_MISSING: "A .shp file is required (or a .zip containing one, or a .geojson).", ARCHIVE_UNSUPPORTED: "RAR/7z archives are not supported. Please re-pack the shapefile as .zip, or upload the .shp/.shx/.dbf files directly.", DBF_MISSING: "A .dbf file is required (the attribute table).",
      NO_POLYGONS: "No polygons found in that shapefile.", NOT_SHAPEFILE: "That file is not a shapefile.",
      BAD_SHP: "The shapefile could not be read.", BAD_PRJ: "The .prj could not be parsed.", BAD_GEOJSON: "The GeoJSON could not be read.",
      CSV_EMPTY: "The CSV file is empty.", CSV_COLUMNS: "The CSV needs longitude, latitude and class columns.",
      ZIP_BROKEN: "The .zip could not be read.", ZIP64: "ZIP64 archives are not supported.", ZIP_UNSUPPORTED: "That compression method is not supported.",
      DBF_BROKEN: "The .dbf could not be read.", SHP_BROKEN: "The .shp could not be read.", PRJ_UNSUPPORTED: "That .prj projection is not supported.",
      EMAIL_TAKEN: "This e-mail is already registered.", BAD_CREDENTIALS: "Wrong e-mail or password.", STORAGE: "Could not reach the account service. Try again.",
      BAD_DBF: "The .dbf could not be read.", PRJ_MISSING: "No .prj file — the layer is assumed to be WGS84.",
      UNSUPPORTED_CRS: "That coordinate system is not supported.",
      BACKEND: "The server did not answer. Try again.", BACKEND_401: "Please log in again.", BACKEND_429: "Too many requests — wait a moment.",
      BACKEND_500: "The server hit an error. Try again.", BACKEND_503: "The classification service is busy — try again shortly.",
      BACKEND_TIMEOUT: "The run took too long. Try a smaller area or a shorter period.", BACKEND_BAD: "The server answered with an unexpected result.",
      gee_not_configured: "Earth Engine is not configured on this server — the app stays in preview mode.",
      no_images: "No cloud-free Sentinel-2 scenes in that period — widen the dates or raise the cloud limit.",
      popup_blocked: "The report window was blocked — allow pop-ups for this site.", bad_date_range: "The date range is invalid.", too_few_samples: "Too few sample points are in season for this period.",
      mahalanobis_needs_samples: "Mahalanobis needs more training pixels per class — add samples or pick another algorithm.",
      samples_outside_aoi: "No sample point produced a valid pixel — check the period or the cloud limit.",
      unknown_algorithm: "Unknown algorithm.", all_algorithms_failed: "Every algorithm failed to train on this window.",
      scene_failed: "The scene layer could not be loaded.", ndvi_failed: "The NDVI series could not be loaded.",
      no_active_classes: "No class is active for this period.",
      run_failed: "The classification could not be completed. Try again, or use a smaller area / shorter period.",
      memory_limit: "This area is too large to process at full detail. Try a smaller area or a shorter period, then run again.",
      gee_busy: "The satellite service is busy right now. Wait a moment and try again.",
      thumb_failed: "The map image could not be rendered. Try again."
    },
    warns: {
      reprojected: "Reprojected from {src} to WGS84.", prjMissing: "No .prj — assumed WGS84.",
      cpgMismatch: "The .cpg and .dbf encodings disagree; the .cpg won.", otherLayers: "More layers inside: {names}"
    },

    algo: {
      title: "Algorithms",
      subtitle: "Eleven ways to turn one feature stack into a map — all trained on the same 455 professor training points and measured on the same withheld 340 validation points.",
      cta: "Open the workspace",
      group: { supervised: "Supervised", unsupervised: "Unsupervised", knowledge: "Knowledge-based" },
      groupText: {
        supervised: "A model is fitted to the 455 training points, then applied to every pixel. Accuracy is measured on the 340 withheld validation points.",
        unsupervised: "Pixels are grouped by spectral similarity alone — no labels, no accuracy: a structure map.",
        knowledge: "No training at all: pixels are matched to the class statistics measured at the reference points."
      },
      labels: { needs: "Needs samples", accuracy: "Accuracy", params: "Parameters", yes: "yes", no: "no", none: "—", measured: "measured", fixed: "fixed" },
      names: {
        rf: "Random Forest", svm: "SVM (RBF)", cart: "CART decision tree", gtb: "Gradient Tree Boosting",
        nb: "Naive Bayes", mlp: "Neural network (MLP)", knn: "k-Nearest Neighbours",
        mindist_e: "Minimum distance (Euclidean)", mindist_m: "Minimum distance (Mahalanobis)",
        kmeans: "K-Means clustering", signature: "Instant scan"
      },
      text: {
        rf: "An ensemble of decision trees, each fitted to a random slice of the training pixels; the class with the most votes wins the pixel. Robust, parallel, and consistently the strongest performer on the reference set.",
        svm: "A support-vector machine with the RBF kernel: it draws the best separating boundary between classes in feature space. Sensitive to feature scale, so it shines on the decorrelated summary bands.",
        cart: "A single interpretable decision tree: every split is a threshold on one band you can read and explain — the honest choice when the map must be defended line by line.",
        gtb: "Boosted shallow trees built one after another, each correcting the previous one's mistakes. Often the closest challenger to the random forest on small sample sets.",
        nb: "Gaussian Naive Bayes: per class and per band it assumes an independent normal distribution — fast, simple, and a useful baseline for what the bands alone can explain.",
        mlp: "A one-hidden-layer neural network trained in the server and replayed per pixel inside Earth Engine as band math — the same network, the same result, at planetary scale.",
        knn: "A pixel is labelled by the majority of its k nearest training pixels in feature space. With 455 training points it behaves like a local memory of the fields.",
        mindist_e: "Every pixel joins the class whose mean is nearest in Euclidean distance — the classic nearest-mean classifier, transparent and fast.",
        mindist_m: "The same nearest-mean idea, but distances are scaled by the covariance of the training data, so correlated bands stop dominating. Runs on the 9 decorrelated summary bands.",
        kmeans: "Pixels are clustered into k spectral groups with no labels at all — the map to reach for when you want structure, not names.",
        signature: "No training: each pixel is scored against the mean/std statistics measured at the built-in reference points with a Gaussian naive-Bayes distance. An instant estimate, clearly labelled as such."
      },
      protocol: {
        title: "The pipeline behind every run",
        items: [
          { title: "A feature stack per pixel", text: "For every pixel the engine stacks monthly medians of NDVI, NDWI and NDMI for the period, NDVI statistics (p10, median, p90, mean, std) and the B4/B8/B11/B12 medians — 21 to 45 bands depending on the window." },
          { title: "Cloud masking", text: "Sentinel-2 L2A scene-classification pixels marked as cloud, shadow or cirrus are removed before any composite; the cloud-percentage ceiling is yours to set." },
          { title: "Seasonal class filtering", text: "The period's season family decides the class list: winter windows keep the 9 winter classes, summer windows the 8 summer classes — off-season crops never enter a model." },
          { title: "Training on the reference points", text: "Features are sampled at the labelled points (the study area plus the sample area), about 7 pixels per point. The professor's split decides the side: pixels of a training point train, pixels of a validation point test — all pixels of one point stay on the same side." },
          { title: "Measured accuracy", text: "OA, Kappa and per-class PA/UA/F1 are computed on the withheld validation points only — the numbers on the screen are measurements, not expectations." }
        ]
      }
    },

    upload: {
      title: "Data upload", subtitle: "Prepare your data here, then open the workspace with everything in place.",
      shpTitle: "Study-area shapefile / GeoJSON", shpText: "The polygons you want to classify — parcels, a district, a command area.",
      csvTitle: "Training samples CSV", csvText: "Your own labelled points. At least 20 points over 2 classes replace the built-in reference set.",
      template: "Download the CSV template", open: "Open the workspace", summaryTitle: "Ready to use",
      attributes: "Attribute preview", rows: "First {n} of {total} rows.", kept: "Everything is kept on your device until you open the workspace."
    },

    guide: {
      title: "Guide", subtitle: "The short path from imagery to a defensible table.",
      stepsTitle: "Step by step", faqTitle: "Frequently asked",
      steps: [
        { title: "Create an account or open the demo", text: "Sign-up asks for a name, an e-mail and a password (8+ characters). The demo account needs nothing." },
        { title: "Choose the classification level", text: "Level 1 — land cover (Water, Urban, Bare land, Cropland) is the reliable level. Level 2 — crop type adds the 11 classes of the reference set, seasonally filtered, with its real measured accuracy." },
        { title: "Pick a period", text: "A whole season (Nov–Apr or May–Oct), a 4-month window (Oct–Jan, Feb–May, Jun–Sep) or a custom range. The dominant season is detected for custom ranges and the class list follows it." },
        { title: "Set the study area", text: "The built-in Borg El Arab boundary, a drawn rectangle or polygon, a circle or box by coordinates, or an uploaded shapefile / GeoJSON." },
        { title: "Run and compare", text: "Run one algorithm, then open the accuracy league to train all supervised algorithms on the same split and rank them by measured overall accuracy." },
        { title: "Export", text: "The class table as CSV, the classified raster as GeoTIFF, and the whole report through the print view." }
      ],
      faq: [
        { q: "Where do the training points come from?", a: "The professor's dedicated sets: 455 training points and 340 strictly disjoint validation points in the Borg El Arab area, built into the engine. Upload your own CSV (20+ points over 2 classes) to train on your data instead." },
        { q: "Why two classification levels?", a: "The reference set separates Water, Urban, Bare land and Cropland reliably (86.1% measured), but crop types overlap strongly in the Sentinel-2 signal. Level 1 gives you the reliable map; Level 2 gives the seasonal detail with its honest measured accuracy." },
        { q: "Why are some classes missing in some periods?", a: "Winter and summer crops never share one model: winter windows exclude Maize and Grapes (294 points stay), summer windows exclude Wheat, Sugar Beet and Potato (252 points stay). A badge in the workspace always shows the active and the excluded classes." },
        { q: "How is accuracy measured?", a: "The professor's dedicated split decides the side: 455 training points train, 340 strictly disjoint validation points test, and all pixels of one point stay on the same side. Every accuracy number in the app comes from those withheld validation points only." },
        { q: "Which algorithm should I use?", a: "Random Forest is the safest default. The accuracy league trains all nine supervised algorithms on the same split and ranks them — try it before writing the report." },
        { q: "What is the instant scan?", a: "A no-training estimate: each pixel is scored against the class statistics measured at the reference points. Instant, clearly labelled as an estimate, useful as a first look." },
        { q: "Are the yield and water numbers measurements?", a: "No — they are indicative Egyptian planning figures per feddan, labelled as such everywhere they appear." }
      ],
      limitsTitle: "What is real and what is not",
      limits: {
        real: { title: "Live classification", text: "With the Earth Engine key configured, every run is a real classification: real composites, real training, real measured accuracy." },
        preview: { title: "Preview mode", text: "Without the key, the map shows an illustrative pattern so the interface stays explorable; nothing is classified for real." },
        demo: { title: "The demo account", text: "A ready-made account with the same pipeline. Run history is stored on the server for signed-in accounts." }
      }
    },

    report: {
      title: "TerraX — classification report",
      studyArea: "Study area", period: "Period", algorithm: "Algorithm", level: "Level",
      params: "Parameters", generated: "Generated",
      disclaimer: "Areas are geodesic (WGS84). Accuracy is measured on the 340 withheld validation points. Indicative yield and water figures are planning values, not measurements."
    },

    tx: {
      tagline: "Smarter Earth. Smarter Agriculture.",
      project: "TerraX — graduation project",
      homeHonestTitle: "Built on real field points",
      homeHonestText: "455 training points, 340 strictly withheld validation points (20 coordinate overlaps removed). Land-cover overall accuracy 86.1% (Kappa 0.721). Crop-type accuracy is lower — and we publish it as measured, never inflated.",
      homeLevelsTitle: "Two levels, two seasons",
      homeLevelsText: "Level 1 — land cover (4 classes). Level 2 — crop type: winter keeps 9 classes (370 training / 279 validation points); summer keeps 8 classes (315 / 247). Winter and summer crops never share one model.",
      homeAreaNote: "Built-in study area: Borg El Arab — 141,840.48 feddans.",
      aboutCrumb: "Home / About",
      aboutTitle: "A clearer view of every feddan in Borg El Arab",
      aboutQuote: "We measure honestly: every accuracy figure on this platform comes from points the model never trained on.",
      aboutV1T: "Honest accuracy", aboutV1: "Validation points are strictly withheld; low crop-type numbers are published, not hidden.",
      aboutV2T: "Arabic first", aboutV2: "A full Arabic RTL interface with feddan-first reporting, mirrored in English LTR.",
      aboutV3T: "Open data", aboutV3: "Built on open Sentinel-1 and Sentinel-2 imagery processed in Google Earth Engine.",
      aboutMethodTitle: "Method — the fusion pipeline",
      aboutSteps: "Sentinel-2 L2A + Sentinel-1 SAR|Cloud mask (60% max)|Monthly median composites|Feature stack — 72 bands|Train on 455 points|Validate on 340 withheld points|Feddan-first report",
      aboutAlgoTitle: "Algorithms & measured league",
      aboutTeamTitle: "Team",
      aboutTeamText: "Twelve graduation-project members building TerraX together.", aboutMembers: "Hassan Yehia Hassan~Tech Lead & Integrator|Donia Karam Abdelkarim~Interaction Modeling|Youssef Mohamed Abdallah~Interaction Modeling|Omar Badr Kamel~Class Diagram|Ali Mahmoud Ibrahim~Team Member|Nour Elden Emad Mahmoud~Data-Driven Modeling|Marwan Ahmed Fathy~Data Modeling|Marwan Mohamed Mostafa~Team Member|Youssef Mohamed Zamzam~Team Member|Omar Ashraf Ezzat~Team Member|Ali Abdelmonem Ali~Team Member|Hassan Abdallah Abdallah~Team Member",
      aboutSupTitle: "Project Supervisors", aboutSupRole: "Project Supervisor", aboutSup1: "Dr. Mohamed El Adham", aboutSup2: "Dr. Amr Ibrahim",
      helpEyebrow: "HELP CENTER",
      helpTitle: "How can we help?",
      helpSearchPh: "Search the guide…",
      helpTopicsTitle: "Topics",
      helpStepsTitle: "Step by step",
      helpFaqTitle: "Frequently asked questions",
      helpTransTitle: "Transparency — what a result means",
      helpTalkTitle: "Talk to the team",
      helpTalkText: "Questions about a run or a number? Bring the run details from your history and ask the project team.",
      setTitle: "Settings",
      setProfile: "Profile", setPrefs: "Preferences", setDefaults: "Analysis defaults", setMap: "Map", setNotif: "Notifications", setData: "Your data",
      setName: "Full name", setRole: "Role", setInst: "Institution", setEmail: "E-mail",
      setLang: "Language", setUnit: "Area unit", setTheme: "Theme", setThemeLight: "Light", setThemeDark: "Dark workspace",
      setAlgo: "Default algorithm", setTrees: "Random Forest trees", setCloud: "Maximum cloud cover (%)",
      setBase: "Default basemap", setOpacity: "Default overlay opacity",
      setN1: "Run finished", setN2: "New accuracy league results", setN3: "Project news",
      setExport: "Export everything", setDelete: "Delete run history", setLogout: "Log out",
      setSave: "Save settings", setSaved: "Settings saved.",
      authWelcome: "WELCOME BACK", authStarted: "GET STARTED",
      authForgot: "Forgot password?", authKeep: "Keep me signed in",
      authOr: "or", authTerms: "I agree to the project terms and privacy note.",
      authRole: "Role", authLang: "Language",
      authx: {
        verifyTitle: "Verify your e-mail", verifyText: "We sent a 6-digit code to {email}. Enter it to activate your account — no code, no access.",
        code: "Verification code", verifyBtn: "Verify and enter", resend: "Resend code", resendIn: "Resend in {s}s",
        codeSent: "A new code was sent.", expires: "The code expires in 10 minutes.",
        google: "Continue with Google", orVerified: "Verified e-mail only — organizational or personal mailbox you own.",
        emailOrg: "Organizational e-mail detected.", emailPersonal: "Personal e-mail detected — verification code required.",
        pwLength: "At least 10 characters", pwClasses: "3 of: lowercase, uppercase, number, symbol", pwCommon: "Not a common password or your name/e-mail",
        strengthWeak: "Weak", strengthFair: "Fair", strengthStrong: "Strong",
        errEMAIL_FORMAT: "Enter a valid e-mail address.", errEMAIL_DISPOSABLE: "Disposable / temporary e-mail addresses are not allowed.",
        errEMAIL_BLOCKED_DOMAIN: "This e-mail domain is not allowed.", errEMAIL_NO_MX: "This domain cannot receive e-mail (no mail server). Use a real mailbox you own.",
        errEMAIL_DNS_RETRY: "Could not verify this domain right now. Check the address and try again.",
        errEMAIL_NOT_VERIFIED: "This account is not verified yet. Enter the code sent to your e-mail.",
        errEMAIL_DOMAIN_INVALID: "This account's e-mail domain is not valid, so sign-in is blocked.",
        errEMAIL_SENDER_NOT_CONFIGURED: "E-mail verification is not configured on the server yet, so new accounts are paused. Use the demo or Google sign-in.",
        errEMAIL_SEND_FAILED: "Could not send the verification e-mail. Try again shortly.",
        errEMAIL_VERIFICATION_REQUIRED: "Accounts need a verified e-mail on the server. Reconnect and verify your mailbox.",
        errCODE_INVALID: "Wrong verification code.", errCODE_EXPIRED: "The code expired. Request a new one.",
        errCODE_ATTEMPTS_EXCEEDED: "Too many wrong codes. Request a new code.",
        errACCOUNT_LOCKED: "Too many failed attempts. Try again in 15 minutes.",
        errRATE_LIMITED: "Too many attempts. Wait a few minutes and try again.",
        errGOOGLE_TOKEN_INVALID: "Google sign-in could not be verified.", errGOOGLE_EMAIL_UNVERIFIED: "Your Google e-mail is not verified.",
        errGOOGLE_NOT_CONFIGURED: "Google sign-in is not configured yet.",
        errPASSWORD_WEAK: "Password is too weak — follow the checklist below.", errORG: "Organization name is too long or invalid.",
        verifiedBadge: "Verified", orgBadge: "Organizational", personalBadge: "Personal",
        chatTitle: "TerraX assistant", chatSub: "Knows your account & runs", chatPh: "Ask about your runs, accuracy, exports…",
        chatSend: "Send", chatHello: "Hi {name} — ask me about your saved runs, accuracy, seasons, or how to do anything in TerraX.",
        chatLogin: "Sign in (or use the demo) so I can read your account and help you.",
        chatNotConfigured: "The assistant is not configured on the server yet (missing GROQ_API_KEY).",
        chatError: "The assistant could not answer right now. Try again shortly.",
        chatChip1: "Summarize my last run", chatChip2: "Why is crop accuracy low?", chatChip3: "How do I export a GeoTIFF?"
      }
    },
    tx2: {
      heroTitleA: "Crop maps of Borg El Arab, measured in",
      heroTitleFeddan: "feddan.",
      heroCta: "Start classifying",
      heroHow: "How it works",
      heroStatAlgo: "algorithms",
      heroStatRes: "Sentinel resolution",
      heroStatClasses: "land-cover + crop classes",
      classCitrus: "Citrus",
      classSugarBeet: "Sugar beet",
      classWheat: "Wheat",
      step1Title: "Draw or upload an area",
      step1Text: "Shapefile, GeoJSON, a drawn polygon, or the built-in Borg El Arab boundary.",
      step2Title: "Choose level & season",
      step2Text: "Land cover all year, or seasonal crop type for winter and summer windows.",
      step3Title: "Pick an algorithm",
      step3Text: "Random Forest, SVM, Gradient Boosting and eight more — or compare them all.",
      step4Title: "Read the map & numbers",
      step4Text: "Every class in feddan, with measured accuracy and a printable report.",
      fieldPoint1: "455 training · 340 validation points",
      fieldPoint2: "Strictly disjoint — 20 overlaps removed",
      fieldPoint3: "Area reported in feddan, hectares and km²",
      oaLabel: "Overall accuracy",
      outputsSub: "One run gives you the map, the feddan table, the measured accuracy and the decision numbers behind it.",
      outputMap: "Classification map",
      outputFeddan: "Feddan report",
      outputAccuracy: "Accuracy report",
      outputDss: "Decision support",
      outputExports: "Exports",
      classVegetables: "Vegetables",
      outputMapKicker: "Output 01",
      outputMapText: "Every pixel coloured by class over the satellite basemap, with a legend you can click to isolate one class and an A/B slider to compare two runs.",
      outputMapPoint1: "True-colour, NDVI and NDWI scene views",
      outputMapPoint2: "GeoTIFF at 10 m for GIS work",
      openWorkspace: "Open the workspace",
      levelAllYear: "All year",
      levelLandCover: "Land cover",
      classAgriculture: "Agriculture",
      classUrban: "Urban",
      classWater: "Water",
      classBareLand: "Bare land",
      levelWinterWindow: "Nov – Apr",
      levelWinter: "Winter crops",
      classPotato: "Potato",
      levelSummerWindow: "May – Oct",
      levelSummer: "Summer crops",
      classMaize: "Maize",
      classMedicinal: "Medicinal plants",
      perRun: "Per run",
      perRunSub: "Measured on your area",
      bandTraining: "training points",
      bandValidation: "validation points",
      bandAlgorithms: "algorithms to compare",
      bandFeddan: "feddan per km²",
      feddanMapped: "feddan mapped in Borg El Arab",
      resultsWinterCrops: "Winter crops",
      locatedToast: "located",
      locatedToastSub: "Map zoomed to Borg El Arab, Alexandria",
      legendTitle: "LEGEND",
      insightText: "Citrus (13.8%) and sugar beet (9.5%) lead the winter crops. Crop-type accuracy is low — check the land-cover level before deciding.",
      low: "⚠ Low",
      scenes: "scenes",
      trainValidate: "train / validation points",
      helpTitleA: "How can we",
      helpTitleB: "help?",
      popularUpload: "Upload a shapefile",
      popularAccuracy: "Why is crop accuracy low?",
      popularExport: "Export GeoTIFF",
      popularFeddan: "Feddan vs km²",
      topicStart: "Getting started",
      topicStartText: "Create an account or open the demo and run your first classification in under ten minutes.",
      articles: "articles",
      topicAreas: "Study areas & uploads",
      topicAreasText: "Shapefiles, GeoJSON, drawing tools and the built-in Borg El Arab boundary.",
      topicLevels: "Levels & seasons",
      topicLevelsText: "Land cover vs crop type, winter vs summer windows, and custom date ranges.",
      topicAlgorithms: "Algorithms",
      topicAlgorithmsText: "What each of the eleven algorithms does, its parameters, and when to use it.",
      topicAccuracy: "Accuracy & reports",
      topicAccuracyText: "Overall accuracy, Kappa, F1 and the confusion matrix — explained simply.",
      topicAccount: "Account & data",
      topicAccountText: "Run history, exports, language, units and what we store on the server.",
      talkEmail: "E-mail us",
      talkEmailText: "Questions about the method, data or your account.",
      talkBug: "Report a bug",
      talkBugText: "Something looks wrong on the map or in a report.",
      openReport: "Open a report →",
      talkTour: "Watch the tour",
      talkTourText: "A 3-minute walkthrough of the workspace.",
      playVideo: "Play video →",
      roleStudent: "Student",
      roleResearcher: "Researcher",
      roleGis: "GIS Analyst",
      roleAgri: "Agricultural Engineer",
      roleOther: "Other",
      unitFeddan: "Feddan",
      unitHa: "Hectare (ha)",
      themeSystem: "Match my system",
      themeLight: "Light",
      themeDark: "Dark",
      levelCropType: "Crop type",
      seasonWinter: "Winter",
      seasonSummer: "Summer",
      seasonFullYear: "Full year",
      basemapSatellite: "Satellite",
      basemapHybrid: "Hybrid",
      basemapStreets: "Streets",
      basemapDark: "Dark",
      basemapNone: "None",
      unsaved: "2 changes not saved yet — crop type level, 60% cloud cover.",
      footerLeague: "Accuracy league",
      footerHistory: "Run history",
      footerTeam: "Team",
      footerMethod: "Method",
      footerCredits: "Credits",
      footerGuide: "Guide",
      footerFaq: "FAQ",
      footerContact: "Contact",
      brand: {
        name: "TerraX",
        tagline: "AI-Powered Land & Crop Intelligence",
        slogan: "Smarter Earth. Smarter Agriculture.",
        pillars: [
          "Crop Classification",
          "Land Cover Mapping",
          "Precision Agriculture",
          "Environmental Monitoring"
        ],
        demoUser: "Demo user",
        demoInitials: "DU — demo account",
        langToggle: "Arabic"
      },
      nav: {
        home: "Home",
        workspace: "Workspace",
        about: "About",
        help: "Help",
        settings: "Settings",
        getStarted: "Get started",
        signIn: "Log in",
        account: "Account"
      },
      footer: {
        about: "TerraX — AI-Powered Land & Crop Intelligence. Two-level land-cover and crop maps of Borg El Arab and Egyptian agricultural lands, trained on 455 field points and validated on 340 withheld points, reported in feddan.",
        slogan: "Smarter Earth. Smarter Agriculture.",
        productTitle: "Product",
        product: [
          "Workspace",
          "Accuracy league",
          "Run history",
          "Settings"
        ],
        projectTitle: "Project",
        project: [
          "About",
          "Team",
          "Method",
          "Credits"
        ],
        helpTitle: "Help",
        help: [
          "Guide",
          "FAQ",
          "Contact",
          "Arabic"
        ],
        rights: "© TerraX — graduation project, 2025–2026.",
        imagery: "Imagery: Copernicus Sentinel-1 and Sentinel-2 (ESA), processed on Google Earth Engine."
      },
      home: {
        badge: "SENTINEL-1 + SENTINEL-2 · GOOGLE EARTH ENGINE · BORG EL ARAB",
        title: "Crop maps of Borg El Arab, measured in feddan.",
        subtitle: "TerraX classifies Sentinel-1 and Sentinel-2 imagery at two levels — reliable land cover and seasonal crop types — trained on 455 field points, measured on 340 withheld validation points.",
        ctaPrimary: "Create an account",
        ctaSecondary: "Open the demo",
        stats: [
          {
            value: "11",
            label: "algorithms"
          },
          {
            value: "10 m",
            label: "pixels"
          },
          {
            value: "4 + 11",
            label: "classes, two levels"
          }
        ],
        floatLabel: "BORG EL ARAB STUDY AREA",
        floatValue: "141,840.48 feddan",
        floatMeta: "595.73 km² · geodesic area (WGS84)",
        floatCta: "Open in workspace",
        stepsEyebrow: "HOW IT WORKS",
        stepsTitle: "From orbit to feddan in four steps",
        stepsSub: "The same pipeline as the graduation-project engine: Sentinel-1 + Sentinel-2 fusion, monthly composites, and the professor's dedicated train/validation split.",
        steps: [
          {
            title: "Draw or upload an area",
            text: "Upload a shapefile, GeoJSON, KML or CSV, draw on the map, or start from the built-in Borg El Arab boundary."
          },
          {
            title: "Choose level & season",
            text: "Land cover for a reliable map, or crop type for seasonal detail — winter, summer, full year or a custom range."
          },
          {
            title: "Pick an algorithm",
            text: "One of 11 methods, or compare them all on the same points in the accuracy league."
          },
          {
            title: "Read the map & numbers",
            text: "Feddan per class, measured accuracy, the confusion matrix, and CSV / GeoTIFF / print exports."
          }
        ],
        honestyEyebrow: "ACCURACY, MEASURED",
        honestyTitle: "Built on real field points, not guesses",
        honestyText: "Every supervised model trains on the professor's dedicated field sets and is measured on points it never saw. The strong number and the weak number are both published, exactly as measured.",
        honestyPoints: [
          "455 training points · 340 strictly withheld validation points",
          "20 coordinate overlaps removed from the validation side",
          "Land cover 86.1% overall accuracy · Kappa 0.721",
          "Winter crop type 41.9% — published as measured, never inflated"
        ],
        honestyCta: "Explore the workspace",
        honestyCardLabel: "LAND COVER",
        honestyCardValue: "86.1%",
        honestyCardMeta: "Overall accuracy · Kappa 0.721 · 340 withheld points",
        outputsEyebrow: "WHAT EVERY RUN DELIVERS",
        outputsTitle: "Four outputs for every study area",
        outputsTabs: [
          "Classification map",
          "Feddan report",
          "Accuracy report",
          "Decision support",
          "Exports"
        ],
        outputs: [
          {
            kicker: "OUTPUT 1",
            title: "Classification map",
            text: "Every pixel coloured by class over the satellite image, with a clickable legend, opacity control and an A/B slider that wipes between image and classification.",
            points: [
              "Satellite, NDVI and classification views",
              "Click a parcel to inspect it",
              "Legend shares update with the run"
            ],
            cta: "Open the workspace"
          },
          {
            kicker: "OUTPUT 2",
            title: "Feddan report",
            text: "Area of every class in feddan, hectares, km² and percent — for the whole study area and per parcel. One feddan is 4,200 m²; 1 km² is 238.1 feddan.",
            points: [
              "Feddan-first, geodesic on WGS84",
              "Per-parcel areas for uploaded boundaries",
              "Crop distribution chart beside the map"
            ],
            cta: "See a sample report"
          },
          {
            kicker: "OUTPUT 3",
            title: "Accuracy report",
            text: "Overall accuracy, Kappa and per-class producer's, user's and F1 scores from the withheld validation points, plus the full confusion matrix.",
            points: [
              "Measured on 340 withheld points",
              "Low crop-type scores are flagged, not hidden",
              "Confusion matrix shows what mixes with what"
            ],
            cta: "How accuracy is measured"
          },
          {
            kicker: "OUTPUT 4",
            title: "Decision support",
            text: "For crop classes, indicative yield and water figures per feddan to support planning — clearly labelled as estimates, never as measurements.",
            points: [
              "Indicative yield per feddan",
              "Indicative water need per feddan",
              "Always labelled indicative"
            ],
            cta: "Read the transparency note"
          },
          {
            kicker: "AND EXPORTS",
            title: "Exports",
            text: "Take the result with you: the class table as CSV, the classified raster as GeoTIFF, and a printable report with the map, areas and validation matrix.",
            points: [
              "CSV class and parcel tables",
              "GeoTIFF classified raster",
              "Printable PDF-style report"
            ],
            cta: "Start a run"
          }
        ],
        levelsEyebrow: "TWO LEVELS · TWO SEASONS",
        levelsTitle: "One reliable land-cover map. Seasonal crop detail on top.",
        levelsText: "Level 1 separates Water, Urban, Bare Land and Cropland reliably. Level 2 splits the cropland by season — and its lower measured accuracy is shown, not hidden.",
        levelCards: [
          {
            tag: "LEVEL 1",
            title: "Land cover",
            classes: [
              "Water",
              "Urban",
              "Bare Land",
              "Cropland"
            ],
            value: "86.1%",
            valueLabel: "overall accuracy",
            meta: "Kappa 0.721 · 4 classes · all year"
          },
          {
            tag: "LEVEL 2 · WINTER",
            title: "Winter crops",
            classes: [
              "Wheat",
              "Potato",
              "Sugar Beet",
              "Vegetables",
              "Medicinal Plants",
              "Citrus",
              "Bare Land",
              "Urban",
              "Water"
            ],
            value: "41.9%",
            valueLabel: "overall accuracy — low, as measured",
            meta: "9 classes · Nov–Apr · 370 training / 279 validation points"
          },
          {
            tag: "LEVEL 2 · SUMMER",
            title: "Summer crops",
            classes: [
              "Maize",
              "Vegetables",
              "Medicinal Plants",
              "Citrus",
              "Grapes",
              "Bare Land",
              "Urban",
              "Water"
            ],
            value: "Per run",
            valueLabel: "measured on every run",
            meta: "8 classes · May–Oct · 315 training / 247 validation points"
          }
        ],
        band: [
          {
            value: "455",
            label: "training points"
          },
          {
            value: "340",
            label: "validation points, withheld"
          },
          {
            value: "11+",
            label: "algorithms to compare"
          },
          {
            value: "238.1",
            label: "feddan per km²"
          }
        ],
        ctaTitle: "Classify your own area",
        ctaText: "Create a free demo account — every algorithm runs for real on Earth Engine."
      },
      workspace: {
        searchPh: "Search a place or coordinates…",
        step1: "STEP 1 OF 3 · STUDY AREA",
        step2: "STEP 2 OF 3 · SETTINGS",
        step3: "STEP 3 OF 3 · RESULTS",
        newAnalysis: "New analysis",
        earthEngine: "Earth Engine",
        earthEngineLive: "Earth Engine live",
        previewMode: "Preview mode",
        uploadTitle: "Upload your study area",
        dragNote: "Drag a file here — the map zooms to it automatically",
        browse: "Browse files",
        formats: "Accepted: .rar · .zip · .shp · .geojson · .kml · .csv · .xlsx",
        shapefileNote: "Shapefiles: include .shp, .dbf, .prj (and .shx). Up to 50 MB.",
        or: "or",
        drawOnMap: "Draw on map",
        borgElArab: "Borg El Arab",
        coordinates: "Coordinates",
        thenChoose: "THEN CHOOSE",
        unlocks: "Unlocks after upload",
        levelRow: "Level · land cover or crop type",
        seasonRow: "Season & dates",
        algorithmRow: "Algorithm",
        noAreaTitle: "No study area yet",
        noAreaText: "Upload a file and the map will find it for you",
        locatedTemplate: "{file} located",
        locatedSubTemplate: "Map zoomed to {place}",
        fileMetaTemplate: "{parts} — {size}",
        located: "Located",
        governorate: "Governorate",
        area: "Area",
        also: "Also",
        qesmBorg: "Qesm Borg El Arab",
        alexandria: "Alexandria",
        areaFeddan: "141,840.48 fd",
        areaKm2: "595.73 km²",
        levelTitle: "CLASSIFICATION LEVEL",
        landCover: "Land cover",
        landCoverSub: "4 classes · ~86%",
        cropType: "Crop type",
        cropTypeSub: "Seasonal · 9 classes",
        cropTypeSubSummer: "Seasonal · 8 classes",
        season: "SEASON",
        dateRange: "{from} → {to}",
        winter: "Winter",
        summer: "Summer",
        fullYear: "Full year",
        custom: "Custom",
        algorithm: "ALGORITHM",
        compareAll: "Compare all",
        algoMeta: "{trees} trees",
        s2Scenes: "Sentinel-2 scenes",
        s1Scenes: "Sentinel-1 scenes",
        runTime: "Run time",
        runTimeApprox: "≈ {seconds} s",
        trainsNote: "Trains on 455 field points · validated on 340",
        run: "Run classification",
        running: "Running…",
        resultsTitle: "{area} · {season} crops",
        runMeta: "Run #{n} · {algo} · {level} · {from} → {to}",
        resultsFile: "Results · {file}",
        resultsArea: "{area} · {km2} km²",
        newAnalysisBtn: "+ New analysis",
        tabs: {
          classification: "Classification",
          satellite: "Satellite",
          ndvi: "NDVI",
          ab: "A/B"
        },
        levelToggleLand: "Land cover",
        levelToggleCrop: "Crop type · {n} · {season}",
        legendTitle: "LEGEND · {n} CLASSES",
        opacity: "Overlay opacity",
        insight: "{first} ({firstPct}%) and {second} ({secondPct}%) lead the {season} crops. Crop-type accuracy is low — check the land-cover level before deciding.",
        insightGood: "{first} ({firstPct}%) leads this area, followed by {second} ({secondPct}%). Measured accuracy supports reading this map at face value.",
        totalArea: "Total area",
        feddanUnit: "feddan",
        overallAccuracy: "Overall accuracy",
        kappa: "Kappa",
        low: "Low",
        pointsShort: "{n} pts",
        cropDistribution: "Crop distribution",
        unitFeddan: "feddan",
        unitHa: "ha",
        unitKm2: "km²",
        measuredAccuracy: "Measured accuracy",
        cropTypeLabel: "crop type",
        landCoverLevel: "Land-cover level",
        confusionMatrix: "Confusion matrix",
        confusionSize: "{n} × {n}",
        fullReport: "Full report · yield & water",
        seasonWindow: "Season window",
        scenesLine: "{s2} S2 · {s1} S1 scenes",
        ndviPeak: "{month} · NDVI peak",
        csv: "CSV",
        geotiff: "GeoTIFF",
        printReport: "Print report",
        parcel: {
          ndviPeak: "NDVI peak · {month}",
          area: "Parcel area",
          classF1: "Class F1",
          season: "Season",
          ndviThisSeason: "NDVI this season",
          coords: "{lat}° N · {lon}° E"
        },
        imageryCredit: "Imagery © Esri, Maxar, Earthstar Geographics"
      },
      settings: {
        title: "Settings",
        subtitle: "How you appear on exported reports, and what the workspace fills in for you before each run.",
        railNote: "Settings apply to every new analysis. Runs already saved keep the values they were made with.",
        rail: {
          profile: "Profile",
          preferences: "Preferences",
          defaults: "Analysis defaults",
          map: "Map",
          notifications: "Notifications",
          data: "Your data"
        },
        profile: {
          title: "Profile",
          help: "Your name and institution are printed on the PDF reports you export from a run.",
          changePhoto: "Change photo",
          fullName: "Full name",
          role: "Role",
          roles: [
            "Student",
            "Researcher",
            "Agronomist",
            "Planner",
            "Other"
          ],
          institution: "Institution",
          demoInstitution: "Faculty of Agriculture, Alexandria University",
          email: "E-mail",
          demoEmail: "Demo e-mail: demo@terrax.app",
          change: "Change"
        },
        preferences: {
          title: "Preferences",
          help: "Arabic mirrors the whole interface right-to-left, maps and charts included.",
          language: "Language",
          english: "English",
          arabic: "Arabic",
          areaUnit: "Area unit",
          units: [
            "Feddan",
            "Hectare",
            "Square kilometre"
          ],
          feddanNote: "1 feddan = 4,200 m² = 0.42 ha · 1 km² = 238.1 feddan",
          theme: "Theme",
          themes: [
            "Match my system",
            "Light",
            "Dark"
          ],
          themeNote: "The workspace map is always dark."
        },
        defaults: {
          title: "Analysis defaults",
          help: "What a new analysis starts with. You can still change everything per run.",
          level: "Classification level",
          levels: [
            "Land cover — 4 classes",
            "Crop type — seasonal"
          ],
          season: "Season",
          seasons: [
            "Winter (Nov–Apr)",
            "Summer (May–Oct)",
            "Full year",
            "Custom range"
          ],
          algorithm: "Default algorithm",
          trees: "Random Forest trees",
          cloud: "Maximum cloud cover (%)",
          cloudNote: "Scenes cloudier than this are left out of the composite."
        },
        map: {
          title: "Map",
          help: "How the workspace map opens before you touch it.",
          basemap: "Default basemap",
          basemaps: [
            "Satellite",
            "Streets",
            "Hybrid",
            "Dark"
          ],
          opacity: "Default overlay opacity",
          opacityNote: "How strongly the classification covers the satellite image.",
          showPoints: "Show reference points",
          showPointsHelp: "The 455 training and 340 validation points, coloured by class."
        },
        notifications: {
          title: "Notifications",
          help: "Sent to {email}. Nothing else, and never marketing.",
          runFinished: "A run has finished",
          runFinishedHelp: "Classification or accuracy league runs can take a few minutes.",
          lowAccuracy: "Low accuracy",
          lowAccuracyHelp: "When a run scores below 60% overall accuracy.",
          news: "New seasons and algorithms",
          newsHelp: "A short note when something is added to the workspace."
        },
        data: {
          title: "Your data",
          help: "Runs are kept on the server while you are signed in.",
          exportTitle: "Export everything",
          exportHelp: "All {n} saved runs as GeoTIFF, CSV and a PDF summary.",
          export: "Export",
          deleteTitle: "Delete run history",
          deleteHelp: "Removes the {n} saved runs and their maps. This can't be undone.",
          deleteHistory: "Delete history",
          logoutTitle: "Log out",
          logoutHelp: "Signed in on this device since {date}.",
          logout: "Log out"
        },
        unsavedOne: "{n} change not saved yet — {summary}.",
        unsavedMany: "{n} changes not saved yet — {summary}.",
        unsavedNone: "All changes saved.",
        cancel: "Cancel",
        saveChanges: "Save changes",
        saved: "Settings saved."
      },
      help: {
        eyebrow: "HELP CENTER",
        title: "How can we help?",
        subtitle: "Guides, answers and the method behind every number — in English and Arabic.",
        searchPh: "Search the guide — e.g. “upload shapefile”, “kappa”, “winter classes”",
        search: "Search",
        popular: "Popular:",
        chips: [
          "Upload a shapefile",
          "Why is crop accuracy low?",
          "Export GeoTIFF",
          "Feddan vs km²"
        ],
        topicsEyebrow: "BROWSE BY TOPIC",
        topicsTitle: "Start where you are",
        allArticles: "All 48 articles",
        topics: [
          {
            title: "Getting started",
            text: "Create an account or open the demo and run your first classification in under ten minutes.",
            articles: "6 articles"
          },
          {
            title: "Study areas & uploads",
            text: "Shapefiles, GeoJSON, drawing tools and the built-in Borg El Arab boundary.",
            articles: "9 articles"
          },
          {
            title: "Levels & seasons",
            text: "Land cover vs crop type, winter vs summer windows, and custom date ranges.",
            articles: "7 articles"
          },
          {
            title: "Algorithms",
            text: "What each of the eleven algorithms does, its parameters, and when to use it.",
            articles: "11 articles"
          },
          {
            title: "Accuracy & reports",
            text: "Overall accuracy, Kappa, PA/UA/F1 and the confusion matrix — explained simply.",
            articles: "8 articles"
          },
          {
            title: "Account & data",
            text: "Run history, exports, language, units and what we store on the server.",
            articles: "7 articles"
          }
        ],
        stepsEyebrow: "STEP BY STEP",
        stepsTitle: "The short path to a defensible table",
        steps: [
          {
            title: "Create an account or open the demo",
            text: "Name, e-mail and an 8+ character password. The demo needs nothing."
          },
          {
            title: "Choose the classification level",
            text: "Land cover is the reliable level; crop type adds seasonal detail."
          },
          {
            title: "Pick a period",
            text: "A whole season, a 4-month window or a custom range."
          },
          {
            title: "Set the study area",
            text: "Built-in Borg El Arab, a drawn shape, or an uploaded shapefile."
          },
          {
            title: "Run and compare",
            text: "Run one algorithm, then open the accuracy league."
          },
          {
            title: "Export",
            text: "CSV table, GeoTIFF raster and a printable report."
          }
        ],
        faqEyebrow: "FREQUENTLY ASKED",
        faqTitle: "Questions, answered",
        faq: [
          {
            q: "Where do the training points come from?",
            a: "Every supervised model trains on the professor's dedicated field sets for the Borg El Arab area: 455 training points and 340 strictly separate validation points, with 20 coordinate overlaps removed from the validation side so no point is ever on both sides. You can replace them with your own CSV — at least 20 points over 2 classes."
          },
          {
            q: "Why are there two classification levels?",
            a: "Level 1 (land cover: Water, Urban, Bare Land, Cropland) is measured at 86.1% overall accuracy with Kappa 0.721 — reliable enough to decide on. Level 2 (crop type) is harder: winter crops measure 41.9% because crop types overlap strongly in the Sentinel-1 + Sentinel-2 signal. Two levels let you read the reliable map first, then the seasonal detail with its honest score attached."
          },
          {
            q: "Why are some classes missing in some periods?",
            a: "Winter and summer crops never share one model. Winter windows (Nov–Apr) keep 9 classes and exclude Maize and Grapes; summer windows (May–Oct) keep 8 classes and exclude Wheat, Sugar Beet and Potato. A class that is not in the ground that season cannot be in the model — the workspace always shows which classes are competing."
          },
          {
            q: "How is accuracy measured?",
            a: "Only on the 340 withheld validation points the model never trained on, grouped by point so all pixels of one point stay on the same side. Overall accuracy is the share of validation pixels classified correctly; Kappa corrects that for chance agreement; PA (producer's accuracy / recall) and UA (user's accuracy / precision) score each class from the ground's and the map's point of view, F1 balances the two, and the confusion matrix shows exactly which classes get mixed up."
          },
          {
            q: "Which algorithm should I use?",
            a: "Start with Random Forest (300 trees) — the safest default on this sample set. There are 11 methods in all: 9 supervised (Random Forest, SVM, CART, Gradient Tree Boosting, Naive Bayes, MLP, k-NN and two minimum-distance classifiers), K-Means clustering with no labels, and the instant scan with no training. Use Compare all / the accuracy league to train the supervised methods on the same split and rank them by measured overall accuracy before you write the report."
          },
          {
            q: "Are the yield and water numbers measurements?",
            a: "No. They are indicative Egyptian planning figures per feddan, multiplied by the classified area of each crop — useful for first estimates and comparisons, and labelled indicative everywhere they appear. Treat them as planning numbers, not as measured yield or metered water."
          }
        ],
        faqChips: [
          "455 training",
          "340 validation",
          "20 overlaps removed"
        ],
        transparencyEyebrow: "TRANSPARENCY",
        transparencyTitle: "What is real, and what is not",
        transparency: [
          {
            tag: "LIVE CLASSIFICATION",
            title: "Real runs on Earth Engine",
            text: "With the Earth Engine key configured, every run is a real classification: real composites, real training, real measured accuracy."
          },
          {
            tag: "PREVIEW MODE",
            title: "Illustrative patterns",
            text: "Without the key, the map shows an illustrative pattern so the interface stays explorable; nothing is classified for real."
          },
          {
            tag: "INDICATIVE FIGURES",
            title: "Yield & water are estimates",
            text: "Decision-support yield and water figures are planning estimates per feddan — always labelled indicative, never measurements."
          }
        ],
        talkEyebrow: "STILL STUCK?",
        talkTitle: "Talk to the team",
        talkText: "We usually reply within a day — in Arabic or English.",
        contact: [
          {
            title: "E-mail us",
            text: "Questions about a run, a number or your account.",
            action: "Team e-mail: team@terrax.app"
          },
          {
            title: "Report a bug",
            text: "Something looks wrong on the map or in a report.",
            action: "Open a report"
          },
          {
            title: "Watch the tour",
            text: "A 2-minute walkthrough of the workspace.",
            action: "Play video"
          }
        ]
      },
      about: {
        eyebrow: "ABOUT TERRAX",
        title: "A clearer view of every feddan in Borg El Arab",
        subtitle: "TerraX — AI-Powered Land & Crop Intelligence. Smarter Earth. Smarter Agriculture. A graduation project that turns open satellite imagery into land-cover and crop maps of Borg El Arab and Egyptian agricultural lands, measured in feddan and scored honestly.",
        identityTitle: "What TerraX is",
        identityText: "An Arabic-first platform for two-level classification: a reliable 4-class land-cover map (86.1% measured) and a seasonal crop-type map (9 winter classes at 41.9% measured, 8 summer classes scored per run). Every number comes from points the model never trained on.",
        quote: "We measure honestly: every accuracy figure on this platform comes from points the model never trained on.",
        values: [
          {
            title: "Honest accuracy",
            text: "Validation points are strictly withheld; low crop-type numbers are published, not hidden."
          },
          {
            title: "Arabic first",
            text: "A full Arabic RTL interface with feddan-first reporting, mirrored in English LTR."
          },
          {
            title: "Open data",
            text: "Built on open Sentinel-1 and Sentinel-2 imagery processed in Google Earth Engine."
          }
        ],
        methodTitle: "Method — the fusion pipeline",
        methodText: "Sentinel-2 optical and Sentinel-1 radar are fused into one feature stack per pixel, so clouds and crop structure both leave a trace the classifier can learn from.",
        methodSteps: [
          "Sentinel-2 L2A + Sentinel-1 SAR",
          "Cloud mask (60% max)",
          "Monthly median composites",
          "Feature stack — 72 bands",
          "Train on 455 points",
          "Validate on 340 withheld points",
          "Feddan-first report"
        ],
        numbersTitle: "The project in numbers",
        numbers: [
          {
            value: "141,840.48 feddan",
            label: "Borg El Arab study area (595.73 km²)"
          },
          {
            value: "86.1%",
            label: "land-cover overall accuracy · Kappa 0.721"
          },
          {
            value: "41.9%",
            label: "winter crop-type overall accuracy, as measured"
          },
          {
            value: "455 / 340",
            label: "training / withheld validation points (20 overlaps removed)"
          }
        ],
        teamTitle: "Team",
        teamText: "A twelve-member graduation-project team building TerraX together.",
        supervisor: "Supervisors: Dr. Mohamed El Adham & Dr. Amr Ibrahim"
      },
      auth: {
        welcomeBack: "WELCOME BACK",
        welcomeTitle: "Welcome back to TerraX",
        welcomeText: "Log in to open the workspace, your run history and your saved study areas.",
        getStarted: "GET STARTED",
        startedTitle: "Create your TerraX account",
        startedText: "One minute, and the workspace is yours — Smarter Earth. Smarter Agriculture.",
        demoNote: "Or open the demo account — nothing you run is stored."
      }
    },
    footer: {
      links: "TerraX", credits: "Credits",
      about: "TerraX turns Sentinel-1 and Sentinel-2 imagery into two-level land-cover and crop maps of Borg El Arab and Egyptian agricultural lands, trained on the professor's 455-point field set and validated on 340 disjoint points, reported in feddan.",
      data: "Imagery: Copernicus Sentinel-2 (ESA) processed on Google Earth Engine.",
      software: "Built as an Arabic-first single-page app with a serverless Earth Engine backend.",
      build: "Class scheme, reference statistics and this site all come from the same data file.",
      rights: "© TerraX — graduation project."
    }
  };

  var ar = {
    meta: {
      title: "TerraX — خرائط غطاء الأرض والمحاصيل لبرج العرب",
      description: "تصنيف Sentinel-1 وSentinel-2 على مستويين لبرج العرب والأراضي الزراعية المصرية: 4 فئات لغطاء الأرض و11 فئة محاصيل بترشيح موسمي، و11 خوارزمية، والمساحات بالفدان."
    },
    brand: { name: "TerraX", tagline: "ذكاء اصطناعي لخرائط الأرض والمحاصيل" },
    nav: {
      home: "الرئيسية", workspace: "مساحة العمل", algorithms: "الخوارزميات", upload: "رفع البيانات", guide: "الدليل",
      about: "عن المشروع", help: "المساعدة", settings: "الإعدادات",
      login: "تسجيل الدخول", logout: "تسجيل الخروج", getStarted: "ابدأ الآن", menu: "القائمة", closeMenu: "إغلاق القائمة", account: "الحساب", langLabel: "English"
    },
    units: { feddan: "فدان", km2: "كم²", ha: "هكتار", m2: "م²", ton: "طن" },
    common: {
      back: "رجوع", cancel: "إلغاء", apply: "تطبيق", clear: "مسح", remove: "إزالة", replace: "استبدال", download: "تنزيل", print: "طباعة",
      loading: "جارٍ التحميل…", preview: "معاينة", close: "إغلاق", optional: "اختياري", error: "حدث خطأ ما", retry: "حاول مرة أخرى", unknownError: "خطأ غير متوقع ({code}).",
      pages: "شريحة {n} من {total}", of: "من", prev: "السابق", next: "التالي",
      toasts: { signedUp: "تم إنشاء الحساب. أهلًا بك يا {name}!", welcomed: "أهلًا بعودتك يا {name}.", loggedOut: "تم تسجيل خروجك." }
    },
    home: {
      badge: "جديد — Sentinel-1 وSentinel-2 · Google Earth Engine · برج العرب",
      title: "خرائط محاصيل برج العرب، مقاسة بالفدان.",
      subtitle: "يصنّف TerraX صور Sentinel-2 على مستويين يُدرَّبان على أطقم البروفيسور المخصصة — 455 نقطة تدريب و340 نقطة تحقق منفصلة تمامًا: مستوى غطاء أرضي موثوق (مياه، عمران، أرض بور، أراضٍ زراعية)، ومستوى محاصيل مُرشَّح موسميًا تُعرض دقته الحقيقية المقاسة على طقم التحقق المحجوز — بلا أي تضخيم. ارسم منطقة دراسة أو ارفع بياناتك، واختر الفترة والخوارزمية، واقرأ النتيجة على الخريطة وفي الجدول.",
      ctaPrimary: "ابدأ التصنيف", ctaSecondary: "كيف يعمل؟",
      chipAlgo: "١١ خوارزمية", chipRes: "دقة 10 م", chipShp: "رفع SHP و CSV", chipLevels: "مستويان للتصنيف",
      heroAlt: "حقول وأراضٍ زراعية في برج العرب من الجو",
      floatLabel: "فدان داخل منطقة الدراسة المدمجة برج العرب",
      stats: [
        { value: "4 + 11", label: "فئة على مستويين", text: "المستوى الأول — غطاء الأرض: مياه، عمران، أرض بور، أراضٍ زراعية. المستوى الثاني — المحاصيل: 11 فئة من عينات المرجع، مُرشَّحة موسميًا حتى لا تجتمع شتوية وصيفية في نموذج واحد أبدًا." },
        { value: "238.095", label: "فدان في كيلومتر مربع واحد", text: "الفدان 4200 م². المساحات جيوديسية على سطح WGS84 — نفس الكمية التي يعلنها Earth Engine." }
      ],
      slideAlt: "صورة {n} من {total}",
      slides: [
        { kicker: "من المدار", title: "برج العرب كل خمسة أيام", text: "يقوم قمرا Sentinel-2 بزيارة كل بقعة من برج العرب كل خمسة أيام. يجمع TerraX مشاهد الموسم الخالية من السحب في حزمة صفات واحدة لكل بكسل." },
        { kicker: "في الحقل", title: "كل قطعة تحتفظ بهويتها", text: "ارفع حدود حقولك أو قريتك أو منطقتك كملف شكل أو GeoJSON؛ تُرسَم حدود كل قطعة على الخريطة وتُدرَج مساحتها بالفدان." },
        { kicker: "تدريب على نقاط حقيقية", title: "455 تدريب · 340 تحقق", text: "كل نموذج موجَّه يُدرَّب على أطقم البروفيسور: 455 نقطة تدريب، والتحقق على 340 نقطة منفصلة تمامًا (أُزيلت 20 نقطة متطابقة الإحداثيات من جهة التحقق). تُقاس الدقة على الطقم المحجوز، مجمّعة بالنقطة، قبل أن يصل أي رقم إلى الشاشة." },
        { kicker: "الشتوية · نوفمبر–أبريل", title: "9 فئات شتوية", text: "في الفصل الشتوي تنافس 9 فئات: القمح والبنجر والبطاطس والموالح والنباتات الطبية والخضروات والأرض البور والعمران والمياه — 370 تدريب / 279 تحقق، مع استبعاد الذرة والعنب قطعًا لخروجهما عن الموسم." },
        { kicker: "الصيفية · مايو–أكتوبر", title: "8 فئات صيفية", text: "في الفصل الصيفي تنافس 8 فئات: الذرة والعنب والموالح والنباتات الطبية والخضروات والأرض البور والعمران والمياه — 315 تدريب / 247 تحقق، مع استبعاد القمح والبنجر والبطاطس قطعًا." }
      ],
      product: {
        kicker: "المخرجات", watermark: "المخرج", title: "ما تقدمه كل عملية تشغيل",
        text: "أربعة مخرجات لكل منطقة دراسة: الخريطة، وتقرير الفدان، وتقرير الدقة، والحدود التي بدأت منها.",
        more: "افتح مساحة العمل",
        ask: "كل ذلك بالعربية والإنجليزية، على الهاتف كما على المكتب.",
        items: [
          { title: "خريطة التصنيف", text: "كل بكسل ملوّن حسب فئته فوق صورة القمر الصناعي، مع مفتاح قابل للنقر وتحكم في الشفافية وشريط مقارنة يمسح بين الصورة والتصنيف." },
          { title: "تقرير الفدان", text: "مساحة كل فئة بالفدان والكم² والنسبة، لكل قطعة ولكل منطقة الدراسة — قابل للتصدير CSV وللطباعة كتقرير." },
          { title: "تقرير الدقة", text: "الدقة الكلية ومعامل Kappa وPA/UA/F1 لكل فئة من نقاط التحقق المحجوزة، مع مصفوفة الالتباس كاملة." },
          { title: "دعم القرار", text: "للفئات المحصولية: أرقام إنتاجية ومياه استرشادية للفدان — أرقام تخطيط توصف في كل موضع بأنها استرشادية." }
        ]
      },
      features: {
        title: "مبني لسير عمل برج العرب",
        text: "من الصورة إلى جدول يمكن الدفاع عنه في أربع خطوات — بالعربية أولًا.",
        cta: "افتح مساحة العمل",
        note: "يشغّل TerraX نفس خط أنابيب محرك مشروع التخرج الكامن خلفه: Sentinel-2 L2A وقناع السحب SCL ووسائط شهرية، مع تقسيم البروفيسور المخصص (455 تدريب / 340 تحقق منفصلة).",
        items: [
          { title: "ارفع ملف شكل أو GeoJSON", text: "ملف .shp مع .dbf و.prj و.cpg، أو .zip يجمعها، أو ملف .geojson — تُرسَم القطع على الخريطة بمساحاتها بالفدان." },
          { title: "اختر فترة لا موسمًا فقط", text: "مواسم كاملة أو نوافذ زراعية 4 أشهر (أكتوبر–يناير، فبراير–مايو، يونيو–سبتمبر)؛ والمدى المخصص يكتشف موسمه السائد ويرشّح الفئات تلقائيًا." },
          { title: "اختر المستوى ثم الخوارزمية", text: "المستوى الأول لخريطة غطاء موثوقة، والثاني لتفاصيل المحاصيل الموسمية — 9 خوارزميات موجّهة وK-Means والمسح الفوري." },
          { title: "قارن الخوارزميات بعدل", text: "جدول الدوري يدرّب جميع الخوارزميات الموجّهة على نفس تقسيم نفس النقاط ويرتّبها بالدقة الكلية المقاسة." }
        ]
      },
      steps: {
        title: "من المدار إلى الفدان في أربع خطوات",
        items: [
          { title: "أنشئ حسابًا", text: "سجّل بياناتك أو افتح الحساب التجريبي للتجول. الحسابات وسجل التشغيل محفوظة على الخادم." },
          { title: "ارسم أو ارفع منطقة دراسة", text: "استخدم حدود برج العرب المدمجة، أو ارسم مستطيلًا/مضلعًا، أو اكتب إحداثيات، أو ارفع ملف شكل / GeoJSON." },
          { title: "اختر المستوى والفترة والخوارزمية", text: "غطاء أرض أو محاصيل؛ فترة مسبقة أو مدى مخصص؛ واحدة من إحدى عشرة خوارزمية مع معاملاتها." },
          { title: "اقرأ الخريطة والأرقام", text: "الفدان لكل فئة، والدقة من النقاط المحتجزة، ومصفوفة الالتباس، وتصدير CSV وGeoTIFF." }
        ]
      },
      cta: {
        title: "صنّف منطقتك بنفسك",
        text: "جرّبه مجانًا بالحساب التجريبي — كل خوارزمية تعمل فعلًا على Earth Engine.",
        button: "أنشئ حسابًا", login: "لديّ حساب بالفعل"
      },
      aiNote: "أرقام الدقة المعروضة في أي موضع بالتطبيق مقاسة على طقم التحقق المحجوز (340 نقطة) — لا تُضبط يدويًا ولا تُضخّم."
    },

    login: {
      back: "رجوع", title: "أهلًا بعودتك", subtitle: "سجّل دخولك لتفتح مساحة العمل وسجل تشغيلك.",
      email: "البريد الإلكتروني", emailPh: "you@university.edu.eg", password: "كلمة المرور",
      submit: "تسجيل الدخول", alt: "أول مرة هنا؟", toSignup: "أنشئ حسابًا",
      required: "هذا الحقل مطلوب",
      error: { BAD_CREDENTIALS: "البريد أو كلمة المرور غير صحيحة.", STORAGE: "تعذّر الوصول إلى خدمة الحسابات. حاول مرة أخرى." },
      demoTitle: "حساب تجريبي", demoText: "تجوّل بالحساب الجاهز — لا يُحفظ شيء مما تشغّله.",
      demoEmail: "البريد", demoPassword: "كلمة المرور", demoButton: "افتح الحساب التجريبي"
    },
    signup: {
      back: "رجوع", title: "أنشئ حسابك", subtitle: "دقيقة واحدة وتصبح مساحة العمل لك.",
      name: "الاسم", namePh: "اسمك", org: "الجهة", orgPh: "شركة، كلية، جمعية…",
      email: "البريد الإلكتروني", emailPh: "you@university.edu.eg", password: "كلمة المرور", passwordHint: "10 أحرف على الأقل، و3 أنواع أحرف.",
      confirm: "تأكيد كلمة المرور", confirmPh: "أعد كتابة كلمة المرور",
      submit: "إنشاء الحساب", alt: "مسجل بالفعل؟", toLogin: "سجّل الدخول",
      error: {
        name: "من فضلك أخبرنا باسمك.", email: "هذا لا يبدو بريدًا إلكترونيًا صحيحًا.",
        password: "8 أحرف على الأقل.", confirm: "كلمتا المرور غير متطابقتين.",
        EMAIL_TAKEN: "هذا البريد مسجل بالفعل.", STORAGE: "تعذّر الوصول إلى خدمة الحسابات. حاول مرة أخرى."
      },
      note: "الحسابات تتطلب بريدًا موثّقًا. يُرسل رمز من 6 أرقام إلى بريدك، والحساب غير الموثّق لا يستطيع الدخول."
    },

    ws: {
      title: "مساحة العمل",
      subtitle: "اختر المستوى والفترة والخوارزمية — تتبعها الخريطة والأرقام.",
      previewBadge: "وضع المعاينة",
      liveBadge: "Earth Engine مباشر",
      previewText: "هذا النشر بلا مفتاح Earth Engine: تعرض الخريطة نمطًا توضيحيًا لا تصنيفًا حقيقيًا. كل شيء آخر يعمل كما هو تمامًا.",
      level: {
        title: "مستوى التصنيف",
        general: "غطاء الأرض",
        generalSub: "4 فئات",
        crops: "المحاصيل",
        cropsSub: "موسمي",
        hint: "يُدرَّب المستويان على أطقم البروفيسور (455 تدريب / 340 تحقق). غطاء الأرض هو المستوى الموثوق؛ والمحاصيل تعرض دقتها الموسمية المقاسة فعلًا — التداخل الطيفي بين المحاصيل كبير، فاقرأ لوحة الدقة دائمًا.",
        generalHint: "مياه · عمران · أرض بور · أراضٍ زراعية — المستوى صاحب أقوى دقة مقاسة (86.1٪ مقاسة).",
        cropsHint: "فئات المحاصيل الإحدى عشرة من طقم العينات، مُرشَّحة موسميًا بصرامة."
      },
      season: {
        title: "الفترة",
        winter: "الشتوية",
        early_winter: "بداية الشتاء",
        late_winter: "آخر الشتاء",
        summer: "الصيفية",
        summer_peak: "ذروة الصيف",
        full: "سنة كاملة",
        year: "السنة",
        period: "المشاهد: {from} ← {to}",
        custom: "مدى مخصص",
        customFrom: "من", customTo: "إلى", customApply: "تطبيق المدى", customClear: "عودة إلى الفترات الجاهزة",
        detected: "الموسم المكتشف: {family}",
        badgeActive: "{n} فئات نشطة · {points} نقطة",
        badgeExcluded: "خارج الموسم: {classes}",
        fullNote: "فترة السنة الكاملة متاحة لمستوى غطاء الأرض فقط — لا تجتمع شتوية وصيفية في نموذج واحد أبدًا.",
        months: { winter: "نوفمبر–أبريل", early_winter: "أكتوبر–يناير", late_winter: "فبراير–مايو", summer: "مايو–أكتوبر", summer_peak: "يونيو–سبتمبر", full: "يناير–ديسمبر" },
        family: { winter: "شتوية", summer: "صيفية", full: "سنة كاملة" },
        competing: "الفئات المتنافسة: {classes}"
      },
      studyArea: "منطقة الدراسة",
      tabs: { upload: "رفع", draw: "رسم", circle: "دائرة", bbox: "مربع" },
      upload: {
        drop: "أفلت ملف الشكل هنا", or: "أو", browse: "تصفح",
        hint: "‎.shp مع .dbf و.prj (+ .cpg / .shx)، أو .zip / .geojson يجمعها.",
        encoding: "ترميز النص", processing: "جارٍ قراءة ملف الشكل…", applied: "تم تطبيق منطقة الدراسة.",
        layer: "الطبقة", crs: "نظام الإحداثيات", crsLatLon: "WGS84 (خطوط الطول/العرض)", parcels: "القطع", features: "{n} عنصر",
        geometry: "أنواع الأشكال", area: "المساحة الكلية", fileTooBig: "أحد الملفات أكبر من 25 ميغابايت.", zipOnlyOne: "يجب أن يحتوي الـ.zip على ملف شكل واحد فقط."
      },
      sample: {
        button: "استخدم منطقة الدراسة المدمجة (برج العرب)",
        text: "برج العرب: {area} فدان، {vertices} رأسًا، مساحة جيوديسية."
      },
      draw: { hint: "انقر على الخريطة لإضافة الرؤوس. للإنهاء: انقر قرب الرأس الأول، أو انقر مرتين، أو اضغط Enter، أو زر إنهاء المنطقة. وEsc للإلغاء.", polygon: "رسم مضلع", rectangle: "رسم مستطيل", clear: "إلغاء", finish: "إنهاء المنطقة", first: "انقر قرب الرأس الأول، أو انقر مرتين، أو اضغط إنهاء المنطقة لإغلاق المضلع." },
      circle: { hint: "المركز ونصف القطر بالكيلومترات — تُبنى الدائرة جيوديسيًا.", lon: "خط طول المركز", lat: "دائرة عرض المركز", radius: "نصف القطر (كم)", apply: "بناء الدائرة" },
      bbox: { hint: "رأسان متقابلان للمربع بالدرجات.", minLon: "غربًا", minLat: "جنوبًا", maxLon: "شرقًا", maxLat: "شمالًا", apply: "بناء المربع" },
      aoi: {
        kinds: { draw: "منطقة مرسومة", circle: "منطقة دائرية", bbox: "منطقة مربعة", geojson: "منطقة GeoJSON" },
        total: "{feddan} فدان · {km2} كم²",
        perParcel: "{n} قطعة", clear: "مسح منطقة الدراسة", removePoint: "إزالة هذه النقطة",
        outlinesCapped: "يعرض الرسم {n} من {total} حدودًا على الخريطة."
      },
      invalidCoords: "هذه الإحداثيات خارج النطاق.", invalidRadius: "يجب أن يكون نصف القطر بين 0.01 و500 كم.",
      needAoi: "اختر منطقة دراسة أولًا.",
      algorithm: {
        title: "الخوارزمية",
        more: "ما الفرق بين الخوارزميات؟",
        rfTrees: "أشجار الغابة العشوائية", knnK: "جيران k-NN", kClusters: "عناقيد K-Means",
        mlpHidden: "وحدات الطبقة الخفية MLP", mlpEpochs: "دورات تدريب MLP",
        cloud: "حد الغيوم %"
      },
      samples: {
        title: "عينات التدريب",
        hint: "المدمج: أطقم البروفيسور المخصصة (455 تدريب / 340 تحقق، منطقة برج العرب) تدرّب كل عملية تشغيل. أضف نقاطك — 20 نقطة على الأقل على فئتين — لتتدرب عليها بدلًا منها.",
        class: "الفئة",
        pick: "اختر نقاطًا", stop: "إيقاف الاختيار", pickHint: "انقر على الخريطة لإضافة نقاط من فئة: {class}",
        upload: "رفع CSV", clear: "مسح",
        none: "لا نقاط يدوية — سيُدرَّب التشغيل على أطقم البروفيسور المخصصة (455 تدريب / 340 تحقق).",
        few: "{n} نقطة على {k} فئات — يلزم 20 نقطة على فئتين قبل أن تحل محل الطقم المدمج.",
        ok: "{n} نقطة على {k} فئات — نقاطك تحل محل الطقم المدمج.",
        unused: "هذه الخوارزمية تدرب نفسها: لا تُستخدم عينات.",
        loaded: "تم تحميل {n} عينة.", skipped: " تم تجاهل {n} صفوفًا.", inactive: "خارج الموسم",
        csvHint: "CSV مفصول بفاصلة أو بفاصلة منقوطة؛ الأعمدة lon/lat/class أو POINT_X/POINT_Y/ClassName — والفئة قد تكون الرمز (WHT) أو الرقم (1) أو الاسم (قمح).",
        groundTruth: "نقاط الحقيقة الأرضية", gtHint: "اعرض 795 نقطة مرجعية مدمجة على الخريطة، ملوّنة حسب الفئة (ممتلئة = تدريب، مفرّغة = تحقق محجوز).",
        roleTrain: "نقطة تدريب", roleValidation: "نقطة تحقق"
      },
      run: "شغّل التصنيف", running: "جارٍ التشغيل…",
      historyBtn: "السجل", compareBtn: "قارن الخوارزميات", leagueBtn: "دوري الدقة",
      map: {
        aria: "خريطة منطقة الدراسة",
        satellite: "قمر صناعي", streets: "شوارع", hybrid: "هجين", dark: "داكن",
        scene: { truecolor: "ألوان حقيقية", ndvi: "NDVI", ndwi: "NDWI" },
        opacity: "شفافية الطبقة",
        fit: "تكبير على المنطقة", fullscreen: "ملء الشاشة", latlon: "المؤشر: {lat}، {lon}",
        outline: "حدود منطقة الدراسة — شغّل تصنيفًا لتعبئتها.",
        overlay: "التصنيف", gt: "الحقيقة الأرضية", aoi: "حدود المنطقة",
        ab: "مقارنة A/B", abHint: "اسحب المقبض للمسح بين صورة القمر الصناعي والتصنيف.",
        reset: "عودة لمنطقة الدراسة", geojson: "GeoJSON",
        none: "بدون خريطة أساس", geojsonExport: "تصدير منطقة الدراسة (GeoJSON)", geojsonImport: "استيراد منطقة GeoJSON",
        inspectHint: "انقر في أي مكان على الخريطة لفحص ذلك البكسل (سلسلة NDVI للفترة المختارة)."
      },
      results: {
        title: "النتائج", empty: "شغّل تصنيفًا لترى الخريطة وجدول الفدان وتقرير الدقة.",
        run: "{algo} · {season} · {period}",
        level: "المستوى {level} — {name}",
        total: "المساحة الكلية", parcels: "القطع",
        oa: "الدقة الكلية", kappa: "Kappa", notComputed: "غير محسوبة",
        class: "الفئة", percent: "الحصة", pa: "PA (استرجاع)", ua: "UA (دقة)", f1: "F1",
        tableTitle: "الفئات", parcelsTitle: "القطع", parcel: "القطعة",
        cluster: "عنقود {n}", clusters: "عناقيد",
        confusionTitle: "مصفوفة الالتباس (الصفوف مرجع والأعمدة تنبؤ)",
        confusionHint: "اقرأ الصف: من بكسلات المرجع لهذه الفئة، الحصة المتنبأ بها في كل عمود.",
        dssTitle: "دعم القرار — استرشادي", dssHint: "أرقام تخطيطية استرشادية مصرية للفدان، وليست قياسات.",
        dssCrop: "المحصول", dssYield: "إنتاجية استرشادية (طن)", dssWater: "مياه استرشادية (م³)",
        dssTotalYield: "إجمالي الإنتاجية الاسترشادية", dssTotalWater: "إجمالي المياه الاسترشادية",
        clusters: "عناقيد", mode: "الوضع", modeLive: "Earth Engine", modePreview: "معاينة",
        export: "تصدير CSV", parcelsCsv: "CSV القطع", print: "طباعة التقرير", download: "GeoTIFF",
        png: "صورة مصنّفة (PNG)", pngHint: "تصدير خريطة مصنّفة جاهزة للنشر: المنطقة كاملة، مفتاح الخريطة الفعلي، بدون خريطة أساس",
        pngStitching: "جاري تركيب الصورة المصنّفة…", pngPreparing: "جارٍ تجهيز الخريطة الكاملة…", pngTiles: "جاري جلب مربّعات Earth Engine ({n} مربّعًا)…",
        pngNoTiles: "انتهت صلاحية الطبقة المصنّفة — أعد التصنيف ثم صدّر الصورة.",
        pngFailed: "فشل تصدير الصورة ({err}).",
        tifOk: "تم تنزيل GeoTIFF: {size} بدقة {scale} م/بكسل", tifFailed: "فشل تنزيل GeoTIFF ({err}).",
        printTitle: "TerraX — تقرير التصنيف",
        printIntro: "الخريطة المصنّفة كاملة، مساحات الفئات، ومصفوفة التحقق. مكدس خصائص دمج رادار Sentinel-1 + بصريات Sentinel-2.",
        geojsonOk: "تم تنزيل GeoJSON: {n} عنصرًا بمساحة {area} فدان", geojsonEmpty: "ارسم أو حمّل منطقة دراسة أولًا.",
        stageFetch: "جاري جلب صور Sentinel-2…", stageTrain: "جاري تدريب النموذج…", stageRender: "جاري إنتاج الخريطة…",
        fromCache: "معروض من الذاكرة المؤقتة", rerun: "إعادة تشغيل جديدة",
        confusionCaption: "تحقق على مستوى البكسل: {pixels} بكسل مأخوذة من {points} نقطة تحقق محجوزة ({split}).",
        confusionNoPoints: "تحقق على مستوى البكسل: {pixels} بكسل تحقق.",
        signatureTitle: "بصمات المرجع — {season}",
        signatureText: "متوسط NDVI والمدى 10–90% لكل فئة، مقاسة عند نقاط المرجع المدمجة.",
        insight: "الدقة المقاسة منخفضة عند هذا المستوى: تتداخل المحاصيل بقوة في إشارة Sentinel-2. انتقل لمستوى غطاء الأرض لخريطة موثوقة، أو أضف عينات خاصة بالمحاصيل.",
        trainingSet: "{source} — {train} تدريب · {val} تحقق ({split}) · {k} فئات",
        trainingSplitBuiltin: "أُزيلت 20 نقطة متطابقة", trainingSplitManual: "70/30 بالنقطة",
        confusionSplitBuiltin: "تقسيم البروفيسور المخصص تدريب/تحقق",
        fusionChip: "دمج Sentinel-1 رادار + Sentinel-2 بصري",
        fusionLine: "مكدس الخصائص: دمج رادار Sentinel-1 + بصريات Sentinel-2 — {bands} نطاقًا ({optical} بصري + {sar} راداري) · {s1} مشهد S1 / {s2} مشهد S2",
        fusionBands: "{n} نطاق",
        fusionOpticalOnly: "مكدس الخصائص: Sentinel-2 بصري فقط ({bands} نطاقًا)"
      },
      history: {
        title: "سجل التشغيل", close: "إغلاق", text: "كل عملية تشغيل مكتملة لهذا الحساب، الأحدث أولًا.",
        when: "الموعد", algo: "الخوارزمية", area: "منطقة الدراسة", mode: "الوضع", empty: "لا عمليات بعد — يمتلئ السجل وأنت تعمل.",
        open: "فتح", delete: "حذف", deleted: "تم حذف العملية.", error: "تعذّر تحميل تلك العملية.", loaded: "تمت استعادة العملية."
      },
      compare: {
        title: "قارن الخوارزميات", close: "إغلاق",
        computed: "OA {oa}% · κ {k} (مقاسة)",
        text: "اختر خوارزمية لتشغّلها الآن على نفس منطقة الدراسة والفترة والمستوى.",
        cols: { algo: "الخوارزمية", family: "العائلة", samples: "تحتاج عينات", accuracy: "الدقة", params: "المعاملات", choose: "تشغيل" }
      },
      league: {
        title: "دوري الدقة", hint: "جميع الخوارزميات الموجهة، تُدرَّب على نفس تقسيم نفس نقاط المرجع، وترتّب بالدقة الكلية المقاسة.",
        running: "جارٍ تدريب كل الخوارزميات على نفس التقسيم…", winner: "الأفضل", failed: "فشلت",
        loadBest: "اعرض الفائز على الخريطة",
        cols: { algo: "الخوارزمية", oa: "الدقة الكلية", kappa: "Kappa" }
      },
      gee: { checking: "جارٍ فحص Earth Engine…", live: "Earth Engine مباشر", preview: "وضع المعاينة", unsure: "تعذر التحقق من حالة Earth Engine" },
      ndvi: { title: "NDVI عند هذه النقطة", loading: "جارٍ تحميل سلسلة NDVI…", empty: "لا مشاهد خالية من السحب عند هذه النقطة في الفترة المختارة." },
    notes: {
      preview: "وضع المعاينة: نمط توضيحي، لا تصنيفًا حقيقيًا.",
      no_accuracy: "نقاط التحقق قليلة جدًا لقياس الدقة.",
      kmeans_no_accuracy: "K-Means غير موجّه: لا فئات ولا دقة.",
      instant_estimate: "مسح فوري: تقدير من إحصاءات المرجع المقاسة، لا نموذجًا مدرّبًا.",
      samples_far: "منطقة الدراسة بعيدة عن طقم العينات المدمج — تعامل مع النتيجة بحذر.",
      season_detected: "المدى المخصص يغطي الموسمين: استُخدم السائد، فتبقى الشتوية والصيفية مفصولتين.",
      weak_accuracy: "الدقة المقاسة منخفضة عند هذا المستوى: تتداخل المحاصيل بقوة في إشارة Sentinel-2.",
      builtin_training: "دُرِّب على أطقم البروفيسور المخصصة",
      manual_training: "دُرِّب على نقاطك المرفوعة"
    },
    },

    errors: {
      SHP_MISSING: "ملف .shp مطلوب (أو .zip يحتويه، أو .geojson).", ARCHIVE_UNSUPPORTED: "أرشيفات RAR/7z غير مدعومة. أعد ضغط ملفات الشكل بصيغة .zip، أو ارفع ملفات .shp/.shx/.dbf مباشرة.", DBF_MISSING: "ملف .dbf مطلوب (جدول الخصائص).",
      NO_POLYGONS: "لا مضلعات في ملف الشكل هذا.", NOT_SHAPEFILE: "هذا الملف ليس ملف شكل.",
      BAD_SHP: "تعذّرت قراءة ملف الشكل.", BAD_PRJ: "تعذّر تحليل .prj.", BAD_GEOJSON: "تعذّرت قراءة GeoJSON.",
      CSV_EMPTY: "ملف CSV فارغ.", CSV_COLUMNS: "يحتاج CSV أعمدة خط الطول ودائرة العرض والفئة.",
      ZIP_BROKEN: "تعذّرت قراءة ملف الـ.zip.", ZIP64: "أرشيفات ZIP64 غير مدعومة.", ZIP_UNSUPPORTED: "طريقة الضغط هذه غير مدعومة.",
      DBF_BROKEN: "تعذّرت قراءة ملف .dbf.", SHP_BROKEN: "تعذّرت قراءة ملف .shp.", PRJ_UNSUPPORTED: "الإسقاط في .prj غير مدعوم.",
      EMAIL_TAKEN: "هذا البريد مسجل بالفعل.", BAD_CREDENTIALS: "البريد أو كلمة المرور غير صحيحة.", STORAGE: "تعذّر الوصول إلى خدمة الحسابات. حاول مرة أخرى.",
      BAD_DBF: "تعذّرت قراءة .dbf.", PRJ_MISSING: "لا يوجد ملف .prj — سيُفترض WGS84.",
      UNSUPPORTED_CRS: "نظام الإحداثيات غير مدعوم.",
      BACKEND: "لم يجب الخادم. حاول مرة أخرى.", BACKEND_401: "سجّل دخولك من جديد.", BACKEND_429: "طلبات كثيرة — انتظر قليلًا.",
      BACKEND_500: "واجه الخادم خطأ. حاول مجددًا.", BACKEND_503: "خدمة التصنيف مشغولة — حاول بعد قليل.",
      BACKEND_TIMEOUT: "استغرقت العملية طويلًا. جرّب منطقة أصغر أو فترة أقصر.", BACKEND_BAD: "أجاب الخادم بنتيجة غير متوقعة.",
      gee_not_configured: "لم يُضبط Earth Engine على هذا الخادم — يبقى التطبيق في وضع المعاينة.",
      no_images: "لا مشاهد Sentinel-2 خالية من السحب في هذه الفترة — وسّع التواريخ أو ارفع حد الغيوم.",
      popup_blocked: "تم حظر نافذة التقرير — اسمح بالنوافذ المنبثقة لهذا الموقع.", bad_date_range: "المدى الزمني غير صالح.", too_few_samples: "نقاط العينات داخل الموسم قليلة جدًا لهذه الفترة.",
      mahalanobis_needs_samples: "تحتاج مسافة ماهالانوبيس بكسلات تدريب أكثر لكل فئة — أضف عينات أو اختر خوارزمية أخرى.",
      samples_outside_aoi: "لم تنتج أي نقطة عينة بكسلًا صالحًا — راجع الفترة أو حد الغيوم.",
      unknown_algorithm: "خوارزمية غير معروفة.", all_algorithms_failed: "فشلت كل الخوارزميات في التدريب على هذه النافذة.",
      scene_failed: "تعذّر تحميل طبقة المشهد.", ndvi_failed: "تعذّر تحميل سلسلة NDVI.",
      no_active_classes: "لا فئة نشطة لهذه الفترة.",
      run_failed: "تعذّر إكمال التصنيف. حاول مرة أخرى، أو جرّب منطقة أصغر / فترة أقصر.",
      memory_limit: "هذه المنطقة كبيرة جدًا للمعالجة بالتفصيل الكامل. جرّب منطقة أصغر أو فترة أقصر ثم شغّل من جديد.",
      gee_busy: "خدمة الأقمار الصناعية مشغولة الآن. انتظر قليلًا وحاول مرة أخرى.",
      thumb_failed: "تعذّر تجهيز صورة الخريطة. حاول مرة أخرى."
    },
    warns: {
      reprojected: "أُعيدت الإسقاط من {src} إلى WGS84.", prjMissing: "لا يوجد .prj — افتُرض WGS84.",
      cpgMismatch: "ترميزا .cpg و.dbf مختلفان؛ سيُعتمد .cpg.", otherLayers: "طبقات أخرى بالداخل: {names}"
    },

    algo: {
      title: "الخوارزميات",
      subtitle: "إحدى عشرة طريقة لتحويل حزمة صفات واحدة إلى خريطة — كلها تُدرَّب على نقاط البروفيسور الـ455 وتُقاس على نقاط التحقق الـ340 المحجوزة.",
      cta: "افتح مساحة العمل",
      group: { supervised: "موجهة", unsupervised: "غير موجّهة", knowledge: "معرفية" },
      groupText: {
        supervised: "يُضبَّط نموذج على نقاط التدريب الـ455 ثم يُطبَّق على كل بكسل. وتُقاس الدقة على نقاط التحقق الـ340 المحجوزة.",
        unsupervised: "تُجمَّع البكسلات بالتشابه الطيفي وحده — بلا فئات وبلا دقة: خريطة بنية.",
        knowledge: "بلا تدريب إطلاقًا: تُطابَق البكسلات مع إحصاءات الفئات المقاسة عند نقاط المرجع."
      },
      labels: { needs: "تحتاج عينات", accuracy: "الدقة", params: "المعاملات", yes: "نعم", no: "لا", none: "—", measured: "مقاسة", fixed: "ثابتة" },
      names: {
        rf: "الغابة العشوائية", svm: "آلة المتجهات الداعمة (RBF)", cart: "شجرة قرار CART", gtb: "تعزيز الأشجار التدرجي",
        nb: "بايز السذج", mlp: "شبكة عصبية (MLP)", knn: "أقرب الجيران k",
        mindist_e: "أدنى مسافة (إقليدية)", mindist_m: "أدنى مسافة (ماهالانوبيس)",
        kmeans: "تجميع K-Means", signature: "المسح الفوري"
      },
      text: {
        rf: "مجموعة أشجار قرار، كل شجرة تُضبَّط على شريحة عشوائية من بكسلات التدريب؛ والفئة صاحبة الأصوات أكثر تفوز بالبكسل. متينة ومتوازية، وهي الأقوى دومًا على طقم المرجع.",
        svm: "آلة متجهات داعمة بنواة RBF: ترسم أفضل حد فاصل بين الفئات في فضاء الصفات. حساسة لسلّم الصفات، فتتفوق على النطاقات المُفككة الارتباط.",
        cart: "شجرة قرار واحدة قابلة للقراءة: كل تفرّع عتبة على نطاق واحد يمكنك قراءته وشرحه — الخيار الأمين حين يجب الدفاع عن الخريطة سطرًا سطرًا.",
        gtb: "أشجار ضحلة معزّقة تُبنى تباعًا، كل واحدة تصحح أخطاء سابقتها. غالبًا أقرب منافس للغابة العشوائية على الأطقم الصغيرة.",
        nb: "بايز السذج الغاوسي: يفترض لكل فئة ونطاق توزيعًا طبيعيًا مستقلًا — سريع وبسيط، وخط أساس مفيد لما تستطيع النطاقات وحدها تفسيره.",
        mlp: "شبكة عصبية بطبقة خفية واحدة تُدرَّب على الخادم ثم تُعاد حسبة كل بكسل داخل Earth Engine كجبر نطاقات — نفس الشبكة ونفس النتيجة على مقياس كوكبي.",
        knn: "تُسمّى البكسلة بفئة أغلبية جيرانها التدريبيين الأقرب في فضاء الصفات. مع 455 نقطة تدريب يتصرف كذاكرة محلية للحقول.",
        mindist_e: "ينضم كل بكسل للفئة الأقرب متوسطًا بمسافة إقليدية — مصنّف أقرب المتوسطات الكلاسيكي، شفاف وسريع.",
        mindist_m: "نفس فكرة أقرب المتوسطات، لكن المسافات تُوزن بتغاير بيانات التدريب فيتوقف هيمنة النطاقات المترابطة. يعمل على نطاقات الخلاصة التسعة المُفككة.",
        kmeans: "تُجمَّع البكسلات في k مجموعات طيفية بلا فئات إطلاقًا — الخريطة التي تريدها حين تحتاج بنية لا أسماء.",
        signature: "بلا تدريب: تُقيَّم كل بكسلة مقابل متوسطات وانحرافات الفئات المقاسة عند نقاط المرجع المدمجة بمسافة غاوسية ساذجة. تقدير فوري، موسوم بذلك بوضوح."
      },
      protocol: {
        title: "خط الأنابيب خلف كل تشغيلة",
        items: [
          { title: "حزمة صفات لكل بكسل", text: "لكل بكسل يركّب المحرك وسائط شهرية لـNDVI وNDWI وNDMI للفترة، وإحصاءات NDVI (p10 والوسيط وp90 والمتوسط والانحراف)، ووسائط B4/B8/B11/B12 — من 21 إلى 45 نطاقًا حسب النافذة." },
          { title: "قناع السحب", text: "تُستبعد بكسلات تصنيف المشهد في Sentinel-2 L2A الموسومة كسحب أو ظل أو سحك قبل أي تجميع؛ وسقف نسبة الغيوم بيدك." },
          { title: "الترشيح الموسمي للفئات", text: "عائلة موسم الفترة تقرر قائمة الفئات: نوافذ الشتاء تُبقي 9 فئات شتوية، ونوافذ الصيف 8 صيفية — لا تدخل محصول خارج موسمه نموذجًا أبدًا." },
          { title: "التدريب على نقاط المرجع", text: "تُؤخذ الصفات عند النقاط المعنونة (منطقة الدراسة مع منطقة العينات)، نحو 7 بكسلات لكل نقطة، وتحدد أطقم البروفيسور الجهة: بكسلات نقطة التدريب للتدريب وبكسلات نقطة التحقق للاختبار، مع بقاء كل بكسلات النقطة في الجهة نفسها." },
          { title: "دقة مقاسة", text: "تُحسب OA وKappa وPA/UA/F1 لكل فئة على نقاط التحقق المحجوزة وحدها — الأرقام على الشاشة قياسات لا توقعات." }
        ]
      }
    },

    upload: {
      title: "رفع البيانات", subtitle: "جهّز بياناتك هنا ثم افتح مساحة العمل وكل شيء في مكانه.",
      shpTitle: "ملف شكل / GeoJSON لمنطقة الدراسة", shpText: "المضلعات التي تريد تصنيفها — قطع أو قرية أو منطقة ري.",
      csvTitle: "CSV عينات التدريب", csvText: "نقاطك المعنونة. 20 نقطة على فئتين على الأقل تحل محل الطقم المرجعي المدمج.",
      template: "نزّل قالب CSV", open: "افتح مساحة العمل", summaryTitle: "جاهز للاستخدام",
      attributes: "معاينة الخصائص", rows: "أول {n} من {total} صفوف.", kept: "يبقى كل شيء على جهازك حتى تفتح مساحة العمل."
    },

    guide: {
      title: "الدليل", subtitle: "الطريق القصير من الصورة إلى جدول يمكن الدفاع عنه.",
      stepsTitle: "خطوة بخطوة", faqTitle: "أسئلة متكررة",
      steps: [
        { title: "أنشئ حسابًا أو افتح التجريبي", text: "يطلب التسجيل اسمًا وبريدًا وكلمة مرور (8 أحرف فأكثر). والحساب التجريبي لا يطلب شيئًا." },
        { title: "اختر مستوى التصنيف", text: "المستوى الأول — غطاء الأرض (مياه، عمران، أرض بور، أراضٍ زراعية) هو الموثوق. والمستوى الثاني — المحاصيل يضيف فئات المرجع الإحدى عشرة، مُرشَّحة موسميًا، بدقتها المقاسة الحقيقية." },
        { title: "اختر الفترة", text: "موسم كامل (نوفمبر–أبريل أو مايو–أكتوبر)، أو نافذة 4 أشهر (أكتوبر–يناير، فبراير–مايو، يونيو–سبتمبر)، أو مدى مخصص يُكتشف موسمه السائد وتتبعه قائمة الفئات." },
        { title: "حدّد منطقة الدراسة", text: "حدود برج العرب المدمجة، أو مستطيل/مضلع مرسوم، أو دائرة/مربع بالإحداثيات، أو ملف شكل / GeoJSON مرفوع." },
        { title: "شغّل وقارن", text: "شغّل خوارزمية واحدة، ثم افتح دوري الدقة لتدريب جميع الخوارزميات الموجهة على نفس التقسيم وترتيبها بالدقة الكلية المقاسة." },
        { title: "صدّر", text: "جدول الفئات CSV، والنطاق المصنّف GeoTIFF، والتقرير كاملًا عبر عرض الطباعة." }
      ],
      faq: [
        { q: "من أين تأتي نقاط التدريب؟", a: "أطقم البروفيسور المخصصة: 455 نقطة تدريب و340 نقطة تحقق منفصلة تمامًا في منطقة برج العرب، مدمجة في المحرك. ارفع CSV خاصًا بك (20 نقطة على فئتين فأكثر) لتتدرب على بياناتك بدلًا منها." },
        { q: "لماذا مستويان للتصنيف؟", a: "يفصل طقم المرجع المياه والعمران والأرض البور والأراضي الزراعية بموثوقية (86.1٪ مقاسة)، بينما تتداخل المحاصيل بقوة في إشارة Sentinel-2. المستوى الأول يمنحك الخريطة الموثوقة، والثاني يمنح التفصيل الموسمي بدقته الصادقة." },
        { q: "لماذا تختفي بعض الفئات في بعض الفترات؟", a: "لا تجتمع شتوية وصيفية في نموذج واحد: نوافذ الشتاء تستبعد الذرة والعنب (يبقى 370 تدريب / 279 تحقق)، ونوافذ الصيف تستبعد القمح والبنجر والبطاطس (يبقى 315 تدريب / 247 تحقق). ويعرض شريط في مساحة العمل الفئات النشطة والمستبعدة دومًا." },
        { q: "كيف تُقاس الدقة؟", a: "تحدد أطقم البروفيسور المخصصة الجهة: 455 نقطة تدريب للتدريب و340 نقطة تحقق منفصلة للاختبار، بتجميع يُبقي بكسلات النقطة الواحدة في الجهة نفسها. وكل رقم دقة في التطبيق يأتي من نقاط التحقق المحجوزة وحدها." },
        { q: "أي خوارزمية أستخدم؟", a: "الغابة العشوائية أأمن اختيار افتراضي. ودوري الدقة يدرّب الخوارزميات الموجهة التسع على نفس التقسيم ويرتبها — جرّبه قبل كتابة التقرير." },
        { q: "ما المسح الفوري؟", a: "تقدير بلا تدريب: تُقيَّم كل بكسلة مقابل إحصاءات الفئات المقاسة عند نقاط المرجع. فوري، وموسوم بوضوح بأنه تقدير، ومفيد كنظرة أولى." },
        { q: "هل أرقام الإنتاجية والمياه قياسات؟", a: "لا — أرقام تخطيطية استرشادية مصرية للفدان، موسومة بذلك في كل موضع تظهر فيه." }
      ],
      limitsTitle: "ما الحقيقي وما ليس حقيقيًا",
      limits: {
        real: { title: "تصنيف حي", text: "مع ضبط مفتاح Earth Engine، كل تشغيلة تصنيف حقيقي: تجميعات حقيقية وتدريب حقيقي ودقة مقاسة فعلًا." },
        preview: { title: "وضع المعاينة", text: "بلا المفتاح، تعرض الخريطة نمطًا توضيحيًا ليبقى الواجهة قابلة للاستكشاف؛ ولا يُصنَّف شيء فعليًا." },
        demo: { title: "الحساب التجريبي", text: "حساب جاهز بنفس خط الأنابيب. يُحفظ سجل التشغيل على الخادم للحسابات المسجلة." }
      }
    },

    report: {
      title: "TerraX — تقرير التصنيف",
      studyArea: "منطقة الدراسة", period: "الفترة", algorithm: "الخوارزمية", level: "المستوى",
      params: "المعاملات", generated: "تاريخ الإنشاء",
      disclaimer: "المساحات جيوديسية (WGS84). الدقة مقاسة على نقاط التحقق الـ340 المحجوزة. وأرقام الإنتاجية والمياه قيم تخطيطية استرشادية لا قياسات."
    },

    tx: {
      tagline: "أرض أذكى. زراعة أذكى.",
      project: "TerraX — مشروع التخرج",
      homeHonestTitle: "مبني على نقاط ميدانية حقيقية",
      homeHonestText: "نقاط تدريب عددها 455 نقطة، ونقاط تحقق محجوبة تمامًا عددها 340 نقطة (أُزيلت 20 نقطة متداخلة الإحداثيات). الدقة الكلية لغطاء الأرض 86.1% (كابا 0.721). دقة نوع المحصول أقل — وننشرها كما قِيست دون تضخيم.",
      homeLevelsTitle: "مستويان وموسمان",
      homeLevelsText: "المستوى الأول — غطاء الأرض (4 فئات). المستوى الثاني — نوع المحصول: الشتاء يحتفظ بـ 9 فئات (370 تدريب / 279 تحقق)؛ والصيف يحتفظ بـ 8 فئات (315 / 247). لا يجتمع محصول شتوي وصيفي في نموذج واحد أبدًا.",
      homeAreaNote: "منطقة الدراسة المدمجة: برج العرب — 141,840.48 فدان.",
      aboutCrumb: "الرئيسية / عن المشروع",
      aboutTitle: "رؤية أوضح لكل فدان في برج العرب",
      aboutQuote: "نقيس بصدق: كل رقم دقة على هذه المنصة يأتي من نقاط لم يتدرب عليها النموذج أبدًا.",
      aboutV1T: "دقة صادقة", aboutV1: "نقاط التحقق محجوبة تمامًا؛ وأرقام دقة المحاصيل المنخفضة تُنشر ولا تُخفى.",
      aboutV2T: "العربية أولًا", aboutV2: "واجهة عربية كاملة من اليمين لليسار مع تقارير بالفدان أولًا، ومقابلة بالإنجليزية.",
      aboutV3T: "بيانات مفتوحة", aboutV3: "مبني على صور Sentinel-1 و Sentinel-2 المفتوحة والمُعالجة في Google Earth Engine.",
      aboutMethodTitle: "المنهجية — خط دمج البيانات",
      aboutSteps: "صور Sentinel-2 و Sentinel-1 الرادارية|قناع السحب (60% كحد أقصى)|مركّبات وسيطة شهرية|حزمة خصائص — 72 نطاقًا|التدريب على 455 نقطة|التحقق على 340 نقطة محجوبة|تقرير بالفدان أولًا",
      aboutAlgoTitle: "الخوارزميات وجدول الدقة المقاسة",
      aboutTeamTitle: "الفريق",
      aboutTeamText: "اثنا عشر عضوًا في مشروع التخرج يبنون TerraX معًا.", aboutMembers: "حسن يحيى حسن~قائد تقني ومسؤول التكامل|دنيا كرم عبد الكريم~نمذجة التفاعل|يوسف محمد عبد الله~نمذجة التفاعل|عمر بدر كامل~مخطط الفئات|علي محمود إبراهيم~عضو فريق|نور الدين عماد محمود~النمذجة المعتمدة على البيانات|مروان أحمد فتحي~نمذجة البيانات|مروان محمد مصطفى~عضو فريق|يوسف محمد زمزم~عضو فريق|عمر أشرف عزت~عضو فريق|علي عبد المنعم علي~عضو فريق|حسن عبد الله عبد الله~عضو فريق",
      aboutSupTitle: "مشرفا المشروع", aboutSupRole: "مشرف المشروع", aboutSup1: "د. محمد الأدهم", aboutSup2: "د. عمرو إبراهيم",
      helpEyebrow: "مركز المساعدة",
      helpTitle: "كيف يمكننا مساعدتك؟",
      helpSearchPh: "ابحث في الدليل…",
      helpTopicsTitle: "الموضوعات",
      helpStepsTitle: "خطوة بخطوة",
      helpFaqTitle: "الأسئلة الشائعة",
      helpTransTitle: "الشفافية — ماذا تعني النتيجة",
      helpTalkTitle: "تحدث إلى الفريق",
      helpTalkText: "عندك سؤال عن تشغيل أو رقم؟ أحضر تفاصيل التشغيل من سجلك واسأل فريق المشروع.",
      setTitle: "الإعدادات",
      setProfile: "الملف الشخصي", setPrefs: "التفضيلات", setDefaults: "إعدادات التحليل الافتراضية", setMap: "الخريطة", setNotif: "الإشعارات", setData: "بياناتك",
      setName: "الاسم الكامل", setRole: "الدور", setInst: "الجهة", setEmail: "البريد الإلكتروني",
      setLang: "اللغة", setUnit: "وحدة المساحة", setTheme: "المظهر", setThemeLight: "فاتح", setThemeDark: "مساحة عمل داكنة",
      setAlgo: "الخوارزمية الافتراضية", setTrees: "عدد أشجار الغابة العشوائية", setCloud: "أقصى نسبة سحب (%)",
      setBase: "خريطة الأساس الافتراضية", setOpacity: "عتامة الطبقة الافتراضية",
      setN1: "انتهاء التشغيل", setN2: "نتائج جديدة لجدول الدقة", setN3: "أخبار المشروع",
      setExport: "تصدير كل شيء", setDelete: "حذف سجل التشغيلات", setLogout: "تسجيل الخروج",
      setSave: "حفظ الإعدادات", setSaved: "تم حفظ الإعدادات.",
      authWelcome: "أهلًا بعودتك", authStarted: "ابدأ الآن",
      authForgot: "نسيت كلمة المرور؟", authKeep: "ابقني مسجلًا",
      authOr: "أو", authTerms: "أوافق على شروط المشروع وملاحظة الخصوصية.",
      authRole: "الدور", authLang: "اللغة",
      authx: {
        verifyTitle: "تحقق من بريدك الإلكتروني", verifyText: "أرسلنا رمزًا من 6 أرقام إلى {email}. أدخله لتفعيل حسابك — بلا رمز لا يوجد دخول.",
        code: "رمز التحقق", verifyBtn: "تحقق وادخل", resend: "إعادة إرسال الرمز", resendIn: "إعادة الإرسال بعد {s} ثانية",
        codeSent: "تم إرسال رمز جديد.", expires: "ينتهي الرمز خلال 10 دقائق.",
        google: "المتابعة باستخدام Google", orVerified: "بريد موثّق فقط — بريد جهة عمل/جامعة أو بريد شخصي تملكه فعلًا.",
        emailOrg: "تم التعرف على بريد جهة/منظمة.", emailPersonal: "تم التعرف على بريد شخصي — رمز التحقق مطلوب.",
        pwLength: "10 أحرف على الأقل", pwClasses: "3 من: صغير، كبير، رقم، رمز", pwCommon: "ليست كلمة شائعة ولا تحتوي اسمك/بريدك",
        strengthWeak: "ضعيفة", strengthFair: "متوسطة", strengthStrong: "قوية",
        errEMAIL_FORMAT: "أدخل بريدًا إلكترونيًا صحيحًا.", errEMAIL_DISPOSABLE: "البريد المؤقت/الوهمي غير مسموح به.",
        errEMAIL_BLOCKED_DOMAIN: "نطاق البريد هذا غير مسموح به.", errEMAIL_NO_MX: "هذا النطاق لا يستقبل البريد (لا يوجد خادم بريد). استخدم بريدًا حقيقيًا تملكه.",
        errEMAIL_DNS_RETRY: "تعذّر التحقق من النطاق الآن. راجع العنوان وحاول مرة أخرى.",
        errEMAIL_NOT_VERIFIED: "هذا الحساب غير موثّق بعد. أدخل الرمز المرسل إلى بريدك.",
        errEMAIL_DOMAIN_INVALID: "نطاق بريد هذا الحساب غير صالح، لذلك تم منع الدخول.",
        errEMAIL_SENDER_NOT_CONFIGURED: "خدمة إرسال رموز التحقق غير مهيأة على الخادم بعد، فإنشاء الحسابات متوقف مؤقتًا. استخدم الحساب التجريبي أو Google.",
        errEMAIL_SEND_FAILED: "تعذّر إرسال بريد التحقق. حاول بعد قليل.",
        errEMAIL_VERIFICATION_REQUIRED: "الحسابات تحتاج بريدًا موثّقًا على الخادم. اتصل بالإنترنت ووثّق بريدك.",
        errCODE_INVALID: "رمز التحقق غير صحيح.", errCODE_EXPIRED: "انتهت صلاحية الرمز. اطلب رمزًا جديدًا.",
        errCODE_ATTEMPTS_EXCEEDED: "محاولات خاطئة كثيرة. اطلب رمزًا جديدًا.",
        errACCOUNT_LOCKED: "محاولات فاشلة كثيرة. حاول بعد 15 دقيقة.",
        errRATE_LIMITED: "محاولات كثيرة. انتظر قليلًا وحاول مرة أخرى.",
        errGOOGLE_TOKEN_INVALID: "تعذّر التحقق من تسجيل دخول Google.", errGOOGLE_EMAIL_UNVERIFIED: "بريد Google الخاص بك غير موثّق.",
        errGOOGLE_NOT_CONFIGURED: "تسجيل دخول Google غير مهيأ بعد.",
        errPASSWORD_WEAK: "كلمة المرور ضعيفة — اتبع القائمة بالأسفل.", errORG: "اسم الجهة طويل أو غير صالح.",
        verifiedBadge: "موثّق", orgBadge: "جهة/منظمة", personalBadge: "شخصي",
        chatTitle: "مساعد TerraX", chatSub: "يعرف حسابك وتشغيلاتك", chatPh: "اسأل عن تشغيلاتك أو الدقة أو التصدير…",
        chatSend: "إرسال", chatHello: "أهلًا {name} — اسألني عن تشغيلاتك المحفوظة أو الدقة أو المواسم أو أي حاجة في TerraX.",
        chatLogin: "سجّل دخولك (أو استخدم الحساب التجريبي) عشان أقدر أقرأ حسابك وأساعدك.",
        chatNotConfigured: "المساعد غير مهيأ على الخادم بعد (GROQ_API_KEY غير موجود).",
        chatError: "المساعد مقدرش يرد دلوقتي. جرّب بعد شوية.",
        chatChip1: "لخّص آخر تشغيل ليا", chatChip2: "ليه دقة المحاصيل قليلة؟", chatChip3: "إزاي أصدّر GeoTIFF؟"
      }
    },
    tx2: {
      heroTitleA: "خرائط محاصيل برج العرب، مقاسة",
      heroTitleFeddan: "بالفدان.",
      heroCta: "ابدأ التصنيف",
      heroHow: "كيف يعمل",
      heroStatAlgo: "خوارزمية",
      heroStatRes: "دقة Sentinel",
      heroStatClasses: "فئة غطاء أرض ومحصول",
      classCitrus: "موالح",
      classSugarBeet: "بنجر السكر",
      classWheat: "قمح",
      step1Title: "ارسم أو ارفع منطقة",
      step1Text: "Shapefile أو GeoJSON أو مضلع مرسوم أو حدود برج العرب المدمجة.",
      step2Title: "اختر المستوى والموسم",
      step2Text: "غطاء أرض طوال العام، أو نوع محصول موسمي لنوافذ الشتاء والصيف.",
      step3Title: "اختر خوارزمية",
      step3Text: "Random Forest وSVM وGradient Boosting وثماني خوارزميات أخرى — أو قارنها كلها.",
      step4Title: "اقرأ الخريطة والأرقام",
      step4Text: "كل فئة بالفدان، مع دقة مقاسة وتقرير قابل للطباعة.",
      fieldPoint1: "455 نقطة تدريب · 340 نقطة تحقق",
      fieldPoint2: "منفصلة تمامًا — أُزيلت 20 نقطة متداخلة",
      fieldPoint3: "المساحة بالفدان والهكتار وكم²",
      oaLabel: "الدقة الكلية",
      outputsSub: "تشغيل واحد يعطيك الخريطة وجدول الفدان والدقة المقاسة وأرقام القرار خلفها.",
      outputMap: "خريطة التصنيف",
      outputFeddan: "تقرير الفدان",
      outputAccuracy: "تقرير الدقة",
      outputDss: "دعم القرار",
      outputExports: "التصدير",
      classVegetables: "خضروات",
      outputMapKicker: "المخرج 01",
      outputMapText: "كل بكسل ملوّن حسب الفئة فوق خريطة القمر الصناعي، مع مفتاح يمكنك النقر عليه لعزل فئة واحدة وشريط A/B لمقارنة تشغيلين.",
      outputMapPoint1: "عروض مشهد بالألوان الحقيقية وNDVI وNDWI",
      outputMapPoint2: "GeoTIFF بدقة 10 م لأعمال GIS",
      openWorkspace: "افتح مساحة العمل",
      levelAllYear: "طوال العام",
      levelLandCover: "غطاء الأرض",
      classAgriculture: "زراعة",
      classUrban: "عمران",
      classWater: "مياه",
      classBareLand: "أرض بور",
      levelWinterWindow: "نوفمبر – أبريل",
      levelWinter: "محاصيل الشتاء",
      classPotato: "بطاطس",
      levelSummerWindow: "مايو – أكتوبر",
      levelSummer: "محاصيل الصيف",
      classMaize: "ذرة",
      classMedicinal: "نباتات طبية",
      perRun: "لكل تشغيل",
      perRunSub: "تُقاس على منطقتك",
      bandTraining: "نقطة تدريب",
      bandValidation: "نقطة تحقق",
      bandAlgorithms: "خوارزمية للمقارنة",
      bandFeddan: "فدان في كم²",
      feddanMapped: "فدان مرسوم في برج العرب",
      resultsWinterCrops: "محاصيل الشتاء",
      locatedToast: "تم تحديد الموقع",
      locatedToastSub: "قرّبت الخريطة إلى برج العرب، الإسكندرية",
      legendTitle: "المفتاح",
      insightText: "الموالح (13.8٪) وبنجر السكر (9.5٪) يتصدران محاصيل الشتاء. دقة نوع المحصول منخفضة — راجع مستوى غطاء الأرض قبل اتخاذ قرار.",
      low: "⚠ منخفضة",
      scenes: "مشهد",
      trainValidate: "نقاط تدريب / تحقق",
      helpTitleA: "كيف يمكننا",
      helpTitleB: "مساعدتك؟",
      popularUpload: "رفع Shapefile",
      popularAccuracy: "لماذا دقة المحاصيل منخفضة؟",
      popularExport: "تصدير GeoTIFF",
      popularFeddan: "الفدان مقابل كم²",
      topicStart: "البداية",
      topicStartText: "أنشئ حسابًا أو افتح التجريبي وشغّل أول تصنيف في أقل من عشر دقائق.",
      articles: "مقال",
      topicAreas: "مناطق الدراسة والرفع",
      topicAreasText: "Shapefiles وGeoJSON وأدوات الرسم وحدود برج العرب المدمجة.",
      topicLevels: "المستويات والمواسم",
      topicLevelsText: "غطاء الأرض مقابل نوع المحصول، نوافذ الشتاء والصيف، ونطاقات تاريخ مخصصة.",
      topicAlgorithms: "الخوارزميات",
      topicAlgorithmsText: "ماذا تفعل كل خوارزمية من الإحدى عشرة، ومعاملاتها، ومتى تستخدمها.",
      topicAccuracy: "الدقة والتقارير",
      topicAccuracyText: "الدقة الكلية وكابا وF1 ومصفوفة الالتباس — مشروحة ببساطة.",
      topicAccount: "الحساب والبيانات",
      topicAccountText: "سجل التشغيلات والتصدير واللغة والوحدات وما نخزّنه على الخادم.",
      talkEmail: "راسلنا بالبريد",
      talkEmailText: "أسئلة عن الطريقة أو البيانات أو حسابك.",
      talkBug: "أبلغ عن خطأ",
      talkBugText: "شيء يبدو غير صحيح على الخريطة أو في تقرير.",
      openReport: "افتح تقريرًا ←",
      talkTour: "شاهد الجولة",
      talkTourText: "جولة من 3 دقائق في مساحة العمل.",
      playVideo: "تشغيل الفيديو ←",
      roleStudent: "طالب",
      roleResearcher: "باحث",
      roleGis: "محلل GIS",
      roleAgri: "مهندس زراعي",
      roleOther: "أخرى",
      unitFeddan: "فدان",
      unitHa: "هكتار",
      themeSystem: "حسب النظام",
      themeLight: "فاتح",
      themeDark: "داكن",
      levelCropType: "نوع المحصول",
      seasonWinter: "شتاء",
      seasonSummer: "صيف",
      seasonFullYear: "عام كامل",
      basemapSatellite: "قمر صناعي",
      basemapHybrid: "هجين",
      basemapStreets: "شوارع",
      basemapDark: "داكن",
      basemapNone: "بدون",
      unsaved: "تغييران لم يُحفظا بعد — مستوى نوع المحصول، غطاء سحابي 60٪.",
      footerLeague: "دوري الدقة",
      footerHistory: "سجل التشغيلات",
      footerTeam: "الفريق",
      footerMethod: "الطريقة",
      footerCredits: "الاعتمادات",
      footerGuide: "الدليل",
      footerFaq: "الأسئلة الشائعة",
      footerContact: "اتصل بنا",
      brand: {
        name: "TerraX — تيرا إكس",
        tagline: "ذكاء اصطناعي لخرائط الأرض والمحاصيل",
        slogan: "أرض أذكى. زراعة أذكى.",
        pillars: [
          "تصنيف المحاصيل",
          "خرائط غطاء الأرض",
          "الزراعة الدقيقة",
          "الرصد البيئي"
        ],
        demoUser: "مستخدم تجريبي",
        demoInitials: "م ت — حساب تجريبي",
        langToggle: "العربية"
      },
      nav: {
        home: "الرئيسية",
        workspace: "مساحة العمل",
        about: "عن المشروع",
        help: "المساعدة",
        settings: "الإعدادات",
        getStarted: "ابدأ الآن",
        signIn: "تسجيل الدخول",
        account: "الحساب"
      },
      footer: {
        about: "TerraX — ذكاء اصطناعي لخرائط الأرض والمحاصيل. خرائط غطاء أرض ومحاصيل على مستويين لبرج العرب والأراضي الزراعية المصرية، مدرّبة على 455 نقطة ميدانية ومتحقَّقة على 340 نقطة محجوبة، ومقدَّمة بالفدان.",
        slogan: "أرض أذكى. زراعة أذكى.",
        productTitle: "المنتج",
        product: [
          "مساحة العمل",
          "جدول الدقة",
          "سجل التشغيلات",
          "الإعدادات"
        ],
        projectTitle: "المشروع",
        project: [
          "عن المشروع",
          "الفريق",
          "المنهجية",
          "الشكر والتقدير"
        ],
        helpTitle: "المساعدة",
        help: [
          "الدليل",
          "الأسئلة الشائعة",
          "تواصل معنا",
          "العربية"
        ],
        rights: "© TerraX (تيرا إكس) — مشروع تخرج، 2025–2026.",
        imagery: "الصور: كوبرنيكوس Sentinel-1 وSentinel-2 (وكالة الفضاء الأوروبية)، معالَجة على Google Earth Engine."
      },
      home: {
        badge: "صور Sentinel-1 وSentinel-2 · محرك Google Earth Engine · برج العرب",
        title: "خرائط محاصيل برج العرب، مقاسة بالفدان.",
        subtitle: "يصنّف TerraX صور Sentinel-1 وSentinel-2 على مستويين — خريطة غطاء أرض موثوقة وخريطة محاصيل مُرشَّحة موسميًا — مدرّبًا على نقاط البروفيسور الميدانية الـ455 ومقاسًا على 340 نقطة تحقق محجوبة تمامًا. ارسم منطقة دراسة أو ارفعها، واختر الموسم والخوارزمية، واقرأ النتيجة على الخريطة وفي الجدول.",
        ctaPrimary: "أنشئ حسابًا",
        ctaSecondary: "افتح الحساب التجريبي",
        stats: [
          {
            value: "11 خوارزمية",
            label: "خوارزمية للمقارنة"
          },
          {
            value: "10 أمتار",
            label: "حجم البكسل"
          },
          {
            value: "4 + 11 فئة",
            label: "فئة على مستويين"
          }
        ],
        floatLabel: "منطقة دراسة برج العرب",
        floatValue: "141,840.48 فدان",
        floatMeta: "595.73 كم² · مساحة جيوديسية (WGS84)",
        floatCta: "افتح في مساحة العمل",
        stepsEyebrow: "كيف يعمل",
        stepsTitle: "من المدار إلى الفدان في أربع خطوات",
        stepsSub: "نفس خط أنابيب محرك مشروع التخرج: دمج Sentinel-1 وSentinel-2، ومركّبات شهرية، وتقسيم البروفيسور المخصص للتدريب والتحقق.",
        steps: [
          {
            title: "ارسم منطقة أو ارفعها",
            text: "ارفع ملف شكل أو GeoJSON أو KML أو CSV، أو ارسم على الخريطة، أو ابدأ من حدود برج العرب المدمجة."
          },
          {
            title: "اختر المستوى والموسم",
            text: "غطاء الأرض لخريطة موثوقة، أو نوع المحصول للتفصيل الموسمي — شتاء أو صيف أو سنة كاملة أو مدى مخصص."
          },
          {
            title: "اختر خوارزمية",
            text: "واحدة من 11 طريقة، أو قارنها كلها على نفس النقاط في جدول الدقة."
          },
          {
            title: "اقرأ الخريطة والأرقام",
            text: "الفدان لكل فئة، والدقة المقاسة، ومصفوفة الالتباس، وتصدير CSV وGeoTIFF والطباعة."
          }
        ],
        honestyEyebrow: "الدقة، مقاسة فعلًا",
        honestyTitle: "مبني على نقاط ميدانية حقيقية، لا تخمينات",
        honestyText: "كل نموذج موجَّه يُدرَّب على أطقم البروفيسور الميدانية المخصصة ويُقاس على نقاط لم يرها أبدًا. الرقم القوي والرقم الضعيف يُنشران معًا، كما قِيسا تمامًا.",
        honestyPoints: [
          "455 نقطة تدريب · 340 نقطة تحقق محجوبة تمامًا",
          "أُزيلت 20 نقطة متداخلة الإحداثيات من جهة التحقق",
          "غطاء الأرض: دقة كلية 86.1٪ · كابا 0.721",
          "محاصيل الشتاء: 41.9٪ — تُنشر كما قِيست، دون أي تضخيم"
        ],
        honestyCta: "استكشف مساحة العمل",
        honestyCardLabel: "غطاء الأرض",
        honestyCardValue: "86.1٪",
        honestyCardMeta: "الدقة الكلية · كابا 0.721 · 340 نقطة محجوبة",
        outputsEyebrow: "ما تقدمه كل عملية تشغيل",
        outputsTitle: "أربعة مخرجات لكل منطقة دراسة",
        outputsTabs: [
          "خريطة التصنيف",
          "تقرير الفدان",
          "تقرير الدقة",
          "دعم القرار",
          "التصدير"
        ],
        outputs: [
          {
            kicker: "المخرج الأول",
            title: "خريطة التصنيف",
            text: "كل بكسل ملوّن حسب فئته فوق صورة القمر الصناعي، مع مفتاح خريطة قابل للنقر وتحكم في الشفافية وشريط مقارنة يمسح بين الصورة والتصنيف.",
            points: [
              "عروض القمر الصناعي وNDVI والتصنيف",
              "انقر أي قطعة لفحصها",
              "حصص مفتاح الخريطة تتحدث مع كل تشغيل"
            ],
            cta: "افتح مساحة العمل"
          },
          {
            kicker: "المخرج الثاني",
            title: "تقرير الفدان",
            text: "مساحة كل فئة بالفدان والهكتار والكم² والنسبة — لمنطقة الدراسة كاملة ولكل قطعة. الفدان 4,200 م²، والكيلومتر المربع 238.1 فدان.",
            points: [
              "بالفدان أولًا، ومساحات جيوديسية على WGS84",
              "مساحات لكل قطعة من الحدود المرفوعة",
              "رسم توزيع المحاصيل بجانب الخريطة"
            ],
            cta: "شاهد تقريرًا نموذجيًا"
          },
          {
            kicker: "المخرج الثالث",
            title: "تقرير الدقة",
            text: "الدقة الكلية وكابا ودرجات المنتج والمستخدم وF1 لكل فئة من نقاط التحقق المحجوبة، مع مصفوفة الالتباس كاملة.",
            points: [
              "مقاسة على 340 نقطة محجوبة",
              "درجات المحاصيل المنخفضة تُعلَّم ولا تُخفى",
              "مصفوفة الالتباس تُظهر ما يختلط بماذا"
            ],
            cta: "كيف تُقاس الدقة"
          },
          {
            kicker: "المخرج الرابع",
            title: "دعم القرار",
            text: "للفئات المحصولية: أرقام إنتاجية ومياه استرشادية للفدان لدعم التخطيط — موسومة بوضوح كتقديرات، لا كقياسات أبدًا.",
            points: [
              "إنتاجية استرشادية للفدان",
              "احتياج مائي استرشادي للفدان",
              "موسومة دائمًا بأنها استرشادية"
            ],
            cta: "اقرأ ملاحظة الشفافية"
          },
          {
            kicker: "والتصدير أيضًا",
            title: "التصدير",
            text: "خذ النتيجة معك: جدول الفئات CSV، والنطاق المصنّف GeoTIFF، وتقرير قابل للطباعة بالخريطة والمساحات ومصفوفة التحقق.",
            points: [
              "جداول CSV للفئات والقطع",
              "نطاق مصنّف GeoTIFF",
              "تقرير قابل للطباعة"
            ],
            cta: "ابدأ عملية تشغيل"
          }
        ],
        levelsEyebrow: "مستويان · موسمان",
        levelsTitle: "خريطة غطاء أرض موثوقة واحدة. وتفصيل محاصيل موسمي فوقها.",
        levelsText: "المستوى الأول يفصل المياه والعمران والأرض البور والأراضي الزراعية بموثوقية. والمستوى الثاني يقسّم الأراضي الزراعية حسب الموسم — ودقته المقاسة الأقل تُعرض ولا تُخفى.",
        levelCards: [
          {
            tag: "المستوى الأول",
            title: "غطاء الأرض",
            classes: [
              "مياه",
              "عمران",
              "أرض بور",
              "أراضٍ زراعية"
            ],
            value: "86.1٪",
            valueLabel: "الدقة الكلية",
            meta: "كابا 0.721 · 4 فئات · طوال السنة"
          },
          {
            tag: "المستوى الثاني · الشتاء",
            title: "محاصيل الشتاء",
            classes: [
              "قمح",
              "بطاطس",
              "بنجر السكر",
              "خضروات",
              "نباتات طبية",
              "موالح",
              "أرض بور",
              "عمران",
              "مياه"
            ],
            value: "41.9٪",
            valueLabel: "الدقة الكلية — منخفضة، كما قِيست",
            meta: "9 فئات · نوفمبر–أبريل · 370 تدريب / 279 تحقق"
          },
          {
            tag: "المستوى الثاني · الصيف",
            title: "محاصيل الصيف",
            classes: [
              "ذرة",
              "خضروات",
              "نباتات طبية",
              "موالح",
              "عنب",
              "أرض بور",
              "عمران",
              "مياه"
            ],
            value: "لكل تشغيل",
            valueLabel: "تُقاس في كل عملية تشغيل",
            meta: "8 فئات · مايو–أكتوبر · 315 تدريب / 247 تحقق"
          }
        ],
        band: [
          {
            value: "455 نقطة",
            label: "نقطة تدريب ميدانية"
          },
          {
            value: "340 نقطة",
            label: "نقطة تحقق محجوبة"
          },
          {
            value: "11+ خوارزمية",
            label: "خوارزمية للمقارنة"
          },
          {
            value: "238.1 فدان",
            label: "فدان في الكيلومتر المربع"
          }
        ],
        ctaTitle: "صنّف منطقتك بنفسك",
        ctaText: "أنشئ حسابًا تجريبيًا مجانيًا — كل خوارزمية تعمل فعلًا على Earth Engine."
      },
      workspace: {
        searchPh: "ابحث عن مكان أو إحداثيات…",
        step1: "الخطوة 1 من 3 · منطقة الدراسة",
        step2: "الخطوة 2 من 3 · الإعدادات",
        step3: "الخطوة 3 من 3 · النتائج",
        newAnalysis: "تحليل جديد",
        earthEngine: "Earth Engine — محرك الأرض",
        earthEngineLive: "Earth Engine مباشر",
        previewMode: "وضع المعاينة",
        uploadTitle: "ارفع منطقة الدراسة",
        dragNote: "اسحب ملفًا هنا — ستكبّر الخريطة عليه تلقائيًا",
        browse: "تصفح الملفات",
        formats: "الصيغ المقبولة: ‎.rar · .zip · .shp · .geojson · .kml · .csv · .xlsx",
        shapefileNote: "ملفات الشكل: أرفق ‎.shp و.dbf و.prj (و.shx أيضًا). حتى 50 ميغابايت.",
        or: "أو",
        drawOnMap: "ارسم على الخريطة",
        borgElArab: "برج العرب",
        coordinates: "الإحداثيات",
        thenChoose: "ثم اختر",
        unlocks: "يُفتح بعد الرفع",
        levelRow: "المستوى · غطاء الأرض أو نوع المحصول",
        seasonRow: "الموسم والتواريخ",
        algorithmRow: "الخوارزمية",
        noAreaTitle: "لا منطقة دراسة بعد",
        noAreaText: "ارفع ملفًا وستجده الخريطة لك",
        locatedTemplate: "تم تحديد موقع {file}",
        locatedSubTemplate: "كبّرت الخريطة على {place}",
        fileMetaTemplate: "محتويات الملف: {parts} — الحجم {size}",
        located: "الموقع",
        governorate: "المحافظة",
        area: "المساحة",
        also: "وبالكيلومتر",
        qesmBorg: "قسم برج العرب",
        alexandria: "الإسكندرية",
        areaFeddan: "141,840.48 فدان",
        areaKm2: "595.73 كم²",
        levelTitle: "مستوى التصنيف",
        landCover: "غطاء الأرض",
        landCoverSub: "4 فئات · نحو 86٪",
        cropType: "نوع المحصول",
        cropTypeSub: "موسمي · 9 فئات",
        cropTypeSubSummer: "موسمي · 8 فئات",
        season: "الموسم",
        dateRange: "من {from} إلى {to}",
        winter: "الشتاء",
        summer: "الصيف",
        fullYear: "سنة كاملة",
        custom: "مخصص",
        algorithm: "الخوارزمية",
        compareAll: "قارن الكل",
        algoMeta: "{trees} شجرة",
        s2Scenes: "مشاهد Sentinel-2",
        s1Scenes: "مشاهد Sentinel-1",
        runTime: "زمن التشغيل",
        runTimeApprox: "نحو {seconds} ثانية",
        trainsNote: "يُدرَّب على 455 نقطة ميدانية · ويُتحقق على 340",
        run: "شغّل التصنيف",
        running: "جارٍ التشغيل…",
        resultsTitle: "{area} · محاصيل {season}",
        runMeta: "تشغيل رقم {n} · {algo} · {level} · من {from} إلى {to}",
        resultsFile: "النتائج · {file}",
        resultsArea: "{area} · {km2} كم²",
        newAnalysisBtn: "+ تحليل جديد",
        tabs: {
          classification: "التصنيف",
          satellite: "القمر الصناعي",
          ndvi: "NDVI — مؤشر الخضرة",
          ab: "مقارنة A/B"
        },
        levelToggleLand: "غطاء الأرض",
        levelToggleCrop: "نوع المحصول · {n} فئات · {season}",
        legendTitle: "مفتاح الخريطة · {n} فئات",
        opacity: "شفافية الطبقة",
        insight: "يتصدّر {first} ({firstPct}٪) و{second} ({secondPct}٪) محاصيل {season}. دقة نوع المحصول منخفضة — راجع مستوى غطاء الأرض قبل اتخاذ القرار.",
        insightGood: "يتصدّر {first} ({firstPct}٪) هذه المنطقة، يليه {second} ({secondPct}٪). الدقة المقاسة تدعم قراءة هذه الخريطة كما هي.",
        totalArea: "المساحة الكلية",
        feddanUnit: "فدان",
        overallAccuracy: "الدقة الكلية",
        kappa: "كابا",
        low: "منخفضة",
        pointsShort: "{n} نقطة",
        cropDistribution: "توزيع المحاصيل",
        unitFeddan: "فدان",
        unitHa: "هكتار",
        unitKm2: "كم²",
        measuredAccuracy: "الدقة المقاسة",
        cropTypeLabel: "نوع المحصول",
        landCoverLevel: "مستوى غطاء الأرض",
        confusionMatrix: "مصفوفة الالتباس",
        confusionSize: "مصفوفة {n} × {n}",
        fullReport: "التقرير الكامل · الإنتاجية والمياه",
        seasonWindow: "نافذة الموسم",
        scenesLine: "{s2} مشهد S2 · {s1} مشهد S1",
        ndviPeak: "{month} · ذروة مؤشر الخضرة",
        csv: "تصدير CSV",
        geotiff: "تنزيل GeoTIFF",
        printReport: "طباعة التقرير",
        parcel: {
          ndviPeak: "ذروة NDVI · {month}",
          area: "مساحة القطعة",
          classF1: "درجة F1 للفئة",
          season: "الموسم",
          ndviThisSeason: "مؤشر الخضرة هذا الموسم",
          coords: "{lat}° شمالًا · {lon}° شرقًا"
        },
        imageryCredit: "الصور © Esri وMaxar وEarthstar Geographics"
      },
      settings: {
        title: "الإعدادات",
        subtitle: "كيف يظهر اسمك على التقارير المصدّرة، وما تملؤه مساحة العمل عنك قبل كل عملية تشغيل.",
        railNote: "تنطبق الإعدادات على كل تحليل جديد. أما التشغيلات المحفوظة فتحتفظ بالقيم التي أُنشئت بها.",
        rail: {
          profile: "الملف الشخصي",
          preferences: "التفضيلات",
          defaults: "إعدادات التحليل الافتراضية",
          map: "الخريطة",
          notifications: "الإشعارات",
          data: "بياناتك"
        },
        profile: {
          title: "الملف الشخصي",
          help: "يُطبع اسمك وجهتك على تقارير PDF التي تصدّرها من أي عملية تشغيل.",
          changePhoto: "غيّر الصورة",
          fullName: "الاسم الكامل",
          role: "الدور",
          roles: [
            "طالب",
            "باحث",
            "مهندس زراعي",
            "مخطط",
            "أخرى"
          ],
          institution: "الجهة",
          demoInstitution: "كلية الزراعة، جامعة الإسكندرية",
          email: "البريد الإلكتروني",
          demoEmail: "البريد التجريبي: demo@terrax.app",
          change: "تغيير"
        },
        preferences: {
          title: "التفضيلات",
          help: "العربية تعكس الواجهة كلها من اليمين إلى اليسار، بما فيها الخرائط والرسوم.",
          language: "اللغة",
          english: "الإنجليزية (English)",
          arabic: "العربية",
          areaUnit: "وحدة المساحة",
          units: [
            "فدان",
            "هكتار",
            "كيلومتر مربع"
          ],
          feddanNote: "الفدان = 4,200 م² = 0.42 هكتار · الكيلومتر المربع = 238.1 فدان",
          theme: "المظهر",
          themes: [
            "حسب نظامي",
            "فاتح",
            "داكن"
          ],
          themeNote: "خريطة مساحة العمل داكنة دائمًا."
        },
        defaults: {
          title: "إعدادات التحليل الافتراضية",
          help: "بما يبدأ أي تحليل جديد. ويمكنك تغيير كل شيء في كل عملية تشغيل.",
          level: "مستوى التصنيف",
          levels: [
            "غطاء الأرض — 4 فئات",
            "نوع المحصول — موسمي"
          ],
          season: "الموسم",
          seasons: [
            "الشتاء (نوفمبر–أبريل)",
            "الصيف (مايو–أكتوبر)",
            "سنة كاملة",
            "مدى مخصص"
          ],
          algorithm: "الخوارزمية الافتراضية",
          trees: "عدد أشجار الغابة العشوائية",
          cloud: "أقصى نسبة سحب (٪)",
          cloudNote: "تُستبعد المشاهد الأكثر سحبًا من ذلك من المركّب."
        },
        map: {
          title: "الخريطة",
          help: "كيف تُفتح خريطة مساحة العمل قبل أن تلمسها.",
          basemap: "خريطة الأساس الافتراضية",
          basemaps: [
            "قمر صناعي",
            "شوارع",
            "هجين",
            "داكن"
          ],
          opacity: "شفافية الطبقة الافتراضية",
          opacityNote: "مدى تغطية التصنيف لصورة القمر الصناعي.",
          showPoints: "إظهار نقاط المرجع",
          showPointsHelp: "نقاط التدريب الـ455 والتحقق الـ340، ملوّنة حسب الفئة."
        },
        notifications: {
          title: "الإشعارات",
          help: "تُرسل إلى {email}. لا شيء آخر، ولا تسويق أبدًا.",
          runFinished: "انتهت عملية تشغيل",
          runFinishedHelp: "قد تستغرق عمليات التصنيف أو جدول الدقة بضع دقائق.",
          lowAccuracy: "دقة منخفضة",
          lowAccuracyHelp: "عندما تقل الدقة الكلية لعملية تشغيل عن 60٪.",
          news: "مواسم وخوارزميات جديدة",
          newsHelp: "ملاحظة قصيرة عند إضافة شيء إلى مساحة العمل."
        },
        data: {
          title: "بياناتك",
          help: "تُحفظ التشغيلات على الخادم ما دمت مسجلًا دخولك.",
          exportTitle: "تصدير كل شيء",
          exportHelp: "كل التشغيلات المحفوظة وعددها {n} بصيغ GeoTIFF وCSV وملخص PDF.",
          export: "تصدير",
          deleteTitle: "حذف سجل التشغيلات",
          deleteHelp: "يحذف التشغيلات المحفوظة وعددها {n} وخرائطها. ولا يمكن التراجع عن ذلك.",
          deleteHistory: "احذف السجل",
          logoutTitle: "تسجيل الخروج",
          logoutHelp: "مسجل دخولك على هذا الجهاز منذ {date}.",
          logout: "تسجيل الخروج"
        },
        unsavedOne: "تغيير واحد ({n}) لم يُحفظ بعد — {summary}.",
        unsavedMany: "{n} تغييرات لم تُحفظ بعد — {summary}.",
        unsavedNone: "تم حفظ كل التغييرات.",
        cancel: "إلغاء",
        saveChanges: "احفظ التغييرات",
        saved: "تم حفظ الإعدادات."
      },
      help: {
        eyebrow: "مركز المساعدة",
        title: "كيف يمكننا مساعدتك؟",
        subtitle: "أدلة وإجابات والمنهجية خلف كل رقم — بالإنجليزية والعربية.",
        searchPh: "ابحث في الدليل — مثل: «رفع ملف شكل»، «كابا»، «فئات الشتاء»",
        search: "ابحث",
        popular: "شائع:",
        chips: [
          "رفع ملف شكل",
          "لماذا دقة المحاصيل منخفضة؟",
          "تصدير GeoTIFF",
          "الفدان مقابل الكيلومتر المربع"
        ],
        topicsEyebrow: "تصفح حسب الموضوع",
        topicsTitle: "ابدأ من حيث أنت",
        allArticles: "كل المقالات الـ48",
        topics: [
          {
            title: "البداية",
            text: "أنشئ حسابًا أو افتح الحساب التجريبي وشغّل أول تصنيف لك في أقل من عشر دقائق.",
            articles: "6 مقالات"
          },
          {
            title: "مناطق الدراسة والرفع",
            text: "ملفات الشكل وGeoJSON وأدوات الرسم وحدود برج العرب المدمجة.",
            articles: "9 مقالات"
          },
          {
            title: "المستويات والمواسم",
            text: "غطاء الأرض مقابل نوع المحصول، ونوافذ الشتاء مقابل الصيف، والمدى الزمني المخصص.",
            articles: "7 مقالات"
          },
          {
            title: "الخوارزميات",
            text: "ماذا تفعل كل خوارزمية من الإحدى عشرة، ومعاملاتها، ومتى تستخدمها.",
            articles: "11 مقالًا"
          },
          {
            title: "الدقة والتقارير",
            text: "الدقة الكلية وكابا وPA/UA/F1 ومصفوفة الالتباس — مشروحة ببساطة.",
            articles: "8 مقالات"
          },
          {
            title: "الحساب والبيانات",
            text: "سجل التشغيلات والتصدير واللغة والوحدات وما نحفظه على الخادم.",
            articles: "7 مقالات"
          }
        ],
        stepsEyebrow: "خطوة بخطوة",
        stepsTitle: "الطريق القصير إلى جدول يمكن الدفاع عنه",
        steps: [
          {
            title: "أنشئ حسابًا أو افتح الحساب التجريبي",
            text: "الاسم والبريد وكلمة مرور من 8 أحرف فأكثر. والحساب التجريبي لا يحتاج شيئًا."
          },
          {
            title: "اختر مستوى التصنيف",
            text: "غطاء الأرض هو المستوى الموثوق؛ ونوع المحصول يضيف التفصيل الموسمي."
          },
          {
            title: "اختر الفترة",
            text: "موسم كامل أو نافذة أربعة أشهر أو مدى مخصص."
          },
          {
            title: "حدّد منطقة الدراسة",
            text: "برج العرب المدمجة، أو شكل مرسوم، أو ملف شكل مرفوع."
          },
          {
            title: "شغّل وقارن",
            text: "شغّل خوارزمية واحدة، ثم افتح جدول الدقة."
          },
          {
            title: "صدّر",
            text: "جدول CSV ونطاق GeoTIFF وتقرير قابل للطباعة."
          }
        ],
        faqEyebrow: "الأسئلة الشائعة",
        faqTitle: "أسئلة وإجاباتها",
        faq: [
          {
            q: "من أين تأتي نقاط التدريب؟",
            a: "كل نموذج موجَّه يُدرَّب على أطقم البروفيسور الميدانية المخصصة لمنطقة برج العرب: 455 نقطة تدريب و340 نقطة تحقق منفصلة تمامًا، مع إزالة 20 نقطة متداخلة الإحداثيات من جهة التحقق فلا تقع أي نقطة في الجهتين أبدًا. ويمكنك استبدالها بملف CSV خاص بك — 20 نقطة على فئتين على الأقل."
          },
          {
            q: "لماذا يوجد مستويان للتصنيف؟",
            a: "المستوى الأول (غطاء الأرض: مياه وعمران وأرض بور وأراضٍ زراعية) مقاس بدقة كلية 86.1٪ وكابا 0.721 — موثوق بما يكفي لاتخاذ قرار. والمستوى الثاني (نوع المحصول) أصعب: محاصيل الشتاء مقاسة بـ41.9٪ لأن المحاصيل تتداخل بقوة في إشارة Sentinel-1 وSentinel-2. المستويان يتيحان قراءة الخريطة الموثوقة أولًا، ثم التفصيل الموسمي بدرجته الصادقة مرفقة به."
          },
          {
            q: "لماذا تختفي بعض الفئات في بعض الفترات؟",
            a: "لا تجتمع محاصيل الشتاء والصيف في نموذج واحد أبدًا. نوافذ الشتاء (نوفمبر–أبريل) تحتفظ بـ9 فئات وتستبعد الذرة والعنب؛ ونوافذ الصيف (مايو–أكتوبر) تحتفظ بـ8 فئات وتستبعد القمح وبنجر السكر والبطاطس. فئة ليست مزروعة في ذلك الموسم لا يمكن أن تدخل النموذج — ومساحة العمل تُظهر دائمًا الفئات المتنافسة."
          },
          {
            q: "كيف تُقاس الدقة؟",
            a: "فقط على نقاط التحقق الـ340 المحجوبة التي لم يتدرب عليها النموذج أبدًا، مجمّعة بالنقطة بحيث تبقى كل بكسلات النقطة الواحدة في جهة واحدة. الدقة الكلية هي حصة بكسلات التحقق المصنّفة صحيحًا؛ وكابا تصححها من اتفاق الصدفة؛ وPA (دقة المنتج / الاسترجاع) وUA (دقة المستخدم / الضبط) تقيّمان كل فئة من منظور الأرض ومنظور الخريطة، وF1 توازن بينهما، ومصفوفة الالتباس تُظهر بدقة أي الفئات تختلط ببعضها."
          },
          {
            q: "أي خوارزمية أستخدم؟",
            a: "ابدأ بالغابة العشوائية (300 شجرة) — أأمن اختيار افتراضي على طقم العينات هذا. الطرق 11 في المجمل: 9 موجَّهة (الغابة العشوائية وSVM وشجرة CART وتعزيز الأشجار وبايز السذج وMLP وأقرب الجيران ومصنّفا أدنى مسافة)، وتجميع K-Means بلا فئات، والمسح الفوري بلا تدريب. استخدم «قارن الكل» أو جدول الدقة لتدريب الطرق الموجَّهة على نفس التقسيم وترتيبها بالدقة الكلية المقاسة قبل كتابة التقرير."
          },
          {
            q: "هل أرقام الإنتاجية والمياه قياسات؟",
            a: "لا. هي أرقام تخطيطية استرشادية مصرية للفدان، مضروبة في المساحة المصنّفة لكل محصول — مفيدة للتقديرات الأولى والمقارنات، وموسومة بأنها استرشادية في كل موضع تظهر فيه. تعامل معها كأرقام تخطيط، لا كإنتاجية مقاسة أو مياه بعدّاد."
          }
        ],
        faqChips: [
          "455 نقطة تدريب",
          "340 نقطة تحقق",
          "أُزيلت 20 نقطة متداخلة"
        ],
        transparencyEyebrow: "الشفافية",
        transparencyTitle: "ما الحقيقي، وما ليس حقيقيًا",
        transparency: [
          {
            tag: "تصنيف حي",
            title: "تشغيلات حقيقية على Earth Engine",
            text: "مع ضبط مفتاح Earth Engine، كل عملية تشغيل تصنيف حقيقي: مركّبات حقيقية وتدريب حقيقي ودقة مقاسة فعلًا."
          },
          {
            tag: "وضع المعاينة",
            title: "أنماط توضيحية",
            text: "بلا المفتاح، تعرض الخريطة نمطًا توضيحيًا لتبقى الواجهة قابلة للاستكشاف؛ ولا يُصنَّف شيء فعليًا."
          },
          {
            tag: "أرقام استرشادية",
            title: "الإنتاجية والمياه تقديرات",
            text: "أرقام الإنتاجية والمياه في دعم القرار تقديرات تخطيطية للفدان — موسومة دائمًا بأنها استرشادية، وليست قياسات أبدًا."
          }
        ],
        talkEyebrow: "ما زلت محتارًا؟",
        talkTitle: "تحدث إلى الفريق",
        talkText: "نرد عادة خلال يوم — بالعربية أو الإنجليزية.",
        contact: [
          {
            title: "راسلنا بالبريد",
            text: "أسئلة عن عملية تشغيل أو رقم أو حسابك.",
            action: "بريد الفريق: team@terrax.app"
          },
          {
            title: "أبلغ عن خطأ",
            text: "شيء يبدو خاطئًا على الخريطة أو في تقرير.",
            action: "افتح بلاغًا"
          },
          {
            title: "شاهد الجولة",
            text: "جولة من دقيقتين في مساحة العمل.",
            action: "شغّل الفيديو"
          }
        ]
      },
      about: {
        eyebrow: "عن TerraX",
        title: "رؤية أوضح لكل فدان في برج العرب",
        subtitle: "TerraX — ذكاء اصطناعي لخرائط الأرض والمحاصيل. أرض أذكى. زراعة أذكى. مشروع تخرج يحوّل صور الأقمار الصناعية المفتوحة إلى خرائط غطاء أرض ومحاصيل لبرج العرب والأراضي الزراعية المصرية، مقاسة بالفدان ومقيّمة بصدق.",
        identityTitle: "ما هو TerraX؟",
        identityText: "منصة عربية أولًا للتصنيف على مستويين: خريطة غطاء أرض موثوقة من 4 فئات (86.1٪ مقاسة) وخريطة محاصيل موسمية (9 فئات شتوية بـ41.9٪ مقاسة، و8 فئات صيفية تُقيّم لكل تشغيل). وكل رقم يأتي من نقاط لم يتدرب عليها النموذج أبدًا.",
        quote: "نقيس بصدق: كل رقم دقة على هذه المنصة يأتي من نقاط لم يتدرب عليها النموذج أبدًا.",
        values: [
          {
            title: "دقة صادقة",
            text: "نقاط التحقق محجوبة تمامًا؛ وأرقام دقة المحاصيل المنخفضة تُنشر ولا تُخفى."
          },
          {
            title: "العربية أولًا",
            text: "واجهة عربية كاملة من اليمين لليسار مع تقارير بالفدان أولًا، ومقابلة بالإنجليزية."
          },
          {
            title: "بيانات مفتوحة",
            text: "مبني على صور Sentinel-1 وSentinel-2 المفتوحة والمُعالجة في Google Earth Engine."
          }
        ],
        methodTitle: "المنهجية — خط دمج البيانات",
        methodText: "تُدمج بصريات Sentinel-2 ورادار Sentinel-1 في حزمة خصائص واحدة لكل بكسل، فتترك السحب وبنية المحصول أثرًا يتعلم منه المصنّف.",
        methodSteps: [
          "صور Sentinel-2 ورادار Sentinel-1",
          "قناع السحب (60٪ كحد أقصى)",
          "مركّبات وسيطة شهرية",
          "حزمة خصائص — 72 نطاقًا",
          "التدريب على 455 نقطة",
          "التحقق على 340 نقطة محجوبة",
          "تقرير بالفدان أولًا"
        ],
        numbersTitle: "المشروع في أرقام",
        numbers: [
          {
            value: "141,840.48 فدان",
            label: "منطقة دراسة برج العرب (595.73 كم²)"
          },
          {
            value: "86.1٪",
            label: "الدقة الكلية لغطاء الأرض · كابا 0.721"
          },
          {
            value: "41.9٪",
            label: "الدقة الكلية لمحاصيل الشتاء، كما قِيست"
          },
          {
            value: "455 / 340 نقطة",
            label: "نقاط تدريب / تحقق محجوبة (أُزيلت 20 متداخلة)"
          }
        ],
        teamTitle: "الفريق",
        teamText: "فريق مشروع تخرج من اثني عشر عضوًا يبنون TerraX معًا.",
        supervisor: "المشرفان: د. محمد الأدهم ود. عمرو إبراهيم"
      },
      auth: {
        welcomeBack: "أهلًا بعودتك",
        welcomeTitle: "أهلًا بعودتك إلى TerraX",
        welcomeText: "سجّل دخولك لتفتح مساحة العمل وسجل تشغيلاتك ومناطق دراستك المحفوظة.",
        getStarted: "ابدأ الآن",
        startedTitle: "أنشئ حسابك في TerraX",
        startedText: "دقيقة واحدة وتصبح مساحة العمل لك — أرض أذكى. زراعة أذكى.",
        demoNote: "أو افتح الحساب التجريبي — لا يُحفظ شيء مما تشغّله."
      }
    },
    footer: {
      links: "TerraX — تيرا إكس", credits: "الفضل",
      about: "يحوّل TerraX صور Sentinel-1 وSentinel-2 إلى خرائط غطاء أرض ومحاصيل لبرج العرب والأراضي الزراعية المصرية على مستويين، مدرّبة على نقاط البروفيسور الـ455 ومتحقَّقة على 340 نقطة منفصلة، ومقدَّمة بالفدان.",
      data: "الصور: كوبرنيكوس Sentinel-2 (ESA) معالَجة على Google Earth Engine.",
      software: "مبني كتطبيق صفحة واحدة عربي أولًا مع خلفية Earth Engine بلا خادم.",
      build: "نظام الفئات وإحصاءات المرج وهذا الموقع كلها من ملف البيانات نفسه.",
      rights: "© TerraX (تيرا إكس) — مشروع تخرج."
    }
  };

  return {
    dictionaries: { en: en, ar: ar },
    CLASSES: CLASSES, SCHEMES: SCHEMES, SCHEME_KEYS: SCHEME_KEYS, DEFAULT_SCHEME: DEFAULT_SCHEME,
    ALGORITHMS: ALGORITHMS, PARAMS: PARAMS, SEASONS: SEASONS, YEARS: YEARS, DEFAULT_YEAR: DEFAULT_YEAR,
    DEFAULT_SEASON: DEFAULT_SEASON, DEFAULT_ALGORITHM: DEFAULT_ALGORITHM,
    classesOf: classesOf, classById: classById, algorithmByKey: algorithmByKey,
    activeClasses: activeClasses, activeClassIds: activeClassIds,
    seasonFamily: seasonFamily, detectFamily: detectFamily, period: period, defaults: defaults,
    t: t, lang: lang, dir: dir, setLang: setLang, fmt: fmt, unit: unit
  };
});
