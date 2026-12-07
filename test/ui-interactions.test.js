/* Every on-screen control, at a phone width, a tablet width, and a desktop width.
   The play is the same. Only the viewport changes. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");

const root = path.resolve(__dirname, "..");
const port = 8766;
const chromePath = ["/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => fs.existsSync(p));
if (!chromePath) throw new Error("需要本机的 Google Chrome 才能跑界面测试");
const KEY = "mk-spellblade-run";

function serve() {
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webp": "image/webp" };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const rel = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      res.end("missing");
      return;
    }
    res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

async function fits(page) {
  const box = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth
  }));
  assert.ok(box.sw <= box.cw + 1, "page is wider than the viewport (" + box.sw + " > " + box.cw + ")");
}

async function reveal(page, handle) {
  await page.waitForFunction(() => [...document.images].every((img) => img.complete && img.naturalWidth > 0));
  await handle.evaluate((el) => {
    function place() {
      el.scrollIntoView({ block: "center", inline: "nearest" });
      const rect = el.getBoundingClientRect();
      const top = window.scrollY + rect.top - Math.max(12, (window.innerHeight - rect.height) / 2);
      window.scrollTo(0, Math.max(0, top));
    }
    place();
    return new Promise((resolve) => requestAnimationFrame(() => {
      place();
      resolve();
    }));
  });
}

async function clickVisible(page, selector) {
  const handle = await page.waitForSelector(selector, { visible: true, timeout: 8000 });
  await reveal(page, handle);
  const box = await handle.boundingBox();
  const vp = page.viewport();
  assert.ok(box && box.width >= 8 && box.height >= 8, selector + " is not visible");
  assert.ok(
    box.x >= -1 && box.y >= -1 && box.x + 8 <= vp.width && box.y + 8 <= vp.height,
    selector + " is outside the viewport"
  );
  const covered = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 24), r.top + Math.min(r.height / 2, 18));
    if (!hit) return "nothing";
    if (hit === el || el.contains(hit) || hit.contains(el)) return "";
    return hit.className || hit.tagName;
  }, selector);
  assert.equal(covered, "", selector + " is covered by " + covered);
  await handle.click();
  await fits(page);
}

async function drag(page, from, to) {
  await reveal(page, from);
  const a = await from.boundingBox();
  assert.ok(a && a.y >= 0 && a.y < page.viewport().height, "drag source is off screen");
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await reveal(page, to);
  const b = await to.boundingBox();
  assert.ok(b && b.y >= 0 && b.y < page.viewport().height, "drop target is off screen");
  await page.mouse.move(b.x + Math.min(Math.max(b.width / 2, 12), b.width - 8), b.y + Math.min(b.height / 2, 28), { steps: 18 });
  await page.mouse.up();
}

async function dropDie(page, index, selector) {
  const die = (await page.$$(".dice-row .die"))[index];
  const target = await page.waitForSelector(selector);
  await drag(page, die, target);
}

async function text(page) {
  return page.evaluate(() => document.body.innerText);
}

/* Glyph heights on the 1039×750 player cards: hearts, the tall operators, exponent digits, cubes. */
const PLAYER_GLYPHS = { heart: 68, operator: 95, exponent: 40, cube: 104 };

async function assertPlayerCardReadable(page) {
  await page.waitForFunction(() => {
    const img = document.querySelector(".player-card");
    return img && img.complete && img.naturalWidth > 0;
  });
  const info = await page.$eval(".player-card", (img) => {
    const box = img.getBoundingClientRect();
    const fit = getComputedStyle(img).objectFit;
    return {
      w: box.width,
      h: box.height,
      nw: img.naturalWidth,
      nh: img.naturalHeight,
      fit: fit,
      vw: window.innerWidth
    };
  });
  const scale = info.w / info.nw;
  assert.equal(info.fit, "contain");
  assert.ok(Math.abs(info.w / info.h - info.nw / info.nh) < 0.03, "player card is cropped");
  assert.ok(PLAYER_GLYPHS.heart * scale >= 20, "hearts are not readable (" + (PLAYER_GLYPHS.heart * scale).toFixed(1) + "px)");
  assert.ok(PLAYER_GLYPHS.operator * scale >= 28, "operators are not readable");
  assert.ok(PLAYER_GLYPHS.exponent * scale >= 12, "exponents are not readable (" + (PLAYER_GLYPHS.exponent * scale).toFixed(1) + "px)");
  assert.ok(PLAYER_GLYPHS.cube * scale >= 30, "cubes are not readable");
  if (info.vw >= 700) assert.ok(info.w >= 500, "player card stays small on a wide screen (" + info.w + "px)");
  else assert.ok(info.w >= 320, "player card stays small on a phone (" + info.w + "px)");
}

async function assertHintOutsideCard(page) {
  await page.waitForFunction(() => {
    const art = document.querySelector("img.art");
    const mark = document.querySelector(".qmark");
    return art && mark && art.complete && art.naturalWidth > 0;
  });
  const box = await page.evaluate(() => {
    const art = document.querySelector("img.art").getBoundingClientRect();
    const mark = document.querySelector(".qmark").getBoundingClientRect();
    return {
      art: { left: art.left, top: art.top, right: art.right, bottom: art.bottom },
      q: { left: mark.left, top: mark.top, right: mark.right, bottom: mark.bottom, width: mark.width, height: mark.height }
    };
  });
  const overlaps = box.q.left < box.art.right - 0.5 && box.q.right > box.art.left + 0.5
    && box.q.top < box.art.bottom - 0.5 && box.q.bottom > box.art.top + 0.5;
  assert.equal(overlaps, false, "hint covers rewards, hearts, operators, dice, blocks, or enchanted boxes");
  assert.ok(box.q.width <= 40 && box.q.height <= 40, "hint button was not made smaller");
  assert.ok(box.q.width >= 30 && box.q.height >= 30, "hint button is too small to use");
  assert.ok(box.q.bottom <= box.art.top + 0.5, "hint is not outside the card");
  assert.ok(box.art.top - box.q.bottom <= 12, "hint is not in the card's corner");
  assert.ok(Math.abs(box.q.right - box.art.right) <= 2, "hint is not in the top-right corner");
}

async function assertRewardCard(page, name) {
  const handle = await page.waitForSelector(".reward-card");
  await reveal(page, handle);
  const info = await page.evaluate(() => {
    const img = document.querySelector(".reward-card");
    const r = img.getBoundingClientRect();
    const buttons = [...document.querySelectorAll("[data-act=up-die], [data-act=up-body], [data-act=up-ops]")].map((b) => {
      const br = b.getBoundingClientRect();
      return { left: br.left, top: br.top, right: br.right, bottom: br.bottom, act: b.getAttribute("data-act") };
    });
    function hit(xf, yf) {
      const el = document.elementFromPoint(r.left + r.width * xf, r.top + r.height * yf);
      if (!el) return "nothing";
      if (el === img || img.contains(el) || el.contains(img)) return "";
      return (el.className && String(el.className)) || el.tagName;
    }
    return {
      alt: img.alt,
      w: r.width,
      h: r.height,
      nw: img.naturalWidth,
      nh: img.naturalHeight,
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
      heart: hit(0.06, 0.08),
      boxes: hit(0.9, 0.36),
      buttons
    };
  });
  assert.equal(info.alt, name);
  assert.ok(info.w >= 280, "defeated card is too small to read (" + info.w + ")");
  assert.ok(Math.abs(info.w / info.h - info.nw / info.nh) < 0.04, "defeated card is cropped");
  assert.equal(info.heart, "", "the card's left reward is covered by " + info.heart);
  assert.equal(info.boxes, "", "the card's right reward is covered by " + info.boxes);
  info.buttons.forEach((b) => {
    const overlap = b.left < info.right - 1 && b.right > info.left + 1 && b.top < info.bottom - 1 && b.bottom > info.top + 1;
    assert.equal(overlap, false, b.act + " covers the defeated card");
  });
}

