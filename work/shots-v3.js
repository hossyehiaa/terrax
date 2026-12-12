/* TerraX UI screenshots-v3: serve public/ statically, capture each route EN+AR at 1440x900. */
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.join(__dirname, "..");
const OUT = path.join(__dirname, "screenshots-v3");
fs.mkdirSync(OUT, { recursive: true });
const server = http.createServer((req, res) => {
  const f = path.join(ROOT, "public", "index.html");
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  fs.createReadStream(f).pipe(res);
});
(async () => {
  await new Promise(r => server.listen(0, r));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/`;
  const browser = await chromium.launch();
  const routes = [["home", "#/"], ["workspace", "#/workspace"], ["about", "#/about"], ["help", "#/help"], ["settings", "#/settings"], ["login", "#/login"], ["signup", "#/signup"]];
  for (const lang of ["en", "ar"]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage(); page.on("console",m=>{if(m.type()==="error")console.log("CONSOLE",lang,m.text())}); page.on("pageerror",e=>console.log("PAGEERROR",lang,e.message));
    await page.goto(base + "#/login");
    await page.evaluate(l => localStorage.setItem("dv_lang", l), lang);
    // demo login so workspace/settings are reachable
    await page.reload(); await page.waitForTimeout(600);
    const demo = page.locator("#demo-btn");
    if (await demo.count()) { await demo.click(); await page.waitForTimeout(900); }
    for (const [name, hash] of routes) {
      if (name === "login" || name === "signup") {
        const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const p2 = await c2.newPage();
        await p2.goto(base + "#/");
        await p2.evaluate(l => localStorage.setItem("dv_lang", l), lang); await p2.reload(); await p2.waitForTimeout(500);
        await p2.goto(base + hash); await p2.waitForTimeout(900);
        await p2.screenshot({ path: path.join(OUT, `${name}-${lang}.png`) });
        console.log("shot", name, lang, "view-on:", await p2.evaluate(() => { const v = document.querySelector(".view.is-on"); return v ? v.id : "none"; }));
        await c2.close(); continue;
      }
      await page.goto(base + hash);
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(OUT, `${name}-${lang}.png`) });
      console.log("shot", name, lang, "view-on:", await page.evaluate(() => { const v = document.querySelector(".view.is-on"); return v ? v.id : "none"; }));
    }
    await page.goto(base + "#/workspace"); await page.waitForTimeout(800);
      const borg = page.locator("#tx2-borg-btn"); if (await borg.count()) { await borg.click(); await page.waitForTimeout(1200); }
      await page.screenshot({ path: path.join(OUT, "workspace-config-" + lang + ".png") }); console.log("shot workspace-config", lang);
      const run = page.locator("#run-btn"); if (await run.count()) { await run.click(); await page.waitForTimeout(7000); }
      await page.screenshot({ path: path.join(OUT, "workspace-results-" + lang + ".png") }); console.log("shot workspace-results", lang, await page.evaluate(() => { const e = document.getElementById("tx2-kpi-oa"); return e ? e.textContent : "?"; }));
      await ctx.close();
  }
  await browser.close(); server.close();
})().catch(e => { console.error(e); process.exit(1); });
