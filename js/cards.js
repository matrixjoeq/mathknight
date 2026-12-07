/* Math Knight + Spellblade card data.
   Blocks are read off the printed cards: each row is + − × ÷.
   crosses = red X symbols on that row (left of the box and inside it).
   arrow = red arrow, locks the whole row except enchanted boxes.
   Enchanted rows are the gold boxes with a blue gem. */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.MKCards = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function R(crosses, arrow) {
    return { crosses: crosses || 0, arrow: !!arrow };
  }
  function blocks(add, sub, mul, div) {
    return { add: add, sub: sub, mul: mul, div: div };
  }
  var Z = R(0, false);

  function card(c) {
    c.blocks = c.blocks || blocks(Z, Z, Z, Z);
    c.enchanted = c.enchanted || [];
    c.heart = !!c.heart;
    c.cube = !!c.cube;
    c.steal = c.steal || 0;
    c.params = c.params || {};
    return c;
  }

  var CARDS = [
    card({
      id: "silent-knight",
      name: "Silent Knight",
      file: "silent-knight.png",
      version: "base",
      elite: false,
      role: "starter",
      condition: "no-exponents",
      quote: "NO EXPONENTS ALLOWED.",
      hint: "本场不能把骰子放到指数上。"
    }),
    card({
      id: "wrought-ape",
      name: "Wrought Ape",
      file: "wrought-ape.png",
      version: "base",
      elite: false,
      role: "middle",
      cube: true,
      blocks: blocks(R(2, false), Z, Z, Z),
      condition: "unused-die-hp",
      params: { hp: 1 },
      quote: "LOSE 1HP PER UNUSED DIE. NO HEALING.",
      hint: "每剩一颗没用进算式的骰子，结算时失去 1 点生命，且不能靠剩余骰子回复。"
    }),
    card({
      id: "the-grey",
      name: "The Grey",
      file: "the-grey.png",
      version: "base",
      elite: false,
      role: "middle",
      heart: true,
      blocks: blocks(Z, R(2, false), Z, Z),
      condition: "reroll-face",
      params: { face: 6 },
      quote: "REROLL YOUR DICE WITH VALUES OF 6 TILL THERE ARE NONE.",
      hint: "掷骰后，所有 6 点会免费重掷，直到场上没有 6。"
    }),
    card({
      id: "clockwork-fiend",
      name: "Clockwork Fiend",
      file: "clockwork-fiend.png",
      version: "base",
      elite: false,
      role: "middle",
      cube: true,
      steal: 1,
      blocks: blocks(Z, Z, R(2, false), Z),
      condition: "reroll-even",
      quote: "REROLL EVEN NUMBERED DICE TILL THERE ARE NONE.",
      hint: "偶数点会免费重掷，直到全部变成奇数。对方先偷走 1 颗骰子。"
    }),
    card({
      id: "river-guard",
      name: "River Guard",
      file: "river-guard.png",
      version: "base",
      elite: false,
      role: "middle",
      heart: true,
      steal: 1,
      blocks: blocks(Z, Z, Z, R(2, false)),
      condition: "reroll-match",
      quote: "REROLL DICE THAT MATCH ENEMY DICE TILL THERE ARE NONE.",
      hint: "与敌人骰子点数相同的骰子会免费重掷，直到没有相同点数。对方偷走 1 颗骰子。"
    }),
    card({
      id: "forest-titan",
      name: "Forest Titan",
      file: "forest-titan.png",
      version: "base",
      elite: false,
      role: "middle",
      heart: true,
      cube: true,
      blocks: blocks(Z, R(2, false), R(2, false), Z),
      condition: "reroll-unique",
      quote: "REROLL REPEAT DICE TILL ALL YOUR DICE SHOW UNIQUE NUMBERS.",
      hint: "重复点数会免费重掷，直到每一颗骰子的点数都不同。"
    }),
    card({
      id: "flameborn",
      name: "Flameborn",
      file: "flameborn.png",
      version: "base",
      elite: false,
      role: "middle",
      heart: true,
      cube: true,
      steal: 1,
      blocks: blocks(R(2, false), Z, Z, R(2, false)),
      condition: "reroll-cost",
      params: { cost: 2 },
      quote: "SACRIFICE 2HP PER REROLL.",
      hint: "每次自愿重掷消耗 2 点生命，而不是 1 点。对方偷走 1 颗骰子。"
    }),
    card({
      id: "cerulean-sorcerer",
      name: "Cerulean Sorcerer",
      file: "cerulean-sorcerer.png",
      version: "base",
      elite: false,
      role: "boss",
      steal: 2,
      blocks: blocks(R(2, false), R(2, false), R(2, false), R(2, false)),
      condition: "cerulean",
      quote: "SACRIFICE 1HP AND 1 OPERATOR UPGRADE CARD TO REROLL.",
      hint: "重掷必须付出 1 点生命，并拆掉一张右侧收起的牌。拆掉的是那一列运算符格，四种运算各少一格。这张牌四种运算各被封锁两格，并偷走 2 颗骰子。"
    }),
    card({
      id: "forgotten-duellist",
      name: "Forgotten Duellist",
      file: "forgotten-duellist.png",
      version: "base",
      elite: true,
      role: "starter",
      condition: "chain",
      quote: "CHAIN CALCULATION. EACH RESULT STARTS THE NEXT EQUATION.",
      hint: "链式计算。第一步用你的骰子算出一个结果，之后每一步都必须以上一步的结果开头。不能另起一条与结果无关的算式。"
    }),
    card({
      id: "troll-king",
      name: "Troll King",
      file: "troll-king.png",
      version: "base",
      elite: true,
      role: "middle",
      cube: true,
      blocks: blocks(R(1, true), Z, R(1, false), Z),
      enchanted: ["div"],
      condition: "unused-die-hp",
      params: { hp: 2 },
      quote: "LOSE 2HP PER UNUSED DIE. NO HEALING.",
      hint: "每剩一颗没用的骰子，结算时失去 2 点生命，且不能回复。加法整行被箭封锁，乘法被叉封锁一格。除法是附魔格，封锁与指数锁定都会跳过它。"
    }),
    card({
      id: "leaf-piercer",
      name: "Leaf Piercer",
      file: "leaf-piercer.png",
      version: "base",
      elite: true,
      role: "middle",
      heart: true,
      steal: 1,
      blocks: blocks(Z, R(1, false), Z, R(1, true)),
      enchanted: ["mul"],
      condition: "two-phase",
      params: { resetSpells: false },
      quote: "DEFEAT THIS ENEMY, THEN REROLL THEIR DICE AND DEFEAT THEM AGAIN.",
      hint: "要赢两次。第一次达成后，只重掷你自己的骰子，敌人的目标数不变，再达成一次。作者说明：不要重掷敌人的骰子。"
    }),
    card({
      id: "flicker-in-the-dark",
      name: "Flicker in the Dark",
      file: "flicker-in-the-dark.png",
      version: "base",
      elite: true,
      role: "middle",
      cube: true,
      steal: 1,
      blocks: blocks(Z, R(1, false), R(1, true), Z),
      condition: "reroll-odd",
      quote: "REROLL ODD NUMBERED DICE TILL THERE ARE NONE.",
      hint: "奇数点会免费重掷，直到全部变成偶数。对方偷走 1 颗骰子。"
    }),
    card({
      id: "veiled-hunter",
      name: "Veiled Hunter",
      file: "veiled-hunter.png",
      version: "base",
      elite: true,
      role: "middle",
      heart: true,
      blocks: blocks(Z, R(1, true), R(1, false), Z),
      condition: "reroll-face",
      params: { face: 1 },
      quote: "REROLL YOUR DICE WITH VALUES OF 1 TILL THERE ARE NONE.",
      hint: "所有 1 点会免费重掷，直到场上没有 1。"
    }),
    card({
      id: "scarlet-mage",
      name: "Scarlet Mage",
      file: "scarlet-mage.png",
      version: "base",
      elite: true,
      role: "boss",
      blocks: blocks(R(2, false), R(2, false), R(2, false), R(2, false)),
      condition: "scarlet",
      quote: "ADD 100 TO THE ENEMY TARGET NUMBER.",
      hint: "目标数在两颗敌人骰子拼成的数上再加 100。四种运算各被封锁两格。"
    }),
    card({
      id: "pale-whisper",
      name: "Pale Whisper",
      file: "pale-whisper.png",
      version: "base",
      elite: true,
      role: "middle",
      heart: true,
      cube: true,
      steal: 1,
      blocks: blocks(R(2, false), Z, Z, R(2, false)),
      enchanted: ["sub"],
      condition: "vanish",
      quote: "NO REROLLS. THIS CARD VANISHES INSTEAD.",
      hint: "不能重掷。这一手若解不开，此牌消失：没有升级、没有回复，冒险继续，也不算输掉整局。"
    }),
    card({
      id: "moss-golem",
      name: "Moss Golem",
      file: "moss-golem.png",
      version: "base",
      elite: true,
      role: "middle",
      heart: true,
      cube: true,
      blocks: blocks(Z, R(2, false), R(2, false), Z),
      enchanted: ["add"],
      condition: "moss",
      quote: "PLACE THE BIGGER ENEMY DICE FIRST, THE SMALLER ONE SECOND.",
      hint: "只在第二层生效：两颗敌人骰子较大的放在左边。第一层只有一颗骰子，这个条件不生效。加法是附魔格。"
    }),
    card({
      id: "cockatrice",
      name: "Cockatrice",
      file: "cockatrice.png",
      version: "spell",
      elite: false,
      role: "starter",
      condition: "no-negative",
      quote: "YOU MAY NOT CREATE ANY NEGATIVE NUMBERS — EVEN TEMPORARILY.",
      hint: "算式的任何一步都不能出现负数，包括括号里的中间结果。"
    }),
    card({
      id: "fire-walker",
      name: "Fire Walker",
      file: "fire-walker.png",
      version: "spell",
      elite: false,
      role: "middle",
      heart: true,
      blocks: blocks(Z, Z, Z, R(1, true)),
      condition: "use-all",
      quote: "YOU MUST NOT LEAVE ANY DICE OR ACTION CUBE UNUSED.",
      hint: "必须用上每一颗骰子，也必须用上每一颗行动方块。除法整行被箭封锁。"
    }),
    card({
      id: "war-worm",
      name: "War Worm",
      file: "war-worm.png",
      version: "spell",
      elite: false,
      role: "middle",
      cube: true,
      blocks: blocks(Z, R(1, true), Z, Z),
      condition: "must-blocked",
      quote: "YOU MUST USE AT LEAST ONE OPERATOR BOX THAT IS CURRENTLY BLOCKED.",
      hint: "算式里必须用到至少一个原本被封锁的运算符。要先用 Barrier Dispel 拆掉红叉，才能使用那一格。"
    }),
    card({
      id: "kelpie",
      name: "Kelpie",
      file: "kelpie.png",
      version: "spell",
      elite: false,
      role: "middle",
      heart: true,
      blocks: blocks(Z, Z, R(1, true), Z),
      condition: "must-negative",
      quote: "YOU HAVE TO CREATE A NEGATIVE NUMBER SOMEWHERE IN YOUR EQUATION.",
      hint: "算式中必须出现一次负数（可以是中间结果），最后仍要得到正的目标数。"
    }),
    card({
      id: "uruk",
      name: "Uruk",
      file: "uruk.png",
      version: "spell",
      elite: false,
      role: "middle",
      cube: true,
      blocks: blocks(R(1, true), Z, Z, Z),
      condition: "unused-cube-hp",
      quote: "LOSE 1HP FOR EACH UNUSED ACTION CUBE THIS FIGHT. NO HEALING.",
      hint: "结算时，每剩一颗没用掉的行动方块就失去 1 点生命，且不能靠剩余骰子回复。"
    }),
    card({
      id: "doom-weaver",
      name: "Doom Weaver",
      file: "doom-weaver.png",
      version: "spell",
      elite: false,
      role: "middle",
      heart: true,
      cube: true,
      blocks: blocks(Z, R(2, false), Z, R(2, false)),
      condition: "stuck",
      quote: "NO REROLLS ALLOWED.",
      hint: "不能重掷。若这一手骰子解不开，就会卡在这张牌上。可以认输，把这一局记入战史。"
    }),
    card({
      id: "the-nice-one",
      name: "The Nice One",
      file: "the-nice-one.png",
      version: "spell",
      elite: false,
      role: "middle",
      heart: true,
      cube: true,
      blocks: blocks(R(1, false), Z, R(1, false), Z),
      condition: "nice",
      params: { cubes: 3 },
      quote: "YOU RECEIVE 3 ADDITIONAL RED CUBES. PLACE THEM WHERE YOU WISH BEFORE ROLLING ANY DICE.",
      hint: "掷出你的骰子之前，把 3 颗额外红方块放到你选定的运算符格上。附魔格会被跳过。"
    }),
    card({
      id: "magic-mirror",
      name: "Magic Mirror",
      file: "magic-mirror.png",
      version: "spell",
      elite: true,
      role: "starter",
      condition: "mirror",
      quote: "START WITH THE TARGET NUMBER. CREATE A REVERSE CHAIN CALCULATION ENDING ON ONE OF YOUR OWN DICE NUMBERS AS THE TARGET.",
      hint: "先把一颗自己的骰子换成新目标（那颗骰子不再使用）。然后从敌人的目标数开头做链式计算，最后要等于你换出去的那颗骰子的点数。"
    }),
    card({
      id: "fallen-one",
      name: "Fallen One",
      file: "fallen-one.png",
      version: "spell",
      elite: true,
      role: "middle",
      heart: true,
      blocks: blocks(Z, R(1, false), Z, R(1, true)),
      enchanted: ["mul"],
      condition: "no-enchant",
      quote: "ENCHANTED OPERATOR BOXES HAVE NO EFFECT DURING THIS FIGHT.",
      hint: "本场附魔格失效，红方块可以封住它们，使用指数也会锁住整行。"
    }),
    card({
      id: "forest-seer",
      name: "Forest Seer",
      file: "forest-seer.png",
      version: "spell",
      elite: true,
      role: "middle",
      cube: true,
      blocks: blocks(R(1, true), Z, R(1, false), Z),
      enchanted: ["sub"],
      condition: "must-root",
      quote: "YOU MUST USE ROOT BIND THIS FIGHT.",
      hint: "必须施放 Root Bind，并把开方后的结果用进算式。减法是附魔格。"
    }),
    card({
      id: "frogman",
      name: "Frogman",
      file: "frogman.png",
      version: "spell",
      elite: true,
      role: "middle",
      heart: true,
      blocks: blocks(Z, R(1, true), Z, R(1, false)),
      enchanted: ["add"],
      condition: "leave-one",
      quote: "YOU HAVE TO LEAVE AT LEAST ONE DICE OR ONE ACTION CUBE UNUSED THIS FIGHT.",
      hint: "必须至少留下一颗骰子不用，或留下一颗行动方块不用。加法是附魔格。"
    }),
    card({
      id: "the-pale",
      name: "The Pale",
      file: "the-pale.png",
      version: "spell",
      elite: true,
      role: "middle",
      heart: true,
      cube: true,
      blocks: blocks(R(2, false), Z, R(2, false), Z),
      condition: "pale",
      quote: "1HP SACRIFICE ONLY ALLOWS YOU TO REROLL ONE SINGLE DICE THIS FIGHT.",
      hint: "每付出 1 点生命，只能重掷一颗骰子。可以多次牺牲，但每一次都只动一颗。作者说明允许按生命次数重复这样做。"
    }),
    card({
      id: "shifter",
      name: "Shifter",
      file: "shifter.png",
      version: "spell",
      elite: true,
      role: "middle",
      heart: true,
      cube: true,
      blocks: blocks(Z, R(2, false), Z, R(2, false)),
      condition: "shifter",
      quote: "ADD THE TOTAL OF YOUR DICE VALUES TO THE ENEMY TARGET NUMBER.",
      hint: "把你当前所有骰子的点数加到敌人目标上，那才是要达成的数。任何重掷都会按新骰子重算目标。Dark Link 在重掷前有效，重掷后从敌人原目标重新计算。"
    }),
    card({
      id: "twin-blades",
      name: "Twin Blades",
      file: "twin-blades.png",
      version: "spell",
      elite: true,
      role: "middle",
      cube: true,
      blocks: blocks(R(1, false), Z, R(1, true), Z),
      enchanted: ["div"],
      condition: "two-phase",
      params: { resetSpells: true },
      quote: "DEFEAT THIS TARGET NUMBER, THEN REROLL YOUR OWN DICE AND DEFEAT IT AGAIN.",
      hint: "同一目标要达成两次。第二次会收回行动方块，并重置 Barrier Dispel 与 Root Bind，再重掷你的骰子。敌人目标数不变。"
    })
  ];

  var byId = {};
  CARDS.forEach(function (c) { byId[c.id] = c; });

  var PLAYERS = {
    easy: {
      hearts: 3,
      file: "page-01-card-01.png",
      exp: { add: 2, sub: 2, mul: 3, div: 4 },
      enchantedColumn: false
    },
    hard: {
      hearts: 4,
      file: "page-02-card-03.png",
      exp: { add: 2, sub: 3, mul: 3, div: 2 },
      enchantedColumn: true
    }
  };

  return {
    CARDS: CARDS,
    byId: byId,
    OPS: ["add", "sub", "mul", "div"],
    OP_CHAR: { add: "+", sub: "-", mul: "*", div: "/" },
    OP_LABEL: { add: "+", sub: "−", mul: "×", div: "÷" },
    OP_EXP: PLAYERS.easy.exp,
    PLAYERS: PLAYERS,
    playerFor: function (difficulty) {
      return difficulty === "easy" ? PLAYERS.easy : PLAYERS.hard;
    },
    LIMITS: { base: { dice: 7, cubes: 6 }, spell: { dice: 8, cubes: 7 } }
  };
});