async function assertTuck(page, side, name) {
  const sel = ".tuck-" + side;
  const handle = await page.waitForSelector(sel + " img");
  await reveal(page, handle);
  const geo = await page.evaluate((s) => {
    const tuck = document.querySelector(s);
    const img = tuck.querySelector("img");
    const win = tuck.querySelector("picture").getBoundingClientRect();
    const player = document.querySelector(".player-card").getBoundingClientRect();
    const mark = document.querySelector(".qmark");
    const q = mark ? mark.getBoundingClientRect() : null;
    return {
      alt: img.alt,
      win: { left: win.left, right: win.right, top: win.top, bottom: win.bottom, width: win.width, height: win.height },
      player: { left: player.left, right: player.right, top: player.top, width: player.width },
      q: q && { left: q.left, right: q.right, top: q.top, bottom: q.bottom }
    };
  }, sel);
  assert.equal(geo.alt, name);
  assert.ok(geo.win.height >= 80, side + " tuck is not tall enough to show the reward");
  if (side === "left") {
    const visible = Math.min(geo.win.right, geo.player.left) - geo.win.left;
    assert.ok(geo.win.left < geo.player.left - 8, "left card is not left of the character");
    assert.ok(visible >= 32, "left card's reward edge is hidden (" + visible + ")");
    assert.ok(geo.win.right <= geo.player.left + 16, "left card covers the character");
  } else {
    const visible = geo.win.right - Math.max(geo.win.left, geo.player.right);
    assert.ok(geo.win.right > geo.player.right + 8, "right card does not extend past the character");
    assert.ok(visible >= 32, "right card's reward edge is hidden (" + visible + ")");
    assert.ok(geo.win.left >= geo.player.right - 16, "right card covers the character");
  }
  if (geo.q) {
    const overlap = geo.win.left < geo.q.right - 0.5 && geo.win.right > geo.q.left + 0.5
      && geo.win.top < geo.q.bottom - 0.5 && geo.win.bottom > geo.q.top + 0.5;
    assert.equal(overlap, false, side + " tuck covers the hint");
  }
}

async function assertHeartsUncovered(page) {
  const handle = await page.waitForSelector(".player-card");
  await reveal(page, handle);
  const hit = await page.evaluate(() => {
    const img = document.querySelector(".player-card");
    const r = img.getBoundingClientRect();
    const el = document.elementFromPoint(r.left + r.width * 0.08, r.top + r.height * 0.08);
    if (!el) return "nothing";
    if (el === img || img.contains(el) || el.contains(img)) return "";
    return (el.className && String(el.className)) || el.tagName;
  });
  assert.equal(hit, "", "a tucked card covers the character hearts: " + hit);
  const scale = await page.$eval(".player-card", (img) => {
    const box = img.getBoundingClientRect();
    return { w: box.width, h: box.height, nw: img.naturalWidth, nh: img.naturalHeight };
  });
  assert.ok(Math.abs(scale.w / scale.h - scale.nw / scale.nh) < 0.03, "player card is cropped");
  assert.ok(68 * (scale.w / scale.nw) >= 16, "hearts are not readable beside the tucked cards");
}

async function assertGainedColumn(page) {
  const rows = await page.evaluate(() => {
    return [...document.querySelectorAll(".op-row")].map((row) => {
      const boxes = [...row.querySelectorAll(".box")].map((b) => {
        const r = b.getBoundingClientRect();
        return { x: r.left, w: r.width, h: r.height, cls: b.className, mark: b.querySelector(".mark").textContent.trim(), op: b.getAttribute("data-op") };
      });
      return boxes;
    });
  });
  assert.equal(rows.length, 4);
  rows.forEach((boxes) => {
    assert.ok(boxes.length >= 2, boxes[0].op);
    assert.ok(boxes[0].cls.split(/\s+/).includes("home"), boxes[0].op + " lost the character column");
    assert.ok(boxes[1].cls.split(/\s+/).includes("gained"), boxes[0].op + " has no new column");
    assert.ok(boxes[1].x >= boxes[0].x + boxes[0].w - 1, boxes[0].op + " new column is not to the right");
    assert.ok(boxes[0].w >= 44 && boxes[1].w >= 44, boxes[0].op + " column is too small");
  });
  const byOp = {};
  rows.forEach((boxes) => { byOp[boxes[0].op] = boxes; });
  ["add", "mul", "div"].forEach((op) => {
    assert.ok(!byOp[op][1].cls.includes("blocked"), op + " gained a block the card did not grant");
    assert.ok(!byOp[op][1].cls.includes("enchanted"), op + " gained an enchantment the card did not grant");
  });
  assert.ok(byOp.sub[1].cls.includes("blocked"), "the inherited subtraction block is not on the new column");
  assert.equal(byOp.add[0].mark, "2");
  assert.equal(byOp.mul[0].mark, "3");
  assert.equal(byOp.div[0].mark, "4");
  assert.notEqual(byOp.add[1].mark, "2");
  assert.equal(byOp.sub[1].mark, "×");
  for (const op of ["add", "sub", "mul", "div"]) await assertBoxesOnScreen(page, op);
}

async function save(page, fn, ...args) {
  await page.evaluate(fn, ...args);
  await page.reload({ waitUntil: "networkidle0" });
}

async function armPuzzle(page, values, enemy) {
  await save(page, (vals, goal) => {
    const run = JSON.parse(localStorage.getItem("mk-spellblade-run"));
    run.screen = "fight";
    run.outcome = null;
    run.resolution = null;
    run.choice = null;
    run.fight.enemyDice = [goal];
    run.fight.enemyBase = goal;
    run.fight.level = 1;
    run.fight.phaseN = 1;
    run.fight.expr = [];
    run.fight.steps = [];
    run.fight.caret = 0;
    run.fight.exponents = {};
    run.fight.root = null;
    run.fight.dark = null;
    run.fight.awaiting = null;
    run.fight.rollImpossible = false;
    run.fight.rerollPick = [];
    run.fight.dice.forEach((d, i) => { if (vals[i] != null) d.value = vals[i]; });
    localStorage.setItem("mk-spellblade-run", JSON.stringify(run));
  }, values, enemy);
}

function classSet(cls) {
  return new Set(String(cls).split(/\s+/).filter(Boolean));
}

async function readBoxes(page, op) {
  return page.$$eval(".box[data-op=\"" + op + "\"]", (nodes) => nodes.map((n) => {
    const cs = getComputedStyle(n);
    const rect = n.getBoundingClientRect();
    const btn = n.querySelector("[data-act=clear-exp]");
    const btnRect = btn ? btn.getBoundingClientRect() : null;
    return {
      cls: n.className,
      mark: n.querySelector(".mark").textContent.trim(),
      bg: cs.backgroundColor,
      border: cs.borderTopColor,
      color: cs.color,
      opacity: cs.opacity,
      w: rect.width,
      h: rect.height,
      clear: btn ? btn.textContent.trim() : "",
      clearW: btnRect ? btnRect.width : 0,
      clearH: btnRect ? btnRect.height : 0
    };
  }));
}

