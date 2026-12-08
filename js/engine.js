/* Fight rules for Math Knight + Spellblade. No seed is stored. */
(function (root, factory) {
  var Cards = (typeof module !== "undefined" && module.exports) ? require("./cards.js") : root.MKCards;
  var api = factory(Cards);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MK = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (Cards) {
  "use strict";

  var OPS = Cards.OPS;
  var OP_CHAR = Cards.OP_CHAR;
  var byId = Cards.byId;

  function die(random) {
    return 1 + Math.floor(random() * 6);
  }

  function shuffle(list, random) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(random() * (i + 1));
      var t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  function ipow(base, exp) {
    var r = 1;
    for (var i = 0; i < exp; i++) r *= base;
    return r;
  }

  function cloneBoxes(n) {
    var boxes = [];
    for (var i = 0; i < n; i++) boxes.push({ enchanted: false });
    return boxes;
  }

  function freshOps(player) {
    var ops = {};
    OPS.forEach(function (op) {
      ops[op] = {
        exp: player.exp[op],
        /* Index 0 is the character's own column. Later columns are upgrades, to its right. */
        boxes: [{ enchanted: !!player.enchantedColumn }]
      };
    });
    return ops;
  }

  function rewardKey(card) {
    if (card.heart && card.cube) return "both";
    if (card.heart) return "heart";
    if (card.cube) return "cube";
    return "none";
  }

  function pool(version, elite) {
    return Cards.CARDS.filter(function (c) {
      return c.version === version && c.elite === elite;
    });
  }

  function buildDeck(version, difficulty, random) {
    var faces = difficulty === "easy" ? [false] : difficulty === "hard" ? [true] : [false, true];
    var cards = [];
    faces.forEach(function (elite) {
      pool(version, elite).forEach(function (c) { cards.push(c); });
    });
    var starters = cards.filter(function (c) { return c.role === "starter"; });
    var bosses = cards.filter(function (c) { return c.role === "boss"; });
    var mids = cards.filter(function (c) { return c.role === "middle"; });
    var starter = starters[Math.floor(random() * starters.length)];
    var boss = bosses.length ? bosses[Math.floor(random() * bosses.length)] : null;
    var middle;
    if (difficulty === "random") {
      var groups = { heart: [], cube: [], both: [] };
      mids.forEach(function (c) {
        var k = rewardKey(c);
        if (groups[k]) groups[k].push(c);
      });
      middle = [];
      ["heart", "cube", "both"].forEach(function (k) {
        shuffle(groups[k], random).slice(0, 2).forEach(function (c) { middle.push(c); });
      });
      middle = shuffle(middle, random);
    } else {
      middle = shuffle(mids, random);
    }
    return {
      middle: middle.map(function (c) { return c.id; }),
      bossId: boss ? boss.id : null,
      starterId: starter.id
    };
  }

  function cardOf(id) { return byId[id]; }

  function enchantOff(card) { return card.condition === "no-enchant"; }

  function applyBlocks(run, card) {
    var rows = {};
    var off = enchantOff(card);
    OPS.forEach(function (op) {
      var src = run.ops[op].boxes;
      var boxes = src.map(function (box) {
        return { blocked: !!box.inheritedBlock, enchanted: !off && !!box.enchanted, dispelled: false, holdsExponent: false };
      });
      var spec = card.blocks[op];
      var rowEnchant = !off && card.enchanted.indexOf(op) >= 0;
      /* The gold box enchants the character's own column. Upgrade columns stay as inherited. */
      if (rowEnchant && boxes.length) boxes[0].enchanted = true;
      if (spec.arrow) {
        boxes.forEach(function (b) { if (!b.enchanted) b.blocked = true; });
      }
      var left = spec.crosses;
      for (var i = boxes.length - 1; i >= 0 && left > 0; i--) {
        if (boxes[i].blocked || boxes[i].enchanted) continue;
        boxes[i].blocked = true;
        left--;
      }
      rows[op] = { boxes: boxes };
    });
    return rows;
  }

  function badDice(card, value, dice, enemyFaces) {
    if (card.condition === "reroll-face") return value === card.params.face;
    if (card.condition === "reroll-even") return value % 2 === 0;
    if (card.condition === "reroll-odd") return value % 2 === 1;
    if (card.condition === "reroll-match") return enemyFaces.indexOf(value) >= 0;
    if (card.condition === "reroll-unique") {
      var n = 0;
      for (var i = 0; i < dice.length; i++) if (dice[i].value === value) n++;
      return n > 1;
    }
    return false;
  }

  function enforceRoll(card, dice, enemyFaces, random) {
    if (!card.condition || card.condition.indexOf("reroll-") !== 0) return { ok: true, note: "" };
    for (var n = 0; n < 400; n++) {
      var hit = false;
      for (var i = 0; i < dice.length; i++) {
        if (badDice(card, dice[i].value, dice, enemyFaces)) {
          dice[i].value = die(random);
          hit = true;
        }
      }
      if (!hit) {
        var note = "";
        if (card.condition === "reroll-face") note = "已按卡面重掷点数 " + card.params.face + "。";
        if (card.condition === "reroll-even") note = "偶数点已重掷，直到全部为奇数。";
        if (card.condition === "reroll-odd") note = "奇数点已重掷，直到全部为偶数。";
        if (card.condition === "reroll-match") note = "与敌人相同的点数已重掷。";
        if (card.condition === "reroll-unique") note = "重复点数已重掷，直到各不相同。";
        return { ok: true, note: note };
      }
    }
    return { ok: false, note: "这些骰子无法满足卡面的重掷条件。" };
  }

  var dieSeq = 1;
  function nextDieId() { dieSeq += 1; return "d" + dieSeq; }

  function rollPlayerDice(count, random) {
    var dice = [];
    for (var i = 0; i < count; i++) dice.push({ id: nextDieId(), value: die(random) });
    return dice;
  }

  function enemyTarget(card, level, random) {
    var a = die(random);
    if (level === 1) return { enemyDice: [a], enemyBase: a };
    var b = die(random);
    var hi = Math.max(a, b);
    var lo = Math.min(a, b);
    if (level === 2 && card.condition === "moss") {
      return { enemyDice: [hi, lo], enemyBase: hi * 10 + lo };
    }
    return { enemyDice: [lo, hi], enemyBase: lo * 10 + hi };
  }

  function sumDice(dice) {
    var s = 0;
    for (var i = 0; i < dice.length; i++) s += dice[i].value;
    return s;
  }

  function goalOf(fight, card) {
    if (card.condition === "mirror" && fight.mirrorDieId) {
      var picked = null;
      for (var i = 0; i < fight.bank.length; i++) if (fight.bank[i].id === fight.mirrorDieId) picked = fight.bank[i];
      if (!picked) {
        for (var j = 0; j < fight.dice.length; j++) if (fight.dice[j].id === fight.mirrorDieId) picked = fight.dice[j];
      }
      return picked ? picked.value : fight.enemyBase;
    }
    var t = fight.enemyBase;
    if (card.condition === "scarlet") t += 100;
    if (card.condition === "shifter") t += sumDice(fight.dice);
    if (fight.dark) t -= fight.dark.amount;
    return t;
  }

  function chainStartOf(fight, card) {
    var t = fight.enemyBase;
    if (card.condition === "scarlet") t += 100;
    if (card.condition === "shifter") t += sumDice(fight.dice);
    if (fight.dark) t -= fight.dark.amount;
    return t;
  }

  function blankExpr(fight, card) {
    fight.expr = [];
    fight.caret = 0;
    if (card && card.condition === "mirror" && fight.mirrorDieId) {
      fight.expr = [{ t: "num", value: chainStartOf(fight, card), carry: true }];
      fight.caret = 1;
    }
  }

  function beginFight(run, cardId, level, random) {
    var card = cardOf(cardId);
    var rolled = enemyTarget(card, level, random);
    var steal = Math.min(card.steal, run.diceCount);
    var count = run.diceCount - steal;
    var fight = {
      cardId: cardId,
      level: level,
      phaseN: 1,
      enemyDice: rolled.enemyDice,
      enemyBase: rolled.enemyBase,
      dice: [],
      bank: [],
      rows: applyBlocks(run, card),
      expr: [],
      caret: 0,
      steps: [],
      root: null,
      dark: null,
      mirrorDieId: null,
      exponents: {},
      awaiting: null,
      niceLeft: 0,
      rollNote: "",
      rollImpossible: false,
      rerollPick: [],
      removeOp: null,
      removeColumn: null,
      log: [],
      stolen: steal
    };
    run.fight = fight;
    run.screen = "fight";
    run.resolution = null;
    if (card.condition === "nice") {
      fight.awaiting = "nice";
      fight.niceLeft = card.params.cubes || 3;
      fight.rollNote = "先放置额外的红方块，再掷你的骰子。";
      return;
    }
    finishRoll(run, random);
  }

  function finishRoll(run, random) {
    var fight = run.fight;
    var card = cardOf(fight.cardId);
    var count = run.diceCount - fight.stolen;
    fight.dice = rollPlayerDice(count, random);
    var enforced = enforceRoll(card, fight.dice, fight.enemyDice, random);
    fight.rollNote = enforced.note || fight.rollNote;
    fight.rollImpossible = !enforced.ok;
    if (card.condition === "mirror") {
      fight.awaiting = "mirror";
      fight.rollNote = (fight.rollNote ? fight.rollNote + " " : "") + "把一颗骰子拖到新目标上，它将与敌人目标对调。";
    } else {
      fight.awaiting = null;
    }
    blankExpr(fight, card);
    if (card.condition === "shifter") {
      fight.log.push("目标改为敌人点数加上你的骰子总和。");
    }
  }

  /* The card's printed crosses are already blocked. An extra cube goes only on the open box the player picks. */
  function niceBoxOpen(box) {
    return !!box && !box.blocked && !box.enchanted;
  }

  function anyOpenNice(fight) {
    for (var i = 0; i < OPS.length; i++) {
      var boxes = fight.rows[OPS[i]].boxes;
      for (var j = 0; j < boxes.length; j++) if (niceBoxOpen(boxes[j])) return true;
    }
    return false;
  }

  function placeNiceCube(run, op, index) {
    var fight = run.fight;
    if (!fight || fight.awaiting !== "nice" || fight.niceLeft <= 0) return { ok: false, error: "现在不能放红方块。" };
    if (OPS.indexOf(op) < 0) return { ok: false, error: "没有这一行。" };
    if (typeof index !== "number" || index !== index || index < 0 || Math.floor(index) !== index) {
      return { ok: false, error: "先选定要放红方块的格子。" };
    }
    var box = fight.rows[op].boxes[index];
    if (!niceBoxOpen(box)) return { ok: false, error: "这一格不能放红方块。" };
    box.blocked = true;
    fight.niceLeft -= 1;
    return { ok: true };
  }

  function confirmNice(run, random) {
    var fight = run.fight;
    if (!fight || fight.awaiting !== "nice") return { ok: false, error: "不需要这一步。" };
    if (fight.niceLeft > 0 && anyOpenNice(fight)) return { ok: false, error: "还有能放置的空格。" };
    fight.awaiting = null;
    finishRoll(run, random || Math.random);
    return { ok: true };
  }

  function pickMirror(run, dieId) {
    var fight = run.fight;
    var card = cardOf(fight.cardId);
    if (card.condition !== "mirror" || fight.mirrorDieId) return { ok: false, error: "已经选定新目标。" };
    var idx = -1;
    for (var i = 0; i < fight.dice.length; i++) if (fight.dice[i].id === dieId) idx = i;
    if (idx < 0) return { ok: false, error: "这颗骰子不在手中。" };
    var picked = fight.dice.splice(idx, 1)[0];
    fight.bank.push(picked);
    fight.mirrorDieId = picked.id;
    fight.awaiting = null;
    blankExpr(fight, card);
    fight.log.push(picked.value + " 点成为新目标，不再进入算式。");
    return { ok: true };
  }

  function findDie(fight, id) {
    for (var i = 0; i < fight.dice.length; i++) if (fight.dice[i].id === id) return fight.dice[i];
    return null;
  }

  function dieInExpr(fight, id) {
    var lists = [fight.expr];
    for (var s = 0; s < fight.steps.length; s++) lists.push(fight.steps[s].tokens);
    for (var i = 0; i < lists.length; i++) {
      var tokens = lists[i];
      for (var j = 0; j < tokens.length; j++) if (tokens[j].dieId === id) return true;
    }
    if (fight.root && fight.root.ids.indexOf(id) >= 0) return true;
    return false;
  }

  function insertDie(run, dieId, at) {
    var fight = run.fight;
    var card = cardOf(fight.cardId);
    if (fight.awaiting) return { ok: false, error: "先完成这一步。" };
    if (fight.root && fight.root.virtualId === dieId) {
      var tok = { t: "num", value: fight.root.value, dieId: dieId, virtual: true, rootIds: fight.root.ids.slice() };
      return insertToken(run, tok, at);
    }
    var d = findDie(fight, dieId);
    if (!d) return { ok: false, error: "找不到这颗骰子。" };
    if (dieInExpr(fight, dieId)) return { ok: false, error: "这颗骰子已经用过。" };
    var token = { t: "num", value: d.value, dieId: d.id };
    if (fight.exponents) {
      OPS.forEach(function (op) {
        if (fight.exponents[op] === d.id) {
          token.exp = run.ops[op].exp;
          token.expOp = op;
        }
      });
    }
    return insertToken(run, token, at);
  }

  function insertToken(run, token, at) {
    var fight = run.fight;
    if (typeof at !== "number" || !isFinite(at) || at < 0 || at > fight.expr.length) at = fight.caret;
    if (token.carry) return { ok: false, error: "不能手动加入上一步的结果。" };
    fight.expr.splice(at, 0, token);
    fight.caret = at + 1;
    return { ok: true };
  }

  function insertOp(run, op, at) {
    return insertToken(run, { t: "op", op: op }, at);
  }

  function insertParen(run, which, at) {
    return insertToken(run, { t: which === ")" ? "rp" : "lp" }, at);
  }

  function removeAt(run, index) {
    var fight = run.fight;
    if (!fight || index < 0 || index >= fight.expr.length) return { ok: false, error: "没有可移除的符号。" };
    var tok = fight.expr[index];
    if (tok.carry) return { ok: false, error: "链式结果要留在这一步的开头。" };
    fight.expr.splice(index, 1);
    if (tok.dieId && tok.expOp && fight.exponents[tok.expOp] === tok.dieId) {
      delete fight.exponents[tok.expOp];
      markExponent(fight);
    }
    if (fight.caret > fight.expr.length) fight.caret = fight.expr.length;
    return { ok: true };
  }

  function clearExpr(run) {
    var fight = run.fight;
    var card = cardOf(fight.cardId);
    /* Reset the whole attempt, including a committed chain step.
       Leaving that step in place keeps an exponent stamp after its slot is cleared. */
    fight.exponents = {};
    fight.steps = [];
    markExponent(fight);
    blankExpr(fight, card);
    return { ok: true };
  }

  function markExponent(fight) {
    OPS.forEach(function (op) {
      var boxes = fight.rows[op].boxes;
      for (var i = 0; i < boxes.length; i++) boxes[i].holdsExponent = false;
    });
    OPS.forEach(function (op) {
      if (!fight.exponents[op]) return;
      var boxes = fight.rows[op].boxes;
      if (boxes.length) boxes[0].holdsExponent = true;
    });
  }

  function dieInCommittedStep(fight, dieId) {
    var steps = fight.steps || [];
    for (var s = 0; s < steps.length; s++) {
      var tokens = steps[s].tokens || [];
      for (var j = 0; j < tokens.length; j++) {
        if (tokens[j].dieId === dieId) return true;
      }
    }
    return false;
  }

  function setExponent(run, dieId, op) {
    var fight = run.fight;
    var card = cardOf(fight.cardId);
    if (card.condition === "no-exponents") return { ok: false, error: "这张牌禁止指数。" };
    if (fight.root && fight.root.virtualId === dieId) return { ok: false, error: "Root Bind 的结果没有实体骰子，不能放上指数。" };
    var d = findDie(fight, dieId);
    if (!d) return { ok: false, error: "只能把手里的实体骰子放到指数上。" };
    var boxes = fight.rows[op].boxes;
    var home = boxes[0];
    if (home.blocked && !home.dispelled) return { ok: false, error: "这个指数格被封锁了。" };
    /* A die already spent in a confirmed step cannot be rewritten into an exponent. */
    if (dieInCommittedStep(fight, dieId)) return { ok: false, error: "这颗骰子已经在确认过的步骤里。" };
    var current = fight.exponents[op];
    if (current && current !== dieId && dieInCommittedStep(fight, current)) {
      return { ok: false, error: "已经确认的指数不能改写。" };
    }
    if (current && current !== dieId) stripExp(fight, current);
    OPS.forEach(function (other) {
      if (other !== op && fight.exponents[other] === dieId) delete fight.exponents[other];
    });
    fight.exponents[op] = dieId;
    markExponent(fight);
    /* Stamp only the step still being built. Confirmed steps keep the result they showed. */
    stamp(fight.expr, dieId, op, run.ops[op].exp);
    return { ok: true };
  }

  function stamp(tokens, dieId, op, exp) {
    for (var i = 0; i < tokens.length; i++) {
      if (tokens[i].dieId === dieId && !tokens[i].virtual) {
        tokens[i].exp = exp;
        tokens[i].expOp = op;
      }
    }
  }

  function stripExp(fight, dieId) {
    function walk(tokens) {
      for (var i = 0; i < tokens.length; i++) {
        if (tokens[i].dieId === dieId) {
          delete tokens[i].exp;
          delete tokens[i].expOp;
        }
      }
    }
    walk(fight.expr);
    fight.steps.forEach(function (s) { walk(s.tokens); });
  }

  function clearExponent(run, op) {
    var fight = run.fight;
    var id = fight.exponents[op];
    if (!id) return { ok: false, error: "这里没有指数。" };
    delete fight.exponents[op];
    stripExp(fight, id);
    markExponent(fight);
    return { ok: true };
  }

  function rootBind(run, ids) {
    var fight = run.fight;
    if (run.version !== "spell") return { ok: false, error: "基础局不能使用法术。" };
    if (!ids || !ids.length || ids.length > 2) return { ok: false, error: "Root Bind 需要 1 或 2 颗骰子。" };
    if (fight.root) return { ok: false, error: "先收回当前的 Root Bind。" };
    var digits = "";
    for (var i = 0; i < ids.length; i++) {
      var d = findDie(fight, ids[i]);
      if (!d) return { ok: false, error: "骰子不在手中。" };
      if (dieInExpr(fight, ids[i])) return { ok: false, error: "先从算式里拿回这颗骰子。" };
      digits += String(d.value);
    }
    var n = parseInt(digits, 10);
    var root = Math.round(Math.sqrt(n));
    if (root * root !== n) return { ok: false, error: digits + " 不是完全平方数。" };
    fight.root = { ids: ids.slice(), value: root, virtualId: "root" };
    fight.log.push("Root Bind：" + digits + " → √ = " + root);
    return { ok: true };
  }

  function undoRoot(run) {
    var fight = run.fight;
    if (!fight.root) return { ok: false, error: "没有 Root Bind。" };
    fight.expr = fight.expr.filter(function (t) { return t.dieId !== fight.root.virtualId; });
    fight.steps.forEach(function (s) {
      s.tokens = s.tokens.filter(function (t) { return t.dieId !== "root"; });
    });
    fight.root = null;
    return { ok: true };
  }

  function dispel(run, op, index) {
    var fight = run.fight;
    if (run.version !== "spell") return { ok: false, error: "基础局不能使用法术。" };
    var box = fight.rows[op].boxes[index];
    if (!box || !box.blocked || box.dispelled) return { ok: false, error: "这一格没有可驱散的红方块。" };
    if (dispelCount(fight) + 1 > run.actionCubes) return { ok: false, error: "没有多余的行动方块。" };
    box.dispelled = true;
    return { ok: true };
  }

  function undoDispel(run, op, index) {
    var fight = run.fight;
    var box = fight.rows[op].boxes[index];
    if (!box || !box.dispelled) return { ok: false, error: "这一格没有驱散。" };
    box.dispelled = false;
    return { ok: true };
  }

  function dispelCount(fight) {
    var n = 0;
    OPS.forEach(function (op) {
      fight.rows[op].boxes.forEach(function (b) { if (b.dispelled) n++; });
    });
    return n;
  }

  function darkLink(run, dieId) {
    var fight = run.fight;
    var card = cardOf(fight.cardId);
    if (run.version !== "spell") return { ok: false, error: "基础局不能使用法术。" };
    if (fight.dark) return { ok: false, error: "Dark Link 一场只能用一次。" };
    var hp = legalHp(run);
    if (hp < 1) return { ok: false, error: "没有生命可以牺牲。" };
    var d = findDie(fight, dieId);
    if (!d) return { ok: false, error: "把一颗仍在手中的骰子用于 Dark Link。" };
    var before = goalOf(fight, card);
    if (card.condition === "mirror") before = chainStartOf(fight, card);
    var next = before - d.value;
    if (next < 1 && card.condition !== "mirror") return { ok: false, error: "新的目标数必须还能被解开。" };
    run.hp = hp - 1;
    fight.dark = { dieId: d.id, amount: d.value };
    fight.log.push("Dark Link：牺牲 1 点生命，目标减少 " + d.value + "。这颗骰子仍可使用。");
    if (card.condition === "mirror" && fight.mirrorDieId) {
      /* Keep the carry token in sync if the current step still starts with the old value and has no other tokens. */
      if (fight.expr.length === 1 && fight.expr[0].carry && fight.steps.length === 0) {
        fight.expr[0].value = chainStartOf(fight, card);
      }
    }
    return { ok: true };
  }

  /* An exponent is its own committed action. It does not take a yellow cube.
     Operators in the same action are not treated as happening before that exponent.
     The row locks only after the exponent action is committed. */
  function boxAcceptsCube(box, rowLocked) {
    if (box.blocked && !box.dispelled) return false;
    if (box.enchanted) return true;
    if (rowLocked) return false;
    return true;
  }

  function stepUsesExponent(tokens, op) {
    for (var i = 0; i < tokens.length; i++) if (tokens[i].expOp === op) return true;
    return false;
  }

  function rowExponentCommitted(fight, op) {
    if (!fight || !fight.steps) return false;
    for (var s = 0; s < fight.steps.length; s++) {
      if (stepUsesExponent(fight.steps[s].tokens || [], op)) return true;
    }
    return false;
  }

  function noteExponentLock(tokens, rowLocked) {
    OPS.forEach(function (op) {
      if (stepUsesExponent(tokens, op)) rowLocked[op] = true;
    });
  }

  function limitError(op) {
    return { ok: false, error: "运算符 " + Cards.OP_LABEL[op] + " 的可用次数不够。" };
  }

  /* Place each operator cube when that action is committed.
     An exponent in the same action locks its row for those cubes. */
  function nextOpenBox(fight, op, rowLocked, occupied) {
    var boxes = fight.rows[op].boxes;
    for (var i = 0; i < boxes.length; i++) {
      if (occupied[i]) continue;
      if (!boxAcceptsCube(boxes[i], rowLocked)) continue;
      return i;
    }
    return -1;
  }

  function placeAll(fight, stepLists) {
    var occupied = { add: {}, sub: {}, mul: {}, div: {} };
    var locked = { add: false, sub: false, mul: false, div: false };
    var placements = [];
    for (var s = 0; s < stepLists.length; s++) {
      var tokens = stepLists[s];
      var ev = evalTokens(tokens);
      if (!ev.ok) return ev;
      for (var oi = 0; oi < OPS.length; oi++) {
        var op = OPS[oi];
        var seeLocked = locked[op] || stepUsesExponent(tokens, op);
        for (var k = 0; k < ev.ops[op]; k++) {
          var idx = nextOpenBox(fight, op, seeLocked, occupied[op]);
          if (idx < 0) return limitError(op);
          occupied[op][idx] = true;
          placements.push({ op: op, index: idx });
        }
      }
      noteExponentLock(tokens, locked);
    }
    return { ok: true, placements: placements };
  }

  function placedCubes(fight) {
    var lists = (fight.steps || []).map(function (s) { return s.tokens; });
    var placed = placeAll(fight, lists);
    var out = { add: [], sub: [], mul: [], div: [] };
    if (!placed.ok) return out;
    placed.placements.forEach(function (p) { out[p.op].push(p.index); });
    return out;
  }

  /* Boxes that can still take a cube. pendingTokens is the step being written;
     a legal step is reserved the same way a committed step is. */
  function openBoxCount(fight, op, pendingTokens) {
    var lists = (fight.steps || []).map(function (s) { return s.tokens; });
    var dangling = pendingTokens && pendingTokens.length === 1 && pendingTokens[0].carry;
    if (pendingTokens && pendingTokens.length && !dangling && evalTokens(pendingTokens).ok) lists.push(pendingTokens);
    var placed = placeAll(fight, lists);
    var occupied = {};
    var locked = rowExponentCommitted(fight, op);
    if (placed.ok) {
      placed.placements.forEach(function (p) {
        if (p.op === op) occupied[p.index] = true;
      });
      lists.forEach(function (tokens) {
        if (stepUsesExponent(tokens, op)) locked = true;
      });
    } else {
      placedCubes(fight)[op].forEach(function (i) { occupied[i] = true; });
    }
    var n = 0;
    var boxes = fight.rows[op].boxes;
    for (var i = 0; i < boxes.length; i++) {
      if (occupied[i]) continue;
      if (!boxAcceptsCube(boxes[i], locked)) continue;
      n++;
    }
    return n;
  }

  function hitDispelled(fight, placements) {
    for (var i = 0; i < placements.length; i++) {
      var p = placements[i];
      var box = fight.rows[p.op].boxes[p.index];
      if (box && box.blocked && box.dispelled) return true;
    }
    return false;
  }

  /* A chain step may group one equation. It may not fold a bracketed
     equation into another operation in the same step. */
  function mergesBracketedChain(tokens) {
    var depth = 0;
    var innerOp = false;
    var outerOp = false;
    for (var i = 0; i < tokens.length; i++) {
      var tok = tokens[i];
      if (tok.t === "lp") depth++;
      else if (tok.t === "rp") { if (depth) depth--; }
      else if (tok.t === "op" && depth) innerOp = true;
      else if (tok.t === "op") outerOp = true;
    }
    return innerOp && outerOp;
  }

  function chainBracketError(card, stepLists) {
    if (!card || card.condition !== "chain") return null;
    for (var s = 0; s < stepLists.length; s++) {
      if (mergesBracketedChain(stepLists[s])) {
        return { ok: false, error: "这场必须链式计算，括号里的结果要先单独成一步。" };
      }
    }
    return null;
  }

  function evalTokens(tokens) {
    var i = 0;
    var wentNegative = false;
    var ops = { add: 0, sub: 0, mul: 0, div: 0 };
    var diceIds = [];
    function peek() { return tokens[i]; }
    function parseExpr() {
      var v = parseTerm();
      while (peek() && peek().t === "op" && (peek().op === "+" || peek().op === "-")) {
        var op = tokens[i++].op;
        var r = parseTerm();
        if (op === "+") { ops.add++; v = v + r; }
        else {
          ops.sub++;
          v = v - r;
          if (v < 0) wentNegative = true;
        }
      }
      return v;
    }
    function parseTerm() {
      var v = parsePrimary();
      while (peek() && peek().t === "op" && (peek().op === "*" || peek().op === "/")) {
        var op = tokens[i++].op;
        var r = parsePrimary();
        if (op === "*") { ops.mul++; v = v * r; }
        else {
          ops.div++;
          if (r === 0) throw new Error("不能除以 0。");
          if (v % r !== 0) throw new Error("除法必须得到整数。");
          v = v / r;
        }
      }
      return v;
    }
    function parsePrimary() {
      var tok = peek();
      if (!tok) throw new Error("算式不完整。");
      if (tok.t === "lp") {
        i++;
        var v = parseExpr();
        if (!peek() || peek().t !== "rp") throw new Error("括号没有配对。");
        i++;
        return v;
      }
      if (tok.t === "num") {
        i++;
        if (tok.dieId) diceIds.push(tok.dieId);
        var val = tok.value;
        if (tok.exp) val = ipow(val, tok.exp);
        return val;
      }
      throw new Error("这里的符号接不下去。");
    }
    try {
      if (!tokens.length) return { ok: false, error: "还没有算式。" };
      var value = parseExpr();
      if (peek()) return { ok: false, error: "算式末尾还有多余符号。" };
      return { ok: true, value: value, wentNegative: wentNegative, ops: ops, diceIds: diceIds };
    } catch (err) {
      return { ok: false, error: err.message || "算式不合法。" };
    }
  }

  function allSteps(fight) {
    var steps = fight.steps.map(function (s) { return s.tokens; });
    var expr = fight.expr;
    var dangling = steps.length && expr.length === 1 && expr[0].carry;
    if (expr.length && !dangling) steps.push(expr);
    return steps;
  }

  function isChain(card) {
    return card && (card.condition === "chain" || card.condition === "mirror");
  }

  function exponentOnly(tokens) {
    if (tokens.length !== 1) return false;
    var tok = tokens[0];
    return tok.t === "num" && !!tok.exp && !tok.virtual && !tok.carry;
  }

  function opTotalOf(ops) {
    return ops.add + ops.sub + ops.mul + ops.div;
  }

  function formatTokens(tokens) {
    var map = { "+": "+", "-": "−", "*": "×", "/": "÷" };
    return tokens.map(function (tok) {
      if (tok.t === "num" && tok.carry) return "[" + tok.value + "]";
      if (tok.t === "num") return tok.exp ? tok.value + "^" + tok.exp : String(tok.value);
      if (tok.t === "op") return map[tok.op] || tok.op;
      if (tok.t === "lp") return "(";
      if (tok.t === "rp") return ")";
      return "";
    }).join(" ");
  }

  function duplicateDice(stepLists) {
    var seen = {};
    for (var s = 0; s < stepLists.length; s++) {
      var ev = evalTokens(stepLists[s]);
      if (!ev.ok) return ev;
      for (var i = 0; i < ev.diceIds.length; i++) {
        var id = ev.diceIds[i];
        if (seen[id]) return { ok: false, error: "同一颗骰子用了两次。" };
        seen[id] = true;
      }
    }
    return null;
  }

  function commitStep(run) {
    var fight = run.fight;
    if (!fight) return { ok: false, error: "没有进行中的战斗。" };
    var card = cardOf(fight.cardId);
    if (fight.awaiting) return { ok: false, error: "先完成当前步骤。" };
    var expr = fight.expr;
    var chain = isChain(card);
    if (!expr.length || (expr.length === 1 && expr[0].carry)) {
      return { ok: false, error: "先接上运算和骰子。" };
    }
    var needCarry = card.condition === "mirror" || (card.condition === "chain" && fight.steps.length > 0);
    if (needCarry) {
      if (!expr[0] || !expr[0].carry) return { ok: false, error: "这一步必须以刚才的结果开头。" };
      var expect = fight.steps.length ? fight.steps[fight.steps.length - 1].value : chainStartOf(fight, card);
      if (expr[0].value !== expect) return { ok: false, error: "链式开头和上一步不一致。" };
    } else if (expr[0] && expr[0].carry) {
      return { ok: false, error: "第一步要从你的骰子开始。" };
    }
    var ev = evalTokens(expr);
    if (!ev.ok) return ev;
    if (!exponentOnly(expr) && opTotalOf(ev.ops) === 0) {
      return { ok: false, error: "先放上指数，或接上运算。" };
    }
    var lists = [];
    for (var s = 0; s < fight.steps.length; s++) lists.push(fight.steps[s].tokens);
    lists.push(expr);
    var bracket = chainBracketError(card, lists);
    if (bracket) return bracket;
    var dup = duplicateDice(lists);
    if (dup) return dup;
    var placed = placeAll(fight, lists);
    if (!placed.ok) return placed;
    var exponent = false;
    OPS.forEach(function (op) { if (stepUsesExponent(expr, op)) exponent = true; });
    fight.steps = fight.steps.concat([{
      tokens: expr.slice(),
      value: ev.value,
      text: formatTokens(expr),
      ops: ev.ops,
      exponent: exponent
    }]);
    if (chain) {
      fight.expr = [{ t: "num", value: ev.value, carry: true }];
      fight.caret = 1;
    } else {
      fight.expr = [];
      fight.caret = 0;
    }
    return { ok: true, value: ev.value };
  }

  function undoAction(run) {
    var fight = run.fight;
    if (!fight || !fight.steps.length) return { ok: false, error: "没有可撤销的行动。" };
    var card = cardOf(fight.cardId);
    fight.steps.pop();
    if (isChain(card)) {
      var expect = null;
      if (fight.steps.length) expect = fight.steps[fight.steps.length - 1].value;
      else if (card.condition === "mirror" && fight.mirrorDieId) expect = chainStartOf(fight, card);
      if (expect == null) {
        if (fight.expr[0] && fight.expr[0].carry) fight.expr.shift();
      } else if (!fight.expr[0] || !fight.expr[0].carry) {
        fight.expr.unshift({ t: "num", value: expect, carry: true });
      } else {
        fight.expr[0].value = expect;
      }
      fight.caret = fight.expr.length;
    }
    return { ok: true };
  }

  function insertSaved(run, index) {
    var fight = run.fight;
    if (!fight) return { ok: false, error: "没有进行中的战斗。" };
    var card = cardOf(fight.cardId);
    if (isChain(card)) return { ok: false, error: "这场必须链式计算，不能把旁边的结果塞进同一步。" };
    var step = fight.steps[index];
    if (!step) return { ok: false, error: "没有这个结果。" };
    return insertToken(run, { t: "num", value: step.value, saved: true, step: index }, fight.expr.length);
  }

  function validate(run) {
    var fight = run.fight;
    if (!fight) return { ok: false, error: "没有进行中的战斗。" };
    if (fight.awaiting === "nice") return { ok: false, error: "先放好红方块并掷骰。" };
    if (fight.awaiting === "mirror") return { ok: false, error: "先选定一颗骰子作为新目标。" };
    if (fight.rollImpossible) return { ok: false, error: fight.rollNote || "这组骰子不合法。" };
    var card = cardOf(fight.cardId);
    var steps = allSteps(fight);
    if (!steps.length) return { ok: false, error: "先拖入骰子组成算式。" };
    var carry = null;
    var wentNegative = false;
    var ops = { add: 0, sub: 0, mul: 0, div: 0 };
    var used = [];
    var last = null;
    for (var s = 0; s < steps.length; s++) {
      var tokens = steps[s];
      var needCarry = card.condition === "mirror" || (card.condition === "chain" && s > 0);
      if (needCarry) {
        if (!tokens[0] || !tokens[0].carry) return { ok: false, error: "这一步必须以刚才的结果开头。" };
        var expect = s === 0 ? chainStartOf(fight, card) : carry;
        if (tokens[0].value !== expect) return { ok: false, error: "链式开头和上一步的结果不一致。" };
      } else if (tokens[0] && tokens[0].carry) {
        return { ok: false, error: "第一步要从你的骰子开始。" };
      }
      var ev = evalTokens(tokens);
      if (!ev.ok) return ev;
      if (!exponentOnly(tokens) && opTotalOf(ev.ops) === 0 && steps.length > 1) {
        return { ok: false, error: "先放上指数，或接上运算。" };
      }
      if (ev.wentNegative) wentNegative = true;
      OPS.forEach(function (op) { ops[op] += ev.ops[op]; });
      ev.diceIds.forEach(function (id) { used.push(id); });
      carry = ev.value;
      last = ev.value;
    }
    var seen = {};
    for (var u = 0; u < used.length; u++) {
      if (seen[used[u]]) return { ok: false, error: "同一颗骰子用了两次。" };
      seen[used[u]] = true;
    }
    /* Exponent rules */
    var expDie = {};
    steps.forEach(function (tokens) {
      tokens.forEach(function (tok) {
        if (tok.virtual && tok.exp) {
          expDie.__badVirtual = true;
        }
        if (!tok.exp || tok.virtual) return;
        expDie[tok.dieId] = tok;
      });
    });
    if (expDie.__badVirtual) return { ok: false, error: "Root Bind 的结果不能使用指数。" };
    if (card.condition === "no-exponents") {
      var anyExp = false;
      OPS.forEach(function (op) { if (fight.exponents[op]) anyExp = true; });
      Object.keys(expDie).forEach(function () { anyExp = true; });
      if (anyExp) return { ok: false, error: "这张牌禁止指数。" };
    }
    for (var opName in fight.exponents) {
      if (!Object.prototype.hasOwnProperty.call(fight.exponents, opName)) continue;
      var id = fight.exponents[opName];
      var tok = expDie[id];
      if (!tok) return { ok: false, error: "放到指数上的骰子必须进入算式。" };
      if (tok.expOp !== opName || tok.exp !== run.ops[opName].exp) return { ok: false, error: "指数与运算符格不符。" };
      var home = fight.rows[opName].boxes[0];
      if (home.blocked && !home.dispelled) return { ok: false, error: "指数格被封锁了。" };
    }
    for (var idKey in expDie) {
      if (!fight.exponents[expDie[idKey].expOp]) return { ok: false, error: "指数没有对应的运算符格。" };
    }
    var bracket = chainBracketError(card, steps);
    if (bracket) return bracket;
    var placed = placeAll(fight, steps);
    if (!placed.ok) return placed;
    var opTotal = ops.add + ops.sub + ops.mul + ops.div;
    var dispels = dispelCount(fight);
    if (opTotal + dispels > run.actionCubes) return { ok: false, error: "行动方块不够。" };
    var physical = [];
    used.forEach(function (id) {
      if (id === "root") return;
      physical.push(id);
    });
    if (fight.root) {
      var rootUsed = used.indexOf(fight.root.virtualId) >= 0;
      fight.root.ids.forEach(function (id) {
        if (physical.indexOf(id) < 0) physical.push(id);
      });
      if (card.condition === "must-root" && !rootUsed) return { ok: false, error: "必须把 Root Bind 的结果用进算式。" };
    } else if (card.condition === "must-root") {
      return { ok: false, error: "本场必须使用 Root Bind。" };
    }
    var min = Math.min(4, fight.dice.length);
    if (physical.length < min && card.condition !== "use-all") {
      return { ok: false, error: "至少要使用 " + min + " 颗骰子。" };
    }
    if (card.condition === "use-all") {
      if (physical.length !== fight.dice.length) return { ok: false, error: "必须用上每一颗骰子。" };
      if (opTotal + dispels !== run.actionCubes) return { ok: false, error: "必须用上每一颗行动方块。" };
    }
    if (card.condition === "leave-one") {
      var unusedDice = fight.dice.length - physical.length;
      var unusedCubes = run.actionCubes - opTotal - dispels;
      if (unusedDice < 1 && unusedCubes < 1) return { ok: false, error: "必须留下至少一颗骰子或一颗行动方块。" };
    }
    if (card.condition === "no-negative" && wentNegative) return { ok: false, error: "出现了负数。" };
    if (card.condition === "must-negative" && !wentNegative) return { ok: false, error: "算式里必须出现一个负数。" };
    if (card.condition === "must-blocked" && !hitDispelled(fight, placed.placements)) {
      return { ok: false, error: "必须使用至少一个原本被封锁的运算符。" };
    }
    var goal = goalOf(fight, card);
    if (last !== goal) return { ok: false, error: "结果是 " + last + "，目标是 " + goal + "。" };
    if (last < 1) return { ok: false, error: "最终结果必须是正数。" };
    return {
      ok: true,
      value: last,
      goal: goal,
      ops: ops,
      opTotal: opTotal,
      dispels: dispels,
      physical: physical,
      wentNegative: wentNegative
    };
  }

  /* Printed hearts, plus one for each left-side reward that granted a heart. */
  function maxHp(run) {
    var base = run.playerHearts;
    if (typeof base !== "number") base = 3;
    var extra = 0;
    var list = run.upgrades || [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      if (item && item.type === "body" && item.gained && item.gained.indexOf("hp") >= 0) extra += 1;
    }
    return base + extra;
  }

  function legalHp(run) {
    var hp = run.hp;
    var cap = maxHp(run);
    if (hp > cap) return cap;
    if (hp < 0) return 0;
    return hp;
  }

  function normalizeHp(run) {
    run.hp = legalHp(run);
    return run.hp;
  }

  function rerollCost(card) {
    if (card.condition === "reroll-cost") return card.params.cost || 2;
    return 1;
  }

  function canReroll(run) {
    var fight = run.fight;
    var card = cardOf(fight.cardId);
    if (card.condition === "vanish") return { ok: false, error: "不能重掷。解不开的话，这张牌会消失。" };
    if (card.condition === "stuck") return { ok: false, error: "不能重掷。" };
    var cost = rerollCost(card);
    if (legalHp(run) < cost) return { ok: false, error: "生命不够支付重掷。" };
    if (card.condition === "cerulean") {
      if (rightUpgradeCount(run) < 1) return { ok: false, error: "需要一项运算符升级才能重掷。" };
    }
    return { ok: true, cost: cost, single: card.condition === "pale" };
  }

  function rightUpgradeCount(run) {
    var n = 0;
    (run.upgrades || []).forEach(function (item) {
      if (item && item.type === "ops") n++;
    });
    return n;
  }

  function rightUpgradeAt(run, which) {
    var n = 0;
    var list = run.upgrades || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].type === "ops") {
        if (n === which) return i;
        n++;
      }
    }
    return -1;
  }

  /* which is the tucked card, left to right. Column 0 is the character's own. */
  function removeTuckedColumn(run, which) {
    var fight = run.fight;
    if (typeof which !== "number" || which !== which || which < 0 || Math.floor(which) !== which) {
      return { ok: false, error: "选择一张要拆掉的右侧牌。" };
    }
    var upIndex = rightUpgradeAt(run, which);
    if (upIndex < 0) return { ok: false, error: "选择一张要拆掉的右侧牌。" };
    var col = which + 1;
    var short = false;
    OPS.forEach(function (op) {
      if (run.ops[op].boxes.length <= col) short = true;
    });
    if (short) return { ok: false, error: "这一列不在每一行上。" };
    var removed = run.upgrades[upIndex];
    OPS.forEach(function (op) {
      run.ops[op].boxes.splice(col, 1);
      var row = fight && fight.rows[op];
      if (row && row.boxes.length > col) row.boxes.splice(col, 1);
    });
    run.upgrades.splice(upIndex, 1);
    if (fight) fight.removeColumn = null;
    var tucked = cardOf(removed.cardId);
    return { ok: true, name: tucked ? tucked.name : "这张牌" };
  }

  function reroll(run, dieIds, removeOp, random) {
    random = random || Math.random;
    var gate = canReroll(run);
    if (!gate.ok) return gate;
    var fight = run.fight;
    var card = cardOf(fight.cardId);
    if (!dieIds || !dieIds.length) return { ok: false, error: "先点选要重掷的骰子。" };
    if (gate.single && dieIds.length !== 1) return { ok: false, error: "一次只能重掷一颗骰子。" };
    var removedName = "";
    if (card.condition === "cerulean") {
      var removed = removeTuckedColumn(run, removeOp);
      if (!removed.ok) return removed;
      removedName = removed.name;
    }
    var spentFrom = legalHp(run);
    run.hp = spentFrom - gate.cost;
    var shifter = card.condition === "shifter";
    if (shifter) fight.dark = null;
    undoRoot(run);
    fight.exponents = {};
    markExponent(fight);
    fight.steps = [];
    for (var i = 0; i < fight.dice.length; i++) {
      if (dieIds.indexOf(fight.dice[i].id) >= 0) fight.dice[i].value = die(random);
    }
    var enforced = enforceRoll(card, fight.dice, fight.enemyDice, random);
    fight.rollImpossible = !enforced.ok;
    fight.rollNote = enforced.note || "";
    blankExpr(fight, card);
    fight.rerollPick = [];
    if (removedName) fight.log.push("拆掉了右侧的 " + removedName + "，少了一列运算符格。");
    fight.log.push("重掷了 " + dieIds.length + " 颗骰子，生命 " + spentFrom + " → " + run.hp + "。");
    return { ok: true };
  }

  function commitSolve(run) {
    var check = validate(run);
    if (!check.ok) return check;
    var fight = run.fight;
    var card = cardOf(fight.cardId);
    if (card.condition === "two-phase" && fight.phaseN === 1) {
      fight.phaseN = 2;
      fight.steps = [];
      fight.exponents = {};
      if (card.params.resetSpells) {
        fight.root = null;
        OPS.forEach(function (op) {
          fight.rows[op].boxes.forEach(function (b) { b.dispelled = false; });
        });
      }
      for (var i = 0; i < fight.dice.length; i++) fight.dice[i].value = die(Math.random);
      var enforced = enforceRoll(card, fight.dice, fight.enemyDice, Math.random);
      fight.rollImpossible = !enforced.ok;
      fight.rollNote = "第一击已经达成。重掷你的骰子，再击败同一目标。 " + (enforced.note || "");
      blankExpr(fight, card);
      markExponent(fight);
      fight.log.push("进入第二击。");
      return { ok: true, phase: 2 };
    }
    return winFight(run, check);
  }

  function settlePreview(run, check) {
    var fight = run.fight;
    var card = cardOf(fight.cardId);
    var physical = {};
    check.physical.forEach(function (id) { physical[id] = true; });
    var unusedDice = 0;
    for (var i = 0; i < fight.dice.length; i++) if (!physical[fight.dice[i].id]) unusedDice++;
    var unusedCubes = run.actionCubes - check.opTotal - check.dispels;
    var heal = 0;
    var diePenalty = 0;
    var cubePenalty = 0;
    if (card.condition === "unused-die-hp") diePenalty = unusedDice * (card.params.hp || 1);
    else if (card.condition === "unused-cube-hp") cubePenalty = unusedCubes;
    else heal = unusedDice;
    var cap = maxHp(run);
    var current = run.hp;
    if (current > cap) current = cap;
    if (current < 0) current = 0;
    var hp;
    if (diePenalty || cubePenalty) {
      heal = 0;
      hp = current - diePenalty - cubePenalty;
      if (hp < 0) hp = 0;
    } else {
      var room = cap - current;
      if (heal > room) heal = room;
      if (heal < 0) heal = 0;
      hp = current + heal;
    }
    return {
      unusedDice: unusedDice,
      unusedCubes: unusedCubes,
      heal: heal,
      diePenalty: diePenalty,
      cubePenalty: cubePenalty,
      hp: hp
    };
  }

  function winFight(run, check) {
    var fight = run.fight;
    var card = cardOf(fight.cardId);
    var pay = settlePreview(run, check);
    run.hp = pay.hp;
    run.historyFights.push({
      cardId: card.id,
      name: card.name,
      level: fight.level,
      target: check.goal,
      result: "win",
      hpAfter: run.hp,
      phase: fight.phaseN
    });
    run.resolution = {
      cardId: card.id,
      heal: pay.heal,
      diePenalty: pay.diePenalty,
      cubePenalty: pay.cubePenalty,
      unusedDice: pay.unusedDice,
      unusedCubes: pay.unusedCubes,
      hp: pay.hp
    };
    run.fight = null;
    run.screen = "upgrade";
    return { ok: true, win: true };
  }

  function vanish(run) {
    var fight = run.fight;
    var card = cardOf(fight.cardId);
    if (card.condition !== "vanish") return { ok: false, error: "这张牌不会消失。" };
    run.historyFights.push({
      cardId: card.id,
      name: card.name,
      level: fight.level,
      target: goalOf(fight, card),
      result: "vanish",
      hpAfter: run.hp
    });
    run.fight = null;
    run.resolution = null;
    proceed(run);
    return { ok: true };
  }

  function giveUp(run) {
    var fight = run.fight;
    var card = cardOf(fight.cardId);
    var target = goalOf(fight, card);
    run.historyFights.push({
      cardId: card.id,
      name: card.name,
      level: fight.level,
      target: target,
      result: "loss",
      hpAfter: run.hp
    });
    run.outcome = "loss";
    run.screen = "end";
    run.fight = null;
    return { ok: true };
  }

  function inheritedBox(card, op) {
    var enchanted = !enchantOff(card) && card.enchanted.indexOf(op) >= 0;
    var spec = card.blocks[op];
    var blocked = !enchanted && !!(spec.arrow || spec.crosses > 0);
    return { enchanted: enchanted, inheritedBlock: blocked };
  }

  function chooseUpgrade(run, choice) {
    if (run.screen !== "upgrade") return { ok: false, error: "现在不是升级。" };
    run.hp = legalHp(run);
    var limits = Cards.LIMITS[run.version];
    var card = cardOf(run.resolution.cardId);
    if (choice.type === "die") {
      if (run.diceCount >= limits.dice) return { ok: false, error: "骰子已经到上限。" };
      run.diceCount += 1;
      run.upgrades.push({ type: "die", cardId: card.id });
    } else if (choice.type === "body") {
      if (!card.heart && !card.cube) return { ok: false, error: "这张牌没有生命或行动方块。" };
      /* A heart and a cube are one reward. Refuse the card when the cube cannot be taken. */
      if (card.cube && run.actionCubes >= limits.cubes) return { ok: false, error: "行动方块已经到上限。" };
      var gained = [];
      if (card.heart) { run.hp += 1; gained.push("hp"); }
      if (card.cube) { run.actionCubes += 1; gained.push("cube"); }
      if (!gained.length) return { ok: false, error: "没有可获得的升级。" };
      run.upgrades.push({ type: "body", cardId: card.id, gained: gained });
    } else if (choice.type === "op") {
      return { ok: false, error: "右侧的运算要一起收下，不能只拿一种。" };
    } else if (choice.type === "ops") {
      /* One new column on every row. Rows may already differ; each still gains one cell. */
      OPS.forEach(function (op) {
        run.ops[op].boxes.push(inheritedBox(card, op));
      });
      run.upgrades.push({ type: "ops", cardId: card.id, ops: OPS.slice() });
    } else return { ok: false, error: "未知升级。" };
    /* The heart is already added, and the cap now includes it. */
    run.hp = legalHp(run);
    run.resolution = null;
    proceed(run);
    return { ok: true };
  }

  function proceed(run) {
    if (run.tier === "l1") {
      if (run.middle.length >= 2) {
        run.choice = [run.middle[0], run.middle[1]];
        run.screen = "choice";
        run.fight = null;
        return;
      }
      if (run.middle.length === 1) {
        var only = run.middle.shift();
        beginFight(run, only, 1, Math.random);
        return;
      }
      run.tier = "l2";
    }
    if (run.level2.length) {
      var next = run.level2.shift();
      beginFight(run, next, 2, Math.random);
      return;
    }
    if (run.bossId) {
      var boss = run.bossId;
      run.bossId = null;
      beginFight(run, boss, 2, Math.random);
      return;
    }
    run.outcome = "win";
    run.screen = "end";
    run.fight = null;
  }

  function selectChoice(run, cardId) {
    if (run.screen !== "choice" || !run.choice) return { ok: false, error: "现在不用选择。" };
    if (run.choice.indexOf(cardId) < 0) return { ok: false, error: "这不是抽到的牌。" };
    var other = run.choice[0] === cardId ? run.choice[1] : run.choice[0];
    run.middle = run.middle.filter(function (id) { return id !== cardId && id !== other; });
    run.level2.unshift(other);
    run.choice = null;
    beginFight(run, cardId, 1, Math.random);
    return { ok: true };
  }

  function abandon(run) {
    if (run.fight) {
      var card = cardOf(run.fight.cardId);
      run.historyFights.push({
        cardId: card.id,
        name: card.name,
        level: run.fight.level,
        target: goalOf(run.fight, card),
        result: "abandon",
        hpAfter: run.hp
      });
    }
    run.outcome = "abandon";
    run.screen = "end";
    run.fight = null;
    return { ok: true };
  }

  function createRun(version, difficulty, random) {
    random = random || Math.random;
    if (version !== "base" && version !== "spell") throw new Error("unknown version");
    if (["easy", "hard", "random"].indexOf(difficulty) < 0) throw new Error("unknown difficulty");
    var deck = buildDeck(version, difficulty, random);
    var player = Cards.playerFor(difficulty);
    var run = {
      v: 1,
      id: "r" + Date.now().toString(36) + Math.floor(random() * 1e6).toString(36),
      version: version,
      difficulty: difficulty,
      startedAt: Date.now(),
      screen: "fight",
      hp: player.hearts,
      playerHearts: player.hearts,
      playerFile: player.file,
      actionCubes: 3,
      diceCount: 4,
      ops: freshOps(player),
      tier: "l1",
      middle: deck.middle,
      level2: [],
      bossId: deck.bossId,
      choice: null,
      fight: null,
      outcome: null,
      resolution: null,
      historyFights: [],
      upgrades: [],
      archived: false
    };
    beginFight(run, deck.starterId, 1, random);
    return run;
  }

  function limits(run) { return Cards.LIMITS[run.version]; }

  function describe(run) {
    if (!run.fight) return "";
    var fight = run.fight;
    var card = cardOf(fight.cardId);
    var lines = [];
    lines.push(card.hint);
    var home = run.ops.add.boxes[0];
    if (home && home.enchanted && !enchantOff(card)) {
      lines.push("四心玩家牌的第一列是附魔格，红方块和指数锁定都会跳过它。");
    }
    var blocks = [];
    OPS.forEach(function (op) {
      var spec = card.blocks[op];
      var bits = [];
      if (spec.arrow) bits.push("整行箭封锁");
      if (spec.crosses) bits.push(spec.crosses + " 个红叉");
      if (card.enchanted.indexOf(op) >= 0) bits.push(card.condition === "no-enchant" ? "附魔无效" : "附魔");
      if (bits.length) blocks.push(Cards.OP_LABEL[op] + "：" + bits.join("，"));
    });
    if (blocks.length) lines.push(blocks.join("；") + "。");
    if (fight.stolen) lines.push("已被偷走 " + fight.stolen + " 颗骰子，本场至少使用 " + Math.min(4, fight.dice.length) + " 颗。");
    else if (card.condition === "chain") lines.push("至少使用 " + Math.min(4, fight.dice.length || 4) + " 颗骰子。整除才算数。括号里的结果要先单独成一步。");
    else lines.push("至少使用 " + Math.min(4, fight.dice.length || 4) + " 颗骰子。整除才算数，可以用括号。");
    var gate = canReroll(run);
    if (gate.ok) lines.push(gate.single ? "重掷：1 点生命只能改一颗骰子。" : "自愿重掷消耗 " + gate.cost + " 点生命，可选任意颗数。");
    else lines.push(gate.error);
    return lines.join("\n");
  }

  function preview(run) {
    if (!run.fight || !run.fight.expr.length) return null;
    return evalTokens(run.fight.expr);
  }

  /* Wall time minus every paused stretch. An open pause freezes the clock. */
  function elapsedMs(run, now) {
    now = now || Date.now();
    var paused = run.pausedMs || 0;
    if (run.pausedAt) paused += Math.max(0, now - run.pausedAt);
    return Math.max(0, now - run.startedAt - paused);
  }

  return {
    createRun: createRun,
    cardOf: cardOf,
    placeNiceCube: placeNiceCube,
    confirmNice: confirmNice,
    pickMirror: pickMirror,
    insertDie: insertDie,
    insertOp: insertOp,
    insertParen: insertParen,
    removeAt: removeAt,
    clearExpr: clearExpr,
    setExponent: setExponent,
    clearExponent: clearExponent,
    rootBind: rootBind,
    undoRoot: undoRoot,
    dispel: dispel,
    undoDispel: undoDispel,
    darkLink: darkLink,
    validate: validate,
    commitSolve: commitSolve,
    commitStep: commitStep,
    undoAction: undoAction,
    insertSaved: insertSaved,
    placedCubes: placedCubes,
    openBoxCount: openBoxCount,
    settlePreview: settlePreview,
    maxHp: maxHp,
    normalizeHp: normalizeHp,
    reroll: reroll,
    canReroll: canReroll,
    vanish: vanish,
    giveUp: giveUp,
    chooseUpgrade: chooseUpgrade,
    selectChoice: selectChoice,
    abandon: abandon,
    describe: describe,
    preview: preview,
    elapsedMs: elapsedMs,
    rowExponentCommitted: rowExponentCommitted,
    goalOf: goalOf,
    chainStartOf: chainStartOf,
    limits: limits,
    dispelCount: dispelCount,
    evalTokens: evalTokens,
    OPS: OPS
  };
});
