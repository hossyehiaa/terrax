const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.join(__dirname, ".."), OUT = path.join(__dirname, "screenshots-targeted");
fs.mkdirSync(OUT, { recursive: true });
const server = http.createServer((req, res) => { res.writeHead(200, {"Content-Type":"text/html"}); fs.createReadStream(path.join(ROOT,"public","index.html")).pipe(res); });
(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  for (const [tag,W,H] of [["desktop",1440,900],["mobile",390,844]]) {
    for (const lang of ["en","ar"]) {
      const ctx = await browser.newContext({ viewport:{width:W,height:H}, isMobile:W<768, hasTouch:W<768 });
      const page = await ctx.newPage();
      await page.goto(base+"#/login"); await page.evaluate(l=>localStorage.setItem("dv_lang",l),lang);
      await page.reload(); await page.waitForTimeout(500);
      const demo = page.locator("#demo-btn"); if (await demo.count()) { await demo.click(); await page.waitForTimeout(800); }
      await page.goto(base+"#/workspace"); await page.waitForTimeout(900);
      // inject realistic DSS table exactly as renderDss builds it
      await page.evaluate(() => {
        const wrap=document.getElementById("dss-wrap"), tbl=document.getElementById("dss-table");
        const res=document.querySelector(".tx2-results"); if(res){res.style.cssText="display:grid !important;opacity:1;visibility:visible";} document.getElementById("view-workspace").classList.add("tx2-has-results");
        wrap.hidden=false; let a=wrap; while(a){a.hidden=false; if(a.style){a.style.display=a===wrap?"block":a.style.display;} a=a.parentElement;} document.querySelectorAll("#results-body,#results-empty").forEach(e=>{e.hidden=false;e.style.display="block";});
        const ar=document.documentElement.lang==="ar";
        const rows=ar?[["موالح","19,538.10","195,381.0","107,459,550"],["بنجر السكر","13,580.95","271,619.0","44,817,135"],["قمح","12,010.40","33,629.1","22,819,760"],["خضروات","5,120.00","51,200.0","15,360,000"]]
                     :[["Citrus","19,538.10","195,381.0","107,459,550"],["Sugar Beet","13,580.95","271,619.0","44,817,135"],["Wheat","12,010.40","33,629.1","22,819,760"],["Vegetables","5,120.00","51,200.0","15,360,000"]];
        const head=ar?["المحصول","فدان","إنتاجية استرشادية (طن)","مياه استرشادية (م³)"]:["Crop","feddan","Indicative yield (t)","Indicative water (m³)"];
        tbl.innerHTML="<thead><tr>"+head.map((h,i)=>`<th class="${i?"num":"wrap"}">${h}</th>`).join("")+"</tr></thead><tbody>"+
          rows.map(r=>`<tr><td class="wrap"><span class="cell-class"><span class="swatch" style="background:#57b81e"></span><span>${r[0]}</span></span></td><td class="num">${r[1]}</td><td class="num">${r[2]}</td><td class="num">${r[3]}</td></tr>`).join("")+"</tbody>";
        wrap.scrollIntoView();
      });
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(OUT, `dss-${tag}-${lang}.png`) });
      console.log("dss",tag,lang, await page.evaluate(()=>{const t=document.getElementById("dss-table");const c=t.querySelector("td.wrap");return "cropCellW="+Math.round(c.getBoundingClientRect().width)+" tableW="+Math.round(t.getBoundingClientRect().width);}));
      if (W<768) {
        await page.goto(base+"#/help"); await page.waitForTimeout(800);
        await page.screenshot({ path: path.join(OUT, `help-mobile-${lang}.png`) });
        await page.goto(base+"#/workspace"); await page.waitForTimeout(900);
        await page.screenshot({ path: path.join(OUT, `workspace-mobile-${lang}.png`) });
        const borg=page.locator("#tx2-borg-btn"); if(await borg.count()){await borg.click();await page.waitForTimeout(1000);}
        const run=page.locator("#run-btn"); if(await run.count()){await run.click();await page.waitForTimeout(8000);}
        await page.evaluate(()=>{const e=document.querySelector(".tx2-results"); if(e) e.scrollIntoView();});
        await page.waitForTimeout(600);
        await page.screenshot({ path: path.join(OUT, `results-mobile-${lang}.png`) });
        console.log("mobile overflow",lang, await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth));
      }
      await ctx.close();
    }
  }
  await browser.close(); server.close();
})().catch(e=>{console.error(e);process.exit(1);});