function assertLockedPaint(box, label, paint) {
  const names = classSet(box.cls);
  assert.ok(names.has("locked"), label + " does not show the row lock (" + box.cls + ")");
  assert.equal(box.bg, paint.bg, label + " fill is not the blocked-box red");
  assert.equal(box.border, paint.border, label + " border is not the blocked-box border");
  assert.equal(box.color, paint.color, label + " text is not the blocked-box text");
  assert.equal(box.opacity, "1", label + " is faded");
  assert.ok(box.w >= 44 && box.h >= 44, label + " is not a visible cell");
}

function assertEnchantedOpen(box, label, before, lockPaint) {
  const names = classSet(box.cls);
  assert.ok(!names.has("locked"), label + " looks locked after the exponent");
  assert.ok(!names.has("blocked"), label + " looks blocked");
  assert.ok(names.has("enchanted"), label + " lost the enchanted frame");
  assert.equal(box.bg, before.bg, label + " fill changed");
  assert.equal(box.border, before.border, label + " border changed");
  assert.notEqual(box.bg, lockPaint.bg, label + " uses the lock fill");
  assert.notEqual(box.border, lockPaint.border, label + " uses the lock border");
  assert.notEqual(box.mark, "×", label + " shows a block mark");
  assert.equal(box.opacity, "1", label + " is faded");
  assert.ok(box.w >= 44 && box.h >= 44, label + " is not a visible cell");
}

function assertPowerCell(box, power) {
  assert.equal(box.mark, String(power), "exponent cell should keep showing " + power);
  assert.equal(box.clear, "取下");
  assert.ok(box.clearW >= 8 && box.clearH >= 8, "取下 is not visible on the exponent cell");
  assert.ok(classSet(box.cls).has("exponent"), "exponent cell lost its exponent mark");
}

async function assertBoxesOnScreen(page, op) {
  const count = await page.$$eval(".box[data-op=\"" + op + "\"]", (nodes) => nodes.length);
  for (let i = 0; i < count; i++) {
    const handle = (await page.$$(".box[data-op=\"" + op + "\"]"))[i];
    await reveal(page, handle);
    const box = await handle.boundingBox();
    const vp = page.viewport();
    assert.ok(box && box.width >= 44 && box.height >= 40, op + " box " + i + " has no size");
    assert.ok(box.y >= -1 && box.y + 8 <= vp.height, op + " box " + i + " is outside the viewport");
    const covered = await page.evaluate((name, index) => {
      const el = document.querySelectorAll(".box[data-op=\"" + name + "\"]")[index];
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 24));
      if (!hit) return "nothing";
      if (hit === el || el.contains(hit)) return "";
      return hit.className || hit.tagName;
    }, op, i);
    assert.equal(covered, "", op + " box " + i + " is covered by " + covered);
  }
}

/* Powers 2, 3, and 4. A locked row uses the blocked-box paint except on enchanted cells. */
async function assertExponentRowLocks(page) {
  const snapshot = await page.evaluate(() => localStorage.getItem("mk-spellblade-run"));
  try {
    await save(page, () => {
      const run = JSON.parse(localStorage.getItem("mk-spellblade-run"));
      function cell(extra) {
        return Object.assign({ blocked: false, enchanted: false, dispelled: false, holdsExponent: false }, extra || {});
      }
      run.screen = "fight";
      run.outcome = null;
      run.resolution = null;
      run.fight.cardId = "the-grey";
      run.fight.awaiting = null;
      run.fight.expr = [];
      run.fight.steps = [];
      run.fight.caret = 0;
      run.fight.exponents = {};
      run.fight.dice.forEach((d, i) => { d.value = 2; });
      run.fight.root = null;
      run.fight.dark = null;
      run.fight.rerollPick = [];
      run.fight.rows = {
        add: { boxes: [cell(), cell()] },
        sub: { boxes: [cell(), cell({ enchanted: true })] },
        mul: { boxes: [cell(), cell({ blocked: true })] },
        div: { boxes: [cell({ enchanted: true }), cell()] }
      };
      run.ops.add.exp = 2;
      run.ops.sub.exp = 2;
      run.ops.mul.exp = 3;
      run.ops.div.exp = 4;
      localStorage.setItem("mk-spellblade-run", JSON.stringify(run));
    });
    await page.waitForSelector(".box[data-op=div].enchanted");
    const before = {
      add: await readBoxes(page, "add"),
      sub: await readBoxes(page, "sub"),
      mul: await readBoxes(page, "mul"),
      div: await readBoxes(page, "div")
    };
    assert.ok(classSet(before.mul[1].cls).has("blocked"), "needed a blocked box as the lock reference");
    const lockPaint = { bg: before.mul[1].bg, border: before.mul[1].border, color: before.mul[1].color };
    assert.notEqual(before.add[0].bg, lockPaint.bg, "an open box already uses the lock fill");
    assert.ok(classSet(before.sub[1].cls).has("enchanted"));
    assert.ok(classSet(before.div[0].cls).has("enchanted"));
    assert.notEqual(before.div[0].border, lockPaint.border, "enchanted box already uses the lock border");
    assert.equal(before.add[0].mark, "2");
    assert.equal(before.add[1].mark, "");
    assert.equal(before.mul[0].mark, "3");
    assert.equal(before.div[0].mark, "4");

    await dropDie(page, 0, ".box[data-op=add]");
    await dropDie(page, 1, ".box[data-op=sub]");
    await dropDie(page, 2, ".box[data-op=mul]");
    await dropDie(page, 3, ".box[data-op=div]");
    assert.equal(await page.$(".error"), null);

    const pending = await readBoxes(page, "add");
    assert.ok(!classSet(pending[0].cls).has("locked"), "addition locks before the exponent is committed");
    assert.ok(!classSet(pending[1].cls).has("locked"), "the gained cell locks before commit");
    assertPowerCell(pending[0], 2);
    assert.equal(pending[1].mark, "");
    await clickVisible(page, '[data-act=op][data-op="+"]');
    assert.match(await page.$eval(".expr", (n) => n.textContent), /\+/);
    assert.equal(await page.$(".error"), null);
    await clickVisible(page, "[data-act=del]");

    for (let i = 0; i < 4; i++) {
      await dropDie(page, i, ".expr");
      await clickVisible(page, "[data-act=step]");
    }
    assert.match(await text(page), /第 1 步/);

    const add = await readBoxes(page, "add");
    const sub = await readBoxes(page, "sub");
    const mul = await readBoxes(page, "mul");
    const div = await readBoxes(page, "div");
    assertLockedPaint(add[1], "add gained box after exponent 2", lockPaint);
    assert.equal(add[1].mark, "×");
    assertLockedPaint(add[0], "add exponent 2 cell", lockPaint);
    assertPowerCell(add[0], 2);
    assertEnchantedOpen(sub[1], "enchanted gained box beside exponent 2", before.sub[1], lockPaint);
    assert.equal(sub[1].mark, "");
    assert.equal(sub[1].clear, "");
    assertLockedPaint(sub[0], "sub exponent 2 cell", lockPaint);
    assertPowerCell(sub[0], 2);
    assertLockedPaint(mul[1], "blocked gained box stays locked after exponent 3", lockPaint);
    assert.equal(mul[1].mark, "×");
    assertLockedPaint(mul[0], "mul exponent 3 cell", lockPaint);
    assertPowerCell(mul[0], 3);
    assertLockedPaint(div[1], "div gained box after exponent 4", lockPaint);
    assert.equal(div[1].mark, "×");
    assertEnchantedOpen(div[0], "enchanted exponent 4 cell", before.div[0], lockPaint);
    assertPowerCell(div[0], 4);

    for (const op of ["add", "sub", "mul", "div"]) await assertBoxesOnScreen(page, op);
    await fits(page);

    await clickVisible(page, '[data-act=clear-exp][data-op=add]');
    const cleared = await readBoxes(page, "add");
    assert.ok(!classSet(cleared[0].cls).has("locked"), "removing the exponent left the row locked");
    assert.ok(!classSet(cleared[1].cls).has("locked"), "removing the exponent left the gained cell locked");
    assert.equal(cleared[0].mark, "2");
    assert.equal(cleared[1].mark, "");
    assert.equal(cleared[0].clear, "");
    assert.equal(cleared[0].bg, before.add[0].bg);
    const still = await readBoxes(page, "div");
    assertLockedPaint(still[1], "another row stays locked", lockPaint);
    assertEnchantedOpen(still[0], "enchanted exponent 4 cell", before.div[0], lockPaint);
  } finally {
    await page.evaluate((raw) => localStorage.setItem("mk-spellblade-run", raw), snapshot);
    await page.reload({ waitUntil: "networkidle0" });
    await page.waitForSelector(".qmark");
  }
}

