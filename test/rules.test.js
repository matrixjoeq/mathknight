/* Rule coverage for Math Knight and Spellblade.
   Run with: node --test --test-concurrency=1 test/rules.test.js
   Tests share Math.random stubs and card objects, so they must not run in parallel.
   Expectations follow the rules text. Printed card symbols win when they are more specific.
   Author clarifications win when they are more specific than a short card line
   (Leaf Piercer rerolls your dice only; The Pale is one die per HP, repeatable). */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const MK = require("../js/engine.js");
const Cards = require("../js/cards.js");

const covered = new Set();
function cover(id) { covered.add(id); }

function face(n) { return (n - 0.5) / 6; }

function stubRandom(seq) {
  const orig = Math.random;
  let i = 0;
  Math.random = () => (i < seq.length ? seq[i++] : 0);
  return () => { Math.random = orig; };
}

function beginAgainst(run, cardId, level, rolls) {
  const want = run.diceCount;
  run.diceCount = want - 1;
  run.resolution = {
    cardId: "silent-knight",
    heal: 0, diePenalty: 0, cubePenalty: 0,
    unusedDice: 0, unusedCubes: 0, hp: run.hp
  };
  run.screen = "upgrade";
  run.fight = null;
  run.choice = null;
  run.outcome = null;
  run.tier = level === 1 ? "l1" : "l2";
  run.middle = level === 1 ? [cardId] : [];
  run.level2 = level === 1 ? [] : [cardId];
  run.bossId = null;
  const stop = stubRandom(rolls || []);
  let res;
  try { res = MK.chooseUpgrade(run, { type: "die" }); }
  finally { stop(); }
  if (!res.ok) throw new Error(res.error);
  run.upgrades.pop();
  assert.equal(run.diceCount, want);
  return run;
}

function newRun(id, opts) {
  opts = opts || {};
  const card = MK.cardOf(id);
  const run = MK.createRun(card.version, opts.difficulty || "easy", () => 0);
  if (opts.hp != null) run.hp = opts.hp;
  if (opts.cubes != null) run.actionCubes = opts.cubes;
  if (opts.dice != null) run.diceCount = opts.dice;
  if (opts.grant) {
    Object.keys(opts.grant).forEach((op) => {
      for (let i = 0; i < opts.grant[op]; i++) run.ops[op].boxes.push({ enchanted: false });
    });
  }
  beginAgainst(run, id, opts.level || 1, opts.rolls || []);
  if (opts.values) {
    assert.equal(run.fight.rollImpossible, false, id + " " + run.fight.rollNote);
    assert.equal(run.fight.dice.length, opts.values.length, id + " dice count");
    run.fight.dice.forEach((d, i) => { d.value = opts.values[i]; });
  }
  if (opts.enemy) {
    run.fight.enemyDice = opts.enemy.slice();
    run.fight.enemyBase = opts.enemy.length === 1 ? opts.enemy[0] : opts.enemy[0] * 10 + opts.enemy[1];
  }
  return run;
}

function lay(run, tokens) {
  tokens.forEach((tok) => {
    let res;
    if (tok === "(" || tok === ")") res = MK.insertParen(run, tok);
    else if (tok === "+" || tok === "-" || tok === "*" || tok === "/") res = MK.insertOp(run, tok);
    else if (tok === "root") res = MK.insertDie(run, "root");
    else res = MK.insertDie(run, run.fight.dice[tok].id);
    if (!res.ok) throw new Error(res.error + " @" + tok);
  });
}

function opErr(op) {
  return "运算符 " + Cards.OP_LABEL[op] + " 的可用次数不够。";
}

function expectFail(run, tokens, message) {
  lay(run, tokens);
  const res = MK.validate(run);
  assert.equal(res.ok, false, "expected failure, got " + JSON.stringify(res));
  assert.equal(res.error, message);
  MK.clearExpr(run);
}

function expectWin(run, tokens) {
  lay(run, tokens);
  const res = MK.commitSolve(run);
  assert.equal(res.ok, true, res.error || "solve failed");
  return res;
}

function withCard(id, mutate, fn) {
  const card = MK.cardOf(id);
  const saved = {
    blocks: JSON.parse(JSON.stringify(card.blocks)),
    enchanted: card.enchanted.slice(),
    condition: card.condition,
    params: JSON.parse(JSON.stringify(card.params))
  };
  try {
    mutate(card);
    fn(card);
  } finally {
    card.blocks = saved.blocks;
    card.enchanted = saved.enchanted;
    card.condition = saved.condition;
    card.params = saved.params;
  }
}

test("easy uses the 3-heart card; hard and random use the 4-heart card", () => {
  function expectPlayer(run, kind) {
    var player = Cards.playerFor(kind === "easy" ? "easy" : "hard");
    assert.equal(run.hp, player.hearts);
    assert.equal(run.playerHearts, player.hearts);
    assert.equal(run.playerFile, player.file);
    assert.equal(run.actionCubes, 3);
    assert.equal(run.diceCount, 4);
    assert.equal(run.player2, undefined);
    Cards.OPS.forEach(function (op) {
      assert.equal(run.ops[op].exp, player.exp[op], run.difficulty + " " + op);
      assert.equal(run.ops[op].boxes[0].enchanted, player.enchantedColumn);
      assert.equal(run.fight.rows[op].boxes[0].enchanted, player.enchantedColumn);
    });
  }
  ["base", "spell"].forEach(function (version) {
    expectPlayer(MK.createRun(version, "easy", () => 0), "easy");
    expectPlayer(MK.createRun(version, "hard", () => 0), "hard");
    expectPlayer(MK.createRun(version, "random", () => 0), "hard");
  });
  const easy = MK.createRun("base", "easy", () => 0);
  assert.equal(easy.playerFile, "page-01-card-01.png");
  assert.equal(Object.hasOwn(easy, "seed"), false);
  const hard = MK.createRun("spell", "random", () => 0);
  assert.equal(hard.playerFile, "page-02-card-03.png");
  assert.equal(hard.ops.sub.exp, 3);
  assert.equal(hard.ops.div.exp, 2);
});

test("the 4-heart first column stays open and keeps its exponent", () => {
  const crossed = newRun("clockwork-fiend", { difficulty: "hard", grant: { mul: 2 }, rolls: [face(1), face(3), face(1), face(5)] });
  const mul = crossed.fight.rows.mul.boxes;
  assert.deepEqual(mul.map((b) => b.enchanted), [true, false, false]);
  assert.deepEqual(mul.map((b) => b.blocked), [false, true, true]);
  assert.equal(mul[0].blocked, false);
  const arrow = newRun("uruk", { difficulty: "hard", grant: { add: 1 } });
  const add = arrow.fight.rows.add.boxes;
  assert.deepEqual(add.map((b) => b.enchanted), [true, false]);
  assert.deepEqual(add.map((b) => b.blocked), [false, true]);
  const fallen = newRun("fallen-one", { difficulty: "hard" });
  Cards.OPS.forEach((op) => assert.equal(fallen.fight.rows[op].boxes[0].enchanted, false, op));
  assert.equal(fallen.fight.rows.sub.boxes[0].blocked, true);
  assert.equal(fallen.fight.rows.div.boxes[0].blocked, true);
  const powered = newRun("forgotten-duellist", { difficulty: "hard", values: [2, 2, 2, 2], enemy: [2] });
  assert.equal(powered.ops.div.exp, 2);
  assert.equal(MK.setExponent(powered, powered.fight.dice[0].id, "div").ok, true);
  expectWin(powered, [0, "/", 1, "+", 2, "-", 3]);
  const grown = MK.createRun("base", "hard", () => 0);
  grown.screen = "upgrade";
  grown.resolution = { cardId: "troll-king", heal: 0, diePenalty: 0, cubePenalty: 0, unusedDice: 0, unusedCubes: 0, hp: grown.hp };
  grown.fight = null;
  grown.tier = "l2";
  grown.middle = [];
  grown.level2 = [];
  grown.bossId = null;
  assert.equal(MK.chooseUpgrade(grown, { type: "ops" }).ok, true);
  assert.equal(grown.ops.add.boxes[0].enchanted, true);
  assert.equal(!!grown.ops.add.boxes[0].inheritedBlock, false);
  const gained = (op) => grown.ops[op].boxes[grown.ops[op].boxes.length - 1];
  assert.equal(gained("add").enchanted, false);
  assert.equal(gained("add").inheritedBlock, true);
  assert.equal(gained("sub").inheritedBlock, false);
  assert.equal(gained("mul").inheritedBlock, true);
  assert.equal(gained("div").enchanted, true);
  assert.equal(gained("div").inheritedBlock, false);
});

test("Make Camp only changes the Spellblade upgrade pool", () => {
  assert.deepEqual(Cards.LIMITS.base, { dice: 7, cubes: 6 });
  assert.deepEqual(Cards.LIMITS.spell, { dice: 8, cubes: 7 });
  const base = newRun("silent-knight");
  assert.equal(MK.rootBind(base, [base.fight.dice[0].id]).error, "基础局不能使用法术。");
  assert.equal(MK.dispel(base, "add", 0).error, "基础局不能使用法术。");
  assert.equal(MK.darkLink(base, base.fight.dice[0].id).error, "基础局不能使用法术。");
  const atDice = newRun("silent-knight", { dice: 7 });
  atDice.screen = "upgrade";
  atDice.resolution = { cardId: "silent-knight", heal: 0, diePenalty: 0, cubePenalty: 0, unusedDice: 0, unusedCubes: 0, hp: atDice.hp };
  atDice.fight = null;
  assert.equal(MK.chooseUpgrade(atDice, { type: "die" }).error, "骰子已经到上限。");
  const spell = newRun("cockatrice", { dice: 7 });
  spell.screen = "upgrade";
  spell.resolution = { cardId: "cockatrice", heal: 0, diePenalty: 0, cubePenalty: 0, unusedDice: 0, unusedCubes: 0, hp: spell.hp };
  spell.fight = null;
  spell.tier = "l2";
  spell.middle = [];
  spell.level2 = [];
  spell.bossId = null;
  assert.equal(MK.chooseUpgrade(spell, { type: "die" }).ok, true);
  assert.equal(spell.diceCount, 8);
  const capped = newRun("cockatrice", { dice: 8 });
  capped.screen = "upgrade";
  capped.resolution = { cardId: "cockatrice", heal: 0, diePenalty: 0, cubePenalty: 0, unusedDice: 0, unusedCubes: 0, hp: capped.hp };
  capped.fight = null;
  assert.equal(MK.chooseUpgrade(capped, { type: "die" }).error, "骰子已经到上限。");
});

test("version pools: easy non-elite, hard elite, random mix, no seed", () => {
  function dealt(version, difficulty, random) {
    const run = MK.createRun(version, difficulty, random || (() => 0));
    const ids = [run.fight.cardId].concat(run.middle);
    if (run.bossId) ids.push(run.bossId);
    return { run: run, ids: ids, cards: ids.map(MK.cardOf) };
  }
  ["base", "spell"].forEach((version) => {
    const easy = dealt(version, "easy");
    const hard = dealt(version, "hard");
    assert.ok(easy.cards.every((c) => c.version === version && c.elite === false));
    assert.ok(hard.cards.every((c) => c.version === version && c.elite === true));
    const allEasy = Cards.CARDS.filter((c) => c.version === version && !c.elite).map((c) => c.id).sort();
    const allHard = Cards.CARDS.filter((c) => c.version === version && c.elite).map((c) => c.id).sort();
    assert.deepEqual(easy.ids.slice().sort(), allEasy);
    assert.deepEqual(hard.ids.slice().sort(), allHard);
    assert.equal(easy.run.bossId, version === "base" ? "cerulean-sorcerer" : null);
    assert.equal(hard.run.bossId, version === "base" ? "scarlet-mage" : null);
    assert.equal(easy.run.fight.cardId, version === "base" ? "silent-knight" : "cockatrice");
    assert.equal(hard.run.fight.cardId, version === "base" ? "forgotten-duellist" : "magic-mirror");
  });
  const mixA = dealt("base", "random", () => 0);
  const seq = [0, 0, 0, 2 / 3, 0.5];
  let n = 0;
  const mixB = dealt("base", "random", () => (n < seq.length ? seq[n++] : 0));
  [mixA, mixB].forEach((mix) => {
    assert.ok(mix.cards.every((c) => c.version === "base"));
    assert.ok(mix.cards.some((c) => c.elite) && mix.cards.some((c) => !c.elite));
    assert.equal(Object.hasOwn(mix.run, "seed"), false);
    const mids = mix.run.middle.map(MK.cardOf);
    const tally = { heart: 0, cube: 0, both: 0 };
    mids.forEach((c) => {
      const key = c.heart && c.cube ? "both" : c.heart ? "heart" : "cube";
      tally[key] += 1;
    });
    assert.deepEqual(tally, { heart: 2, cube: 2, both: 2 });
    assert.equal(mids.length, 6);
    assert.ok(["silent-knight", "forgotten-duellist"].indexOf(mix.run.fight.cardId) >= 0);
    assert.ok(["cerulean-sorcerer", "scarlet-mage"].indexOf(mix.run.bossId) >= 0);
  });
  assert.notDeepEqual(mixA.run.middle, mixB.run.middle);
  const spellMix = dealt("spell", "random", () => 0);
  assert.equal(spellMix.run.bossId, null);
  assert.ok(spellMix.cards.every((c) => c.version === "spell"));
  assert.ok(spellMix.cards.some((c) => c.elite) && spellMix.cards.some((c) => !c.elite));
  assert.equal(Object.hasOwn(spellMix.run, "seed"), false);
  const saved = JSON.parse(JSON.stringify(spellMix.run));
  assert.equal(saved.seed, undefined);
  assert.deepEqual(saved.middle, spellMix.run.middle);
  assert.equal(saved.fight.cardId, spellMix.run.fight.cardId);
});

