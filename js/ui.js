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
  var setup = { version: "base", difficulty: "easy" };
  var rootPick = [];

  var OPS = MK.OPS;
  var LABELS = { add: "+", sub: "−", mul: "×", div: "÷" };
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
    var ops = {};
    OPS.forEach(function (op) { ops[op] = run.ops[op].boxes.length; });
    var entry = {
      id: run.id,
      version: run.version,
      difficulty: run.difficulty,
      outcome: run.outcome,
      startedAt: run.startedAt,
      endedAt: now,
      durationMs: now - run.startedAt,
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

  function pipDie(value, attrs, picked) {
    var cls = "die" + (picked ? " picked" : "") + (value > 6 ? " virtual" : "");
    var inner;
    if (value > 6) inner = '<span class="numeral">' + value + "</span>";
    else {
      var map = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 3, 6, 2, 5, 8] };
      /* 6 pips: top-left, top-right, mid-left, mid-right, bot-left, bot-right = 0,2,3,5,6,8 */
      if (value === 6) map[6] = [0, 2, 3, 5, 6, 8];
      var on = map[value] || [];
      inner = '<span class="pips">';
      for (var i = 0; i < 9; i++) inner += '<i class="' + (on.indexOf(i) >= 0 ? "on" : "") + '"></i>';
      inner += "</span>";
    }
    return '<button type="button" class="' + cls + '" aria-label="' + value + '点" ' + attrs + ">" + inner + "</button>";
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
    if (!run || !run.fight || !drag) return;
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
    if (tok.t === "num" && tok.carry) return '<span class="token carry">[' + tok.value + "]</span>";
    if (tok.t === "num") {
      var label = tok.exp ? tok.value + "^" + tok.exp : String(tok.value);
      var cls = "token" + (tok.virtual ? " virtual" : "");
      return '<button type="button" class="' + cls + '" data-act="rm" data-i="' + index + '">' + esc(label) + "</button>";
    }
    if (tok.t === "op") {
      var map = { "+": "+", "-": "−", "*": "×", "/": "÷" };
      return '<button type="button" class="token op" data-act="rm" data-i="' + index + '">' + map[tok.op] + "</button>";
    }
    var p = tok.t === "lp" ? "(" : ")";
    return '<button type="button" class="token paren" data-act="rm" data-i="' + index + '">' + p + "</button>";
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
    app.innerHTML = banner() + '<main class="shell hero">' +
      '<p class="kicker">Math Knight + Spellblade</p>' +
      '<h1>林中骑士</h1>' +
      '<p class="lede">整款游戏均为试玩构建。单人、纯静态，进度只留在这台浏览器里。把骰子拖进算式，凑出敌人的目标数。</p>' +
      '<section class="panel"><h2>选择版本</h2><div class="choice-row">' +
      chip("set-ver", "v", "base", "基础", setup.version) +
      chip("set-ver", "v", "spell", "法术刃", setup.version) +
      '</div><h2>难度</h2><div class="choice-row">' +
      chip("set-dif", "d", "easy", "简单 · 非精英", setup.difficulty) +
      chip("set-dif", "d", "hard", "困难 · 精英", setup.difficulty) +
      chip("set-dif", "d", "random", "随机 · 两面洗匀", setup.difficulty) +
      '</div><p class="tiny">简单用三心玩家牌。困难和随机用四心玩家牌：第一列附魔，指数是 2、3、3、2。随机会把这一版的两面洗开。基础局没有法术，也没有扎营牌。法术刃使用扩展敌人、三道法术和扎营。</p>' +
      '<div class="actions"><button class="btn primary" data-act="start" type="button">开始</button>' +
      '<button class="btn" data-act="hist" type="button">战史</button></div></section></main>';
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
      body += '<button type="button" class="row" data-act="hist-open" data-id="' + esc(item.id) + '"><b>' +
        esc(OUT[item.outcome] || item.outcome) + "</b> · " + esc(VER[item.version]) + " / " + esc(DIF[item.difficulty]) +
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

  function renderFight() {
    var fight = run.fight;
    var card = MK.cardOf(fight.cardId);
    var goal = card.condition === "mirror" && !fight.mirrorDieId ? "？" : MK.goalOf(fight, card);
    var picked = fight.rerollPick || [];
    var diceHtml = fight.dice.map(function (d) {
      return pipDie(d.value, 'data-drag="die" data-id="' + d.id + '"', picked.indexOf(d.id) >= 0);
    }).join("");
    if (fight.root) {
      diceHtml += pipDie(fight.root.value, 'data-drag="die" data-id="root" class="virtual"', false).replace('class="die', 'class="die virtual');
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
    var prevText = prev ? (prev.ok ? "这一步目前等于 " + prev.value : prev.error) : "把骰子拖进算式。点一下骰子是选中重掷，拖动才放进算式。";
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
        return '<div class="' + cls + '" data-drop="exponent" data-op="' + op + '"><span class="mark">' + x + "</span>" + cubeMark + extra + expBtn + place + "</div>";
      }).join("");
      return '<div class="op-row"><button type="button" class="op-btn" data-act="op" data-op="' + CHARS[op] + '">' + LABELS[op] + "</button>" + boxes + "</div>";
    }).join("");
    var spells = "";
    if (run.version === "spell") {
      var rootDice = rootPick.map(function (id) {
        var d = null;
        for (var i = 0; i < fight.dice.length; i++) if (fight.dice[i].id === id) d = fight.dice[i];
        return d ? d.value : id;
      }).join("、");
      spells = '<section class="spell panel"><h3>法术</h3>' +
        '<div class="dropwell" data-drop="root"><div><b>Root Bind</b><div class="tiny">拖入 1 或 2 颗骰子。已选：' + esc(rootDice || "无") + '</div></div>' +
        '<button type="button" class="btn" data-act="cast-root">开方</button>' +
        (fight.root ? '<button type="button" class="btn" data-act="undo-root">收回</button>' : "") +
        '</div><div class="dropwell" data-drop="dark"><div><b>Dark Link</b><div class="tiny">拖一颗骰子到这里，牺牲 1 点生命，从目标减去它的点数。骰子仍可使用。' +
        (fight.dark ? "已使用，减去 " + fight.dark.amount + "。" : "") + "</div></div></div>" +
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
        reroll = cer + '<button type="button" class="btn" data-act="reroll">重掷所选（' + gate.cost + " 生命" + (gate.single ? "，仅一颗" : "") + "）</button>";
      }
    }
    var undoBtn = fight.steps.length
      ? '<button type="button" class="btn" data-act="undo">撤销上一步</button>' : "";
    var chainBtn = '<button type="button" class="btn" data-act="step">确认这一步</button>';
    var niceGo = fight.awaiting === "nice"
      ? '<button type="button" class="btn primary" data-act="nice-go">放好了，掷骰（还剩 ' + fight.niceLeft + "）</button>" : "";
    var mirrorWell = fight.awaiting === "mirror"
      ? '<div class="dropwell" data-drop="mirror">把一颗骰子拖到这里，作为新的目标数</div>' : "";
    var startNote = "";
    if (card.condition === "mirror" && fight.mirrorDieId) startNote = "链式起点 " + MK.chainStartOf(fight, card) + "，终点是换出的骰子。";
    if (card.condition === "shifter") startNote = "敌人原目标 " + fight.enemyBase + "，加上骰子总和。";
    app.innerHTML = banner() + '<main class="shell">' + topStats() +
      '<div class="layout"><section>' +
      '<div class="card-wrap">' + cardImg(card.file, card.name, "art") +
      '<button type="button" class="qmark" data-act="hint" aria-label="规则提示">?</button></div>' +
      '<div class="target"><div><div class="tiny">目标 ' + esc(card.name) + "</div><div class=\"num\">" + esc(goal) + "</div></div>" +
      '<div class="tiny">第 ' + fight.level + " 层" + (fight.phaseN > 1 ? " · 第 " + fight.phaseN + " 击" : "") + "<br>" +
      enemyDiceText(fight) + "<br>中层剩余 " + run.middle.length + " · 第二层 " + run.level2.length + (run.bossId ? " · 首领未战" : "") + "</div></div>" +
      (fight.rollNote ? '<p class="note">' + esc(fight.rollNote) + "</p>" : "") +
      (startNote ? '<p class="note">' + esc(startNote) + "</p>" : "") +
      mirrorWell +
      "</section><section>" +
      (uiError ? '<div class="error">' + esc(uiError) + "</div>" : "") +
      "<h3>骰子</h3><div class=\"dice-row\">" + (diceHtml || "<span class=\"tiny\">还没掷骰</span>") + "</div>" +
      "<h3>算式</h3><div class=\"steps\">" + steps + "</div>" +
      '<div class="expr" data-drop="expr" data-at="' + fight.expr.length + '">' + exprHtml(fight) + "</div>" +
      '<p class="note">' + esc(prevText) + "</p>" +
      '<div class="actions"><button type="button" class="btn" data-act="paren" data-p="(">(</button>' +
      '<button type="button" class="btn" data-act="paren" data-p=")">)</button>' +
      '<button type="button" class="btn" data-act="del">退格</button>' +
      '<button type="button" class="btn" data-act="clear">清空</button>' + undoBtn + chainBtn +
      '<button type="button" class="btn primary" data-act="solve">结算击败</button></div>' +
      (saves ? '<div class="actions">' + saves + "</div>" : "") +
      "<h3>运算符</h3><div class=\"op-board\">" + opsHtml + "</div>" +
      '<p class="tiny">先确认这一步，再放下一个运算。指数不占黄方块，确认后那一行锁住，附魔格除外。已经放下的方块留在原格。撤销上一步和清空都不消耗生命。</p>' +
      spells +
      '<div class="actions">' + niceGo + reroll +
      '<button type="button" class="btn ghost" data-act="abandon">放弃这局</button></div>' +
      "</section></div>" + hintModal(card) + "</main>";
  }

  function enemyDiceText(fight) {
    if (fight.level === 1) return "敌人骰 " + fight.enemyDice.join("");
    return "敌人骰 " + fight.enemyDice.join(" 与 ") + "，拼成 " + fight.enemyBase;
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

  function topStats() {
    var elapsed = dur(Date.now() - run.startedAt);
    return '<div class="topbar">' + playerStage() +
      '<span class="stat">' + esc(VER[run.version]) + " · " + esc(DIF[run.difficulty]) + "</span>" +
      "<span class=\"stat\">生命 <b>" + run.hp + "</b></span>" +
      "<span class=\"stat\">行动 <b>" + run.actionCubes + "</b></span>" +
      "<span class=\"stat\">骰子 <b>" + run.diceCount + "</b></span>" +
      "<span class=\"stat\">用时 <b>" + esc(elapsed) + "</b></span>" +
      '<button type="button" class="btn ghost" data-act="hist">战史</button>' +
      '<button type="button" class="btn ghost" data-act="abandon">放弃这局</button></div>';
  }

  function hintModal(card) {
    if (!hintOpen) return "";
    return '<div class="modal"><div class="panel"><p class="quote">' + esc(card.quote) + "</p><p>" +
      esc(MK.describe(run)) + '</p><button type="button" class="btn primary" data-act="close-hint">关闭</button></div></div>';
  }

  function renderChoice() {
    var cards = run.choice.map(function (id) {
      var c = MK.cardOf(id);
      return '<button type="button" class="pick" data-act="choose" data-id="' + c.id + '">' + cardImg(c.file, c.name) + "</button>";
    }).join("");
    app.innerHTML = banner() + '<main class="shell">' + topStats() +
      "<h2>选一个现在打，另一个留到第二层</h2><div class=\"cards-2\">" + cards + "</div>" +
      '<div class="actions"><button type="button" class="btn ghost" data-act="abandon">放弃这局</button></div></main>';
  }

  function renderUpgrade() {
    var res = run.resolution;
    var card = MK.cardOf(res.cardId);
    var limits = MK.limits(run);
    var lines = [];
    if (res.heal) lines.push("未使用的骰子回复了 " + res.heal + " 点生命。");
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
      camp = cardImg("page-03-card-01.png", "Make Camp", "art", "max-width:280px;margin-bottom:12px") +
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
    app.innerHTML = banner() + '<main class="shell">' + topStats() + camp +
      '<section class="panel"><h2>击败了 ' + esc(card.name) + "</h2><p>" + lines.join("") + " 现在生命 " + run.hp + "。</p>" +
      '<div class="reward-show">' + cardImg(card.file, card.name, "reward-card") + "</div>" +
      "<h3>三选一</h3><div class=\"actions\">" +
      '<button type="button" class="btn" data-act="up-die"' + (run.diceCount >= limits.dice ? " disabled" : "") + ">放弃这张牌，换一颗骰子</button>" +
      '<button type="button" class="btn" data-act="up-body"' + (bodyDisabled ? " disabled" : "") + ">" + esc(bodyLabel) + "</button>" +
      '<button type="button" class="btn" data-act="up-ops">右侧全部收下</button>' +
      "</div><p class=\"tiny\">看这张牌再选。放弃它换一颗骰子。左侧的心和方块一次收下。右侧一次收下整列：" + esc(rightBits) + "。封锁和附魔只留在新的那一列，之后每场都在。</p></section></main>";
  }

  function renderEnd() {
    var title = run.outcome === "win" ? "森林安静了" : run.outcome === "loss" ? "你倒下了" : "你离开了林子";
    var fights = (run.historyFights || []).map(function (f) {
      return "<li>" + esc(f.name) + " · " + esc(RES[f.result] || f.result) + " · 目标 " + esc(f.target) + "</li>";
    }).join("");
    app.innerHTML = banner() + '<main class="shell panel"><p class="kicker">试玩构建</p><h2>' + title + "</h2>" +
      "<p>" + esc(VER[run.version]) + " / " + esc(DIF[run.difficulty]) + " · 用时 " + esc(dur(Date.now() - run.startedAt)) + "</p>" +
      "<p>生命 " + run.hp + "，骰子 " + run.diceCount + "，行动方块 " + run.actionCubes + "。这一局已写入战史。</p>" +
      "<ul>" + fights + "</ul>" +
      '<div class="actions"><button type="button" class="btn primary" data-act="title">返回标题</button>' +
      '<button type="button" class="btn" data-act="hist">打开战史</button></div></main>';
  }

  function render() {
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
})();
