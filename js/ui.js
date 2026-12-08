/* Single-player screens. Progress and history stay in localStorage. */
(function () {
  "use strict";

  var RUN_KEY = "mk-spellblade-run";
  var HIST_KEY = "mk-spellblade-history";
  var app = document.getElementById("app");
  var run = null;
  var uiError = "";
  var view = null;
  var histId = null;
  var hintOpen = false;
  var liveVerdict = "";
  var setup = { version: "base", difficulty: "easy" };
  var rootPick = [];

  var OPS = MK.OPS;
  var LABELS = { add: "+", sub: "−", mul: "×", div: "÷" };
  var OP_NAME = { add: "加法", sub: "减法", mul: "乘法", div: "除法" };
  var CHARS = { add: "+", sub: "-", mul: "*", div: "/" };
  var VER = { base: "基础", spell: "法术刃" };
  var DIF = { easy: "简单", hard: "困难", random: "随机" };
  var OUT = { win: "胜利", loss: "失败", abandon: "放弃" };
  var RES = { win: "击败", vanish: "消失", loss: "失败", abandon: "中途离开" };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  /* WebP is what GitHub Pages serves as image/webp. The img src stays PNG so a
     browser that skips WebP still shows the card. */
  function cardImg(file, alt, className, style) {
    var png = "assets/cards/" + file;
    var webp = png.replace(/\.png$/i, ".webp");
    var cls = className ? ' class="' + className + '"' : "";
    var st = style ? ' style="' + style + '"' : "";
    return '<picture><source type="image/webp" srcset="' + webp + '"><img alt="' + esc(alt) + '" src="' + png + '"' + cls + st + "></picture>";
  }

  function loadRun() {
    try {
      var raw = localStorage.getItem(RUN_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || data.v !== 1) return null;
      return data;
    } catch (e) {
      return null;
    }
  }

  function save() {
    if (!run) {
      localStorage.removeItem(RUN_KEY);
      return;
    }
    localStorage.setItem(RUN_KEY, JSON.stringify(run));
  }

  function historyList() {
    try { return JSON.parse(localStorage.getItem(HIST_KEY) || "[]"); }
    catch (e) { return []; }
  }

  function archiveIfNeeded() {
    if (!run || !run.outcome || run.archived) return;
    var now = Date.now();
    run.endedAt = now;
    var ops = {};
    OPS.forEach(function (op) { ops[op] = run.ops[op].boxes.length; });
    var entry = {
      id: run.id,
      version: run.version,
      difficulty: run.difficulty,
      outcome: run.outcome,
      startedAt: run.startedAt,
      endedAt: now,
      durationMs: MK.elapsedMs(run, now),
      upgrades: {
        hp: run.hp,
        actionCubes: run.actionCubes,
        dice: run.diceCount,
        operators: ops,
        choices: run.upgrades
      },
      fights: run.historyFights
    };
    var list = historyList();
    list.unshift(entry);
    localStorage.setItem(HIST_KEY, JSON.stringify(list));
    run.archived = true;
    save();
  }

  function when(ts) {
    try {
      return new Date(ts).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }) + "（上海）";
    } catch (e) {
      return String(ts);
    }
  }

  function dur(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    var m = Math.floor(s / 60);
    var h = Math.floor(m / 60);
    s %= 60;
    m %= 60;
    if (h) return h + " 小时 " + m + " 分 " + s + " 秒";
    return m + " 分 " + s + " 秒";
  }

  function banner() {
    return '<div class="banner"><strong>试玩版本 · PLAYTEST</strong><span>整款游戏均为试玩构建，不是成品。</span></div>';
  }

  function faceInner(value) {
    if (value > 6) return '<span class="numeral">' + value + "</span>";
    var map = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
    var on = map[value] || [];
    var inner = '<span class="pips">';
    for (var i = 0; i < 9; i++) inner += '<i class="' + (on.indexOf(i) >= 0 ? "on" : "") + '"></i>';
    inner += "</span>";
    return inner;
  }

  function pipDie(value, attrs, picked, extra) {
    extra = extra || {};
    var cls = "die" + (picked ? " picked" : "");
    if (value > 6 || extra.virtual) cls += " virtual";
    if (extra.cls) cls += " " + extra.cls;
    var badge = extra.badge ? '<span class="badge" aria-hidden="true">' + esc(extra.badge) + "</span>" : "";
    var label = value + "点" + (extra.label ? "，" + extra.label : "");
    return '<button type="button" class="' + cls + '" aria-label="' + esc(label) + '" ' + attrs + ">" + faceInner(value) + badge + "</button>";
  }

  function apply(res) {
    if (res && res.ok === false) uiError = res.error;
    else uiError = "";
    archiveIfNeeded();
    save();
    render();
  }

  function act(name, el) {
    if (name === "set-ver") { setup.version = el.getAttribute("data-v"); render(); return; }
    if (name === "set-dif") { setup.difficulty = el.getAttribute("data-d"); render(); return; }
    if (name === "start") {
      run = MK.createRun(setup.version, setup.difficulty);
      view = null;
      uiError = "";
      hintOpen = false;
      save();
      render();
      return;
    }
    if (name === "hist") { view = "history"; histId = null; render(); return; }
    if (name === "hist-open") { histId = el.getAttribute("data-id"); view = "history-detail"; render(); return; }
    if (name === "back") { view = null; histId = null; render(); return; }
    if (name === "title") {
      run = null;
      view = null;
      save();
      render();
      return;
    }
    if (!run) return;
    if (name === "pause") {
      if (run.outcome || run.pausedAt) return;
      hintOpen = false;
      run.pausedAt = Date.now();
      save();
      render();
      return;
    }
    if (name === "resume") {
      if (!run.pausedAt) return;
      run.pausedMs = (run.pausedMs || 0) + Math.max(0, Date.now() - run.pausedAt);
      run.pausedAt = null;
      save();
      render();
      return;
    }
    if (run.pausedAt && name !== "abandon" && name !== "hist" && name !== "hist-open" && name !== "back" && name !== "title") return;
    if (name === "hint") { hintOpen = !hintOpen; render(); return; }
    if (name === "close-hint") { hintOpen = false; render(); return; }
    if (name === "solve") return apply(MK.commitSolve(run));
    if (name === "step") return apply(MK.commitStep(run));
    if (name === "undo") return apply(MK.undoAction(run));
    if (name === "use-save") return apply(MK.insertSaved(run, Number(el.getAttribute("data-i"))));
    if (name === "clear") return apply(MK.clearExpr(run));
    if (name === "op") return apply(MK.insertOp(run, el.getAttribute("data-op")));
    if (name === "paren") return apply(MK.insertParen(run, el.getAttribute("data-p")));
    if (name === "del") {
      var fight = run.fight;
      if (!fight) return;
      for (var i = fight.expr.length - 1; i >= 0; i--) {
        if (!fight.expr[i].carry) return apply(MK.removeAt(run, i));
      }
      uiError = "没有可删的符号。";
      render();
      return;
    }
    if (name === "rm") return apply(MK.removeAt(run, Number(el.getAttribute("data-i"))));
    if (name === "nice") return apply(MK.placeNiceCube(run, el.getAttribute("data-op"), Number(el.getAttribute("data-i"))));
    if (name === "nice-go") return apply(MK.confirmNice(run));
    if (name === "reroll") return apply(MK.reroll(run, run.fight.rerollPick || [], run.fight.removeColumn));
    if (name === "pick-column") {
      run.fight.removeColumn = Number(el.getAttribute("data-i"));
      save();
      render();
      return;
    }
    if (name === "vanish") return apply(MK.vanish(run));
    if (name === "giveup") return apply(MK.giveUp(run));
    if (name === "abandon") return apply(MK.abandon(run));
    if (name === "up-die") return apply(MK.chooseUpgrade(run, { type: "die" }));
    if (name === "up-body") return apply(MK.chooseUpgrade(run, { type: "body" }));
    if (name === "up-ops") return apply(MK.chooseUpgrade(run, { type: "ops" }));
    if (name === "choose") return apply(MK.selectChoice(run, el.getAttribute("data-id")));
    if (name === "dispel") return apply(MK.dispel(run, el.getAttribute("data-op"), Number(el.getAttribute("data-i"))));
    if (name === "undispel") return apply(MK.undoDispel(run, el.getAttribute("data-op"), Number(el.getAttribute("data-i"))));
    if (name === "clear-exp") return apply(MK.clearExponent(run, el.getAttribute("data-op")));
    if (name === "undo-root") { rootPick = []; return apply(MK.undoRoot(run)); }
    if (name === "cast-root") {
      var res = MK.rootBind(run, rootPick.slice());
      if (res.ok) rootPick = [];
      return apply(res);
    }
    if (name === "root-add") {
      var id = el.getAttribute("data-id");
      var at = rootPick.indexOf(id);
      if (at >= 0) rootPick.splice(at, 1);
      else if (rootPick.length < 2) rootPick.push(id);
      render();
      return;
    }
  }

  function handleDrop(target, drag) {
    if (!run || !run.fight || !drag || run.pausedAt) return;
    var zone = target && target.closest ? target.closest("[data-drop]") : null;
    var drop = zone ? zone.getAttribute("data-drop") : "";
    if (drag.kind === "die") {
      if (drop === "expr") return apply(MK.insertDie(run, drag.id, Number(zone.getAttribute("data-at"))));
      if (drop === "exponent") return apply(MK.setExponent(run, drag.id, zone.getAttribute("data-op")));
      if (drop === "mirror") return apply(MK.pickMirror(run, drag.id));
      if (drop === "dark") return apply(MK.darkLink(run, drag.id));
      if (drop === "root") {
        if (rootPick.indexOf(drag.id) < 0 && rootPick.length < 2) rootPick.push(drag.id);
        render();
        return;
      }
    }
    uiError = "把骰子拖到算式、指数、法术或新目标上。";
    render();
  }

  function bindDrag() {
    var nodes = app.querySelectorAll("[data-drag]");
    for (var n = 0; n < nodes.length; n++) {
      nodes[n].addEventListener("pointerdown", function (e) {
        if (e.button !== undefined && e.button !== 0) return;
        if (run && run.pausedAt) return;
        var el = e.currentTarget;
        var startX = e.clientX;
        var startY = e.clientY;
        var moved = false;
        e.preventDefault();
        try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        var ghost = el.cloneNode(true);
        ghost.className = "drag-ghost";
        ghost.style.width = el.offsetWidth + "px";
        ghost.style.height = el.offsetHeight + "px";
        document.body.appendChild(ghost);
        function place(ev) {
          ghost.style.left = ev.clientX + "px";
          ghost.style.top = ev.clientY + "px";
        }
        place(e);
        function move(ev) {
          if (Math.abs(ev.clientX - startX) > 8 || Math.abs(ev.clientY - startY) > 8) moved = true;
          place(ev);
          var hot = app.querySelectorAll(".slot.hot");
          for (var h = 0; h < hot.length; h++) hot[h].classList.remove("hot");
          var under = document.elementFromPoint(ev.clientX, ev.clientY);
          if (!under || !under.closest) return;
          /* A symbol belongs to the whole expression, which appends. Only a slot inserts at its own index. */
          var slot = under.closest(".slot");
          if (!slot) {
            var well = under.closest(".expr");
            if (!well) return;
            var slots = well.querySelectorAll(".slot");
            if (!slots.length) return;
            slot = slots[slots.length - 1];
          }
          slot.classList.add("hot");
        }
        function up(ev) {
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerup", up);
          ghost.remove();
          if (!moved && el.getAttribute("data-drag") === "die" && run && run.fight && run.fight.awaiting !== "mirror") {
            var id = el.getAttribute("data-id");
            var list = run.fight.rerollPick || (run.fight.rerollPick = []);
            var at = list.indexOf(id);
            if (at >= 0) list.splice(at, 1);
            else list.push(id);
            save();
            render();
            return;
          }
          var hit = document.elementFromPoint(ev.clientX, ev.clientY);
          handleDrop(hit, { kind: el.getAttribute("data-drag"), id: el.getAttribute("data-id") });
        }
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", up);
      });
    }
  }

  function tokenHtml(tok, index) {
    if (tok.t === "num" && tok.carry) return '<span class="token carry" title="这一步的起点，不能拿掉">[' + tok.value + "]</span>";
    if (tok.t === "num") {
      var label = tok.exp ? tok.value + "^" + tok.exp : String(tok.value);
      var cls = "token" + (tok.virtual ? " virtual" : "");
      return '<button type="button" class="' + cls + '" data-act="rm" data-i="' + index + '" title="拿掉">' + esc(label) + "</button>";
    }
    if (tok.t === "op") {
      var map = { "+": "+", "-": "−", "*": "×", "/": "÷" };
      return '<button type="button" class="token op" data-act="rm" data-i="' + index + '" title="拿掉">' + map[tok.op] + "</button>";
    }
    var p = tok.t === "lp" ? "(" : ")";
    return '<button type="button" class="token paren" data-act="rm" data-i="' + index + '" title="拿掉">' + p + "</button>";
  }

  function exprHtml(fight) {
    var html = "";
    for (var i = 0; i <= fight.expr.length; i++) {
      html += '<span class="slot" data-drop="expr" data-at="' + i + '"></span>';
      if (i < fight.expr.length) html += tokenHtml(fight.expr[i], i);
    }
    return html;
  }

  function renderTitle() {
    app.innerHTML = banner() + '<main class="shell hero"><div class="title-grid"><div>' +
      '<p class="kicker">Math Knight + Spellblade</p>' +
      '<h1>林中骑士</h1>' +
      '<p class="lede">单人试玩，进度只留在这台浏览器里。敌人给出一个数，你用骰子和四则运算把它写出来。</p>' +
      '<ol class="beats"><li><b>01</b><span>先看目标。敌人的骰子、加一百、你的骰子和、暗链，都会写在那个数旁边。</span></li>' +
      '<li><b>02</b><span>再写算式。骰子拖进虚线。点一下只是选中，用来重掷。</span></li>' +
      '<li><b>03</b><span>然后看格子。每用一次运算占一格。红格封住，金边是附魔，封锁和指数锁都会跳过它。</span></li></ol></div>' +
      '<section class="panel"><h2>开一局</h2><div class="choice-row">' +
      chip("set-ver", "v", "base", "基础", setup.version) +
      chip("set-ver", "v", "spell", "法术刃", setup.version) +
      '</div><p class="tiny">基础没有法术，也没有扎营。法术刃多三道法术和扎营，骰子与行动方块的上限更高。</p><h2>难度</h2><div class="choice-row">' +
      chip("set-dif", "d", "easy", "简单 · 非精英", setup.difficulty) +
      chip("set-dif", "d", "hard", "困难 · 精英", setup.difficulty) +
      chip("set-dif", "d", "random", "随机 · 两面洗匀", setup.difficulty) +
      '</div><p class="tiny">简单用三心玩家牌。困难和随机用四心玩家牌：第一列附魔，指数是 2、3、3、2。随机会把这一版的两面洗开。</p>' +
      '<div class="actions"><button class="btn primary" data-act="start" type="button">开始</button>' +
      '<button class="btn" data-act="hist" type="button">战史</button></div></section></div></main>';
  }

  function chip(act, key, value, label, current) {
    var pressed = current === value ? "true" : "false";
    return '<button type="button" class="chip" data-act="' + act + '" data-' + key + '="' + value + '" aria-pressed="' + pressed + '">' + label + "</button>";
  }

  function renderHistory() {
    var list = historyList();
    var body = "";
    if (!list.length) body = "<p>还没有打完或放弃的对局。</p>";
    list.forEach(function (item) {
      var fightsN = (item.fights || []).length;
      body += '<button type="button" class="row ' + esc(item.outcome || "") + '" data-act="hist-open" data-id="' + esc(item.id) + '"><b>' +
        esc(OUT[item.outcome] || item.outcome) + "</b> · " + esc(VER[item.version]) + " / " + esc(DIF[item.difficulty]) +
        " · " + fightsN + " 场" +
        "<br><span class=\"tiny\">" + esc(when(item.endedAt)) + " · 用时 " + esc(dur(item.durationMs)) + "</span></button>";
    });
    app.innerHTML = banner() + '<main class="shell"><div class="actions"><button class="btn" data-act="back" type="button">返回</button></div>' +
      '<h2>战史</h2><div class="hist">' + body + "</div></main>";
  }

  function renderDetail() {
    var list = historyList();
    var item = null;
    for (var i = 0; i < list.length; i++) if (list[i].id === histId) item = list[i];
    if (!item) { view = "history"; render(); return; }
    var fights = (item.fights || []).map(function (f) {
      return "<li>" + esc(f.name) + " · 第 " + f.level + " 层 · 目标 " + esc(f.target) + " · " + esc(RES[f.result] || f.result) + " · 生命 " + f.hpAfter + "</li>";
    }).join("");
    var up = item.upgrades || {};
    var ops = up.operators || {};
    app.innerHTML = banner() + '<main class="shell panel"><div class="actions"><button class="btn" data-act="hist" type="button">返回战史</button></div>' +
      "<h2>" + esc(OUT[item.outcome]) + " · " + esc(VER[item.version]) + " / " + esc(DIF[item.difficulty]) + "</h2>" +
      "<p>用时 " + esc(dur(item.durationMs)) + "。结束于 " + esc(when(item.endedAt)) + "。</p>" +
      "<p>最终状态：生命 " + up.hp + "，行动方块 " + up.actionCubes + "，骰子 " + up.dice +
      "。运算符格 + " + (ops.add || 0) + " / − " + (ops.sub || 0) + " / × " + (ops.mul || 0) + " / ÷ " + (ops.div || 0) + "。</p>" +
      "<h3>每场结果</h3><ul>" + (fights || "<li>没有打完的敌人。</li>") + "</ul></main>";
  }

  function sumHand(list) {
    var s = 0;
    for (var i = 0; i < list.length; i++) s += list[i].value;
    return s;
  }

  function eachToken(fight, fn) {
    (fight.steps || []).forEach(function (step) { (step.tokens || []).forEach(fn); });
    (fight.expr || []).forEach(fn);
  }

  function countPhysical(fight) {
    var seen = {};
    var n = 0;
    var rootUsed = false;
    function add(id) {
      if (!id || id === "root" || seen[id]) return;
      seen[id] = true;
      n += 1;
    }
    eachToken(fight, function (tok) {
      if (tok.dieId === "root") rootUsed = true;
      else add(tok.dieId);
    });
    if (rootUsed && fight.root) fight.root.ids.forEach(add);
    return n;
  }

  function cubeLedger(run) {
    var fight = run.fight;
    var placed = 0;
    if (fight) {
      var map = MK.placedCubes(fight);
      OPS.forEach(function (op) { placed += map[op].length; });
    }
    var dispels = fight ? MK.dispelCount(fight) : 0;
    var pending = 0;
    if (fight && fight.expr && fight.expr.length) {
      var prev = MK.preview(run);
      if (prev && prev.ok) pending = prev.ops.add + prev.ops.sub + prev.ops.mul + prev.ops.div;
    }
    return { placed: placed, dispels: dispels, pending: pending, spent: placed + dispels, owned: run.actionCubes };
  }

  function forecastText(run, check) {
    var fight = run.fight;
    var card = MK.cardOf(fight.cardId);
    if (card.condition === "two-phase" && fight.phaseN === 1) return "第一击可以达成。结算后重掷你的骰子，目标数不变。";
    var pay = MK.settlePreview(run, check);
    var why = "没有剩余骰子可以回复";
    if (pay.diePenalty) why = "未用的 " + pay.unusedDice + " 颗骰子失去 " + pay.diePenalty + " 点生命";
    else if (pay.cubePenalty) why = "未用的 " + pay.unusedCubes + " 颗行动方块失去 " + pay.cubePenalty + " 点生命";
    else if (pay.heal) why = "未用的 " + pay.unusedDice + " 颗骰子回复 " + pay.heal + " 点生命";
    else if (pay.unusedDice) why = "未用的 " + pay.unusedDice + " 颗骰子不能把生命回复到上限以上";
    return "可以结算。" + why + "。生命 " + run.hp + " → " + pay.hp + "。";
  }

  function goalStory(fight, card) {
    var parts = [];
    if (fight.level === 1) parts.push("敌人骰 " + fight.enemyDice[0]);
    else {
      var order = card.condition === "moss" ? "较大的在前" : "较小的在前";
      parts.push("敌人骰 " + fight.enemyDice.join(" 与 ") + "，" + order + "，拼成 " + fight.enemyBase);
    }
    if (card.condition === "scarlet") parts.push("加 100");
    if (card.condition === "shifter") parts.push("加上你的骰子和 " + sumHand(fight.dice));
    if (fight.dark) parts.push("Dark Link 减去 " + fight.dark.amount);
    if (card.condition === "mirror") {
      if (!fight.mirrorDieId) return "先把一颗自己的骰子交给新目标。它的点数是终点，上面拼出来的数是链式的起点。";
      return parts.join("，") + "。起点 " + MK.chainStartOf(fight, card) + "，终点 " + MK.goalOf(fight, card) + "。";
    }
    return parts.join("，") + "。";
  }

  function enemyFaces(fight) {
    return '<span class="faces" aria-hidden="true">' + fight.enemyDice.map(function (v) {
      return '<span class="face">' + faceInner(v) + "</span>";
    }).join("") + "</span>";
  }

  function trailText(run) {
    var bits = [];
    var done = run.historyFights || [];
    if (done.length) {
      bits.push("已结束 " + done.map(function (f) {
        return f.name + "（" + (RES[f.result] || f.result) + "）";
      }).join("、"));
    }
    if (run.middle && run.middle.length) bits.push("中层牌堆还剩 " + run.middle.length + " 张，还没看到");
    if (run.level2 && run.level2.length) {
      bits.push("第二层等着 " + run.level2.map(function (id) {
        var c = MK.cardOf(id);
        return c ? c.name : id;
      }).join("、"));
    }
    if (run.bossId) bits.push("首领还没遇到");
    else if (run.fight && MK.cardOf(run.fight.cardId).role === "boss") bits.push("现在是首领");
    return bits.join(" · ");
  }

  function dieMarks(fight, d) {
    var inUse = false;
    function see(tokens) {
      (tokens || []).forEach(function (tok) {
        if (tok.dieId === d.id) inUse = true;
        if (tok.rootIds && tok.rootIds.indexOf(d.id) >= 0) inUse = true;
      });
    }
    (fight.steps || []).forEach(function (step) { see(step.tokens); });
    see(fight.expr);
    var exp = "";
    OPS.forEach(function (op) {
      if (fight.exponents && fight.exponents[op] === d.id) exp = String(run.ops[op].exp);
    });
    var badge = [];
    var cls = [];
    var spoken = [];
    if (inUse) { badge.push("算式"); cls.push("spent"); spoken.push("已在算式里"); }
    if (exp) { badge.push("^" + exp); cls.push("on-exp"); spoken.push("指数 " + exp); }
    if (fight.root && fight.root.ids.indexOf(d.id) >= 0) { badge.push("√"); cls.push("rooted"); spoken.push("用于开方"); }
    return { cls: cls.join(" "), badge: badge.join(" "), label: spoken.join("，") };
  }

  function checksHtml(run) {
    var fight = run.fight;
    var card = MK.cardOf(fight.cardId);
    var rows = [];
    function add(ok, text) { rows.push('<li class="' + (ok ? "ok" : "gap") + '">' + esc(text) + "</li>"); }
    if (fight.awaiting === "nice") {
      liveVerdict = "";
      add(false, "还没掷骰。红方块还要放 " + fight.niceLeft + " 颗，附魔格不能放。");
      return '<ul class="checks">' + rows.join("") + "</ul>";
    }
    if (fight.awaiting === "mirror") {
      liveVerdict = "";
      add(false, "还没选定新目标。");
      return '<ul class="checks">' + rows.join("") + "</ul>";
    }
    var physical = countPhysical(fight);
    var min = Math.min(4, fight.dice.length);
    var led = cubeLedger(run);
    if (card.condition === "use-all") add(physical === fight.dice.length && fight.dice.length > 0, "骰子 " + physical + " / " + fight.dice.length + "，必须全部用上");
    else if (card.condition === "leave-one") {
      var unusedDice = fight.dice.length - physical;
      var unusedCubes = run.actionCubes - led.spent - led.pending;
      add(unusedDice >= 1 || unusedCubes >= 1, "必须留下骰子或行动方块。未用骰子 " + unusedDice + "，还没占的行动方块 " + unusedCubes);
    } else add(fight.dice.length === 0 || physical >= min, "骰子已用 " + physical + "，至少 " + min + (fight.stolen ? "。被偷走 " + fight.stolen : ""));
    var cubeText = "行动方块已放 " + led.placed + "，驱散 " + led.dispels;
    if (led.pending) cubeText += "，这一步还会放 " + led.pending;
    cubeText += "。一共 " + run.actionCubes;
    add(led.spent + led.pending <= run.actionCubes, cubeText);
    var goal = card.condition === "mirror" && !fight.mirrorDieId ? null : MK.goalOf(fight, card);
    var prev = MK.preview(run);
    var chain = card.condition === "chain" || (card.condition === "mirror" && !!fight.mirrorDieId);
    var dangling = fight.expr.length === 1 && fight.expr[0].carry;
    var goalLine = "";
    if (goal == null) add(false, "目标还没选定");
    else if (chain) {
      if (prev && !prev.ok) goalLine = "正在写的算式：" + prev.error;
      else if (prev && prev.ok && !dangling) goalLine = "这一步等于 " + prev.value + "。终点是 " + goal;
      else if (fight.steps.length) goalLine = "上一步结果 " + fight.steps[fight.steps.length - 1].value + "。终点是 " + goal;
      else goalLine = "终点是 " + goal + "。先接上一步。";
      add(!(prev && !prev.ok), goalLine);
    } else if (prev && prev.ok) {
      var diff = prev.value - goal;
      var cmp = diff === 0 ? "等于目标" : (diff > 0 ? "比目标多 " + diff : "比目标少 " + (-diff));
      goalLine = "这一步等于 " + prev.value + "，" + cmp + " " + goal;
      add(diff === 0, goalLine);
    } else if (prev && !prev.ok) {
      goalLine = "正在写的算式：" + prev.error;
      add(false, goalLine);
    } else if (fight.steps.length) {
      var last = fight.steps[fight.steps.length - 1].value;
      goalLine = "上一步结果 " + last + (last === goal ? "，等于目标" : "，目标 " + goal);
      add(last === goal, goalLine);
    } else {
      goalLine = "目标 " + goal + "，还没有算式";
      add(false, goalLine);
    }
    if (card.condition === "two-phase") add(fight.phaseN > 1, fight.phaseN > 1 ? "第二击，敌人目标不变" : "同一目标要达成两次");
    var check = fight.rollImpossible ? null : MK.validate(run);
    var verdict = "";
    if (check && check.ok) {
      verdict = forecastText(run, check);
      add(true, verdict);
    } else if (check && !isGoalMiss(check.error)) {
      verdict = check.error;
      add(false, verdict);
    } else if (chain && goalLine) verdict = goalLine;
    var live = "";
    if (verdict && verdict !== liveVerdict) {
      liveVerdict = verdict;
      live = '<p class="live" aria-live="polite">' + esc(verdict) + "</p>";
    } else if (!verdict) liveVerdict = "";
    return '<ul class="checks">' + rows.join("") + "</ul>" + live;
  }

  function isGoalMiss(error) {
    return /^结果是 -?\d+，目标是 -?\d+。$/.test(error || "");
  }

  function nowText(fight, card) {
    if (fight.awaiting === "nice") return "掷骰之前，把红方块放到还开着的格子上。还剩 " + fight.niceLeft + " 颗。附魔格会跳过。";
    if (fight.awaiting === "mirror") return "把一颗骰子拖到新目标。它离开手牌，点数变成你要到达的终点。";
    if (fight.rollImpossible) return fight.rollNote || "这组骰子不合法。";
    if (card.condition === "chain") return "链式计算。每一步用上一步的结果开头。括号里的结果要先单独确认。";
    if (card.condition === "mirror" && fight.mirrorDieId) return "从方括号里的起点继续。最后要等于终点。";
    return "拖骰子进算式。点一下是选中重掷，松手时如果几乎没移动，就不会放进算式。";
  }

  function rowCap(fight, op) {
    var boxes = fight.rows[op].boxes;
    if (fight.awaiting === "nice") {
      var open = 0;
      boxes.forEach(function (b) { if (!b.blocked && !b.enchanted) open += 1; });
      return open ? "可放红方块 " + open : "不能放";
    }
    return "还能放 " + MK.openBoxCount(fight, op, fight.expr);
  }

  function boxTitle(b, home, visuallyLocked, hasCube, op) {
    var bits = [home ? "自己的一列" : "升级加的一列"];
    if (home) bits.push("指数 " + run.ops[op].exp);
    if (b.enchanted) bits.push("附魔，封锁和指数锁都会跳过");
    if (b.blocked && !b.dispelled) bits.push("封锁");
    if (b.dispelled) bits.push("已驱散，占一颗行动方块");
    if (b.holdsExponent) bits.push("指数放在这里，确认后锁行");
    if (visuallyLocked) bits.push("指数已确认，这一格锁住");
    if (hasCube) bits.push("已放下行动方块");
    return bits.join("，");
  }

  function railHtml() {
    var elapsed = dur(MK.elapsedMs(run, Date.now()));
    var lim = MK.limits(run);
    var fight = run.fight;
    var goal = "";
    if (fight) {
      var card = MK.cardOf(fight.cardId);
      var g = card.condition === "mirror" && !fight.mirrorDieId ? "？" : MK.goalOf(fight, card);
      goal = '<span class="rail-goal"><span>目标</span><b>' + esc(g) + "</b></span>";
    }
    var cubeExtra = "";
    var diceExtra = "";
    if (fight && fight.awaiting !== "nice") {
      var led = cubeLedger(run);
      cubeExtra = "<small>已占 " + (led.spent + led.pending) + "</small>";
    }
    if (fight && fight.dice) {
      diceExtra = "<small>手中 " + fight.dice.length + (fight.stolen ? "，被偷 " + fight.stolen : "") + "</small>";
    }
    var layer = "";
    if (fight) layer = '<span class="stat">第 ' + fight.level + " 层" + (fight.phaseN > 1 ? " · 第 " + fight.phaseN + " 击" : "") + "</span>";
    return '<div class="rail">' + goal +
      '<span class="stat">' + esc(VER[run.version]) + " · " + esc(DIF[run.difficulty]) + "</span>" +
      '<span class="stat">生命 <b>' + run.hp + "</b></span>" +
      '<span class="stat">行动方块 <b>' + run.actionCubes + "</b>" + cubeExtra + "<small> / " + lim.cubes + "</small></span>" +
      '<span class="stat">骰子 <b>' + run.diceCount + "</b>" + diceExtra + "<small> / " + lim.dice + "</small></span>" +
      layer +
      '<span class="stat">用时 <b data-clock>' + esc(elapsed) + "</b></span>" +
      '<button type="button" class="btn ghost" data-act="pause">暂停</button>' +
      '<span class="rail-actions"><button type="button" class="btn ghost" data-act="hist">战史</button>' +
      '<button type="button" class="btn ghost" data-act="abandon">放弃这局</button></span></div>';
  }

  function sheetHtml() {
    var lim = MK.limits(run);
    return '<div class="sheet"><p class="sheet-note">左边收生命和行动方块，右边收运算符。收起的牌只露出那一边。骰子上限 ' +
      lim.dice + "，行动方块上限 " + lim.cubes + "。</p>" + playerStage() + "</div>";
  }

  function topStats() {
    return '<div class="sticky-stack">' + banner() + '<div class="topbar">' + railHtml() + "</div></div>";
  }

  function pauseModal() {
    if (!run || !run.pausedAt || run.outcome) return "";
    var elapsed = dur(MK.elapsedMs(run, Date.now()));
    return '<div class="modal"><div class="panel pause-panel"><p class="kicker">时间已停</p><h2>这一局暂停了</h2>' +
      '<p class="pause-time">用时 <b data-clock>' + esc(elapsed) + "</b></p>" +
      '<p class="tiny">暂停的这段不计入用时。继续之前，不能改算式，也不能重掷。</p>' +
      '<div class="actions"><button type="button" class="btn primary" data-act="resume">继续</button>' +
      '<button type="button" class="btn ghost" data-act="abandon">放弃这局</button></div></div></div>';
  }

  function frame(inner, extra) {
    return '<main class="shell duel">' + topStats() + '<div class="layout">' + inner + "</div>" + sheetHtml() + (extra || "") + pauseModal() + "</main>";
  }

  function renderFight() {
    var fight = run.fight;
    var card = MK.cardOf(fight.cardId);
    var goal = card.condition === "mirror" && !fight.mirrorDieId ? "？" : MK.goalOf(fight, card);
    var picked = fight.rerollPick || [];
    var diceHtml = fight.dice.map(function (d) {
      var mark = dieMarks(fight, d);
      return pipDie(d.value, 'data-drag="die" data-id="' + d.id + '"', picked.indexOf(d.id) >= 0, mark);
    }).join("");
    if (fight.root) {
      diceHtml += pipDie(fight.root.value, 'data-drag="die" data-id="root"', false, { virtual: true, badge: "√" });
    }
    var cubes = MK.placedCubes(fight);
    var steps = fight.steps.map(function (s, idx) {
      var uses = s.ops && (s.ops.add + s.ops.sub + s.ops.mul + s.ops.div);
      var kind = uses ? " · 黄方块" : (s.exponent ? " · 指数" : "");
      var label = s.text ? s.text + " = " + s.value : String(s.value);
      return '<div class="step">第 ' + (idx + 1) + " 步 · " + esc(label) + kind + "</div>";
    }).join("");
    var saves = "";
    if (card.condition !== "chain" && card.condition !== "mirror") {
      saves = fight.steps.map(function (s, idx) {
        return '<button type="button" class="btn" data-act="use-save" data-i="' + idx + '">用 ' + s.value + "</button>";
      }).join("");
    }
    var prev = MK.preview(run);
    var opsHtml = OPS.map(function (op) {
      var boxes = fight.rows[op].boxes.map(function (b, i) {
        var home = i === 0;
        var hasCube = cubes[op].indexOf(i) >= 0;
        /* The row locks after the exponent action is committed. Enchanted boxes stay open. */
        var visuallyLocked = MK.rowExponentCommitted(fight, op) && !b.enchanted;
        var cls = "box" + (home ? " home" : " gained");
        if (b.enchanted) cls += " enchanted";
        if (b.blocked && !b.dispelled) cls += " blocked";
        if (b.dispelled) cls += " dispelled";
        if (b.holdsExponent) cls += " exponent";
        if (visuallyLocked) cls += " locked";
        if (hasCube) cls += " has-cube";
        var mark = home ? String(run.ops[op].exp) : "";
        var x = b.blocked && !b.dispelled ? "×" : mark;
        if (visuallyLocked && !home) x = "×";
        var extra = "";
        if (run.version === "spell" && b.blocked && !b.dispelled) {
          extra = '<button type="button" class="tiny" data-act="dispel" data-op="' + op + '" data-i="' + i + '">驱散</button>';
        } else if (b.dispelled) {
          extra = '<button type="button" class="tiny" data-act="undispel" data-op="' + op + '" data-i="' + i + '">收回</button>';
        }
        var expBtn = fight.exponents[op] && home
          ? '<button type="button" class="tiny" data-act="clear-exp" data-op="' + op + '">取下</button>' : "";
        var cubeMark = hasCube ? '<i class="cube" aria-label="行动方块"></i>' : "";
        var place = "";
        if (fight.awaiting === "nice" && !b.blocked && !b.enchanted) {
          place = '<button type="button" class="place-hit" data-act="nice" data-op="' + op + '" data-i="' + i + '" aria-label="放红方块">放</button>';
        }
        return '<div class="' + cls + '" data-drop="exponent" data-op="' + op + '" title="' + esc(boxTitle(b, home, visuallyLocked, hasCube, op)) + '"><span class="mark">' + x + "</span>" + cubeMark + extra + expBtn + place + "</div>";
      }).join("");
      return '<div class="op-row"><button type="button" class="op-btn op-' + op + '" data-act="op" data-op="' + CHARS[op] + '" aria-label="' + OP_NAME[op] + '">' + LABELS[op] + "</button>" + boxes + '<span class="row-cap">' + esc(rowCap(fight, op)) + "</span></div>";
    }).join("");
    var spells = "";
    if (run.version === "spell") {
      var rootDice = rootPick.map(function (id) {
        var d = null;
        for (var i = 0; i < fight.dice.length; i++) if (fight.dice[i].id === id) d = fight.dice[i];
        return d ? d.value : id;
      }).join("、");
      spells = '<section class="spell panel"><h3>法术</h3><p class="tiny">骰子拖进对应的框。驱散不在这里，点红叉上的「驱散」。</p><div class="spell-grid">' +
        '<div class="dropwell" data-drop="root"><div><b>Root Bind</b> · 开方<div class="tiny">拖入 1 或 2 颗，要能开出整数。已选：' + esc(rootDice || "无") +
        (fight.root ? "。结果 √ = " + fight.root.value + "，绿骰可以拖进算式。" : "") + "</div></div>" +
        '<button type="button" class="btn" data-act="cast-root">开方</button>' +
        (fight.root ? '<button type="button" class="btn" data-act="undo-root">收回</button>' : "") +
        '</div><div class="dropwell" data-drop="dark"><div><b>Dark Link</b> · 暗链<div class="tiny">拖一颗骰子到这里，牺牲 1 点生命，从目标减去它的点数。骰子仍可使用。' +
        (fight.dark ? "已使用，减去 " + fight.dark.amount + "。" : "一场一次。") + "</div></div></div></div>" +
        '<p class="tiny">Barrier Dispel：在被红叉挡住的格子上点「驱散」，暂时交出一颗行动方块。</p></section>';
    }
    var gate = MK.canReroll(run);
    var reroll = "";
    if (fight.awaiting !== "nice") {
      if (card.condition === "vanish") {
        reroll = '<button type="button" class="btn danger" data-act="vanish">这一手无解，卡牌消失</button>';
      } else if (!gate.ok) {
        reroll = '<button type="button" class="btn danger" data-act="giveup">无法达成，认输</button><span class="tiny">' + esc(gate.error) + "</span>";
      } else {
        var cer = "";
        if (card.condition === "cerulean") {
          var tuckedN = 0;
          cer = (run.upgrades || []).filter(function (item) { return item && item.type === "ops"; }).map(function (item) {
            var tucked = MK.cardOf(item.cardId);
            var on = run.fight.removeColumn === tuckedN ? " primary" : "";
            var label = "拆掉 " + (tucked ? tucked.name : "这张牌");
            var btn = '<button type="button" class="btn' + on + '" data-act="pick-column" data-i="' + tuckedN + '">' + esc(label) + "</button>";
            tuckedN += 1;
            return btn;
          }).join("");
        }
        var pickNote = "已点选 " + picked.length + " 颗。付出 " + gate.cost + " 点生命" + (gate.single ? "，只能重掷一颗。" : "，可以一次重掷多颗。");
        if (card.condition === "cerulean") pickNote += "还要先选一列右侧的牌拆掉。";
        reroll = cer + '<button type="button" class="btn" data-act="reroll">重掷所选（' + gate.cost + " 生命" + (gate.single ? "，仅一颗" : "") + "）</button>" +
          '<p class="tiny">' + esc(pickNote) + "</p>";
      }
    }
    var undoBtn = fight.steps.length
      ? '<button type="button" class="btn" data-act="undo">撤销上一步</button>' : "";
    var writing = fight.expr.length && !(fight.expr.length === 1 && fight.expr[0].carry);
    var ready = false;
    if (!fight.awaiting && !fight.rollImpossible) {
      var verdict = MK.validate(run);
      ready = !!(verdict && verdict.ok);
    }
    var solveLabel = card.condition === "two-phase" && fight.phaseN === 1 ? "结算第一击" : "结算击败";
    var stepClass = writing && !ready ? "btn primary" : "btn";
    var solveClass = ready ? "btn primary" : "btn";
    var chainBtn = '<button type="button" class="' + stepClass + '" data-act="step">确认这一步</button>';
    var niceGo = fight.awaiting === "nice"
      ? '<div class="actions"><button type="button" class="btn primary" data-act="nice-go">放好了，掷骰（还剩 ' + fight.niceLeft + "）</button></div>" : "";
    var mirrorWell = fight.awaiting === "mirror"
      ? '<div class="dropwell" data-drop="mirror">把一颗骰子拖到这里，作为新的目标数</div>' : "";
    var readout = "算式还是空的。";
    var readoutClass = "readout";
    if (prev && prev.ok) {
      readout = "这一步等于 " + prev.value;
      if (goal !== "？" && prev.value === goal) readoutClass += " hit";
    } else if (prev && !prev.ok) readout = prev.error;
    else if (fight.expr.length === 1 && fight.expr[0].carry) readout = "这一步还只有起点 " + fight.expr[0].value;
    var phaseBit = "第 " + fight.level + " 层" + (fight.phaseN > 1 ? " · 第 " + fight.phaseN + " 击" : "");
    var head = '<p class="now">' + esc(nowText(fight, card)) + "</p>" +
      '<div class="target"><div class="target-main"><div class="tiny">目标 · ' + esc(card.name) + " · " + phaseBit + '</div><div class="num">' + esc(goal) + "</div>" +
      enemyFaces(fight) + "</div></div>" +
      '<p class="makeup">' + esc(goalStory(fight, card)) + "</p>" +
      '<p class="rule">' + esc(card.hint) + "</p>" +
      (fight.rollNote ? '<p class="note">' + esc(fight.rollNote) + "</p>" : "") +
      mirrorWell + checksHtml(run) +
      '<p class="trail">' + esc(trailText(run)) + "</p>";
    var saveNote = card.condition === "chain" || card.condition === "mirror"
      ? '<p class="tiny">这场必须链式计算，不能把旁边的结果塞进同一步。</p>' : "";
    var diceDock = '<div class="' + (fight.awaiting === "nice" ? "dice-block" : "dice-dock") + '">' +
      "<h3>骰子</h3><p class=\"how\"><b>点一下</b>选中重掷。<b>拖到下面的数字格</b>当作指数，或拖进算式。</p>" +
      '<div class="dice-row">' + (diceHtml || '<span class="tiny">还没掷骰</span>') + "</div></div>";
    var exprBlock = "<h3>算式</h3><div class=\"steps\">" + steps + "</div>" +
      (saves ? '<div class="actions">' + saves + "</div>" : "") + saveNote +
      '<p class="drop-hint">拖进下面的虚线。点已经放下的符号可以拿掉。</p>' +
      '<div class="expr" data-drop="expr" data-at="' + fight.expr.length + '">' + exprHtml(fight) + "</div>" +
      '<p class="' + readoutClass + '">' + esc(readout) + "</p>" +
      '<div class="actions"><button type="button" class="btn" data-act="paren" data-p="(">(</button>' +
      '<button type="button" class="btn" data-act="paren" data-p=")">)</button>' +
      '<button type="button" class="btn" data-act="del">退格</button>' +
      '<button type="button" class="btn" data-act="clear">清空</button>' + undoBtn + "</div>" +
      '<div class="actions commit">' + chainBtn +
      '<button type="button" class="' + solveClass + '" data-act="solve">' + solveLabel + "</button></div>";
    var legend = '<ul class="legend"><li><i class="swatch sw-enchant"></i>附魔，跳过封锁和指数锁</li>' +
      '<li><i class="swatch sw-block"></i>封锁</li><li><i class="swatch sw-dispel"></i>已驱散，占 1 颗行动方块</li>' +
      '<li><i class="swatch sw-exp"></i>指数已放上，确认后锁行</li><li><i class="swatch sw-cube"></i>已放行动方块</li></ul>';
    var board = "<h3>指数</h3><p class=\"tiny\">把骰子拖到带数字的格子上。最左一列是你自己的，右边是升级加上的。</p>" +
      '<div class="op-board">' + opsHtml + "</div>" +
      '<p class="tiny">点左边的符号放进算式。指数不占黄方块，确认后那一行锁住，附魔格除外。撤销和清空不消耗生命。</p>' +
      legend + niceGo;
    var reference = '<div class="card-wrap">' + cardImg(card.file, card.name, "art") +
      '<button type="button" class="qmark" data-act="hint" aria-label="规则提示">?</button></div>';
    var log = "";
    if (fight.log && fight.log.length) {
      log = '<ol class="log">' + fight.log.slice(-5).map(function (line) {
        return "<li>" + esc(line) + "</li>";
      }).join("") + "</ol>";
    }
    var danger = '<div class="danger-zone"><div class="actions">' + reroll +
      '<button type="button" class="btn ghost" data-act="abandon">放弃这局</button></div></div>';
    var alarm = uiError ? '<div class="error" role="alert">' + esc(uiError) + "</div>" : "";
    var work = fight.awaiting === "nice"
      ? alarm + board + diceDock + exprBlock + spells + log + danger
      : alarm + '<div class="reach">' + diceDock + board + "</div>" + exprBlock + spells + log + danger;
    app.innerHTML = frame('<section>' + head + reference + '</section><section>' + work + '</section>', hintModal(card));
  }

  function tuckedCards(side) {
    return (run.upgrades || []).filter(function (item) {
      if (!item || !item.cardId) return false;
      return (side === "left" && item.type === "body") || (side === "right" && item.type === "ops");
    });
  }

  function tuckHtml(side) {
    var list = tuckedCards(side);
    if (!list.length) return "";
    var cards = list.map(function (item) {
      var c = MK.cardOf(item.cardId);
      if (!c) return "";
      return cardImg(c.file, c.name, "tuck-card");
    }).join("");
    return '<div class="tuck tuck-' + side + '">' + cards + "</div>";
  }

  function playerStage() {
    var hearts = run.playerHearts || 3;
    var file = run.playerFile || "page-01-card-01.png";
    return '<div class="player-stage">' + tuckHtml("left") +
      '<div class="player-frame">' + cardImg(file, hearts + " 心玩家", "player-card") + "</div>" +
      tuckHtml("right") + "</div>";
  }

  function hintModal(card) {
    if (!hintOpen) return "";
    return '<div class="modal"><div class="panel"><h2>' + esc(card.name) + '</h2><p class="quote">' + esc(card.quote) + '</p><p class="rule-long">' +
      esc(MK.describe(run)) + '</p><button type="button" class="btn primary" data-act="close-hint">关闭</button></div></div>';
  }

  function renderChoice() {
    var cards = run.choice.map(function (id) {
      var c = MK.cardOf(id);
      return '<button type="button" class="pick" data-act="choose" data-id="' + c.id + '"><span class="pick-kicker">现在打这场</span>' +
        cardImg(c.file, c.name) + '<span class="pick-hint">' + esc(c.hint) + "</span></button>";
    }).join("");
    var waiting = (run.level2 || []).length;
    var unseen = Math.max(0, (run.middle || []).length - (run.choice || []).length);
    app.innerHTML = frame("<h2>选一个现在打，另一个留到第二层</h2><p class=\"tiny\">没点的那张进第二层，牌面你已经看见了。中层牌堆还剩 " +
      unseen + " 张没看到" + (waiting ? "，第二层已经有 " + waiting + " 张。" : "。") + "</p>" +
      '<div class="cards-2">' + cards + "</div>" +
      '<div class="actions"><button type="button" class="btn ghost" data-act="abandon">放弃这局</button></div>');
  }

  function renderUpgrade() {
    var res = run.resolution;
    var card = MK.cardOf(res.cardId);
    var limits = MK.limits(run);
    var lines = [];
    if (res.heal) lines.push("未使用的骰子回复了 " + res.heal + " 点生命。");
    else if (res.unusedDice && !res.diePenalty && !res.cubePenalty) lines.push("未使用的骰子没有回复，生命已经到达上限。");
    if (res.diePenalty) lines.push("未使用的骰子使你失去 " + res.diePenalty + " 点生命。");
    if (res.cubePenalty) lines.push("未使用的行动方块使你失去 " + res.cubePenalty + " 点生命。");
    if (!lines.length) lines.push("这次没有因为剩余骰子或方块改变生命。");
    var bits = [];
    if (card.heart) bits.push("+1 生命");
    if (card.cube) bits.push("+1 行动方块");
    var bodyLabel = bits.length ? "左侧全部收下（" + bits.join("，") + "）" : "左侧没有生命或行动方块";
    var bodyDisabled = (!card.heart && !card.cube) || (card.cube && run.actionCubes >= limits.cubes);
    var camp = "";
    if (run.version === "spell") {
      camp = cardImg("page-03-card-01.png", "Make Camp", "camp-card") +
        '<p class="tiny">扎营：升级放在这里。法术刃多带了一颗升级骰和一颗行动方块，上限是 ' + limits.dice + " 颗骰、" + limits.cubes + " 颗行动方块。</p>";
    }
    var rightBits = OPS.map(function (op) {
      var enchanted = card.condition !== "no-enchant" && card.enchanted.indexOf(op) >= 0;
      var spec = card.blocks[op];
      var blocked = !enchanted && (spec.arrow || spec.crosses);
      var bit = LABELS[op] + " +1";
      if (blocked) bit += "封锁";
      if (enchanted) bit += "附魔";
      return bit;
    }).join("，");
    var dieNote = run.diceCount >= limits.dice ? "骰子已经到上限。" : "现在 " + run.diceCount + " / " + limits.dice + " 颗。";
    var bodyNote = !card.heart && !card.cube ? "这张牌左边没有生命或行动方块。"
      : (card.cube && run.actionCubes >= limits.cubes ? "行动方块已经到上限，左边的心和方块要一起收，所以这一项不能选。" : "心和方块在牌的左边，一次收完。");
    app.innerHTML = frame(camp +
      '<section class="panel"><h2>击败了 ' + esc(card.name) + "</h2><p>" + lines.join("") + " 现在生命 " + run.hp + "。</p>" +
      '<div class="reward-show">' + cardImg(card.file, card.name, "reward-card") + "</div>" +
      "<h3>按牌上的位置三选一</h3><div class=\"reward-choices\">" +
      '<article><h3>不要这张牌</h3><button type="button" class="btn" data-act="up-die"' + (run.diceCount >= limits.dice ? " disabled" : "") + ">放弃这张牌，换一颗骰子</button><p class=\"tiny\">" + esc(dieNote) + "</p></article>" +
      '<article><h3>左侧</h3><button type="button" class="btn" data-act="up-body"' + (bodyDisabled ? " disabled" : "") + ">" + esc(bodyLabel) + "</button><p class=\"tiny\">" + esc(bodyNote) + "</p></article>" +
      '<article><h3>右侧</h3><button type="button" class="btn" data-act="up-ops">右侧全部收下</button><p class="tiny">四种运算各加一格。</p></article>' +
      "</div><p class=\"tiny\">看这张牌再选。放弃它换一颗骰子。左侧的心和方块一次收下。右侧一次收下整列：" + esc(rightBits) + "。封锁和附魔只留在新的那一列，之后每场都在。</p></section>");
  }

  function renderEnd() {
    var title = run.outcome === "win" ? "森林安静了" : run.outcome === "loss" ? "你倒下了" : "你离开了林子";
    var tone = run.outcome === "win" ? "end-win" : run.outcome === "loss" ? "end-loss" : "end-abandon";
    var fights = (run.historyFights || []).map(function (f) {
      return "<li>" + esc(f.name) + " · 第 " + f.level + " 层 · " + esc(RES[f.result] || f.result) + " · 目标 " + esc(f.target) + " · 生命 " + f.hpAfter + "</li>";
    }).join("");
    app.innerHTML = banner() + '<main class="shell panel ' + tone + '"><p class="kicker">试玩构建</p><h2>' + title + "</h2>" +
      "<p>" + esc(VER[run.version]) + " / " + esc(DIF[run.difficulty]) + " · 用时 " + esc(dur(MK.elapsedMs(run, run.endedAt || Date.now()))) + "</p>" +
      "<p>生命 " + run.hp + "，骰子 " + run.diceCount + "，行动方块 " + run.actionCubes + "。这一局已写入战史。</p>" +
      "<h3>这一路</h3><ul>" + (fights || "<li>没有打完的敌人。</li>") + "</ul>" +
      '<div class="actions"><button type="button" class="btn primary" data-act="title">返回标题</button>' +
      '<button type="button" class="btn" data-act="hist">打开战史</button></div></main>';
  }

  function render() {
    if (run) MK.normalizeHp(run);
    if (view === "history") { renderHistory(); return; }
    if (view === "history-detail") { renderDetail(); return; }
    if (!run) { renderTitle(); return; }
    if (run.screen === "fight" && run.fight) renderFight();
    else if (run.screen === "choice") renderChoice();
    else if (run.screen === "upgrade" && run.resolution) renderUpgrade();
    else if (run.screen === "end") renderEnd();
    else renderTitle();
    bindDrag();
  }

  app.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-act]");
    if (!btn || btn.disabled) return;
    act(btn.getAttribute("data-act"), btn);
  });

  run = loadRun();
  if (run && run.outcome) archiveIfNeeded();
  render();
  setInterval(function () {
    if (!run || run.outcome) return;
    var text = dur(MK.elapsedMs(run, Date.now()));
    var nodes = document.querySelectorAll("[data-clock]");
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].textContent !== text) nodes[i].textContent = text;
    }
  }, 1000);
})();
