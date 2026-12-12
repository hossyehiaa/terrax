# TerraX — AI-Powered Land & Crop Intelligence

**Smarter Earth. Smarter Agriculture.**

TerraX is a bilingual (English / Arabic) web platform for land-cover and crop
classification from satellite imagery. It fuses **Sentinel-1 radar (SAR)** and
**Sentinel-2 optical** data on **Google Earth Engine**, classifies a chosen
area for a chosen season and year, and reports every area **feddan-first**
(1 feddan = 4,200 m²), with km² / ha / m² available by toggle.

**Live:** <https://terrax-ai.vercel.app> — workspace at
<https://terrax-ai.vercel.app/#/workspace>

> Historical note: the project was originally developed under the name
> "Delta Vision" and was rebranded to **TerraX** in December 2026. Older
> repository / deployment identifiers may still carry the former name.

## What it does

- **Two classification levels**
  - **Level 1 — Land cover** (operational): Water, Urban, Bare Land, Cropland.
  - **Level 2 — Crops** (experimental / indicative): season-specific crop
    classes — 9 in winter, 8 in summer. Winter and summer crops are never
    mixed in one run.
- **72-band multi-sensor feature stack** for six-month seasons:
  - **48 optical bands** from Sentinel-2 (`COPERNICUS/S2_SR_HARMONIZED`):
    monthly NDVI / NDRE / NDWI / NDMI composites, NDVI phenology statistics,
    spectral band medians (B2–B12) and index medians (NDRE, EVI, SAVI, NDMI,
    GCVI). Clouds are masked with the Scene Classification Layer (SCL).
  - **24 radar bands** from Sentinel-1 (`COPERNICUS/S1_GRD`, IW, VV + VH):
    temporal statistics over four windows, including the Radar Vegetation
    Index `RVI = 4·VH / (VV + VH)` computed in linear power. C-band SAR
    complements the optical data by penetrating cloud and responding to
    canopy structure and surface moisture. If no Sentinel-1 scenes are
    available for a period, the run falls back to optical-only.
- **Seasons and years** — Winter, Early / Late Winter, Summer, Peak Summer,
  Full Year (Level 1 only) and custom date ranges, for years 2021–2026.
  Winter follows the calendar-year convention: Winter 2026 means
  November 2025 – April 2026.
- **11 classification methods** — 9 supervised (Random Forest, Gradient Tree
  Boosting, CART, SVM, k-NN, Naive Bayes, Minimum Distance Euclidean /
  Mahalanobis, and a hybrid MLP trained in Node and evaluated pixel-wise on
  Earth Engine), plus K-Means (unsupervised) and Instant Signature
  (knowledge-based). An accuracy league compares all supervised algorithms on
  the same area, season and year.
- **Areas of interest** — the built-in study area (Borg El Arab, west of
  Alexandria, 595.73 km² ≈ 141,840 feddan), drawn polygons / rectangles,
  centre + radius, bounding boxes, or uploaded shapefiles (`.zip` or loose
  `.shp/.dbf/.prj/.cpg`; Egyptian CRS variants, UTM zones and Arabic attribute
  encodings are converted to WGS84). Custom sample points can be uploaded as
  CSV.
- **Results** — classified map overlay, per-class areas in feddan with share
  bars, producer's / user's accuracy and F1 per class, overall accuracy and
  Cohen's Kappa, confusion matrix, indicative yield / water estimates, CSV
  export, printable report, and GeoTIFF / PNG map export (EPSG:32635).
- **Honest accuracy** — reference data is split into a coordinate-disjoint
  training / validation set (455 train / 340 validation points). Level 1 land
  cover reaches roughly **86% overall accuracy** (Kappa ≈ 0.72); Level 2 crop
  maps are harder (roughly 42–45% overall accuracy on Earth Engine) and are
  labelled experimental in the UI. A low-accuracy warning is shown when a
  Level 2 run falls below 55% overall accuracy.

## Accounts, demo and security

- **Strict email validation** — server-side format checks, disposable /
  temporary domain blocking, and DNS MX verification (with a
  DNS-over-HTTPS fallback). Addresses are classified as organizational or
  personal.
- **Email verification code** — signup creates an *unverified* account and
  emails a 6-digit code (hashed at rest, 10-minute expiry, maximum 5
  attempts, 60-second resend cooldown). **No session token is issued before
  the code is verified**; unverified logins are refused with a resend /
  verify flow. If no email sender is configured, signup fails closed.