test("one die on level 1, two digits on level 2, moss only reverses level 2", () => {
  const moss1 = newRun("moss-golem", { rolls: [face(6), face(2)] });
  cover("moss-golem");
  assert.equal(moss1.fight.level, 1);
  assert.deepEqual(moss1.fight.enemyDice, [6]);
  assert.equal(moss1.fight.enemyBase, 6);
  const moss2 = newRun("moss-golem", { level: 2, rolls: [face(2), face(6)] });
  assert.equal(moss2.fight.level, 2);
  assert.deepEqual(moss2.fight.enemyDice, [6, 2]);
  assert.equal(moss2.fight.enemyBase, 62);
  const plain = newRun("the-grey", { level: 2, rolls: [face(6), face(2)] });
  assert.deepEqual(plain.fight.enemyDice, [2, 6]);
  assert.equal(plain.fight.enemyBase, 26);
  const tied = newRun("the-grey", { level: 2, rolls: [face(4), face(4)] });
  assert.deepEqual(tied.fight.enemyDice, [4, 4]);
  assert.equal(tied.fight.enemyBase, 44);
  const scarlet = newRun("scarlet-mage", { level: 2, rolls: [face(3), face(6)] });
  cover("scarlet-mage");
  assert.equal(scarlet.fight.enemyBase, 36);
  assert.equal(MK.goalOf(scarlet.fight, MK.cardOf("scarlet-mage")), 136);
});

test("crosses start at the right and arrows block a row, skipping the enchanted box", () => {
  const expected = {
    "silent-knight": [0, 0, 0, 0],
    "wrought-ape": [1, 0, 0, 0],
    "the-grey": [0, 1, 0, 0],
    "clockwork-fiend": [0, 0, 1, 0],
    "river-guard": [0, 0, 0, 1],
    "forest-titan": [0, 1, 1, 0],
    "flameborn": [1, 0, 0, 1],
    "cerulean-sorcerer": [1, 1, 1, 1],
    "forgotten-duellist": [0, 0, 0, 0],
    "troll-king": [1, 0, 1, 0],
    "leaf-piercer": [0, 1, 0, 1],
    "flicker-in-the-dark": [0, 1, 1, 0],
    "veiled-hunter": [0, 1, 1, 0],
    "scarlet-mage": [1, 1, 1, 1],
    "pale-whisper": [1, 0, 0, 1],
    "moss-golem": [0, 1, 1, 0],
    "cockatrice": [0, 0, 0, 0],
    "fire-walker": [0, 0, 0, 1],
    "war-worm": [0, 1, 0, 0],
    "kelpie": [0, 0, 1, 0],
    "uruk": [1, 0, 0, 0],
    "doom-weaver": [0, 1, 0, 1],
    "the-nice-one": [1, 0, 1, 0],
    "magic-mirror": [0, 0, 0, 0],
    "fallen-one": [0, 1, 0, 1],
    "forest-seer": [1, 0, 1, 0],
    "frogman": [0, 1, 0, 1],
    "the-pale": [1, 0, 1, 0],
    "shifter": [0, 1, 0, 1],
    "twin-blades": [1, 0, 1, 0]
  };
  Cards.CARDS.forEach((card) => {
    const run = newRun(card.id);
    Cards.OPS.forEach((op, i) => {
      const box = run.fight.rows[op].boxes;
      assert.equal(box.length, 1, card.id);
      const enchanted = card.condition !== "no-enchant" && card.enchanted.indexOf(op) >= 0;
      assert.equal(box[0].enchanted, enchanted, card.id + " " + op);
      assert.equal(box[0].blocked, !!expected[card.id][i], card.id + " " + op);
    });
  });
  const wrought = newRun("wrought-ape", { grant: { add: 2 } });
  const add = wrought.fight.rows.add.boxes;
  assert.deepEqual(add.map((b) => b.blocked), [false, true, true]);
  const troll = newRun("troll-king", { grant: { add: 2, div: 2 } });
  assert.deepEqual(troll.fight.rows.add.boxes.map((b) => b.blocked), [true, true, true]);
  const div = troll.fight.rows.div.boxes;
  assert.deepEqual(div.map((b) => b.enchanted), [true, false, false]);
  assert.deepEqual(div.map((b) => b.blocked), [false, false, false]);
  withCard("pale-whisper", (card) => {
    card.blocks.sub = { crosses: 1, arrow: false };
  }, () => {
    const run = newRun("pale-whisper", { grant: { sub: 2 } });
    const sub = run.fight.rows.sub.boxes;
    assert.deepEqual(sub.map((b) => b.enchanted), [true, false, false]);
    assert.deepEqual(sub.map((b) => b.blocked), [false, false, true]);
  });
  withCard("frogman", (card) => {
    card.blocks.add = { crosses: 0, arrow: true };
  }, () => {
    const run = newRun("frogman", { grant: { add: 2 } });
    const row = run.fight.rows.add.boxes;
    assert.equal(row[0].enchanted, true);
    assert.deepEqual(row.map((b) => b.blocked), [false, true, true]);
  });
});

test("dice steal comes out before the roll and does not heal", () => {
  const run = newRun("clockwork-fiend", {
    rolls: [face(1), face(3), face(1), face(5)],
    values: [3, 1, 1],
    enemy: [3]
  });
  cover("clockwork-fiend");
  assert.equal(run.fight.stolen, 1);
  assert.equal(run.fight.dice.length, 3);
  assert.equal(run.diceCount, 4);
  expectFail(run, [0, "+", 1], "至少要使用 3 颗骰子。");
  const before = run.hp;
  expectWin(run, [0, "+", 1, "-", 2]);
  assert.equal(run.resolution.heal, 0);
  assert.equal(run.resolution.diePenalty, 0);
  assert.equal(run.hp, before);
  assert.equal(run.diceCount, 4);
});

