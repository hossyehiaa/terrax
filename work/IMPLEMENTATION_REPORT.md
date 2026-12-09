# TerraX / Delta Vision — Figma UI Rebuild: Implementation Report

Branch: `terrax-figma-ui` (from `d0391cd`, local commit only — not pushed, not deployed).

## Approach
Option A from the task: Figma layout/spacing/card structure/typography hierarchy, re-mapped to the
TerraX palette — `#012B65` Deep Navy (dark surfaces), `#033980`/`#0674C8` Blue,
`#469E07`/`#67B307` Agri Green (primary buttons, active pills, logo accent), `#F4F8FB` light surface.
Brand: "TerraX" SVG logo with leaf, subtitle "AI-Powered Land & Crop Intelligence",
tagline "Smarter Earth. Smarter Agriculture."; "Delta Vision" kept as the graduation-project
subtitle/context. Serif display headings in LTR (Georgia), Cairo in RTL. Fully rounded pill buttons,
soft-shadow cards. Map class colors were NOT changed.

## Per screen
1. **Home** — dark navy gradient hero (pill badge "New — Sentinel-2 · Google Earth Engine · Nile
   Delta", serif headline "Crop maps of the Nile Delta, measured in feddan.", Start classifying /
   How it works, stats, aerial photo + floating Borj El Arab study-area card), existing carousel /
   outputs / features sections re-themed, 4-step "How it works" (numbered circles), new
   "Built on real field points" dark honesty band (455 train / 340 withheld, L1 86.1% OA,
   Kappa 0.721), new "Two levels, two seasons" section (L1 4 classes; Winter 9 classes 370/279;
   Summer 8 classes 315/247), green CTA band, navy footer.
2. **Workspace 02a/02b/03** — the live workspace layout is preserved (all cards, map toolbar,
   results), with the configuration column restyled as the Figma dark navy panel (steps/sections,
   green-accent drop zone, pills); map + results stay light for legibility and print fidelity.
   Empty state = existing results-empty panel; result state is the live results panel (not faked).
3. **About** (`#/about`, new) — breadcrumb, dark hero, mission quote, 3 value cards, 7-step
   METHOD timeline (72-band fusion), algorithms/league links to the existing `#/algorithms`
   page, 12 numbered team placeholder cards, supervisor placeholder strip, credits chips.
4. **Help** (`#/help`, new) — HELP CENTER eyebrow, serif title, search field + popular chips,
   step-by-step cards and FAQ accordion reusing the existing guide content (first FAQ open),
   TRANSPARENCY Live/Preview/Indicative cards, dark "Talk to the team" card. The original
   `#/guide` page remains available.
5. **Settings** (`#/settings`, new, Figma 06b) — sticky left nav (Profile / Preferences /
   Analysis defaults / Map / Notifications / Your data), profile fields seeded from the session,
   language EN/AR radio-equivalent select (applies live), area unit, theme, notification toggles,
   Export everything (JSON download), Delete run history, Log out, sticky bottom save bar.
   Analysis defaults (algorithm, RF trees, cloud cover) and map defaults (basemap label,
   overlay opacity) persist to `localStorage` (`tx_settings`) and are applied into the existing
   `dv_prefs` workspace state — no backend invented.
6. **Login** — split panel: very large dark navy rounded panel with the TerraX logo only on one
   side; narrow form with WELCOME BACK eyebrow, serif "Log in", password field, Forgot password
   link, Keep-me-signed-in checkbox, full-width dark Log in button, "or" divider, demo box with
   **#demo-btn unchanged**.
7. **Signup** — same split; GET STARTED eyebrow, serif title, name, role dropdown, organisation,
   email, password + hint, confirm, terms checkbox, full-width dark Create account button.
   All original field IDs preserved (`#su-name`, `#su-org`, `#su-email`, `#su-password`, `#su-confirm`).

Existing `#/algorithms`, `#/upload`, `#/guide` routes remain fully working (linked from footer
and About); the top nav now shows Home / Workspace / About / Help / Settings + العربية pill +
Demo avatar / Log in / Sign up, per Figma.

## Non-regression
- Untouched: `gee_src/engine.ts`, `api/**`, DB schemas, 455/340 split, 72-band fusion, AOI logic,
  `src/geo.js`, `src/auth.js`, `src/srv.js`, `src/data.js`.
- All pre-existing DOM IDs/hooks preserved (verified by the test suites, which query them:
  `#demo-btn`, `#year-select`, `#sample-aoi-btn`, `#aoi-summary`, `#run-btn`, `#results-run`,
  `#fusion-chip`/`#feature-stack-line` are created by app.js at runtime as before, etc.).
- `src/app.js` changes are additive only: VIEWS extended with about/help/settings, `renderTxPages()`,
  settings persistence/wiring. `src/i18n.js`: brand/nav copy + one new `tx.*` dictionary block,
  added identically in EN and AR.
- One test assertion updated: `test/i18n.test.js` LATIN_OK allow-list gained `brand.name`
  (the TerraX wordmark is Latin in both languages by design).

## Known Figma/copy deviations
- Borj El Arab area: static Figma copy uses the standardized **141,840.48 feddans** as instructed;
  live computed values (hero card, AOI summary, results totals) still come from the real geometry
  (141,841.26 feddans / 595.73 km²) and the tests that lock them — geometry was not falsified.
- Exact Figma hex/font tokens were not inspectable (no Dev Mode); Option A mapping used instead,
  per the task brief. Serif = Georgia (bundled Poppins/Cairo kept for body/UI; no new webfont
  downloads, keeping the single-file offline build intact).
- Workspace result-state (03) screenshot requires a live GEE run; screenshots capture the real
  empty/config states only — results were not faked.

## Tests
Environment note: `npm ci` installed deps; the Playwright browser download failed, so the
locally cached Chromium 1255 was symlinked as revision 1200 (the version this repo's
Playwright 1.57 expects) — all browser suites then ran normally.

- geo.test.js: **143 passed, 0 failed**
- auth.test.js: **39 passed, 0 failed**
- i18n.test.js: **120 passed, 0 failed**
- live.test.js: **12 passed, 0 failed**
- live_gee.test.js: **38 passed, 0 failed**
- custom_aoi.test.js: **24 passed, 0 failed**
- features.test.js: **54 passed, 0 failed**
- server_auth.test.js: **15 passed, 0 failed**
- e2e.js: **61 passed, 1 failed** — the single failure ("no console errors on load",
  `ERR_TUNNEL_CONNECTION_FAILED` for an external basemap tile request) reproduces identically
  on the pristine `d0391cd` baseline in this sandbox: pre-existing/environmental, not a regression.
- gee_unit.test.js: **62 passed, 1 failed** ("valid custom AOI reaches ee.Geometry") — also
  reproduces identically on the pristine `d0391cd` baseline; `gee_src/` and `api/` were not touched.
  Because `npm test` chains suites with `&&`, it stops at gee_unit; every other suite was run
  individually as listed above.
- No `live_fusion_chip.js` file exists in the repo (checked `test/` and `scripts/`); fusion-chip
  behaviour is covered by live_gee/features suites, which pass.

## Screenshots
`work/screenshots/` — Home, Workspace, About, Help, Settings, Login, Signup × EN/AR at 1440×900.