/* 3^2/(1+2) is legal only when the addition is committed before the exponent. */
async function assertExponentSameExpression(page) {
  const snapshot = await page.evaluate(() => localStorage.getItem("mk-spellblade-run"));
  try {
    await save(page, () => {
      const run = JSON.parse(localStorage.getItem("mk-spellblade-run"));
      run.screen = "fight";
      run.outcome = null;
      run.resolution = null;
      run.choice = null;
      run.version = "base";
      run.hp = 3;
      run.fight.cardId = "the-grey";
      run.fight.awaiting = null;
      run.fight.level = 1;
      run.fight.phaseN = 1;
      run.fight.enemyDice = [3];
      run.fight.enemyBase = 3;
      run.fight.expr = [];
      run.fight.steps = [];
      run.fight.caret = 0;
      run.fight.exponents = {};
      run.fight.root = null;
      run.fight.dark = null;
      run.fight.rollImpossible = false;
      run.fight.rollNote = "";
      run.fight.rerollPick = [];
      run.fight.dice.forEach((d, i) => { d.value = [3, 1, 2, 1][i]; });
      ["add", "sub", "mul", "div"].forEach((op) => {
        run.fight.rows[op].boxes.forEach((b) => {
          b.blocked = false;
          b.enchanted = false;
          b.dispelled = false;
          b.holdsExponent = false;
        });
      });
      localStorage.setItem("mk-spellblade-run", JSON.stringify(run));
    });
    await page.waitForSelector('[data-drop=exponent][data-op=add]');
    await dropDie(page, 0, '[data-drop=exponent][data-op=add]');
    const placed = await readBoxes(page, "add");
    assert.ok(!classSet(placed[0].cls).has("locked"), "placing the exponent locked addition");
    assertPowerCell(placed[placed.length - 1], 2);
    await dropDie(page, 0, ".expr");
    await clickVisible(page, '[data-act=op][data-op="/"]');
    await clickVisible(page, '[data-act=paren][data-p="("]');
    await dropDie(page, 1, ".expr");
    await clickVisible(page, '[data-act=op][data-op="+"]');
    await dropDie(page, 2, ".expr");
    await clickVisible(page, '[data-act=paren][data-p=")"]');
    await clickVisible(page, "[data-act=solve]");
    const early = await page.$eval(".error", (n) => n.textContent);
    assert.match(early, /可用次数/);
    await clickVisible(page, "[data-act=clear]");

    await dropDie(page, 1, ".expr");
    await clickVisible(page, '[data-act=op][data-op="+"]');
    await dropDie(page, 2, ".expr");
    await clickVisible(page, "[data-act=step]");
    assert.match(await text(page), /第 1 步 · 1 \+ 2 = 3 · 黄方块/);
    const hp = await page.evaluate(() => JSON.parse(localStorage.getItem("mk-spellblade-run")).hp);
    await clickVisible(page, "[data-act=undo]");
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("mk-spellblade-run")).hp), hp);
    assert.doesNotMatch(await text(page), /第 1 步/);
    await dropDie(page, 1, ".expr");
    await clickVisible(page, '[data-act=op][data-op="+"]');
    await dropDie(page, 2, ".expr");
    await clickVisible(page, "[data-act=step]");
    assert.equal(await page.$$eval('.box[data-op=add] .cube', (nodes) => nodes.length), 1);

    await dropDie(page, 0, '[data-drop=exponent][data-op=add]');
    await dropDie(page, 0, ".expr");
    await clickVisible(page, "[data-act=step]");
    assert.match(await text(page), /3\^2 = 9 · 指数/);
    const locked = await readBoxes(page, "add");
    assert.ok(classSet(locked[0].cls).has("locked"), "addition did not lock after the exponent");
    assert.equal(await page.$$eval('.box[data-op=add] .cube', (nodes) => nodes.length), 1);

    await clickVisible(page, '[data-act=use-save][data-i="1"]');
    await clickVisible(page, '[data-act=op][data-op="/"]');
    await clickVisible(page, '[data-act=use-save][data-i="0"]');
    await clickVisible(page, "[data-act=step]");
    assert.match(await text(page), /9 ÷ 3 = 3 · 黄方块/);
    assert.equal(await page.$$eval('.box[data-op=div] .cube', (nodes) => nodes.length), 1);
    await clickVisible(page, "[data-act=solve]");
    assert.match(await page.$eval(".error", (n) => n.textContent), /至少要使用 4 颗骰子/);
    await clickVisible(page, '[data-act=use-save][data-i="2"]');
    await clickVisible(page, '[data-act=op][data-op="*"]');
    await dropDie(page, 3, ".expr");
    await clickVisible(page, "[data-act=solve]");
    await page.waitForSelector("[data-act=up-die]");
    assert.match(await text(page), /击败了 The Grey/);
  } finally {
    await page.evaluate((raw) => localStorage.setItem("mk-spellblade-run", raw), snapshot);
    await page.reload({ waitUntil: "networkidle0" });
    await page.waitForSelector(".qmark");
  }
}

async function buildFour(page) {
  await clickVisible(page, '[data-act=paren][data-p="("]');
  await dropDie(page, 0, ".expr");
  await clickVisible(page, '[data-act=op][data-op="+"]');
  await dropDie(page, 1, ".expr");
  await clickVisible(page, '[data-act=paren][data-p=")"]');
  await clickVisible(page, '[data-act=op][data-op="*"]');
  await clickVisible(page, '[data-act=paren][data-p="("]');
  await dropDie(page, 2, ".expr");
  await clickVisible(page, '[data-act=op][data-op="/"]');
  await dropDie(page, 3, ".expr");
  await clickVisible(page, '[data-act=paren][data-p=")"]');
}

