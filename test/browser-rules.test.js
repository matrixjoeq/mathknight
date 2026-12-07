/* Browser coverage for drag, the hint button, and refresh restoring an open run.
   Logic rules live in test/rules.test.js. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");

const root = path.resolve(__dirname, "..");
const chromePath = ["/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => fs.existsSync(p));
if (!chromePath) throw new Error("需要本机的 Google Chrome 才能跑界面测试");

function serve() {
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webp": "image/webp" };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const rel = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    const file = path.join(root, rel);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end("missing");
      return;
    }
    res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

function origin(server) {
  return "http://127.0.0.1:" + server.address().port + "/";
}

async function drag(page, handle, x, y) {
  await handle.evaluate((el) => el.scrollIntoView({ block: "center", inline: "nearest" }));
  const box = await handle.boundingBox();
  const sx = box.x + box.width / 2;
  const sy = box.y + box.height / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 18 });
  await page.mouse.up();
}

async function dice(page) {
  return page.$$(".dice-row .die");
}

async function dropOnExpr(page, index) {
  const expr = await page.$(".expr");
  const die = (await dice(page))[index];
  await die.evaluate((el) => el.scrollIntoView({ block: "center", inline: "nearest" }));
  await expr.evaluate((el) => el.scrollIntoView({ block: "nearest", inline: "nearest" }));
  const box = await expr.boundingBox();
  const from = await die.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 20, box.y + box.height / 2, { steps: 18 });
  await page.mouse.up();
}

test("drag builds an expression, hint opens, and refresh restores the run", { timeout: 60000 }, async () => {
  const server = await serve();
  const browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.on("pageerror", (err) => { throw err; });
    await page.goto(origin(server), { waitUntil: "networkidle0" });
    await page.evaluate(() => {
      const run = MK.createRun("base", "easy", () => 0);
      run.fight.dice.forEach((d, i) => { d.value = [1, 1, 2, 1][i]; });
      run.fight.enemyDice = [4];
      run.fight.enemyBase = 9;
      run.fight.expr = [];
      run.fight.steps = [];
      run.fight.caret = 0;
      localStorage.setItem("mk-spellblade-run", JSON.stringify(run));
    });
    await page.reload({ waitUntil: "networkidle0" });
    await page.waitForSelector(".qmark");
    const labels = await page.$$eval(".dice-row .die", (nodes) => nodes.map((n) => n.getAttribute("aria-label")));
    assert.deepEqual(labels, ["1点", "1点", "2点", "1点"]);
    assert.equal(await page.$eval(".target .num", (n) => n.textContent), "9");

    await page.click(".qmark");
    await page.waitForSelector(".modal");
    const hint = await page.$eval(".modal", (n) => n.textContent);
    assert.match(hint, /NO EXPONENTS ALLOWED/);
    assert.match(hint, /至少使用 4 颗骰子/);
    await page.click("[data-act=close-hint]");
    assert.equal(await page.$(".modal"), null);

    const banner = await (await page.$(".banner")).boundingBox();
    await drag(page, (await dice(page))[0], banner.x + 30, banner.y + 12);
    assert.match(await page.$eval(".error", (n) => n.textContent), /把骰子拖到算式/);

    await dropOnExpr(page, 0);
    assert.equal(await page.$eval(".expr", (n) => n.textContent.trim()), "1");
    await dropOnExpr(page, 0);
    assert.match(await page.$eval(".error", (n) => n.textContent), /已经用过/);

    const savedId = await page.evaluate(() => JSON.parse(localStorage.getItem("mk-spellblade-run")).id);
    const savedDie = await page.evaluate(() => JSON.parse(localStorage.getItem("mk-spellblade-run")).fight.dice.map((d) => d.value));
    await page.reload({ waitUntil: "networkidle0" });
    await page.waitForSelector(".expr .token");
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("mk-spellblade-run")).id), savedId);
    assert.deepEqual(await page.$$eval(".dice-row .die", (nodes) => nodes.map((n) => n.getAttribute("aria-label"))), ["1点，已在算式里", "1点", "2点", "1点"]);
    assert.deepEqual(savedDie, [1, 1, 2, 1]);
    assert.match(await page.$eval(".expr", (n) => n.textContent), /1/);
    assert.equal(await page.$eval("img.art", (n) => n.alt), "Silent Knight");

    await page.click("[data-act=clear]");
    await page.click("[data-act=solve]");
    assert.match(await page.$eval(".error", (n) => n.textContent), /先拖入骰子组成算式/);

    await dropOnExpr(page, 0);
    await page.click('[data-act=op][data-op="+"]');
    await dropOnExpr(page, 1);
    await page.click("[data-act=solve]");
    assert.match(await page.$eval(".error", (n) => n.textContent), /至少要使用 4 颗骰子/);

    await page.click("[data-act=clear]");
    await page.click('[data-act=paren][data-p="("]');
    await dropOnExpr(page, 0);
    await page.click('[data-act=op][data-op="+"]');
    await dropOnExpr(page, 1);
    await page.click('[data-act=paren][data-p=")"]');
    await page.click('[data-act=op][data-op="*"]');
    await page.click('[data-act=paren][data-p="("]');
    await dropOnExpr(page, 2);
    await page.click('[data-act=op][data-op="/"]');
    await dropOnExpr(page, 3);
    await page.click('[data-act=paren][data-p=")"]');
    await page.click("[data-act=solve]");
    assert.match(await page.$eval(".error", (n) => n.textContent), /结果是 4，目标是 9/);

    await page.evaluate(() => {
      const run = JSON.parse(localStorage.getItem("mk-spellblade-run"));
      run.fight.enemyBase = 4;
      run.fight.expr = [];
      run.fight.caret = 0;
      localStorage.setItem("mk-spellblade-run", JSON.stringify(run));
    });
    await page.reload({ waitUntil: "networkidle0" });
    await page.waitForSelector(".dice-row .die");
    await page.click('[data-act=paren][data-p="("]');
    await dropOnExpr(page, 0);
    await page.click('[data-act=op][data-op="+"]');
    await dropOnExpr(page, 1);
    await page.click('[data-act=paren][data-p=")"]');
    await page.click('[data-act=op][data-op="*"]');
    await page.click('[data-act=paren][data-p="("]');
    await dropOnExpr(page, 2);
    await page.click('[data-act=op][data-op="/"]');
    await dropOnExpr(page, 3);
    await page.click('[data-act=paren][data-p=")"]');
    await page.click("[data-act=solve]");
    await page.waitForSelector("h2");
    assert.match(await page.$eval("h2", (n) => n.textContent), /击败了 Silent Knight/);
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("a chain step stays legal, including a negative result, and a filled operator box is no longer open", { timeout: 60000 }, async () => {
  const server = await serve();
  const browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.on("pageerror", (err) => { throw err; });
    await page.goto(origin(server), { waitUntil: "networkidle0" });
    await page.evaluate(() => {
      const run = MK.createRun("base", "easy", () => 0);
      run.fight.cardId = "forgotten-duellist";
      run.fight.enemyDice = [9];
      run.fight.enemyBase = 9;
      run.fight.expr = [];
      run.fight.steps = [];
      run.fight.caret = 0;
      run.fight.dice.forEach((d, i) => { d.value = [1, 1, 2, 1][i]; });
      localStorage.setItem("mk-spellblade-run", JSON.stringify(run));
    });
    await page.reload({ waitUntil: "networkidle0" });
    await dropOnExpr(page, 0);
    await page.click('[data-act=op][data-op="+"]');
    await dropOnExpr(page, 1);
    await page.click("[data-act=step]");
    const shown = await page.evaluate(() => ({
      lines: [...document.querySelectorAll(".checks li")].map((n) => ({
        text: n.textContent,
        gap: n.classList.contains("gap")
      })),
      add: document.querySelector(".op-row .row-cap").textContent.trim()
    }));
    const step = shown.lines.find((line) => line.text.includes("上一步结果 2") && line.text.includes("终点是 9"));
    assert.ok(step);
    assert.equal(step.gap, false);
    assert.equal(shown.lines.some((line) => line.text.includes("比目标少")), false);
    assert.equal(shown.lines.some((line) => /结果是 2，目标是 9/.test(line.text)), false);
    assert.equal(shown.add, "还能放 0");

    await page.click("[data-act=clear]");
    await dropOnExpr(page, 0);
    await page.click('[data-act=op][data-op="-"]');
    await dropOnExpr(page, 2);
    await page.click("[data-act=step]");
    const negative = await page.evaluate(() => [...document.querySelectorAll(".checks li")].map((n) => ({
      text: n.textContent,
      gap: n.classList.contains("gap")
    })));
    const down = negative.find((line) => line.text.includes("上一步结果 -1") && line.text.includes("终点是 9"));
    assert.ok(down);
    assert.equal(down.gap, false);
    assert.equal(negative.some((line) => /结果是 -1，目标是 9/.test(line.text)), false);
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("pause freezes the run clock until play resumes", { timeout: 60000 }, async () => {
  const server = await serve();
  const browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.on("pageerror", (err) => { throw err; });
    await page.goto(origin(server), { waitUntil: "networkidle0" });
    await page.evaluate(() => {
      localStorage.setItem("mk-spellblade-run", JSON.stringify(MK.createRun("base", "easy", () => 0)));
    });
    await page.reload({ waitUntil: "networkidle0" });
    await page.click("[data-act=pause]");
    await page.waitForSelector("[data-act=resume]");
    const frozen = await page.$eval(".pause-panel [data-clock]", (n) => n.textContent);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const during = await page.evaluate(() => ({
      text: document.querySelector(".pause-panel [data-clock]").textContent,
      pausedAt: JSON.parse(localStorage.getItem("mk-spellblade-run")).pausedAt
    }));
    assert.equal(during.text, frozen);
    assert.equal(typeof during.pausedAt, "number");
    await page.click("[data-act=resume]");
    assert.equal(await page.$("[data-act=resume]"), null);
    const pausedMs = await page.evaluate(() => JSON.parse(localStorage.getItem("mk-spellblade-run")).pausedMs);
    assert.ok(pausedMs >= 1000, "paused " + pausedMs);
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