test("minimum four dice, extras may sit out and heal one each", () => {
  const run = newRun("silent-knight", {
    dice: 5,
    hp: 1,
    values: [1, 1, 2, 1, 6],
    enemy: [4]
  });
  cover("silent-knight");
  expectFail(run, ["(", 0, "+", 1, ")", "*", 2], "至少要使用 4 颗骰子。");
  const hp = run.hp;
  expectWin(run, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  assert.equal(run.resolution.heal, 1);
  assert.equal(run.resolution.unusedDice, 1);
  assert.equal(run.hp, hp + 1);
  assert.equal(run.screen, "upgrade");
  assert.equal(MK.chooseUpgrade(run, { type: "die" }).ok, true);
  assert.equal(run.diceCount, 6);
});

test("the upgrade die is not available until the next fight", () => {
  const run = newRun("silent-knight", { values: [1, 1, 2, 1], enemy: [4] });
  expectWin(run, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  assert.equal(run.resolution.heal, 0);
  assert.equal(run.diceCount, 4);
  run.tier = "l1";
  run.middle = ["the-grey"];
  run.level2 = [];
  run.bossId = null;
  const stop = stubRandom([face(2), face(1), face(1), face(1), face(1), face(1)]);
  try { assert.equal(MK.chooseUpgrade(run, { type: "die" }).ok, true); }
  finally { stop(); }
  assert.equal(run.diceCount, 5);
  assert.equal(run.fight.cardId, "the-grey");
  assert.equal(run.fight.dice.length, 5);
});

test("body and operator upgrades follow the symbols on the card", () => {
  const heart = newRun("the-grey", { values: [1, 1, 2, 1], enemy: [4], rolls: [face(4), face(1), face(1), face(2), face(1)] });
  const hp = heart.hp;
  const cubes = heart.actionCubes;
  expectWin(heart, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  assert.equal(MK.chooseUpgrade(heart, { type: "body" }).ok, true);
  assert.equal(heart.hp, hp + 1);
  assert.equal(heart.actionCubes, cubes);
  const cube = newRun("clockwork-fiend", { values: [3, 1, 1], enemy: [3], rolls: [face(1), face(3), face(1), face(5)] });
  const hp2 = cube.hp;
  expectWin(cube, [0, "+", 1, "-", 2]);
  MK.chooseUpgrade(cube, { type: "body" });
  assert.equal(cube.hp, hp2);
  assert.equal(cube.actionCubes, 4);
  const both = newRun("forest-titan", {
    grant: { add: 1 },
    rolls: [face(1), face(6), face(3), face(2), face(1)],
    values: [6, 3, 2, 1],
    enemy: [5]
  });
  const hp3 = both.hp;
  expectWin(both, [0, "/", 1, "+", 2, "+", 3]);
  MK.chooseUpgrade(both, { type: "body" });
  assert.equal(both.hp, hp3 + 1);
  assert.equal(both.actionCubes, 4);
  const none = newRun("silent-knight", { values: [1, 1, 2, 1], enemy: [4] });
  expectWin(none, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  assert.equal(MK.chooseUpgrade(none, { type: "body" }).error, "这张牌没有生命或行动方块。");
  const capped = newRun("wrought-ape", { cubes: 6, values: [2, 2, 2, 2], enemy: [3] });
  expectWin(capped, [0, "*", 1, "-", 2, "/", 3]);
  assert.equal(MK.chooseUpgrade(capped, { type: "body" }).error, "行动方块已经到上限。");
  const bothCap = newRun("forest-titan", {
    cubes: 6,
    grant: { add: 1 },
    rolls: [face(1), face(6), face(3), face(2), face(1)],
    values: [6, 3, 2, 1],
    enemy: [5]
  });
  const hp4 = bothCap.hp;
  expectWin(bothCap, [0, "/", 1, "+", 2, "+", 3]);
  assert.equal(MK.chooseUpgrade(bothCap, { type: "body" }).error, "行动方块已经到上限。");
  assert.equal(bothCap.hp, hp4);
  assert.equal(bothCap.actionCubes, 6);
  assert.equal(bothCap.screen, "upgrade");
  const op = newRun("silent-knight", { values: [1, 1, 2, 1], enemy: [4] });
  expectWin(op, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  assert.equal(MK.chooseUpgrade(op, { type: "op", op: "add" }).error, "右侧的运算要一起收下，不能只拿一种。");
  assert.equal(op.screen, "upgrade");
  assert.equal(MK.chooseUpgrade(op, { type: "ops" }).ok, true);
  Cards.OPS.forEach((name) => {
    const boxes = op.ops[name].boxes;
    assert.equal(boxes.length, 2, name);
    assert.equal(!!boxes[0].inheritedBlock, false, name);
    assert.equal(boxes[1].enchanted, false, name);
    assert.equal(boxes[1].inheritedBlock, false, name);
  });
});

test("left rewards and right rewards are each taken as one set", () => {
  const grey = newRun("the-grey", { values: [1, 1, 2, 1], enemy: [4], rolls: [face(4), face(1), face(1), face(2), face(1)] });
  const hp = grey.hp;
  const cubes = grey.actionCubes;
  expectWin(grey, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  grey.tier = "l1";
  grey.middle = ["silent-knight"];
  grey.level2 = [];
  grey.bossId = null;
  const stop = stubRandom([face(2), face(1), face(1), face(2), face(1)]);
  try { assert.equal(MK.chooseUpgrade(grey, { type: "ops" }).ok, true); }
  finally { stop(); }
  assert.equal(grey.hp, hp);
  assert.equal(grey.actionCubes, cubes);
  assert.equal(grey.fight.cardId, "silent-knight");
  Cards.OPS.forEach((name) => assert.equal(grey.ops[name].boxes.length, 2, name));
  assert.equal(grey.ops.sub.boxes[1].inheritedBlock, true);
  assert.equal(!!grey.ops.sub.boxes[0].inheritedBlock, false);
  assert.equal(grey.fight.rows.sub.boxes[1].blocked, true);
  assert.equal(grey.fight.rows.sub.boxes[0].blocked, false);
  ["add", "mul", "div"].forEach((name) => {
    assert.equal(grey.fight.rows[name].boxes[1].blocked, false, name);
    assert.equal(grey.ops[name].boxes[1].inheritedBlock, false, name);
    assert.equal(grey.fight.rows[name].boxes[0].blocked, false, name);
  });

  const host = MK.createRun("base", "easy", () => 0);
  host.screen = "upgrade";
  host.resolution = { cardId: "troll-king", heal: 0, diePenalty: 0, cubePenalty: 0, unusedDice: 0, unusedCubes: 0, hp: host.hp };
  host.fight = null;
  host.tier = "l1";
  host.middle = ["cockatrice"];
  host.level2 = [];
  host.bossId = null;
  const beforeHp = host.hp;
  const beforeCubes = host.actionCubes;
  const stop2 = stubRandom([face(3), face(1), face(2), face(2), face(2)]);
  try { assert.equal(MK.chooseUpgrade(host, { type: "ops" }).ok, true); }
  finally { stop2(); }
  assert.equal(host.hp, beforeHp);
  assert.equal(host.actionCubes, beforeCubes);
  assert.equal(host.fight.rows.add.boxes[1].blocked, true);
  assert.equal(host.fight.rows.add.boxes[1].enchanted, false);
  assert.equal(host.fight.rows.add.boxes[0].blocked, false);
  assert.equal(host.fight.rows.sub.boxes[1].blocked, false);
  assert.equal(host.fight.rows.mul.boxes[1].blocked, true);
  assert.equal(host.fight.rows.div.boxes[1].enchanted, true);
  assert.equal(host.fight.rows.div.boxes[1].blocked, false);
  assert.equal(host.fight.rows.div.boxes[0].enchanted, false);

  const fallen = MK.createRun("spell", "easy", () => 0);
  fallen.screen = "upgrade";
  fallen.resolution = { cardId: "fallen-one", heal: 0, diePenalty: 0, cubePenalty: 0, unusedDice: 0, unusedCubes: 0, hp: fallen.hp };
  fallen.fight = null;
  fallen.tier = "l2";
  fallen.middle = [];
  fallen.level2 = [];
  fallen.bossId = null;
  assert.equal(MK.chooseUpgrade(fallen, { type: "ops" }).ok, true);
  assert.equal(fallen.ops.mul.boxes[1].enchanted, false);
  assert.equal(fallen.ops.sub.boxes[1].inheritedBlock, true);
  assert.equal(fallen.ops.div.boxes[1].inheritedBlock, true);
  assert.equal(!!fallen.ops.sub.boxes[0].inheritedBlock, false);
  assert.equal(!!fallen.ops.div.boxes[0].inheritedBlock, false);
});

test("whole numbers, brackets, below zero, and operator limits", () => {
  const run = newRun("silent-knight", { values: [2, 1, 1, 1], enemy: [4] });
  expectWin(run, ["(", 1, "+", 2, ")", "*", "(", 0, "/", 3, ")"]);
  const again = newRun("silent-knight", { values: [2, 1, 1, 1], enemy: [4] });
  expectFail(again, ["(", 0, "+", 1, ")", "+", "(", 2, "*", 3, ")"], opErr("add"));
  const halves = newRun("silent-knight", { values: [2, 3, 1, 1], enemy: [1] });
  expectFail(halves, [0, "/", 1], "除法必须得到整数。");
  const grouped = newRun("silent-knight", { values: [6, 2, 1, 1], enemy: [8] });
  expectFail(grouped, [0, "-", 1, "*", 2, "+", 3], "结果是 5，目标是 8。");
  expectWin(grouped, ["(", 0, "-", 1, ")", "*", "(", 2, "+", 3, ")"]);
  const neg = newRun("silent-knight", { values: [1, 2, 6, 1], enemy: [5] });
  expectWin(neg, [0, "-", 1, "+", 2, "/", 3]);
  const signed = newRun("silent-knight", { values: [2, 6, 2, 3], enemy: [1] });
  expectWin(signed, ["(", 0, "-", 1, ")", "/", 2, "+", 3]);
  const dup = newRun("silent-knight", { values: [1, 1, 2, 1], enemy: [4] });
  lay(dup, [0]);
  assert.equal(MK.insertDie(dup, dup.fight.dice[0].id).error, "这颗骰子已经用过。");
});

test("exponents apply to a die, then lock that row except the enchanted box", () => {
  const banned = newRun("silent-knight", { values: [2, 2, 2, 2], enemy: [4] });
  assert.equal(MK.setExponent(banned, banned.fight.dice[0].id, "mul").error, "这张牌禁止指数。");
  const used = newRun("cockatrice", { values: [2, 2, 2, 2], enemy: [4] });
  cover("cockatrice");
  assert.equal(MK.setExponent(used, used.fight.dice[0].id, "mul").ok, true);
  expectWin(used, [0, "/", 1, "+", 2, "-", 3]);
  const locked = newRun("cockatrice", { values: [2, 2, 2, 2], enemy: [4] });
  MK.setExponent(locked, locked.fight.dice[0].id, "mul");
  expectFail(locked, [0, "*", 1, "+", 2, "-", 3], opErr("mul"));
  const blocked = newRun("flameborn", {
    rolls: [face(1), face(3), face(2), face(2)],
    values: [2, 2, 2],
    enemy: [4]
  });
  assert.equal(MK.setExponent(blocked, blocked.fight.dice[0].id, "add").error, "这个指数格被封锁了。");
  const troll = newRun("troll-king", { grant: { sub: 1, div: 2 }, values: [2, 2, 2, 2], enemy: [4] });
  cover("troll-king");
  assert.equal(MK.setExponent(troll, troll.fight.dice[0].id, "div").ok, true);
  expectFail(troll, [0, "/", 1, "/", 2, "-", 3], opErr("div"));
  assert.equal(MK.setExponent(troll, troll.fight.dice[0].id, "div").ok, true);
  expectWin(troll, [0, "/", 1, "-", 2, "-", 3]);
});

test("committed actions settle exponent order, not the written formula", () => {
  const chainErr = "这场必须链式计算，括号里的结果要先单独成一步。";
  const run = newRun("the-grey", { values: [3, 1, 2, 1], enemy: [3] });
  const hp = run.hp;
  lay(run, [1, "+", 2]);
  assert.equal(MK.commitStep(run).value, 3);
  assert.equal(MK.rowExponentCommitted(run.fight, "add"), false);
  assert.deepEqual(MK.placedCubes(run.fight).add, [0]);
  assert.equal(MK.undoAction(run).ok, true);
  assert.equal(run.hp, hp);
  assert.equal(run.fight.steps.length, 0);
  assert.deepEqual(MK.placedCubes(run.fight).add, []);
  lay(run, [1, "+", 2]);
  assert.equal(MK.commitStep(run).value, 3);
  assert.equal(MK.setExponent(run, run.fight.dice[0].id, "add").ok, true);
  lay(run, [0]);
  assert.equal(MK.commitStep(run).value, 9);
  assert.equal(MK.rowExponentCommitted(run.fight, "add"), true);
  assert.deepEqual(MK.placedCubes(run.fight).add, [0]);
  assert.equal(run.fight.steps[1].exponent, true);
  assert.equal(run.fight.steps[1].text, "3^2");
  assert.equal(MK.insertSaved(run, 1).ok, true);
  assert.equal(MK.insertOp(run, "/").ok, true);
  assert.equal(MK.insertSaved(run, 0).ok, true);
  const early = MK.validate(run);
  assert.equal(early.ok, false);
  assert.equal(early.error, "至少要使用 4 颗骰子。");
  assert.equal(MK.commitStep(run).value, 3);
  assert.deepEqual(MK.placedCubes(run.fight).div, [0]);
  assert.equal(MK.insertSaved(run, 2).ok, true);
  assert.equal(MK.insertOp(run, "*").ok, true);
  assert.equal(MK.insertDie(run, run.fight.dice[3].id).ok, true);
  const ready = MK.validate(run);
  assert.equal(ready.ok, true, ready.error);
  assert.equal(ready.ops.add, 1);
  assert.equal(ready.ops.div, 1);
  assert.equal(ready.ops.mul, 1);
  assert.equal(ready.opTotal, 3);
  const solved = MK.commitSolve(run);
  assert.equal(solved.win, true, solved.error);
  assert.equal(run.hp, hp);

  const after = newRun("the-grey", { grant: { add: 1 }, values: [1, 3, 2, 4], enemy: [12] });
  lay(after, [0, "+", 2]);
  assert.equal(MK.commitStep(after).value, 3);
  assert.equal(MK.setExponent(after, after.fight.dice[1].id, "add").ok, true);
  lay(after, [1]);
  assert.equal(MK.commitStep(after).value, 9);
  assert.equal(MK.insertSaved(after, 1).ok, true);
  assert.equal(MK.insertOp(after, "+").ok, true);
  assert.equal(MK.insertDie(after, after.fight.dice[3].id).ok, true);
  assert.equal(MK.commitStep(after).error, opErr("add"));
  assert.equal(after.fight.steps.length, 2);
  assert.deepEqual(MK.placedCubes(after.fight).add, [0]);
  assert.equal(after.hp, hp);

  const formula = newRun("the-grey", { grant: { add: 1 }, values: [1, 3, 2, 1], enemy: [12] });
  assert.equal(MK.setExponent(formula, formula.fight.dice[1].id, "add").ok, true);
  lay(formula, [0, "+", 1, "+", 2]);
  assert.equal(MK.validate(formula).error, opErr("add"));
  assert.equal(MK.rowExponentCommitted(formula.fight, "add"), false);
  const hidden = newRun("the-grey", { values: [3, 1, 2, 1], enemy: [3] });
  assert.equal(MK.setExponent(hidden, hidden.fight.dice[0].id, "add").ok, true);
  lay(hidden, [0, "/", "(", 1, "+", 2, ")", "*", 3]);
  assert.equal(MK.validate(hidden).error, opErr("add"));
  assert.equal(MK.rowExponentCommitted(hidden.fight, "add"), false);

  const earlyExp = newRun("the-grey", { values: [3, 1, 2, 1], enemy: [3] });
  assert.equal(MK.setExponent(earlyExp, earlyExp.fight.dice[0].id, "add").ok, true);
  lay(earlyExp, [0]);
  assert.equal(MK.commitStep(earlyExp).value, 9);
  lay(earlyExp, [1, "+", 2]);
  assert.equal(MK.commitStep(earlyExp).error, opErr("add"));
  assert.equal(earlyExp.fight.steps.length, 1);
  assert.deepEqual(MK.placedCubes(earlyExp.fight).add, []);
  assert.equal(earlyExp.hp, hp);

  const enchanted = newRun("the-grey", { difficulty: "hard", values: [3, 1, 2, 4], enemy: [10] });
  assert.equal(enchanted.fight.rows.add.boxes[0].enchanted, true);
  assert.equal(MK.setExponent(enchanted, enchanted.fight.dice[0].id, "add").ok, true);
  lay(enchanted, [0]);
  assert.equal(MK.commitStep(enchanted).value, 9);
  assert.equal(MK.rowExponentCommitted(enchanted.fight, "add"), true);
  assert.equal(MK.insertSaved(enchanted, 0).ok, true);
  assert.equal(MK.insertOp(enchanted, "+").ok, true);
  assert.equal(MK.insertDie(enchanted, enchanted.fight.dice[1].id).ok, true);
  assert.equal(MK.commitStep(enchanted).value, 10);
  assert.deepEqual(MK.placedCubes(enchanted.fight).add, [0]);
  assert.equal(enchanted.hp, enchanted.playerHearts);

  const fallen = newRun("fallen-one", { difficulty: "hard", values: [3, 1, 2, 4], enemy: [10] });
  assert.equal(fallen.fight.rows.add.boxes[0].enchanted, false);
  assert.equal(MK.setExponent(fallen, fallen.fight.dice[0].id, "add").ok, true);
  lay(fallen, [0]);
  assert.equal(MK.commitStep(fallen).value, 9);
  assert.equal(MK.insertSaved(fallen, 0).ok, true);
  assert.equal(MK.insertOp(fallen, "+").ok, true);
  assert.equal(MK.insertDie(fallen, fallen.fight.dice[1].id).ok, true);
  assert.equal(MK.commitStep(fallen).error, opErr("add"));
  assert.equal(fallen.fight.steps.length, 1);

  const fd = newRun("forgotten-duellist", { values: [2, 3, 3, 5], enemy: [3] });
  lay(fd, [0, "+", 1]);
  assert.equal(MK.commitStep(fd).value, 5);
  lay(fd, ["*", 2]);
  assert.equal(MK.commitStep(fd).value, 15);
  lay(fd, ["/", 3]);
  assert.equal(MK.validate(fd).ok, true);
  const folded = newRun("forgotten-duellist", { values: [3, 1, 2, 1], enemy: [3] });
  MK.setExponent(folded, folded.fight.dice[0].id, "add");
  lay(folded, [0, "/", "(", 1, "+", 2, ")", "*", 3]);
  assert.equal(MK.commitStep(folded).error, chainErr);
  assert.equal(folded.fight.steps.length, 0);
  assert.equal(MK.rowExponentCommitted(folded.fight, "add"), false);
  assert.deepEqual(MK.placedCubes(folded.fight).add, []);
  assert.equal(folded.hp, hp);
});

test("fallen one enchantments do not protect the gold box", () => {
  const run = newRun("fallen-one", { values: [2, 2, 2, 2], enemy: [4] });
  cover("fallen-one");
  assert.equal(run.fight.rows.mul.boxes[0].enchanted, false);
  assert.equal(run.fight.rows.mul.boxes[0].blocked, false);
  assert.equal(run.fight.rows.sub.boxes[0].blocked, true);
  assert.equal(run.fight.rows.div.boxes[0].blocked, true);
  MK.setExponent(run, run.fight.dice[0].id, "mul");
  expectFail(run, [0, "*", 1], opErr("mul"));
  const passed = MK.validate(run);
  lay(run, [1, "+", 2]);
  const addTry = MK.validate(run);
  assert.equal(addTry.ok, false);
  assert.notEqual(addTry.error, opErr("mul"));
  assert.notEqual(passed && passed.error, opErr("add"));
});

test("hp rerolls, including the printed prices", () => {
  const run = newRun("silent-knight", { values: [1, 1, 2, 1], enemy: [4] });
  const enemy = run.fight.enemyDice.slice();
  lay(run, [0, "+", 1]);
  MK.setExponent(run, run.fight.dice[0].id, "add");
  const ids = run.fight.dice.map((d) => d.id);
  const stop = stubRandom([face(3), face(4), face(5), face(6)]);
  let res;
  try { res = MK.reroll(run, ids); }
  finally { stop(); }
  assert.equal(res.ok, true, res.error);
  assert.equal(run.hp, 2);
  assert.deepEqual(run.fight.enemyDice, enemy);
  assert.deepEqual(run.fight.dice.map((d) => d.value), [3, 4, 5, 6]);
  assert.equal(run.fight.expr.length, 0);
  assert.equal(run.fight.exponents.add, undefined);
  assert.equal(MK.reroll(run, []).error, "先点选要重掷的骰子。");
  const stop2 = stubRandom([face(1)]);
  try { MK.reroll(run, [ids[0]]); }
  finally { stop2(); }
  assert.equal(run.hp, 1);
  run.hp = 0;
  assert.equal(MK.canReroll(run).error, "生命不够支付重掷。");
  run.fight.dice.forEach((d, i) => { d.value = [1, 1, 2, 1][i]; });
  expectWin(run, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  assert.equal(run.historyFights[0].result, "win");
  const flame = newRun("flameborn", {
    difficulty: "hard",
    hp: 4,
    rolls: [face(2), face(3), face(2), face(2)],
    values: [3, 2, 2],
    enemy: [4]
  });
  cover("flameborn");
  const foe = flame.fight.enemyDice.slice();
  const stop3 = stubRandom([face(5)]);
  try { MK.reroll(flame, [flame.fight.dice[0].id]); }
  finally { stop3(); }
  assert.equal(flame.hp, 2);
  assert.deepEqual(flame.fight.enemyDice, foe);
  const stop4 = stubRandom([face(3)]);
  try { MK.reroll(flame, [flame.fight.dice[0].id]); }
  finally { stop4(); }
  assert.equal(flame.hp, 0);
  assert.equal(MK.canReroll(flame).ok, false);
  const cer = newRun("cerulean-sorcerer", { rolls: [face(1), face(1), face(1)] });
  cover("cerulean-sorcerer");
  assert.equal(cer.fight.stolen, 2);
  assert.equal(cer.fight.dice.length, 2);
  assert.equal(MK.canReroll(cer).error, "需要一项运算符升级才能重掷。");
  const cer2 = newRun("cerulean-sorcerer", { grant: { add: 1 }, rolls: [face(1), face(1), face(1)] });
  assert.equal(cer2.ops.add.boxes.length, 2);
  assert.equal(MK.canReroll(cer2).error, "需要一项运算符升级才能重掷。");
});

test("free condition rerolls", () => {
  const grey = newRun("the-grey", { rolls: [face(4), face(6), face(1), face(1), face(2), face(3)] });
  cover("the-grey");
  assert.deepEqual(grey.fight.dice.map((d) => d.value), [3, 1, 1, 2]);
  assert.ok(grey.fight.dice.every((d) => d.value !== 6));
  const veiled = newRun("veiled-hunter", { rolls: [face(4), face(1), face(2), face(3), face(1), face(5), face(4)] });
  cover("veiled-hunter");
  assert.deepEqual(veiled.fight.dice.map((d) => d.value), [5, 2, 3, 4]);
  const even = newRun("clockwork-fiend", { rolls: [face(1), face(2), face(1), face(4), face(3), face(5)] });
  assert.deepEqual(even.fight.dice.map((d) => d.value), [3, 1, 5]);
  assert.ok(even.fight.dice.every((d) => d.value % 2 === 1));
  const odd = newRun("flicker-in-the-dark", { rolls: [face(2), face(1), face(2), face(3), face(6), face(4)] });
  cover("flicker-in-the-dark");
  assert.equal(odd.fight.stolen, 1);
  assert.deepEqual(odd.fight.dice.map((d) => d.value), [6, 2, 4]);
  assert.ok(odd.fight.dice.every((d) => d.value % 2 === 0));
  const titan = newRun("forest-titan", { rolls: [face(1), face(2), face(2), face(1), face(3), face(4)] });
  cover("forest-titan");
  assert.deepEqual(titan.fight.dice.map((d) => d.value).slice().sort((a, b) => a - b), [1, 2, 3, 4]);
  const river = newRun("river-guard", { rolls: [face(4), face(4), face(1), face(4), face(3), face(5)] });
  cover("river-guard");
  assert.equal(river.fight.stolen, 1);
  assert.deepEqual(river.fight.dice.map((d) => d.value), [3, 1, 5]);
  assert.equal(river.fight.enemyDice[0], 4);
  const river2 = newRun("river-guard", { level: 2, rolls: [face(2), face(5), face(2), face(3), face(5), face(4), face(6)] });
  assert.deepEqual(river2.fight.enemyDice, [2, 5]);
  assert.deepEqual(river2.fight.dice.map((d) => d.value), [4, 3, 6]);
});

test("unused dice and unused cubes punish instead of healing", () => {
  const ape = newRun("wrought-ape", { dice: 5, values: [2, 2, 2, 2, 5], enemy: [3] });
  cover("wrought-ape");
  expectWin(ape, [0, "*", 1, "-", 2, "/", 3]);
  assert.equal(ape.resolution.heal, 0);
  assert.equal(ape.resolution.diePenalty, 1);
  assert.equal(ape.hp, 2);
  const troll = newRun("troll-king", { dice: 5, grant: { sub: 1 }, values: [6, 2, 2, 2, 5], enemy: [3] });
  expectWin(troll, [0, "-", 1, "-", 2, "/", 3]);
  assert.equal(troll.resolution.diePenalty, 2);
  assert.equal(troll.resolution.heal, 0);
  assert.equal(troll.hp, 1);
  const uruk = newRun("uruk", { cubes: 5, values: [2, 3, 6, 2], enemy: [3] });
  cover("uruk");
  expectWin(uruk, [0, "*", 1, "-", 2, "/", 3]);
  assert.equal(uruk.resolution.cubePenalty, 2);
  assert.equal(uruk.resolution.heal, 0);
  assert.equal(uruk.hp, 1);
});

test("fire walker requires every die and every action cube, and blocks division", () => {
  const run = newRun("fire-walker", { values: [2, 2, 2, 2], enemy: [4] });
  cover("fire-walker");
  assert.deepEqual(run.fight.rows.div.boxes.map((b) => b.blocked), [true]);
  assert.equal(run.fight.rows.sub.boxes[0].blocked, false);
  expectFail(run, [0, "/", 1], opErr("div"));
  expectFail(run, [0, "*", 1, "+", 2], "必须用上每一颗骰子。");
  const roomy = newRun("fire-walker", { cubes: 4, values: [2, 2, 2, 2], enemy: [4] });
  expectFail(roomy, [0, "*", 1, "+", 2, "-", 3], "必须用上每一颗行动方块。");
  expectWin(run, [0, "*", 1, "+", 2, "-", 3]);
  assert.equal(run.resolution.heal, 0);
});

test("cockatrice forbids a negative even for a moment; kelpie requires one", () => {
  const no = newRun("cockatrice", { values: [1, 2, 6, 1], enemy: [5] });
  expectFail(no, [0, "-", 1, "+", 2, "/", 3], "出现了负数。");
  const yes = newRun("cockatrice", { values: [1, 1, 2, 1], enemy: [4] });
  expectWin(yes, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  const kel = newRun("kelpie", { values: [1, 2, 6, 1], enemy: [5] });
  cover("kelpie");
  expectWin(kel, [0, "-", 1, "+", 2, "/", 3]);
  const kelNo = newRun("kelpie", { values: [6, 2, 2, 2], enemy: [3] });
  expectFail(kelNo, [0, "/", 1, "+", 2, "-", 3], "算式里必须出现一个负数。");
});

test("war worm is solved only by dispelling and using a blocked operator", () => {
  const bad = newRun("war-worm", { cubes: 4, values: [2, 2, 2, 2], enemy: [4] });
  cover("war-worm");
  expectFail(bad, [0, "+", 1, "*", 2, "/", 3], "必须使用至少一个原本被封锁的运算符。");
  const undispellable = newRun("war-worm", { values: [2, 2, 2, 2], enemy: [4] });
  expectFail(undispellable, [0, "*", 1, "+", 2, "-", 3], opErr("sub"));
  const run = newRun("war-worm", { cubes: 4, values: [2, 2, 2, 2], enemy: [4] });
  assert.equal(MK.dispel(run, "sub", 0).ok, true);
  const poor = newRun("war-worm", { cubes: 3, values: [2, 2, 2, 2], enemy: [4] });
  MK.dispel(poor, "sub", 0);
  expectFail(poor, [0, "*", 1, "+", 2, "-", 3], "行动方块不够。");
  expectWin(run, [0, "*", 1, "+", 2, "-", 3]);
  ["hard", "random"].forEach((difficulty) => {
    const open = newRun("war-worm", { difficulty: difficulty, cubes: 4, values: [2, 2, 2, 2], enemy: [4] });
    assert.equal(open.playerFile, "page-02-card-03.png");
    assert.equal(open.fight.rows.sub.boxes[0].enchanted, true);
    assert.equal(open.fight.rows.sub.boxes[0].blocked, false);
    expectFail(open, [0, "*", 1, "+", 2, "-", 3], "必须使用至少一个原本被封锁的运算符。");
    const upgraded = newRun("war-worm", { difficulty: difficulty, cubes: 4, grant: { sub: 1 }, values: [2, 2, 2, 2], enemy: [4] });
    assert.equal(upgraded.fight.rows.sub.boxes[0].enchanted, true);
    assert.equal(upgraded.fight.rows.sub.boxes[0].blocked, false);
    assert.equal(upgraded.fight.rows.sub.boxes[1].blocked, true);
    assert.equal(upgraded.fight.rows.sub.boxes[1].enchanted, false);
    expectFail(upgraded, [0, "*", 1, "+", 2, "-", 3], "必须使用至少一个原本被封锁的运算符。");
    assert.equal(MK.dispel(upgraded, "sub", 1).ok, true);
    expectFail(upgraded, [0, "*", 1, "+", 2, "-", 3], "必须使用至少一个原本被封锁的运算符。");
    expectWin(upgraded, [0, "*", 1, "-", "(", 2, "-", 3, ")"]);
  });
  const undo = newRun("war-worm", { values: [2, 2, 2, 2], enemy: [4] });
  MK.dispel(undo, "sub", 0);
  assert.equal(undo.fight.rows.sub.boxes[0].dispelled, true);
  assert.equal(MK.undoDispel(undo, "sub", 0).ok, true);
  assert.equal(undo.fight.rows.sub.boxes[0].dispelled, false);
  assert.equal(undo.fight.rows.sub.boxes[0].blocked, true);
  const open = newRun("cockatrice");
  assert.equal(MK.dispel(open, "add", 0).error, "这一格没有可驱散的红方块。");
});

test("war worm counts a cube only on a box that was blocked and then dispelled", () => {
  ["hard", "random"].forEach((difficulty) => {
    const open = newRun("war-worm", { difficulty: difficulty, cubes: 4, values: [2, 2, 2, 2], enemy: [4] });
    const box = open.fight.rows.sub.boxes;
    assert.equal(open.playerHearts, 4, difficulty);
    assert.equal(open.playerFile, "page-02-card-03.png", difficulty);
    assert.equal(box.length, 1);
    assert.equal(box[0].enchanted, true, difficulty);
    assert.equal(box[0].blocked, false, difficulty);
    expectFail(open, [0, "*", 1, "+", 2, "-", 3], "必须使用至少一个原本被封锁的运算符。");

    const upgraded = newRun("war-worm", {
      difficulty: difficulty,
      cubes: 4,
      grant: { sub: 1 },
      values: [2, 2, 2, 2],
      enemy: [4]
    });
    assert.deepEqual(upgraded.fight.rows.sub.boxes.map((b) => b.enchanted), [true, false]);
    assert.deepEqual(upgraded.fight.rows.sub.boxes.map((b) => b.blocked), [false, true]);
    const missed = newRun("war-worm", {
      difficulty: difficulty,
      cubes: 4,
      grant: { sub: 1 },
      values: [2, 2, 2, 2],
      enemy: [4]
    });
    expectFail(missed, [0, "*", 1, "+", 2, "-", 3], "必须使用至少一个原本被封锁的运算符。");
    assert.equal(MK.dispel(upgraded, "sub", 1).ok, true);
    expectFail(upgraded, [0, "*", 1, "+", 2, "-", 3], "必须使用至少一个原本被封锁的运算符。");
    expectWin(upgraded, [0, "*", 1, "-", "(", 2, "-", 3, ")"]);
  });

  const easy = newRun("war-worm", { cubes: 4, values: [2, 2, 2, 2], enemy: [4] });
  assert.equal(easy.playerHearts, 3);
  assert.equal(easy.playerFile, "page-01-card-01.png");
  assert.equal(easy.fight.rows.sub.boxes[0].enchanted, false);
  assert.equal(easy.fight.rows.sub.boxes[0].blocked, true);

  const skipped = newRun("war-worm", { cubes: 4, grant: { sub: 1 }, values: [2, 2, 2, 2], enemy: [4] });
  assert.deepEqual(skipped.fight.rows.sub.boxes.map((b) => b.blocked), [true, true]);
  skipped.fight.rows.sub.boxes[0].blocked = false;
  assert.equal(MK.dispel(skipped, "sub", 1).ok, true);
  expectFail(skipped, [0, "*", 1, "+", 2, "-", 3], "必须使用至少一个原本被封锁的运算符。");
  const landed = newRun("war-worm", { cubes: 4, grant: { sub: 1 }, values: [2, 2, 2, 2], enemy: [4] });
  landed.fight.rows.sub.boxes[0].blocked = false;
  assert.equal(MK.dispel(landed, "sub", 1).ok, true);
  expectWin(landed, [0, "*", 1, "-", "(", 2, "-", 3, ")"]);
});

test("root bind, barrier dispel cost, and dark link", () => {
  const run = newRun("cockatrice", { values: [4, 3, 2, 1], enemy: [7] });
  assert.equal(MK.rootBind(run, [run.fight.dice[1].id, run.fight.dice[2].id]).error, "32 不是完全平方数。");
  assert.equal(MK.rootBind(run, [run.fight.dice[0].id]).ok, true);
  assert.equal(run.fight.root.value, 2);
  assert.equal(MK.setExponent(run, "root", "mul").error, "Root Bind 的结果没有实体骰子，不能放上指数。");
  MK.undoRoot(run);
  assert.equal(run.fight.root, null);
  const examples = newRun("cockatrice", { values: [1, 6, 2, 5], enemy: [1] });
  assert.equal(MK.rootBind(examples, [examples.fight.dice[0].id, examples.fight.dice[1].id]).ok, true);
  assert.equal(examples.fight.root.value, 4);
  MK.undoRoot(examples);
  assert.equal(MK.rootBind(examples, [examples.fight.dice[2].id, examples.fight.dice[3].id]).ok, true);
  assert.equal(examples.fight.root.value, 5);
  MK.undoRoot(examples);
  assert.equal(MK.rootBind(run, [run.fight.dice[0].id]).ok, true);
  expectFail(run, ["root", "*", 1, "-", 3], "至少要使用 4 颗骰子。");
  expectWin(run, ["root", "*", 1, "+", 2, "-", 3]);
  const back = newRun("cockatrice", { values: [4, 1, 1, 1], enemy: [6] });
  const id = back.fight.dice[0].id;
  MK.rootBind(back, [id]);
  const stop = stubRandom([face(2)]);
  try { MK.reroll(back, [back.fight.dice[1].id]); }
  finally { stop(); }
  assert.equal(back.fight.root, null);
  assert.equal(MK.insertDie(back, id).ok, true);
  const link = newRun("cockatrice", { values: [1, 1, 2, 1], enemy: [5] });
  const hp = link.hp;
  assert.equal(MK.darkLink(link, link.fight.dice[0].id).ok, true);
  assert.equal(link.hp, hp - 1);
  assert.equal(MK.goalOf(link.fight, MK.cardOf("cockatrice")), 4);
  assert.equal(MK.darkLink(link, link.fight.dice[1].id).error, "Dark Link 一场只能用一次。");
  expectWin(link, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  const tooFar = newRun("cockatrice", { values: [6, 1, 1, 1], enemy: [2] });
  const hp2 = tooFar.hp;
  assert.equal(MK.darkLink(tooFar, tooFar.fight.dice[0].id).error, "新的目标数必须还能被解开。");
  assert.equal(tooFar.hp, hp2);
  const kept = newRun("cockatrice", { values: [1, 1, 2, 1], enemy: [5] });
  MK.darkLink(kept, kept.fight.dice[0].id);
  const stop2 = stubRandom([face(6)]);
  try { MK.reroll(kept, [kept.fight.dice[0].id]); }
  finally { stop2(); }
  assert.equal(MK.goalOf(kept.fight, MK.cardOf("cockatrice")), 4);
  assert.equal(kept.fight.dark.amount, 1);
  const dispelled = newRun("war-worm", { values: [2, 2, 2, 2], enemy: [4] });
  MK.dispel(dispelled, "sub", 0);
  const stop3 = stubRandom([face(3)]);
  try { MK.reroll(dispelled, [dispelled.fight.dice[0].id]); }
  finally { stop3(); }
  assert.equal(dispelled.fight.rows.sub.boxes[0].dispelled, true);
});

test("forest seer must use the root bind result", () => {
  const run = newRun("forest-seer", { values: [1, 6, 2, 2], enemy: [1] });
  cover("forest-seer");
  expectFail(run, [2, "-", 3], "本场必须使用 Root Bind。");
  assert.equal(MK.rootBind(run, [run.fight.dice[0].id, run.fight.dice[1].id]).ok, true);
  assert.equal(run.fight.root.value, 4);
  expectFail(run, [2, "/", 3], "必须把 Root Bind 的结果用进算式。");
  expectWin(run, ["(", "root", "-", 2, ")", "/", 3]);
});

test("frogman must leave a die or an action cube", () => {
  const tight = newRun("frogman", { grant: { mul: 1 }, values: [2, 2, 1, 1, 6], dice: 5, enemy: [8] });
  cover("frogman");
  expectFail(newRun("frogman", { grant: { mul: 1 }, values: [2, 2, 1, 1], enemy: [8] }), [0, "*", 1, "*", "(", 2, "+", 3, ")"], "必须留下至少一颗骰子或一颗行动方块。");
  expectWin(tight, [0, "*", 1, "*", "(", 2, "+", 3, ")"]);
  assert.equal(tight.resolution.unusedDice, 1);
  const cubes = newRun("frogman", { grant: { mul: 1 }, cubes: 4, values: [2, 2, 1, 1], enemy: [8] });
  expectWin(cubes, [0, "*", 1, "*", "(", 2, "+", 3, ")"]);
  assert.equal(cubes.resolution.unusedCubes, 1);
});

test("the nice one places extra red cubes before any player roll", () => {
  const run = newRun("the-nice-one", { rolls: [face(4)] });
  cover("the-nice-one");
  assert.equal(run.fight.awaiting, "nice");
  assert.equal(run.fight.dice.length, 0);
  assert.equal(run.fight.niceLeft, 3);
  assert.equal(MK.validate(run).error, "先放好红方块并掷骰。");
  assert.equal(MK.confirmNice(run).error, "还有能放置的空格。");
  assert.equal(run.fight.rows.add.boxes[0].blocked, true);
  assert.equal(run.fight.rows.mul.boxes[0].blocked, true);
  assert.equal(MK.placeNiceCube(run, "add", 0).error, "这一格不能放红方块。");
  assert.equal(run.fight.rows.add.boxes[0].blocked, true);
  assert.equal(MK.placeNiceCube(run, "sub", 0).ok, true);
  assert.equal(MK.placeNiceCube(run, "div", 0).ok, true);
  assert.equal(run.fight.niceLeft, 1);
  const stop = stubRandom([face(1), face(1), face(1), face(1)]);
  let res;
  try { res = MK.confirmNice(run); }
  finally { stop(); }
  assert.equal(res.ok, true, res.error);
  assert.equal(run.fight.dice.length, 4);
  assert.equal(run.fight.rows.sub.boxes[0].blocked, true);
  assert.equal(run.fight.rows.div.boxes[0].blocked, true);
  const room = newRun("the-nice-one", { grant: { sub: 1 }, rolls: [face(3)] });
  assert.equal(MK.placeNiceCube(room, "sub", 0).ok, true);
  assert.equal(room.fight.rows.sub.boxes[1].enchanted, false);
  assert.equal(room.fight.rows.sub.boxes[0].blocked, true);
  assert.equal(room.fight.rows.sub.boxes[1].blocked, false);
  assert.equal(MK.confirmNice(room).error, "还有能放置的空格。");
  MK.placeNiceCube(room, "div", 0);
  MK.placeNiceCube(room, "sub", 1);
  assert.equal(room.fight.niceLeft, 0);
  assert.equal(room.fight.rows.sub.boxes[0].blocked, true);
  assert.equal(room.fight.rows.sub.boxes[1].blocked, true);
});

test("nice cubes skip an enchanted box", () => {
  withCard("the-nice-one", (card) => { card.enchanted = ["div"]; }, () => {
    const run = newRun("the-nice-one", { grant: { div: 1 }, rolls: [face(2)] });
    assert.equal(MK.placeNiceCube(run, "div", 0).error, "这一格不能放红方块。");
    assert.equal(run.fight.rows.div.boxes[0].enchanted, true);
    assert.equal(run.fight.rows.div.boxes[0].blocked, false);
    assert.equal(MK.placeNiceCube(run, "div", 1).ok, true);
    assert.equal(run.fight.rows.div.boxes[1].enchanted, false);
    assert.equal(run.fight.rows.div.boxes[1].blocked, true);
  });
});

test("forgotten duellist chains each result into the next equation", () => {
  const run = newRun("forgotten-duellist", { values: [2, 3, 3, 5], enemy: [3] });
  cover("forgotten-duellist");
  lay(run, [0, "+", 1]);
  assert.equal(MK.commitStep(run).ok, true);
  assert.equal(run.fight.steps[0].value, 5);
  run.fight.expr = [
    { t: "num", value: 3, dieId: run.fight.dice[2].id },
    { t: "op", op: "*" },
    { t: "num", value: 5, dieId: run.fight.dice[3].id }
  ];
  assert.equal(MK.commitStep(run).error, "这一步必须以刚才的结果开头。");
  const before = run.hp;
  assert.equal(MK.clearExpr(run).ok, true);
  assert.equal(run.fight.steps.length, 0);
  assert.equal(run.fight.expr.length, 0);
  assert.equal(run.hp, before);
  lay(run, [0, "+", 1]);
  assert.equal(MK.commitStep(run).value, 5);
  assert.equal(MK.removeAt(run, 0).error, "链式结果要留在这一步的开头。");
  lay(run, ["*", 2]);
  assert.equal(MK.commitStep(run).value, 15);
  lay(run, ["/", 3]);
  const res = MK.commitSolve(run);
  assert.equal(res.ok, true, res.error);
  assert.equal(res.win, true);
  assert.equal(run.hp, before);
  const restarted = newRun("forgotten-duellist", { difficulty: "hard", values: [2, 3, 3, 5], enemy: [3] });
  const hp = restarted.hp;
  assert.equal(MK.setExponent(restarted, restarted.fight.dice[0].id, "add").ok, true);
  lay(restarted, [0, "+", 1]);
  assert.equal(MK.commitStep(restarted).value, 7);
  assert.equal(MK.clearExpr(restarted).ok, true);
  assert.equal(restarted.fight.steps.length, 0);
  assert.equal(restarted.fight.expr.length, 0);
  assert.deepEqual(restarted.fight.exponents, {});
  assert.equal(restarted.hp, hp);
  lay(restarted, [0, "+", 1]);
  assert.equal(MK.commitStep(restarted).value, 5);
  assert.equal(MK.removeAt(restarted, 0).error, "链式结果要留在这一步的开头。");
  lay(restarted, ["*", 2]);
  assert.equal(MK.commitStep(restarted).value, 15);
  lay(restarted, ["/", 3]);
  assert.equal(MK.commitSolve(restarted).win, true);
  assert.equal(restarted.hp, hp);
});

test("clear drops chain steps and the exponent and does not spend life", () => {
  const run = newRun("forgotten-duellist", { difficulty: "hard", values: [2, 3, 3, 5], enemy: [3] });
  const hp = run.hp;
  const cubes = run.actionCubes;
  assert.equal(run.playerHearts, 4);
  assert.equal(run.ops.add.exp, 2);
  lay(run, [0, "+", 1]);
  assert.equal(MK.setExponent(run, run.fight.dice[0].id, "add").ok, true);
  const stepped = MK.commitStep(run);
  assert.equal(stepped.ok, true, stepped.error);
  assert.equal(stepped.value, 7);
  assert.equal(run.fight.steps[0].tokens[0].exp, 2);
  assert.equal(MK.clearExpr(run).ok, true);
  assert.equal(run.hp, hp);
  assert.equal(run.actionCubes, cubes);
  assert.equal(run.fight.steps.length, 0);
  assert.deepEqual(run.fight.exponents, {});
  assert.equal(run.fight.expr.length, 0);
  assert.equal(run.fight.rows.add.boxes.some((b) => b.holdsExponent), false);
  lay(run, [0, "+", 1]);
  assert.equal(MK.commitStep(run).value, 5);
  lay(run, ["*", 2]);
  assert.equal(MK.commitStep(run).value, 15);
  lay(run, ["/", 3]);
  const again = MK.commitSolve(run);
  assert.equal(again.ok, true, again.error);
  assert.equal(again.win, true);

  const mirror = newRun("magic-mirror", { values: [2, 2, 2, 4], enemy: [8] });
  const before = mirror.hp;
  assert.equal(MK.pickMirror(mirror, mirror.fight.dice[3].id).ok, true);
  assert.equal(MK.darkLink(mirror, mirror.fight.dice[0].id).ok, true);
  assert.equal(mirror.hp, before - 1);
  assert.equal(mirror.fight.expr[0].value, 6);
  lay(mirror, ["/", 0]);
  assert.equal(MK.commitStep(mirror).value, 3);
  assert.equal(MK.setExponent(mirror, mirror.fight.dice[1].id, "mul").ok, true);
  assert.equal(mirror.fight.steps[0].tokens.some((t) => t.exp), false);
  assert.ok(mirror.fight.exponents.mul);
  assert.equal(MK.clearExpr(mirror).ok, true);
  assert.equal(mirror.hp, before - 1);
  assert.equal(mirror.actionCubes, 3);
  assert.equal(mirror.fight.steps.length, 0);
  assert.deepEqual(mirror.fight.exponents, {});
  assert.equal(mirror.fight.expr.length, 1);
  assert.equal(mirror.fight.expr[0].carry, true);
  assert.equal(mirror.fight.expr[0].value, 6);
  assert.equal(mirror.fight.expr[0].exp, undefined);
  assert.equal(mirror.fight.rows.mul.boxes.some((b) => b.holdsExponent), false);
});

test("magic mirror starts from the enemy number and ends on the traded die", () => {
  const run = newRun("magic-mirror", { values: [2, 2, 2, 4], enemy: [8] });
  cover("magic-mirror");
  assert.equal(MK.validate(run).error, "先选定一颗骰子作为新目标。");
  const traded = run.fight.dice[3].id;
  assert.equal(MK.pickMirror(run, traded).ok, true);
  assert.equal(MK.goalOf(run.fight, MK.cardOf("magic-mirror")), 4);
  assert.equal(run.fight.expr[0].value, 8);
  assert.equal(MK.insertDie(run, traded).error, "找不到这颗骰子。");
  expectWin(run, ["/", 0, "+", 1, "-", 2]);
  const linked = newRun("magic-mirror", { values: [2, 2, 2, 4], enemy: [8] });
  MK.pickMirror(linked, linked.fight.dice[3].id);
  assert.equal(MK.darkLink(linked, linked.fight.dice[0].id).ok, true);
  assert.equal(MK.chainStartOf(linked.fight, MK.cardOf("magic-mirror")), 6);
  assert.equal(linked.fight.expr[0].value, 6);
  assert.equal(MK.goalOf(linked.fight, MK.cardOf("magic-mirror")), 4);
  lay(linked, ["/", 0]);
  assert.equal(MK.commitStep(linked).ok, true);
  const linkedHp = linked.hp;
  assert.equal(MK.clearExpr(linked).ok, true);
  assert.equal(linked.fight.steps.length, 0);
  assert.equal(linked.fight.expr.length, 1);
  assert.equal(linked.fight.expr[0].carry, true);
  assert.equal(linked.fight.expr[0].value, 6);
  assert.equal(linked.hp, linkedHp);
});

test("shifter adds the dice, keeps dark link only until a reroll", () => {
  const run = newRun("shifter", { grant: { add: 1 }, values: [1, 1, 3, 1], enemy: [1] });
  cover("shifter");
  assert.equal(MK.goalOf(run.fight, MK.cardOf("shifter")), 7);
  expectWin(run, ["(", 0, "+", 1, ")", "*", 2, "+", 3]);
  const linked = newRun("shifter", { grant: { add: 1 }, values: [1, 1, 1, 3], enemy: [2] });
  MK.darkLink(linked, linked.fight.dice[3].id);
  assert.equal(MK.goalOf(linked.fight, MK.cardOf("shifter")), 5);
  expectWin(linked, ["(", 0, "+", 1, ")", "*", 2, "+", 3]);
  const shift = newRun("shifter", { values: [1, 1, 1, 3], enemy: [2] });
  MK.darkLink(shift, shift.fight.dice[3].id);
  assert.equal(MK.goalOf(shift.fight, MK.cardOf("shifter")), 5);
  const stop = stubRandom([face(6)]);
  try { MK.reroll(shift, [shift.fight.dice[0].id]); }
  finally { stop(); }
  assert.equal(shift.fight.dark, null);
  assert.equal(MK.goalOf(shift.fight, MK.cardOf("shifter")), 2 + 6 + 1 + 1 + 3);
});

test("the pale rerolls one die per hp, and can do that again", () => {
  const run = newRun("the-pale", { values: [1, 2, 3, 4], enemy: [4] });
  cover("the-pale");
  assert.equal(MK.reroll(run, [run.fight.dice[0].id, run.fight.dice[1].id]).error, "一次只能重掷一颗骰子。");
  const stop = stubRandom([face(5)]);
  try { assert.equal(MK.reroll(run, [run.fight.dice[0].id]).ok, true); }
  finally { stop(); }
  assert.equal(run.hp, 2);
  assert.equal(run.fight.dice[0].value, 5);
  const stop2 = stubRandom([face(6)]);
  try { assert.equal(MK.reroll(run, [run.fight.dice[1].id]).ok, true); }
  finally { stop2(); }
  assert.equal(run.hp, 1);
  assert.equal(run.fight.dice[1].value, 6);
  assert.equal(run.fight.dice[2].value, 3);
});

test("pale whisper vanishes with no reward; a real win still pays", () => {
  const run = newRun("pale-whisper", { rolls: [face(2), face(3), face(3), face(3)] });
  cover("pale-whisper");
  run.middle = ["the-grey", "wrought-ape"];
  run.tier = "l1";
  run.bossId = "cerulean-sorcerer";
  const hp = run.hp;
  const dice = run.diceCount;
  const boxes = run.ops.add.boxes.length;
  assert.equal(MK.canReroll(run).error, "不能重掷。解不开的话，这张牌会消失。");
  assert.equal(MK.vanish(run).ok, true);
  assert.equal(run.hp, hp);
  assert.equal(run.diceCount, dice);
  assert.equal(run.ops.add.boxes.length, boxes);
  assert.equal(run.outcome, null);
  assert.equal(run.screen, "choice");
  assert.equal(run.historyFights[0].result, "vanish");
  assert.notEqual(run.screen, "upgrade");
  const won = newRun("pale-whisper", {
    rolls: [face(4), face(3), face(2), face(2)],
    values: [3, 2, 2],
    enemy: [4]
  });
  expectWin(won, [0, "*", 1, "-", 2]);
  assert.equal(won.screen, "upgrade");
  assert.equal(won.resolution.heal, 0);
});

test("doom weaver has no reroll and does not vanish; giving up is a loss", () => {
  const run = newRun("doom-weaver", { grant: { add: 1 }, values: [1, 1, 1, 1], enemy: [4] });
  cover("doom-weaver");
  assert.equal(MK.canReroll(run).error, "不能重掷。");
  assert.equal(MK.vanish(run).error, "这张牌不会消失。");
  expectWin(run, ["(", 0, "+", 1, ")", "*", "(", 2, "+", 3, ")"]);
  assert.equal(run.screen, "upgrade");
  const stuck = newRun("doom-weaver", { values: [1, 1, 1, 1], enemy: [6] });
  assert.equal(MK.giveUp(stuck).ok, true);
  assert.equal(stuck.outcome, "loss");
  assert.equal(stuck.screen, "end");
  assert.equal(stuck.historyFights[0].result, "loss");
  assert.equal(stuck.fight, null);
});

test("leaf piercer rerolls only the player dice and must be defeated twice", () => {
  const run = newRun("leaf-piercer", {
    rolls: [face(6), face(2), face(2), face(2)],
    values: [2, 2, 2],
    enemy: [6]
  });
  cover("leaf-piercer");
  const enemy = run.fight.enemyDice.slice();
  const base = run.fight.enemyBase;
  lay(run, [0, "*", 1, "+", 2]);
  const stop = stubRandom([face(2), face(2), face(2)]);
  let first;
  try { first = MK.commitSolve(run); }
  finally { stop(); }
  assert.equal(first.phase, 2);
  assert.equal(run.screen, "fight");
  assert.equal(run.historyFights.length, 0);
  assert.deepEqual(run.fight.enemyDice, enemy);
  assert.equal(run.fight.enemyBase, base);
  assert.deepEqual(run.fight.dice.map((d) => d.value), [2, 2, 2]);
  assert.equal(run.hp, 3);
  const second = expectWin(run, [0, "*", 1, "+", 2]);
  assert.equal(second.win, true);
  assert.equal(run.historyFights[0].result, "win");
  assert.equal(run.resolution.heal, 0);
});

test("twin blades resets dispel and root bind, then the same target is fought again", () => {
  const run = newRun("twin-blades", {
    grant: { add: 1, sub: 1 },
    values: [1, 6, 2, 2],
    enemy: [4]
  });
  cover("twin-blades");
  assert.equal(MK.rootBind(run, [run.fight.dice[0].id, run.fight.dice[1].id]).ok, true);
  assert.equal(MK.dispel(run, "add", 1).ok, true);
  lay(run, ["root", "-", 2, "+", 3]);
  const enemy = run.fight.enemyDice.slice();
  const stop = stubRandom([face(2), face(2), face(2), face(2)]);
  let first;
  try { first = MK.commitSolve(run); }
  finally { stop(); }
  assert.equal(first.phase, 2);
  assert.equal(run.fight.root, null);
  assert.equal(run.fight.rows.add.boxes[1].dispelled, false);
  assert.deepEqual(run.fight.enemyDice, enemy);
  assert.deepEqual(run.fight.dice.map((d) => d.value), [2, 2, 2, 2]);
  const second = expectWin(run, ["(", 0, "+", 1, ")", "-", "(", 2, "-", 3, ")"]);
  assert.equal(second.win, true);
});

test("level 1 offers one of two, level 2 keeps that order, and the boss is last", () => {
  const run = MK.createRun("base", "easy", () => 0);
  assert.equal(run.fight.cardId, "silent-knight");
  assert.equal(run.fight.level, 1);
  assert.equal(run.fight.enemyDice.length, 1);
  assert.deepEqual(run.middle, ["the-grey", "clockwork-fiend", "river-guard", "forest-titan", "flameborn", "wrought-ape"]);
  assert.equal(run.bossId, "cerulean-sorcerer");
  function beat(values, enemy, expr, upgrade) {
    const fight = run.fight;
    assert.equal(fight.dice.length, values.length, fight.cardId);
    fight.dice.forEach((d, i) => { d.value = values[i]; });
    fight.enemyDice = enemy.slice();
    fight.enemyBase = enemy.length === 1 ? enemy[0] : enemy[0] * 10 + enemy[1];
    const res = expectWin(run, expr);
    assert.equal(res.win, true, fight.cardId);
    const up = MK.chooseUpgrade(run, upgrade);
    assert.equal(up.ok, true, (up.error || "") + " after " + fight.cardId);
  }
  beat([1, 1, 2, 1], [4], ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"], { type: "ops" });
  assert.deepEqual(run.choice, ["the-grey", "clockwork-fiend"]);
  assert.equal(MK.selectChoice(run, "flameborn").ok, false);
  MK.selectChoice(run, "the-grey");
  assert.equal(run.fight.cardId, "the-grey");
  assert.equal(run.fight.level, 1);
  assert.equal(run.fight.enemyDice.length, 1);
  assert.deepEqual(run.level2, ["clockwork-fiend"]);
  beat([1, 1, 2, 1], [4], ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"], { type: "ops" });
  assert.deepEqual(run.choice, ["river-guard", "forest-titan"]);
  MK.selectChoice(run, "forest-titan");
  assert.deepEqual(run.level2, ["river-guard", "clockwork-fiend"]);
  assert.equal(run.fight.level, 1);
  beat([6, 3, 2, 1], [5], [0, "/", 1, "+", 2, "+", 3], { type: "body" });
  assert.deepEqual(run.choice, ["flameborn", "wrought-ape"]);
  MK.selectChoice(run, "flameborn");
  assert.equal(run.fight.enemyDice.length, 1);
  assert.equal(run.fight.dice.length, 3);
  assert.equal(run.fight.stolen, 1);
  assert.deepEqual(run.level2, ["wrought-ape", "river-guard", "clockwork-fiend"]);
  beat([3, 2, 2], [4], [0, "*", 1, "-", 2], { type: "body" });
  assert.equal(run.screen, "fight");
  assert.equal(run.fight.cardId, "wrought-ape");
  assert.equal(run.fight.level, 2);
  assert.equal(run.fight.enemyDice.length, 2);
  beat([6, 6, 6, 3], [3, 4], [0, "*", 1, "-", 2, "/", 3], { type: "body" });
  assert.equal(run.fight.cardId, "river-guard");
  assert.equal(run.fight.level, 2);
  assert.equal(run.fight.dice.length, 3);
  beat([6, 5, 4], [2, 6], [0, "*", 1, "-", 2], { type: "body" });
  assert.equal(run.fight.cardId, "clockwork-fiend");
  assert.equal(run.fight.level, 2);
  beat([6, 5, 4], [1, 5], [0, "+", 1, "+", 2], { type: "ops" });
  assert.equal(run.fight.cardId, "cerulean-sorcerer");
  assert.equal(run.fight.level, 2);
  assert.equal(run.fight.enemyDice.length, 2);
  assert.equal(run.bossId, null);
  assert.equal(run.fight.dice.length, 2);
  beat([6, 6], [1, 2], [0, "+", 1], { type: "die" });
  assert.equal(run.outcome, "win");
  assert.equal(run.screen, "end");
  assert.equal(run.historyFights.length, 8);
  assert.ok(run.historyFights.every((row) => row.result === "win"));
  assert.equal(run.historyFights[0].cardId, "silent-knight");
  assert.equal(run.historyFights[0].level, 1);
  assert.equal(run.historyFights[7].cardId, "cerulean-sorcerer");
  assert.equal(run.historyFights[7].level, 2);
  assert.equal(run.diceCount, 5);
});

test("abandon and loss are recorded, and an open run round-trips without a seed", () => {
  const left = newRun("silent-knight", { values: [1, 1, 2, 1], enemy: [4] });
  lay(left, [0, "+", 1]);
  assert.equal(MK.abandon(left).ok, true);
  assert.equal(left.outcome, "abandon");
  assert.equal(left.historyFights[0].result, "abandon");
  assert.equal(left.historyFights[0].name, "Silent Knight");
  assert.equal(left.fight, null);
  const lost = newRun("silent-knight");
  MK.giveUp(lost);
  assert.equal(lost.outcome, "loss");
  assert.equal(lost.historyFights[0].result, "loss");
  const open = newRun("silent-knight", { values: [1, 1, 2, 1], enemy: [4] });
  lay(open, ["(", 0, "+", 1, ")"]);
  const raw = JSON.stringify(open);
  const copy = JSON.parse(raw);
  assert.equal(copy.seed, undefined);
  assert.equal(Object.hasOwn(copy, "seed"), false);
  assert.equal(copy.v, 1);
  assert.deepEqual(copy.fight.dice.map((d) => d.value), [1, 1, 2, 1]);
  assert.equal(copy.fight.expr.length, 5);
  assert.equal(copy.fight.cardId, "silent-knight");
  assert.equal(copy.hp, open.hp);
  assert.equal(copy.outcome, null);
});

test("an exponent drag does not rewrite a confirmed step", () => {
  const run = newRun("the-grey", { values: [2, 3, 1, 4], enemy: [8] });
  lay(run, [0, "+", 1]);
  assert.equal(MK.commitStep(run).value, 5);
  const refused = MK.setExponent(run, run.fight.dice[0].id, "mul");
  assert.equal(refused.ok, false);
  assert.match(refused.error, /确认过的步骤/);
  assert.equal(run.fight.steps[0].text, "2 + 3");
  assert.equal(run.fight.steps[0].value, 5);
  assert.equal(run.fight.steps[0].tokens[0].exp, undefined);
  assert.equal(MK.evalTokens(run.fight.steps[0].tokens).value, 5);
  assert.deepEqual(MK.placedCubes(run.fight).add, [0]);
  assert.equal(run.fight.exponents.mul, undefined);
  assert.equal(MK.setExponent(run, run.fight.dice[3].id, "mul").ok, true);
  assert.equal(run.fight.steps[0].tokens[0].exp, undefined);
  assert.equal(MK.evalTokens(run.fight.steps[0].tokens).value, 5);
  lay(run, [3]);
  assert.equal(MK.commitStep(run).value, 64);
  assert.equal(run.fight.steps[1].text, "4^3");
  assert.equal(run.fight.steps[1].exponent, true);
  assert.equal(run.fight.steps[0].value, 5);
  assert.deepEqual(MK.placedCubes(run.fight).add, [0]);
  assert.deepEqual(MK.placedCubes(run.fight).mul, []);
  assert.equal(MK.rowExponentCommitted(run.fight, "mul"), true);
  assert.equal(MK.rowExponentCommitted(run.fight, "add"), false);
  const again = MK.setExponent(run, run.fight.dice[2].id, "mul");
  assert.equal(again.ok, false);
  assert.equal(run.fight.steps[1].value, 64);
  assert.equal(run.fight.steps[1].tokens[0].exp, 3);
  assert.equal(run.fight.exponents.mul, run.fight.dice[3].id);

  const same = newRun("the-grey", { grant: { add: 1 }, values: [2, 2, 2, 1], enemy: [6] });
  lay(same, [0, "+", 1]);
  assert.equal(MK.commitStep(same).value, 4);
  assert.equal(MK.setExponent(same, same.fight.dice[0].id, "add").ok, false);
  assert.equal(same.fight.steps[0].text, "2 + 2");
  assert.equal(MK.evalTokens(same.fight.steps[0].tokens).value, 4);
  assert.deepEqual(MK.placedCubes(same.fight).add, [0]);
  lay(same, [2, "+", 3]);
  assert.equal(MK.commitStep(same).value, 3);
  assert.deepEqual(MK.placedCubes(same.fight).add, [0, 1]);

  const hard = newRun("the-grey", {
    difficulty: "hard",
    grant: { mul: 1 },
    values: [2, 3, 1, 4],
    enemy: [8]
  });
  assert.equal(hard.fight.rows.mul.boxes[0].enchanted, true);
  assert.equal(hard.fight.rows.mul.boxes[1].enchanted, false);
  lay(hard, [1, "+", 2]);
  assert.equal(MK.commitStep(hard).value, 4);
  assert.equal(MK.setExponent(hard, hard.fight.dice[1].id, "mul").ok, false);
  assert.deepEqual(MK.placedCubes(hard.fight).add, [0]);
  assert.equal(MK.setExponent(hard, hard.fight.dice[0].id, "mul").ok, true);
  lay(hard, [0]);
  assert.equal(MK.commitStep(hard).value, 8);
  assert.equal(hard.fight.steps[1].text, "2^3");
  assert.deepEqual(MK.placedCubes(hard.fight).add, [0]);
  assert.deepEqual(MK.placedCubes(hard.fight).mul, []);
  assert.equal(MK.insertSaved(hard, 1).ok, true);
  assert.equal(MK.insertOp(hard, "*").ok, true);
  assert.equal(MK.insertSaved(hard, 0).ok, true);
  assert.equal(MK.commitStep(hard).value, 32);
  assert.equal(hard.fight.rows.mul.boxes[0].enchanted, true);
  assert.deepEqual(MK.placedCubes(hard.fight).mul, [0]);
  assert.equal(MK.insertSaved(hard, 2).ok, true);
  assert.equal(MK.insertOp(hard, "*").ok, true);
  assert.equal(MK.insertDie(hard, hard.fight.dice[3].id).ok, true);
  assert.equal(MK.commitStep(hard).error, opErr("mul"));
  assert.deepEqual(MK.placedCubes(hard.fight).add, [0]);
  assert.deepEqual(MK.placedCubes(hard.fight).mul, [0]);
  assert.equal(hard.hp, hard.playerHearts);
});

test("cerulean removes one tucked column from every operator", () => {
  const run = MK.createRun("base", "easy", () => 0);
  function tuck(cardId, nextId) {
    run.screen = "upgrade";
    run.resolution = {
      cardId: cardId,
      heal: 0, diePenalty: 0, cubePenalty: 0,
      unusedDice: 0, unusedCubes: 0, hp: run.hp
    };
    run.fight = null;
    run.outcome = null;
    run.choice = null;
    run.tier = "l1";
    run.middle = [nextId];
    run.level2 = [];
    run.bossId = null;
  }
  const stop = stubRandom([
    face(1), face(1), face(1), face(1), face(1),
    face(1), face(1), face(1), face(1), face(1)
  ]);
  try {
    tuck("the-grey", "clockwork-fiend");
    assert.equal(MK.chooseUpgrade(run, { type: "ops" }).ok, true);
    tuck("clockwork-fiend", "cerulean-sorcerer");
    assert.equal(MK.chooseUpgrade(run, { type: "ops" }).ok, true);
  } finally { stop(); }
  assert.equal(run.fight.cardId, "cerulean-sorcerer");
  Cards.OPS.forEach((op) => {
    assert.equal(run.ops[op].boxes.length, 3, op);
    assert.equal(run.fight.rows[op].boxes.length, 3, op);
  });
  assert.equal(run.ops.sub.boxes[1].inheritedBlock, true);
  assert.equal(run.ops.mul.boxes[1].inheritedBlock, false);
  assert.equal(run.ops.mul.boxes[2].inheritedBlock, true);
  assert.equal(run.ops.sub.boxes[2].inheritedBlock, false);
  const hp = run.hp;
  const stop2 = stubRandom([face(2)]);
  let res;
  try { res = MK.reroll(run, [run.fight.dice[0].id], 0); }
  finally { stop2(); }
  assert.equal(res.ok, true, res.error);
  assert.equal(run.hp, hp - 1);
  Cards.OPS.forEach((op) => {
    assert.equal(run.ops[op].boxes.length, 2, op);
    assert.equal(run.fight.rows[op].boxes.length, 2, op);
  });
  assert.equal(run.ops.mul.boxes[1].inheritedBlock, true);
  assert.equal(!!run.ops.sub.boxes[1].inheritedBlock, false);
  assert.equal(!!run.ops.sub.boxes[0].inheritedBlock, false);
  const tucked = run.upgrades.filter((item) => item.type === "ops");
  assert.deepEqual(tucked.map((item) => item.cardId), ["clockwork-fiend"]);
});

test("the nice one can block a left box and leave the right one open", () => {
  const run = newRun("the-nice-one", { grant: { sub: 1, add: 1 }, rolls: [face(2)] });
  assert.equal(run.fight.rows.add.boxes[0].blocked, false);
  assert.equal(run.fight.rows.add.boxes[1].blocked, true);
  assert.equal(MK.placeNiceCube(run, "add", 1).error, "这一格不能放红方块。");
  assert.equal(run.fight.rows.add.boxes[1].blocked, true);
  assert.equal(MK.placeNiceCube(run, "sub", 0).ok, true);
  assert.equal(run.fight.rows.sub.boxes[0].blocked, true);
  assert.equal(run.fight.rows.sub.boxes[1].blocked, false);
  assert.equal(run.fight.rows.add.boxes[0].blocked, false);
  assert.equal(run.fight.niceLeft, 2);
});

test("a heart and a cube are refused together when the cube is at the cap", () => {
  function quiet(run) {
    run.tier = "l2";
    run.middle = [];
    run.level2 = [];
    run.bossId = null;
    run.choice = null;
  }
  const under = newRun("doom-weaver", {
    cubes: 6,
    grant: { add: 1 },
    values: [1, 1, 2, 1],
    enemy: [5]
  });
  const hp = under.hp;
  expectWin(under, ["(", 0, "+", 1, ")", "*", 2, "+", 3]);
  quiet(under);
  assert.equal(MK.chooseUpgrade(under, { type: "body" }).ok, true);
  assert.equal(under.hp, hp + 1);
  assert.equal(under.actionCubes, 7);
  const capped = newRun("doom-weaver", {
    cubes: 7,
    grant: { add: 1 },
    values: [1, 1, 2, 1],
    enemy: [5]
  });
  const hp2 = capped.hp;
  expectWin(capped, ["(", 0, "+", 1, ")", "*", 2, "+", 3]);
  quiet(capped);
  assert.equal(MK.chooseUpgrade(capped, { type: "body" }).error, "行动方块已经到上限。");
  assert.equal(capped.hp, hp2);
  assert.equal(capped.actionCubes, 7);
  assert.equal(capped.screen, "upgrade");
  assert.equal(capped.upgrades.some((item) => item.type === "body"), false);
});

test("a right-side reward adds one column on every row with no cap of 7", () => {
  const run = newRun("silent-knight", { values: [1, 1, 2, 1], enemy: [4] });
  expectWin(run, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  Cards.OPS.forEach((op) => {
    while (run.ops[op].boxes.length < 7) run.ops[op].boxes.push({ enchanted: false, inheritedBlock: false });
  });
  run.tier = "l2";
  run.middle = [];
  run.level2 = ["the-grey"];
  run.bossId = null;
  const stop = stubRandom([face(1), face(1), face(1), face(1), face(1), face(1)]);
  try { assert.equal(MK.chooseUpgrade(run, { type: "ops" }).ok, true); }
  finally { stop(); }
  Cards.OPS.forEach((op) => {
    assert.equal(run.ops[op].boxes.length, 8, op);
    assert.equal(run.fight.rows[op].boxes.length, 8, op);
  });

  const uneven = newRun("silent-knight", { values: [1, 1, 2, 1], enemy: [4] });
  expectWin(uneven, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  Cards.OPS.forEach((op) => {
    const target = op === "add" ? 7 : 6;
    while (uneven.ops[op].boxes.length < target) uneven.ops[op].boxes.push({ enchanted: false, inheritedBlock: false });
  });
  uneven.tier = "l2";
  uneven.middle = [];
  uneven.level2 = [];
  uneven.bossId = null;
  assert.equal(MK.chooseUpgrade(uneven, { type: "ops" }).ok, true);
  assert.equal(uneven.ops.add.boxes.length, 8);
  ["sub", "mul", "div"].forEach((op) => assert.equal(uneven.ops[op].boxes.length, 7, op));
});

test("unused-die healing cannot pass the current life cap", () => {
  const full = newRun("silent-knight", {
    dice: 6,
    values: [1, 1, 2, 1, 6, 5],
    enemy: [4]
  });
  assert.equal(MK.maxHp(full), 3);
  assert.equal(full.hp, 3);
  expectWin(full, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  assert.equal(full.resolution.unusedDice, 2);
  assert.equal(full.resolution.heal, 0);
  assert.equal(full.hp, 3);

  const short = newRun("silent-knight", {
    dice: 6,
    hp: 2,
    values: [1, 1, 2, 1, 6, 5],
    enemy: [4]
  });
  expectWin(short, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  assert.equal(short.resolution.unusedDice, 2);
  assert.equal(short.resolution.heal, 1);
  assert.equal(short.hp, 3);

  const raised = newRun("the-grey", {
    dice: 6,
    hp: 1,
    values: [1, 1, 2, 1, 6, 5],
    enemy: [4],
    rolls: [face(4), face(1), face(1), face(2), face(1), face(6), face(5)]
  });
  expectWin(raised, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  assert.equal(raised.resolution.heal, 2);
  assert.equal(raised.hp, 3);
  raised.tier = "l1";
  raised.middle = ["silent-knight"];
  raised.level2 = [];
  raised.bossId = null;
  const stop = stubRandom([
    face(4), face(1), face(1), face(2), face(1), face(6), face(5)
  ]);
  try { assert.equal(MK.chooseUpgrade(raised, { type: "body" }).ok, true); }
  finally { stop(); }
  assert.equal(raised.hp, 4);
  assert.equal(MK.maxHp(raised), 4);
  assert.equal(raised.fight.cardId, "silent-knight");
  assert.equal(raised.fight.dice.length, 6);
  raised.hp = 3;
  raised.fight.dice.forEach((d, i) => { d.value = [1, 1, 2, 1, 6, 5][i]; });
  raised.fight.enemyDice = [4];
  raised.fight.enemyBase = 4;
  expectWin(raised, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  assert.equal(raised.resolution.unusedDice, 2);
  assert.equal(raised.resolution.heal, 1);
  assert.equal(raised.hp, 4);
  assert.equal(MK.maxHp(raised), 4);
});

test("settlement preview is the life change a win applies", () => {
  const run = newRun("the-grey", { values: [1, 1, 2, 1, 3], enemy: [4], hp: 1, dice: 5 });
  lay(run, ["(", 0, "+", 1, ")", "*", "(", 2, "/", 3, ")"]);
  const check = MK.validate(run);
  assert.equal(check.ok, true, check.error);
  const preview = MK.settlePreview(run, check);
  const before = run.hp;
  assert.equal(MK.commitSolve(run).ok, true);
  assert.equal(run.resolution.heal, preview.heal);
  assert.equal(run.resolution.diePenalty, preview.diePenalty);
  assert.equal(run.resolution.cubePenalty, preview.cubePenalty);
  assert.equal(run.resolution.unusedDice, preview.unusedDice);
  assert.equal(run.hp, preview.hp);
  assert.equal(run.hp, before + preview.heal - preview.diePenalty - preview.cubePenalty);
  assert.equal(preview.heal, 1);
});

test("open boxes skip a cube already placed and one reserved by the step being written", () => {
  const run = newRun("silent-knight", { values: [1, 1, 2, 1], enemy: [9] });
  assert.equal(MK.openBoxCount(run.fight, "add"), 1);
  lay(run, [0, "+", 1]);
  assert.equal(MK.openBoxCount(run.fight, "add", run.fight.expr), 0);
  assert.equal(MK.openBoxCount(run.fight, "sub", run.fight.expr), 1);
  assert.equal(MK.commitStep(run).value, 2);
  assert.equal(MK.openBoxCount(run.fight, "add"), 0);
  assert.equal(MK.openBoxCount(run.fight, "sub"), 1);
});

test("an open pause freezes the run clock", () => {
  const run = { startedAt: 1000, pausedMs: 1500, pausedAt: null };
  assert.equal(MK.elapsedMs(run, 5000), 2500);
  run.pausedAt = 4000;
  assert.equal(MK.elapsedMs(run, 5000), 1500);
  assert.equal(MK.elapsedMs(run, 9000), 1500);
});

test("every named enemy is covered by a behavior test", () => {
  const missing = Cards.CARDS.filter((c) => !covered.has(c.id)).map((c) => c.id);
  assert.deepEqual(missing, []);
});

test("a push to main runs the full regression before it can publish", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, "../package.json"), "utf8"));
  const hook = fs.readFileSync(path.join(__dirname, "../.githooks/pre-push"), "utf8");
  assert.match(pkg.scripts.test, /test\/rules\.test\.js/);
  assert.match(pkg.scripts.test, /test\/browser-rules\.test\.js/);
  assert.match(pkg.scripts.test, /test\/ui-interactions\.test\.js/);
  assert.match(pkg.scripts.prepare, /core\.hooksPath/);
  assert.match(pkg.scripts.prepare, /\.githooks/);
  assert.match(hook, /npm test/);
  assert.match(hook, /refs\/heads\/main/);
  assert.match(hook, /matrixjoeq\/mathknight/);
  assert.doesNotMatch(hook, /npm test\s*\|\|/);
  assert.doesNotMatch(hook, /--no-verify/);
});