async function assertFiveRuleFixes(page) {
  const snapshot = await page.evaluate((key) => localStorage.getItem(key), KEY);
  try {
    await save(page, (key) => {
      const run = MK.createRun("base", "easy", () => 0);
      run.hp = 3;
      run.fight.cardId = "the-grey";
      run.fight.awaiting = null;
      run.fight.level = 1;
      run.fight.enemyDice = [8];
      run.fight.enemyBase = 8;
      run.fight.expr = [];
      run.fight.steps = [];
      run.fight.caret = 0;
      run.fight.exponents = {};
      run.fight.rollImpossible = false;
      run.fight.rollNote = "";
      run.fight.rerollPick = [];
      run.fight.dice = [
        { id: "gap-a", value: 2 },
        { id: "gap-b", value: 3 },
        { id: "gap-c", value: 1 },
        { id: "gap-d", value: 4 }
      ];
      ["add", "sub", "mul", "div"].forEach((op) => {
        run.fight.rows[op] = { boxes: [{ blocked: false, enchanted: false, dispelled: false, holdsExponent: false }] };
      });
      localStorage.setItem(key, JSON.stringify(run));
    }, KEY);
    await dropDie(page, 0, ".expr");
    await clickVisible(page, '[data-act=op][data-op="+"]');
    await dropDie(page, 1, ".expr");
    await clickVisible(page, "[data-act=step]");
    assert.match(await text(page), /第 1 步 · 2 \+ 3 = 5 · 黄方块/);
    await dropDie(page, 0, '[data-drop=exponent][data-op=mul]');
    assert.match(await page.$eval(".error", (n) => n.textContent), /确认过的步骤/);
    assert.match(await text(page), /第 1 步 · 2 \+ 3 = 5 · 黄方块/);
    assert.match(await text(page), /用 5/);
    const agreed = await page.evaluate((key) => {
      const step = JSON.parse(localStorage.getItem(key)).fight.steps[0];
      return { shown: step.value, settled: MK.evalTokens(step.tokens).value, exp: step.tokens[0].exp || 0 };
    }, KEY);
    assert.equal(agreed.shown, 5);
    assert.equal(agreed.settled, 5);
    assert.equal(agreed.exp, 0);
    assert.equal(await page.$$eval(".box[data-op=add] .cube", (nodes) => nodes.length), 1);
    await dropDie(page, 3, '[data-drop=exponent][data-op=mul]');
    await dropDie(page, 3, ".expr");
    await clickVisible(page, "[data-act=step]");
    assert.match(await text(page), /4\^3 = 64 · 指数/);
    assert.match(await text(page), /第 1 步 · 2 \+ 3 = 5 · 黄方块/);
    assert.equal(await page.$$eval(".box[data-op=add] .cube", (nodes) => nodes.length), 1);
    assert.equal(await page.$$eval(".box[data-op=mul] .cube", (nodes) => nodes.length), 0);
    const mul = await readBoxes(page, "mul");
    assert.ok(classSet(mul[0].cls).has("locked"), "the exponent row did not lock");

    await save(page, (key) => {
      const run = MK.createRun("spell", "easy", () => 0);
      function cell(extra) {
        return Object.assign({ blocked: false, enchanted: false, dispelled: false, holdsExponent: false }, extra || {});
      }
      run.fight.cardId = "the-nice-one";
      run.fight.awaiting = "nice";
      run.fight.niceLeft = 3;
      run.fight.dice = [];
      run.fight.expr = [];
      run.fight.steps = [];
      run.fight.rows = {
        add: { boxes: [cell(), cell({ blocked: true })] },
        sub: { boxes: [cell(), cell()] },
        mul: { boxes: [cell({ blocked: true })] },
        div: { boxes: [cell()] }
      };
      localStorage.setItem(key, JSON.stringify(run));
    }, KEY);
    assert.equal(await page.$('[data-act=nice][data-op=add][data-i="1"]'), null);
    await clickVisible(page, '[data-act=nice][data-op=sub][data-i="0"]');
    const sub = await page.$$eval(".box[data-op=sub]", (nodes) => nodes.map((n) => n.classList.contains("blocked")));
    const add = await page.$$eval(".box[data-op=add]", (nodes) => nodes.map((n) => n.classList.contains("blocked")));
    assert.deepEqual(sub, [true, false]);
    assert.deepEqual(add, [false, true]);

    await save(page, (key) => {
      const run = MK.createRun("base", "easy", () => 0);
      function tuck(cardId, nextId) {
        run.screen = "upgrade";
        run.resolution = { cardId: cardId, heal: 0, diePenalty: 0, cubePenalty: 0, unusedDice: 0, unusedCubes: 0, hp: run.hp };
        run.fight = null;
        run.outcome = null;
        run.choice = null;
        run.tier = "l1";
        run.middle = [nextId];
        run.level2 = [];
        run.bossId = null;
      }
      const orig = Math.random;
      Math.random = () => 0;
      try {
        tuck("the-grey", "clockwork-fiend");
        MK.chooseUpgrade(run, { type: "ops" });
        tuck("clockwork-fiend", "cerulean-sorcerer");
        MK.chooseUpgrade(run, { type: "ops" });
      } finally {
        Math.random = orig;
      }
      localStorage.setItem(key, JSON.stringify(run));
    }, KEY);
    const beforeCer = await page.evaluate((key) => {
      const run = JSON.parse(localStorage.getItem(key));
      return {
        hp: run.hp,
        ops: MK.OPS.map((op) => run.ops[op].boxes.length),
        rows: MK.OPS.map((op) => run.fight.rows[op].boxes.length)
      };
    }, KEY);
    await clickVisible(page, '[data-act=pick-column][data-i="0"]');
    await clickVisible(page, ".dice-row .die");
    await clickVisible(page, "[data-act=reroll]");
    const afterCer = await page.evaluate((key) => {
      const run = JSON.parse(localStorage.getItem(key));
      return {
        hp: run.hp,
        ops: MK.OPS.map((op) => run.ops[op].boxes.length),
        rows: MK.OPS.map((op) => run.fight.rows[op].boxes.length),
        cards: run.upgrades.filter((item) => item.type === "ops").map((item) => item.cardId)
      };
    }, KEY);
    assert.equal(afterCer.hp, beforeCer.hp - 1);
    assert.deepEqual(beforeCer.ops, [3, 3, 3, 3]);
    assert.deepEqual(beforeCer.rows, [3, 3, 3, 3]);
    assert.deepEqual(afterCer.ops, [2, 2, 2, 2]);
    assert.deepEqual(afterCer.rows, [2, 2, 2, 2]);
    assert.deepEqual(afterCer.cards, ["clockwork-fiend"]);

    await save(page, (key) => {
      const run = MK.createRun("base", "easy", () => 0);
      run.screen = "upgrade";
      run.fight = null;
      run.outcome = null;
      run.actionCubes = 6;
      run.hp = 3;
      run.resolution = { cardId: "forest-titan", heal: 0, diePenalty: 0, cubePenalty: 0, unusedDice: 0, unusedCubes: 0, hp: 3 };
      run.tier = "l2";
      run.middle = [];
      run.level2 = [];
      run.bossId = null;
      localStorage.setItem(key, JSON.stringify(run));
    }, KEY);
    await page.waitForSelector("[data-act=up-body]");
    assert.equal(await page.$eval("[data-act=up-body]", (n) => n.disabled), true);
    assert.match(await page.$eval("[data-act=up-body]", (n) => n.textContent), /生命/);
    assert.match(await page.$eval("[data-act=up-body]", (n) => n.textContent), /行动方块/);
    await clickVisible(page, "[data-act=up-body]");
    const stayed = await page.evaluate((key) => {
      const run = JSON.parse(localStorage.getItem(key));
      const res = MK.chooseUpgrade(run, { type: "body" });
      return { hp: run.hp, cubes: run.actionCubes, screen: JSON.parse(localStorage.getItem(key)).screen, error: res.error };
    }, KEY);
    assert.equal(stayed.screen, "upgrade");
    assert.equal(stayed.hp, 3);
    assert.equal(stayed.cubes, 6);
    assert.match(stayed.error, /上限/);

    await save(page, (key) => {
      const run = MK.createRun("base", "easy", () => 0);
      run.screen = "upgrade";
      run.fight = null;
      run.outcome = null;
      run.resolution = { cardId: "silent-knight", heal: 0, diePenalty: 0, cubePenalty: 0, unusedDice: 0, unusedCubes: 0, hp: run.hp };
      run.tier = "l2";
      run.middle = [];
      run.level2 = [];
      run.bossId = null;
      MK.OPS.forEach((op) => {
        const target = op === "add" ? 7 : 6;
        while (run.ops[op].boxes.length < target) run.ops[op].boxes.push({ enchanted: false });
      });
      localStorage.setItem(key, JSON.stringify(run));
    }, KEY);
    assert.equal(await page.$eval("[data-act=up-ops]", (n) => n.disabled), false);
    await clickVisible(page, "[data-act=up-ops]");
    const grown = await page.evaluate((key) => {
      const run = JSON.parse(localStorage.getItem(key));
      const out = {};
      MK.OPS.forEach((op) => { out[op] = run.ops[op].boxes.length; });
      return out;
    }, KEY);
    assert.equal(grown.add, 8);
    assert.equal(grown.sub, 7);
    assert.equal(grown.mul, 7);
    assert.equal(grown.div, 7);
    await fits(page);
  } finally {
    await page.evaluate((key, raw) => localStorage.setItem(key, raw), KEY, snapshot);
    await page.reload({ waitUntil: "networkidle0" });
    await page.waitForSelector(".qmark");
  }
}

