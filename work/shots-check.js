/* Usage: node work/shots-check.js <outdir> <width> <height> [run] */
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.join(__dirname, "..");
const OUT = path.join(__dirname, process.argv[2] || "screenshots-check");
const W = +(process.argv[3] || 1440), H = +(process.argv[4] || 900);
const DO_RUN = process.argv[5] === "run";
fs.mkdirSync(OUT, { recursive: true });
const server = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  fs.createReadStream(path.join(ROOT, "public", "index.html")).pipe(res);
});
(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const routes = [["home", "#/"], ["workspace", "#/workspace"], ["about", "#/about"], ["help", "#/help"], ["settings", "#/settings"]];
  for (const lang of ["en", "ar"]) {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: W < 768, hasTouch: W < 768 });
    const page = await ctx.newPage();
    page.on("pageerror", e => console.log("PAGEERROR", lang, e.message));
    await page.goto(base + "#/login");
    console.log("default-lang", lang, await page.evaluate(() => document.documentElement.lang + "/" + document.documentElement.dir));
    await page.evaluate(l => localStorage.setItem("dv_lang", l), lang);
    await page.reload(); await page.waitForTimeout(600);
    const demo = page.locator("#demo-btn");
    if (await demo.count()) { await demo.click(); await page.waitForTimeout(900); }
    for (const [name, hash] of routes) {
      await page.goto(base + hash); await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(OUT, `${name}-${lang}.png`) });
      console.log("shot", name, lang, "overflowX:", await page.evaluate(() => document.documentElement.scrollWidth - innerWidth));
    }
    // auth views fresh context
    for (const name of ["login", "signup"]) {
      const c2 = await browser.newContext({ viewport: { width: W, height: H }, isMobile: W < 768, hasTouch: W < 768 });
      const p2 = await c2.newPage();
      await p2.goto(base + "#/"); await p2.evaluate(l => localStorage.setItem("dv_lang", l), lang);
      await p2.reload(); await p2.waitForTimeout(400);
      await p2.goto(base + "#/" + name); await p2.waitForTimeout(800);
      await p2.screenshot({ path: path.join(OUT, `${name}-${lang}.png`) });
      console.log("shot", name, lang, "overflowX:", await p2.evaluate(() => document.documentElement.scrollWidth - innerWidth));
      await c2.close();
    }
    if (DO_RUN) {
      await page.goto(base + "#/workspace"); await page.waitForTimeout(800);
      const borg = page.locator("#tx2-borg-btn"); if (await borg.count()) { await borg.click(); await page.waitForTimeout(1200); }
      await page.screenshot({ path: path.join(OUT, `workspace-config-${lang}.png`) });
      const run = page.locator("#run-btn"); if (await run.count()) { await run.click(); await page.waitForTimeout(8000); }
      await page.screenshot({ path: path.join(OUT, `workspace-results-${lang}.png`) });
      const dss = page.locator("#dss-wrap");
      if (await dss.count()) { await dss.scrollIntoViewIfNeeded().catch(()=>{}); await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(OUT, `workspace-dss-${lang}.png`) }); }
      console.log("results", lang, await page.evaluate(() => {
        const t = document.getElementById("dss-table");
        return t ? t.innerText.replace(/\s+/g, " ").slice(0, 200) : "no-dss";
      }));
    }
    await ctx.close();
  }
  await browser.close(); server.close();
})().catch(e => { console.error(e); process.exit(1); });