- **Google Sign-In** — supported in code (ID-token audience / issuer / expiry
  verification, verified Google email required); the button appears only when
  `GOOGLE_CLIENT_ID` is configured.
- **Hardening** — scrypt password hashing, HMAC-SHA256 session tokens
  (14 days), strong-password policy, database-backed rate limiting and
  login lockout, generic login errors (no account enumeration), and security
  headers on API responses.
- **Demo account** — a clearly labelled one-click demo
  (`demo@terrax.app` / "Demo user") is the only account that works without
  email verification, and the only offline fallback. Normal accounts never
  fall back to local-only authentication.
- **Saved runs** — classification runs auto-save per user (AOI, algorithm,
  season, parameters, results); the workspace History lists, reopens and
  deletes them.

## TerraX Assistant (chatbot)

A floating assistant answers questions about the platform and about the
signed-in user's own account. The backend builds its context server-side —
account details and the user's recent saved runs (algorithm, season, year,
area, overall accuracy, Kappa, class shares) — and answers in English or
Egyptian Arabic following the user's language. It is instructed never to
invent user data. Powered by Groq (`GROQ_API_KEY`); rate-limited per user.

## Interface

- **English by default** for every new visitor; Arabic is one tap away and
  the choice is remembered. Full RTL mirroring in Arabic.
- Pages: Home, Workspace, About, Help, Settings, Login, Signup — with
  animations (scroll reveal, counters, tab transitions) that respect
  `prefers-reduced-motion`.
- **Professional mobile layout** — dedicated small-screen layouts for every
  page and the workspace (map-first, reachable tools, readable result
  tables, fitting chatbot panel), implemented with media queries only so the
  desktop layout is untouched.
- The workspace is a locked app layout: the map fills the viewport, the
  control panel scrolls internally, and the navigation never overlaps it.

## Architecture

Four tiers: browser client → Vercel serverless API → Neon PostgreSQL
(managed persistence) → Google Earth Engine (computation).

| Path | What it is |
| --- | --- |
| `src/index.html`, `src/style.css` | page skeleton + design system (dark green / lime / cream, RTL + LTR, mobile media queries) |
| `src/app.js` | the app: hash routing, pages, workspace, results, exports, chatbot UI |
| `src/i18n.js` | English + Arabic dictionaries, classes, algorithms, seasons |
| `src/auth.js` | client auth flows incl. verification-code screen and demo |
| `src/srv.js` | API client (auth, runs, chat, Earth Engine runs) |
| `src/geo.js` | pure-JS shapefile reader, CRS → WGS84, geodesic areas |
| `src/data.js` | engine constants + built-in Borg El Arab study area |
| `api/` | Vercel serverless functions (see routes below) |
| `server/auth_handlers/` | auth endpoint handlers, dispatched by `api/auth/[action].js` |
| `gee_src/` | Earth Engine classification engine (TypeScript): feature stack, classifiers, accuracy, scheme + training points |
| `build.py` | assembles the single-file `public/index.html` from `src/`, `vendor/`, `images/` |
| `scripts/build_gee.sh` | bundles the Earth Engine engine for the API functions |
| `vendor/` | Leaflet, proj4js, fonts (inlined at build) |
| `images/` | real photographs used across the site (embedded at build) |
| `test/` | Node test suites + Playwright end-to-end tests |

API routes (10 serverless functions — kept under the Vercel Hobby limit by
consolidating auth into one dynamic function):

| Route | What it does |
| --- | --- |
| `GET /api/health` | database reachable? |
| `GET /api/gee/health` | Earth Engine auth / init status |
| `POST /api/auth/signup` | create unverified account + send verification code (no token) |
| `POST /api/auth/verify` | verify email code → session token |
| `POST /api/auth/resend` | resend verification code (cooldown applies) |
| `POST /api/auth/login` | log in (verified accounts only) → session token |
| `POST /api/auth/demo` | one-click demo session |
| `POST /api/auth/google` | Google ID-token sign-in (when configured) |
| `GET /api/auth/me` | current user from the Bearer token |
| `GET /api/auth/config` | public auth config (verification on/off, Google client id) |
| `POST /api/gee/run` | run a classification on Earth Engine |
| `POST /api/gee/scene`, `POST /api/gee/ndvi-point` | scene preview / NDVI point lookup |
| `POST /api/gee/export-png` | export the classified map as PNG |
| `GET/POST /api/runs`, `GET/DELETE /api/runs/:id` | saved-run history per user |
| `POST /api/chat` | TerraX Assistant (authenticated; demo allowed) |