async function play(page) {
  await page.goto("http://127.0.0.1:" + port + "/", { waitUntil: "networkidle0" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "networkidle0" });
  await fits(page);

  await clickVisible(page, '[data-act=set-ver][data-v=spell]');
  assert.equal(await page.$eval('[data-act=set-ver][data-v=spell]', (n) => n.getAttribute("aria-pressed")), "true");
  await clickVisible(page, '[data-act=set-ver][data-v=base]');
  assert.equal(await page.$eval('[data-act=set-ver][data-v=base]', (n) => n.getAttribute("aria-pressed")), "true");
  await clickVisible(page, '[data-act=set-dif][data-d=hard]');
  await clickVisible(page, '[data-act=set-dif][data-d=random]');
  await clickVisible(page, '[data-act=set-dif][data-d=easy]');
  assert.equal(await page.$eval('[data-act=set-dif][data-d=easy]', (n) => n.getAttribute("aria-pressed")), "true");

  await clickVisible(page, '[data-act=hist]');
  assert.match(await text(page), /还没有打完或放弃的对局/);
  await clickVisible(page, '[data-act=back]');
  await clickVisible(page, '[data-act=start]');
  await page.waitForSelector(".qmark");
  await fits(page);
  assert.equal(await page.$eval(".player-card", (n) => n.alt), "3 心玩家");
  assert.match(await page.$eval(".player-card", (n) => n.getAttribute("src")), /page-01-card-01\.png/);
  assert.deepEqual(await page.$$eval(".op-board .mark", (nodes) => nodes.map((n) => n.textContent.trim())), ["2", "2", "3", "4"]);
  assert.equal(await page.$$eval(".box.enchanted", (nodes) => nodes.length), 0);
  await assertPlayerCardReadable(page);
  await assertHintOutsideCard(page);
  await assertExponentRowLocks(page);
  await assertExponentSameExpression(page);
  await assertFiveRuleFixes(page);

  await save(page, () => {
    const run = JSON.parse(localStorage.getItem("mk-spellblade-run"));
    run.middle = ["the-grey", "wrought-ape", "clockwork-fiend", "river-guard", "forest-titan", "flameborn"];
    run.level2 = [];
    run.bossId = "cerulean-sorcerer";
    run.tier = "l1";
    run.fight.enemyDice = [4];
    run.fight.enemyBase = 4;
    run.fight.expr = [];
    run.fight.steps = [];
    run.fight.caret = 0;
    run.fight.exponents = {};
    run.fight.dice.forEach((d, i) => { d.value = [1, 1, 2, 1][i]; });
    localStorage.setItem("mk-spellblade-run", JSON.stringify(run));
  });
  await page.waitForSelector(".qmark");
  await assertHintOutsideCard(page);

  await clickVisible(page, ".qmark");
  assert.match(await page.$eval(".modal", (n) => n.textContent), /NO EXPONENTS ALLOWED/);
  await clickVisible(page, "[data-act=close-hint]");
  assert.equal(await page.$(".modal"), null);

  await clickVisible(page, ".dice-row .die");
  assert.ok(await page.$(".die.picked"));
  await clickVisible(page, ".die.picked");
  assert.equal(await page.$(".die.picked"), null);

  await clickVisible(page, '[data-act=op][data-op="-"]');
  await clickVisible(page, "[data-act=del]");
  assert.equal((await page.$eval(".expr", (n) => n.textContent)).trim(), "");
  await dropDie(page, 0, ".expr");
  await clickVisible(page, "[data-act=rm]");
  await clickVisible(page, "[data-act=clear]");

  await dropDie(page, 0, '[data-drop=exponent][data-op=add]');
  assert.match(await page.$eval(".error", (n) => n.textContent), /禁止指数/);

  await dropDie(page, 0, ".expr");
  await page.click("[data-act=solve]");
  assert.match(await page.$eval(".error", (n) => n.textContent), /至少要使用 4 颗骰子/);

  await clickVisible(page, "[data-act=clear]");
  await dropDie(page, 0, ".expr");
  await clickVisible(page, '[data-act=op][data-op="+"]');
  const runId = await page.evaluate(() => JSON.parse(localStorage.getItem("mk-spellblade-run")).id);
  const hp = await page.evaluate(() => JSON.parse(localStorage.getItem("mk-spellblade-run")).hp);
  await page.reload({ waitUntil: "networkidle0" });
  await page.waitForSelector(".expr .token");
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("mk-spellblade-run")).id), runId);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("mk-spellblade-run")).hp), hp);
  assert.deepEqual(await page.$$eval(".dice-row .die", (nodes) => nodes.map((n) => n.getAttribute("aria-label"))), ["1点，已在算式里", "1点", "2点", "1点"]);
  assert.match(await page.$eval(".expr", (n) => n.textContent), /1/);
  assert.match(await page.$eval(".expr", (n) => n.textContent), /\+/);
  assert.equal(await page.$eval("img.art", (n) => n.alt), "Silent Knight");

  await clickVisible(page, "[data-act=clear]");
  await clickVisible(page, ".dice-row .die");
  const hpBefore = await page.evaluate(() => JSON.parse(localStorage.getItem("mk-spellblade-run")).hp);
  await clickVisible(page, "[data-act=reroll]");
  const hpAfter = await page.evaluate(() => JSON.parse(localStorage.getItem("mk-spellblade-run")).hp);
  assert.equal(hpAfter, hpBefore - 1);

  await save(page, () => {
    const run = JSON.parse(localStorage.getItem("mk-spellblade-run"));
    run.fight.enemyBase = 4;
    run.fight.enemyDice = [4];
    run.fight.expr = [];
    run.fight.steps = [];
    run.fight.exponents = {};
    run.fight.rollImpossible = false;
    const vals = [1, 1, 2, 1];
    run.fight.dice.forEach((d, i) => { if (vals[i] != null) d.value = vals[i]; });
    localStorage.setItem("mk-spellblade-run", JSON.stringify(run));
  });
  await buildFour(page);
  await clickVisible(page, "[data-act=solve]");
  await page.waitForSelector("[data-act=up-die]");
  assert.match(await text(page), /击败了 Silent Knight/);
  assert.equal(await page.$('img[alt="Make Camp"]'), null);
  await assertRewardCard(page, "Silent Knight");
  assert.equal(await page.$eval("[data-act=up-body]", (n) => n.disabled), true);
  assert.equal(await page.$("[data-act=up-op]"), null);
  assert.equal(await page.$eval("[data-act=up-ops]", (n) => n.disabled), false);
  await clickVisible(page, "[data-act=up-die]");
  await page.waitForSelector("[data-act=choose]");
  assert.equal(await page.$(".tuck-left"), null);
  assert.equal(await page.$(".tuck-right"), null);
  const picks = await page.$$("[data-act=choose]");
  assert.equal(picks.length, 2);
  await fits(page);
  await clickVisible(page, '[data-act=choose][data-id="the-grey"]');
  await page.waitForSelector(".qmark");
  assert.equal(await page.$eval("img.art", (n) => n.alt), "The Grey");

  await armPuzzle(page, [1, 1, 2, 1, 6], 4);
  await dropDie(page, 0, '[data-drop=exponent][data-op=add]');
  await clickVisible(page, "[data-act=clear-exp]");
  await buildFour(page);
  await clickVisible(page, "[data-act=solve]");
  await page.waitForSelector("[data-act=up-body]");
  assert.equal(await page.$eval("[data-act=up-body]", (n) => n.disabled), false);
  await assertRewardCard(page, "The Grey");
  await clickVisible(page, "[data-act=up-body]");
  await assertTuck(page, "left", "The Grey");
  assert.equal(await page.$(".tuck-right"), null);
  await assertHeartsUncovered(page);

  await save(page, () => {
    const saved = JSON.parse(localStorage.getItem("mk-spellblade-run"));
    const temp = MK.createRun("base", "easy", () => 0);
    temp.id = saved.id;
    temp.historyFights = saved.historyFights;
    temp.upgrades = saved.upgrades;
    temp.hp = saved.hp;
    temp.actionCubes = saved.actionCubes;
    temp.ops = saved.ops;
    temp.diceCount = 4;
    temp.tier = "l2";
    temp.middle = [];
    temp.level2 = ["the-grey"];
    temp.bossId = "cerulean-sorcerer";
    temp.fight.cardId = "the-grey";
    temp.fight.dice.forEach((d, i) => { d.value = [1, 1, 2, 1][i]; });
    temp.fight.enemyDice = [4];
    temp.fight.enemyBase = 4;
    temp.fight.expr = [];
    localStorage.setItem("mk-spellblade-run", JSON.stringify(temp));
  });
  await buildFour(page);
  await clickVisible(page, "[data-act=solve]");
  await page.waitForSelector("[data-act=up-ops]");
  assert.match(await text(page), /右侧一次收下整列/);
  assert.match(await text(page), /− \+1封锁/);
  await assertRewardCard(page, "The Grey");
  const beforeOps = await page.evaluate(() => {
    const run = JSON.parse(localStorage.getItem("mk-spellblade-run"));
    return { hp: run.hp, cubes: run.actionCubes, add: run.ops.add.boxes.length, sub: run.ops.sub.boxes.length };
  });
  await clickVisible(page, "[data-act=up-ops]");
  const afterOps = await page.evaluate(() => {
    const run = JSON.parse(localStorage.getItem("mk-spellblade-run"));
    return {
      hp: run.hp,
      cubes: run.actionCubes,
      add: run.ops.add.boxes.length,
      sub: run.ops.sub.boxes.length,
      mul: run.ops.mul.boxes.length,
      div: run.ops.div.boxes.length,
      subBlocked: run.ops.sub.boxes[run.ops.sub.boxes.length - 1].inheritedBlock,
      addBlocked: run.ops.add.boxes[run.ops.add.boxes.length - 1].inheritedBlock,
      homeBlocked: !!run.ops.sub.boxes[0].inheritedBlock
    };
  });
  assert.equal(afterOps.hp, beforeOps.hp);
  assert.equal(afterOps.cubes, beforeOps.cubes);
  assert.equal(afterOps.add, beforeOps.add + 1);
  assert.equal(afterOps.sub, beforeOps.sub + 1);
  assert.equal(afterOps.mul, beforeOps.add + 1);
  assert.equal(afterOps.div, beforeOps.add + 1);
  assert.equal(afterOps.subBlocked, true);
  assert.equal(afterOps.addBlocked, false);
  assert.equal(afterOps.homeBlocked, false);
  await page.waitForSelector(".tuck-right");
  await assertTuck(page, "left", "The Grey");
  await assertTuck(page, "right", "The Grey");
  await assertHeartsUncovered(page);
  await assertHintOutsideCard(page);
  await assertGainedColumn(page);
  await fits(page);

  await save(page, () => {
    const run = JSON.parse(localStorage.getItem("mk-spellblade-run"));
    const temp = MK.createRun("base", "hard", () => 0);
    run.fight = temp.fight;
    run.screen = "fight";
    run.outcome = null;
    run.resolution = null;
    run.fight.dice.forEach((d, i) => { d.value = [2, 3, 3, 5][i]; });
    run.fight.enemyDice = [3];
    run.fight.enemyBase = 3;
    run.fight.expr = [];
    run.fight.steps = [];
    localStorage.setItem("mk-spellblade-run", JSON.stringify(run));
  });
  await dropDie(page, 0, ".expr");
  await clickVisible(page, '[data-act=op][data-op="+"]');
  await dropDie(page, 1, ".expr");
  await clickVisible(page, "[data-act=step]");
  assert.match(await text(page), /第 1 步/);

  await save(page, () => {
    const run = JSON.parse(localStorage.getItem("mk-spellblade-run"));
    run.screen = "fight";
    run.outcome = null;
    run.fight.cardId = "the-nice-one";
    run.fight.awaiting = "nice";
    run.fight.niceLeft = 3;
    run.fight.dice = [];
    run.fight.expr = [];
    run.fight.steps = [];
    ["add", "mul"].forEach((op) => run.fight.rows[op].boxes.forEach((b) => { b.blocked = true; }));
    ["sub", "div"].forEach((op) => run.fight.rows[op].boxes.forEach((b) => { b.blocked = false; b.enchanted = false; }));
    localStorage.setItem("mk-spellblade-run", JSON.stringify(run));
  });
  await clickVisible(page, '[data-act=nice][data-op=sub]');
  await clickVisible(page, '[data-act=nice][data-op=div]');
  await clickVisible(page, "[data-act=nice-go]");
  await page.waitForSelector(".dice-row .die");

  await save(page, () => {
    const run = JSON.parse(localStorage.getItem("mk-spellblade-run"));
    run.screen = "fight";
    run.outcome = null;
    run.version = "base";
    run.fight.cardId = "pale-whisper";
    run.fight.awaiting = null;
    run.fight.expr = [];
    if (!run.fight.dice.length) run.fight.dice = [{ id: "dx", value: 1 }];
    localStorage.setItem("mk-spellblade-run", JSON.stringify(run));
  });
  await clickVisible(page, "[data-act=vanish]");
  const vanished = await page.evaluate(() => JSON.parse(localStorage.getItem("mk-spellblade-run")).historyFights.some((f) => f.result === "vanish"));
  assert.equal(vanished, true);
  assert.doesNotMatch(await text(page), /你倒下了/);

  await save(page, () => {
    const run = JSON.parse(localStorage.getItem("mk-spellblade-run"));
    run.screen = "fight";
    run.outcome = null;
    run.resolution = null;
    run.fight.cardId = "cerulean-sorcerer";
    run.fight.awaiting = null;
    run.fight.expr = [];
    run.fight.rerollPick = [];
    if (run.ops.add.boxes.length < 2) run.ops.add.boxes.push({ enchanted: false });
    if (!run.fight.rows.add.boxes[1]) run.fight.rows.add.boxes.push({ blocked: true, enchanted: false, dispelled: false, holdsExponent: false });
    localStorage.setItem("mk-spellblade-run", JSON.stringify(run));
  });
  await clickVisible(page, '[data-act=pick-column][data-i="0"]');
  assert.match(await page.$eval('[data-act=pick-column][data-i="0"]', (n) => n.className), /primary/);
  await clickVisible(page, ".dice-row .die");
  await clickVisible(page, "[data-act=reroll]");

  await clickVisible(page, ".topbar [data-act=hist]");
  await clickVisible(page, "[data-act=back]");
  await page.waitForSelector(".qmark");
  await clickVisible(page, ".topbar [data-act=abandon]");
  assert.match(await text(page), /你离开了林子/);
  await clickVisible(page, "[data-act=hist]");
  await clickVisible(page, "[data-act=hist-open]");
  assert.match(await text(page), /放弃/);
  await clickVisible(page, "[data-act=hist]");
  await clickVisible(page, "[data-act=back]");
  await clickVisible(page, "[data-act=title]");
  await page.waitForSelector("[data-act=start]");

  await clickVisible(page, '[data-act=set-ver][data-v=spell]');
  await clickVisible(page, '[data-act=set-dif][data-d=easy]');
  await clickVisible(page, "[data-act=start]");
  await page.waitForSelector("[data-drop=root]");
  await fits(page);
  await assertPlayerCardReadable(page);
  await assertHintOutsideCard(page);
  await save(page, () => {
    const run = JSON.parse(localStorage.getItem("mk-spellblade-run"));
    run.fight.enemyDice = [5];
    run.fight.enemyBase = 5;
    run.fight.expr = [];
    run.fight.steps = [];
    run.fight.exponents = {};
    run.fight.root = null;
    run.fight.dark = null;
    run.fight.dice.forEach((d, i) => { d.value = [1, 1, 2, 1][i]; });
    localStorage.setItem("mk-spellblade-run", JSON.stringify(run));
  });
  await dropDie(page, 0, "[data-drop=root]");
  await clickVisible(page, "[data-act=cast-root]");
  assert.match(await text(page), /Root Bind/);
  await clickVisible(page, "[data-act=undo-root]");
  await dropDie(page, 0, "[data-drop=dark]");
  assert.match(await page.$eval(".target .num", (n) => n.textContent.trim()), /^4$/);
  await buildFour(page);
  await clickVisible(page, "[data-act=solve]");
  await page.waitForSelector('img[alt="Make Camp"]');
  assert.ok(await page.$('img[alt="Make Camp"]'));
  await clickVisible(page, "[data-act=up-die]");
  await page.waitForSelector("[data-act=choose]");
  const spellPick = await page.$eval("[data-act=choose]", (n) => n.getAttribute("data-id"));
  await clickVisible(page, '[data-act=choose][data-id="' + spellPick + '"]');
  await page.waitForSelector("[data-act=dispel]");
  await clickVisible(page, "[data-act=dispel]");
  await clickVisible(page, "[data-act=undispel]");

  await save(page, () => {
    const run = JSON.parse(localStorage.getItem("mk-spellblade-run"));
    const temp = MK.createRun("spell", "hard", () => 0);
    run.fight = temp.fight;
    run.screen = "fight";
    run.outcome = null;
    run.version = "spell";
    run.fight.expr = [];
    localStorage.setItem("mk-spellblade-run", JSON.stringify(run));
  });
  await page.waitForSelector("[data-drop=mirror]");
  const mirrorValue = await page.$eval(".dice-row .die", (n) => n.getAttribute("aria-label").replace("点", ""));
  await dropDie(page, 0, "[data-drop=mirror]");
  assert.equal((await page.$eval(".target .num", (n) => n.textContent)).trim(), mirrorValue);

  await clickVisible(page, ".topbar [data-act=abandon]");
  await clickVisible(page, "[data-act=title]");

  await clickVisible(page, '[data-act=set-ver][data-v=base]');
  await clickVisible(page, '[data-act=set-dif][data-d=easy]');
  await clickVisible(page, "[data-act=start]");
  await page.waitForSelector("[data-act=reroll]");
  for (let i = 0; i < 3; i++) {
    await clickVisible(page, ".dice-row .die");
    await clickVisible(page, "[data-act=reroll]");
  }
  await clickVisible(page, "[data-act=giveup]");
  assert.match(await text(page), /你倒下了/);
  await clickVisible(page, "[data-act=hist]");
  assert.match(await text(page), /失败/);
  assert.match(await text(page), /放弃/);
  await fits(page);
  await clickVisible(page, "[data-act=back]");
  await clickVisible(page, "[data-act=title]");
  await clickVisible(page, '[data-act=set-dif][data-d=random]');
  await clickVisible(page, "[data-act=start]");
  await page.waitForSelector(".player-card");
  assert.equal(await page.$eval(".player-card", (n) => n.alt), "4 心玩家");
  assert.match(await page.$eval(".player-card", (n) => n.getAttribute("src")), /page-02-card-03\.png/);
  assert.match(await text(page), /生命 4/);
  assert.deepEqual(await page.$$eval(".op-board .mark", (nodes) => nodes.map((n) => n.textContent.trim())), ["2", "3", "3", "2"]);
  assert.equal(await page.$$eval(".box.enchanted", (nodes) => nodes.length), 4);
  await assertPlayerCardReadable(page);
  await assertHintOutsideCard(page);
  await fits(page);
}

test("player controls work on a phone, a tablet, and a desktop", { timeout: 420000 }, async () => {
  const server = await serve();
  const browser = await puppeteer.launch({
    executablePath: chromePath,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"]
  });
  const widths = [
    { name: "phone", width: 390, height: 844 },
    { name: "tablet", width: 768, height: 1024 },
    { name: "desktop", width: 1280, height: 800 }
  ];
  try {
    for (const size of widths) {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      await page.setViewport({ width: size.width, height: size.height });
      try {
        await play(page);
      } catch (err) {
        await page.screenshot({ path: "/tmp/ui-" + size.name + ".png", fullPage: true }).catch(() => {});
        const body = await page.evaluate(() => document.body.innerText).catch(() => "");
        err.message = size.name + " " + size.width + "x" + size.height + ": " + err.message + "\n" + body.slice(0, 1200);
        throw err;
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