Run results and map tiles are cached in PostgreSQL
(`gee_run_cache` / `gee_png_cache`) keyed by scheme, algorithm, season, year,
dates, cloud threshold, hyperparameters, AOI and sample points.

## Quick start (local)

```bash
python3 build.py            # builds public/index.html (single file, all inline)
bash scripts/build_gee.sh   # bundles the Earth Engine engine for the API
npx serve public            # or open public/index.html in a browser
```

Requirements: Python 3.8+ with Pillow (`pip install Pillow`) and Node.js.
Without the API environment variables below, the page still loads and the
labelled demo works; live classification, real accounts and the chatbot need
the server configuration.

## Configuration (environment variables)

Set these in Vercel → Project → Settings → Environment Variables (or a local
`.env` for API development). **Names only are documented here — never commit
values.**

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Neon PostgreSQL connection string |
| `AUTH_SECRET` | long random string used to sign session tokens |
| `GEE_PRIVATE_KEY_JSON` | Earth Engine service-account key (JSON) |
| `GEE_KEY_FILE` | alternative: path to the service-account key file |
| `GROQ_API_KEY` | TerraX Assistant chatbot |
| `GROQ_MODEL` | optional chatbot model override |
| `GOOGLE_CLIENT_ID` | enables the Google Sign-In button |
| `ELASTICEMAIL_API_KEY`, `ELASTICEMAIL_FROM_EMAIL`, `ELASTICEMAIL_FROM_NAME` | verification-code email via Elastic Email |
| `MAILJET_API_KEY`, `MAILJET_SECRET_KEY`, `MAILJET_FROM_EMAIL`, `MAILJET_FROM_NAME` | verification-code email via Mailjet |
| `BREVO_API_KEY`, `BREVO_FROM_EMAIL`, `BREVO_FROM_NAME` | verification-code email via Brevo |
| `RESEND_API_KEY`, `RESEND_FROM` | verification-code email via Resend |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_FROM_NAME`, `SMTP_STARTTLS` | verification-code email via SMTP (Gmail: `smtp.gmail.com`, port 465 implicit TLS or 587 STARTTLS, app password) |
| `DV_TRACE` | optional API tracing flag |
| `PROJ4_PATH` | optional proj4 path override for tests |

Verification emails try each configured sender in order until one succeeds:
**SMTP (Gmail) → Elastic Email → Mailjet → Brevo → Resend**. A restricted or
failing provider falls through to the next sender; signup only fails if every
configured sender fails. At least one sender must be configured for real
signups; otherwise signup fails closed by design.

## Tests

```bash
npm test          # geo, auth, i18n, Earth Engine unit, live-path, features, e2e
npm run test:e2e  # Playwright end-to-end suites only
npm run test:api  # local API tests
```

Suites cover geometry against pyproj/geopandas reference values, strict email
validation and verification-code flows, sender priority with mocked fetch,
chatbot context, the accuracy league, custom AOI handling, and full
browser flows in English and Arabic.

## Deployment

Production is on **Vercel** (project connected to this repository's `main`
branch — **every push to `main` auto-deploys** to
<https://terrax-ai.vercel.app>). `vercel.json` sets the build command
(`python3 build.py && bash scripts/build_gee.sh`), output directory
(`public`), clean URLs, and function durations (classification runs up to
300 s). `requirements.txt` provides Pillow for the build.

## Team

TerraX is a university graduation project (Misr University for Science and
Technology). Team-member cards on the About page are placeholders pending the
final names and supervisor credit.

## Credits

Sentinel-1 / Sentinel-2 imagery © Copernicus / ESA · basemap imagery © Esri,
Maxar, Earthstar Geographics · streets © OpenStreetMap contributors ·
Leaflet (BSD-2) · proj4js (MIT) · Poppins & Cairo fonts (OFL) · site
photographs are real imagery (see `work/IMAGE_SOURCES.md` for provenance).

## License

MIT for this repository's code. The vendored libraries keep their own
licenses (see `vendor/`). Earth Engine use follows Google's non-commercial /
academic terms.
