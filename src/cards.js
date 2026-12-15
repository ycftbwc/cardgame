(function (root) {
  'use strict';

  const OpDeck = (root.OpDeck = root.OpDeck || {});

  function clampScore(n) {
    return Math.max(0, Math.round(n));
  }

  /**
   * Apply a disruptor reduction to an opponent's score, honoring Shield charges.
   * Returns { nextScore, blockedByShield, rawLoss, actualLoss }.
   */
  function applyDisruptReduction(targetScore, rawNextScore, shieldCount, options = {}) {
    const { exposed = false, bonusDmg = 0 } = options;
    let adjustedNext = clampScore(rawNextScore) - bonusDmg;
    let rawLoss = Math.max(0, targetScore - clampScore(adjustedNext));
    if (exposed && rawLoss > 0) {
      rawLoss = Math.ceil(rawLoss * 1.5);
    }
    if (rawLoss > 0 && shieldCount > 0) {
      const halvedLoss = Math.floor(rawLoss / 2);
      return {
        nextScore: Math.max(0, targetScore - halvedLoss),
        blockedByShield: true,
        rawLoss,
        actualLoss: halvedLoss,
      };
    }
    return {
      nextScore: Math.max(0, targetScore - rawLoss),
      blockedByShield: false,
      rawLoss,
      actualLoss: rawLoss,
    };
  }

  /**
   * Every card has a fixed targetMode ('self' | 'opp' | 'board') — no target-picking prompts.
   * Keep math intuitive: arithmetic, simple %, halves, square roots, rounding, and averages.
   */
  const CARDS = [
    // --- BOOST (Self) ---
    {
      id: 'spark_3',
      name: 'Spark +3',
      symbol: '+3',
      cost: 0,
      category: 'boost',
      targetMode: 'self',
      formula: 'Free +3 (0 AP)',
      baseWeight: 6.5,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 3,
        opp: null,
        detail: `${actor.score} + 3 (0 AP) = ${actor.score + 3}`,
      }),
    },
    {
      id: 'add_4',
      name: 'Quick +4',
      symbol: '+4',
      cost: 1,
      category: 'boost',
      targetMode: 'self',
      formula: 'You + 4',
      baseWeight: 10,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 4,
        opp: null,
        detail: `${actor.score} + 4 = ${actor.score + 4}`,
      }),
    },
    {
      id: 'add_7',
      name: 'Boost +7',
      symbol: '+7',
      cost: 1,
      category: 'boost',
      targetMode: 'self',
      formula: 'You + 7',
      baseWeight: 11,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 7,
        opp: null,
        detail: `${actor.score} + 7 = ${actor.score + 7}`,
      }),
    },
    {
      id: 'add_11',
      name: 'Surge +11',
      symbol: '+11',
      cost: 1,
      category: 'boost',
      targetMode: 'self',
      formula: 'You + 11',
      baseWeight: 8,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 11,
        opp: null,
        detail: `${actor.score} + 11 = ${actor.score + 11}`,
      }),
    },
    {
      id: 'add_16',
      name: 'Power +16',
      symbol: '+16',
      cost: 2,
      category: 'boost',
      targetMode: 'self',
      formula: 'You + 16',
      baseWeight: 7,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 16,
        opp: null,
        detail: `${actor.score} + 16 = ${actor.score + 16}`,
      }),
    },
    {
      id: 'pct_25',
      name: 'Grow +25%',
      symbol: '+25%',
      cost: 1,
      category: 'boost',
      targetMode: 'self',
      formula: 'You + 25% (min +3)',
      baseWeight: 8,
      canPlay: (actor) =>
        actor.score > 0
          ? { ok: true }
          : { ok: false, reason: 'Needs score > 0', reasonKey: 'needScorePos' },
      preview: (actor) => {
        const gain = Math.max(3, Math.round(actor.score * 0.25));
        return {
          self: actor.score + gain,
          opp: null,
          detail: `${actor.score} + ${gain} (+25%) = ${actor.score + gain}`,
        };
      },
    },
    {
      id: 'mul_1_5',
      name: 'Scale ×1.5',
      symbol: '×1.5',
      cost: 2,
      category: 'boost',
      targetMode: 'self',
      formula: 'You × 1.5',
      baseWeight: 5.5,
      canPlay: (actor) =>
        actor.score > 0 ? { ok: true } : { ok: false, reason: 'Needs score > 0', reasonKey: 'needScorePos' },
      preview: (actor) => {
        const next = Math.max(actor.score + 5, Math.round(actor.score * 1.5));
        return {
          self: next,
          opp: null,
          detail: `round(${actor.score} × 1.5) = ${next}`,
        };
      },
    },
    {
      id: 'mul_2',
      name: 'Double ×2',
      symbol: '×2',
      cost: 2,
      category: 'boost',
      targetMode: 'self',
      formula: 'You × 2',
      baseWeight: 2.2,
      canPlay: (actor) =>
        actor.score > 0 ? { ok: true } : { ok: false, reason: 'Needs score > 0', reasonKey: 'needScorePos' },
      preview: (actor) => ({
        self: actor.score * 2,
        opp: null,
        detail: `${actor.score} × 2 = ${actor.score * 2}`,
      }),
    },
    {
      id: 'root_boost',
      name: 'Root +√',
      symbol: '+√x',
      cost: 1,
      category: 'boost',
      targetMode: 'self',
      formula: 'You + √You',
      baseWeight: 8,
      canPlay: (actor) =>
        actor.score > 0 ? { ok: true } : { ok: false, reason: 'Needs score > 0', reasonKey: 'needScorePos' },
      preview: (actor) => {
        const bonus = Math.round(Math.sqrt(actor.score));
        return {
          self: actor.score + bonus,
          opp: null,
          detail: `${actor.score} + √${actor.score} (≈${bonus}) = ${actor.score + bonus}`,
        };
      },
    },
    {
      id: 'round_up_10',
      name: 'Round Up',
      symbol: '⌈10⌉+4',
      cost: 1,
      category: 'boost',
      targetMode: 'self',
      formula: 'Next 10 + 4',
      baseWeight: 7.5,
      canPlay: () => ({ ok: true }),
      preview: (actor) => {
        const nextTen = actor.score % 10 === 0 ? actor.score + 10 : Math.ceil(actor.score / 10) * 10;
        const next = nextTen + 4;
        return {
          self: next,
          opp: null,
          detail: `Round ${actor.score} → ${nextTen} + 4 = ${next}`,
        };
      },
    },
    {
      id: 'even_bonus',
      name: 'Even Bonus',
      symbol: 'EVEN+12',
      cost: 1,
      category: 'boost',
      targetMode: 'self',
      formula: 'Even ? +12 : +5',
      baseWeight: 7.5,
      canPlay: () => ({ ok: true }),
      preview: (actor) => {
        const even = actor.score % 2 === 0;
        const bonus = even ? 12 : 5;
        return {
          self: actor.score + bonus,
          opp: null,
          detail: even
            ? `${actor.score} is even → +12 = ${actor.score + 12}`
            : `${actor.score} is odd → +5 = ${actor.score + 5}`,
        };
      },
    },
    {
      id: 'underdog',
      name: 'Underdog',
      symbol: '↑+13',
      cost: 1,
      category: 'boost',
      targetMode: 'self',
      formula: 'Trailing ? +13 : +6',
      baseWeight: 6.5,
      canPlay: () => ({ ok: true }),
      preview: (actor, opp) => {
        const trailing = actor.score < opp.score;
        const bonus = trailing ? 13 : 6;
        return {
          self: actor.score + bonus,
          opp: null,
          detail: trailing
            ? `Trailing → +13 = ${actor.score + 13}`
            : `Not trailing → +6 = ${actor.score + 6}`,
        };
      },
    },
    {
      id: 'empower',
      name: 'Overclock',
      symbol: '⚡+50%',
      cost: 1,
      category: 'boost',
      targetMode: 'self',
      formula: 'You +3 & next card +50%',
      baseWeight: 6.0,
      canPlay: (actor) =>
        !actor.empowered
          ? { ok: true }
          : { ok: false, reason: 'Already overclocked', reasonKey: 'alreadyEmpowered' },
      preview: (actor) => ({
        self: actor.score + 3,
        opp: null,
        setEmpowered: true,
        detail: `${actor.score} + 3 = ${actor.score + 3} & Overclock`,
      }),
    },

    // --- DISRUPT (Opponent) ---
    {
      id: 'sub_5',
      name: 'Cut −5',
      symbol: '−5',
      cost: 1,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'Foe − 5',
      baseWeight: 10,
      canPlay: (actor, opp) =>
        opp.score > 0 ? { ok: true } : { ok: false, reason: 'Foe is at 0', reasonKey: 'foeZero' },
      preview: (actor, opp) => {
        const res = applyDisruptReduction(opp.score, opp.score - 5, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          detail: res.blockedByShield
            ? `${opp.score} − 5 halved by Shield → ${res.nextScore}`
            : `${opp.score} − 5 = ${res.nextScore}`,
        };
      },
    },
    {
      id: 'sub_9',
      name: 'Strike −9',
      symbol: '−9',
      cost: 1,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'Foe − 9',
      baseWeight: 8.5,
      canPlay: (actor, opp) =>
        opp.score > 0 ? { ok: true } : { ok: false, reason: 'Foe is at 0', reasonKey: 'foeZero' },
      preview: (actor, opp) => {
        const res = applyDisruptReduction(opp.score, opp.score - 9, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          detail: res.blockedByShield
            ? `${opp.score} − 9 halved by Shield → ${res.nextScore}`
            : `${opp.score} − 9 = ${res.nextScore}`,
        };
      },
    },
    {
      id: 'sub_15',
      name: 'Crush −15',
      symbol: '−15',
      cost: 2,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'Foe − 15',
      baseWeight: 6.5,
      canPlay: (actor, opp) =>
        opp.score > 0 ? { ok: true } : { ok: false, reason: 'Foe is at 0', reasonKey: 'foeZero' },
      preview: (actor, opp) => {
        const res = applyDisruptReduction(opp.score, opp.score - 15, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          detail: res.blockedByShield
            ? `${opp.score} − 15 halved by Shield → ${res.nextScore}`
            : `${opp.score} − 15 = ${res.nextScore}`,
        };
      },
    },
    {
      id: 'tax_25',
      name: 'Tax −25%',
      symbol: '−25%',
      cost: 2,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'Foe − 25%',
      baseWeight: 6,
      canPlay: (actor, opp) =>
        opp.score >= 4 ? { ok: true } : { ok: false, reason: 'Needs foe ≥ 4', reasonKey: 'needFoe4' },
      preview: (actor, opp) => {
        const raw = Math.floor(opp.score * 0.75);
        const res = applyDisruptReduction(opp.score, raw, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          detail: res.blockedByShield
            ? `${opp.score} − 25% halved by Shield → ${res.nextScore}`
            : `${opp.score} × 0.75 = ${res.nextScore}`,
        };
      },
    },
    {
      id: 'div_2',
      name: 'Halve ÷2',
      symbol: '÷2',
      cost: 2,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'Foe ÷ 2',
      baseWeight: 3.2,
      canPlay: (actor, opp) =>
        opp.score >= 4 ? { ok: true } : { ok: false, reason: 'Needs foe ≥ 4', reasonKey: 'needFoe4' },
      preview: (actor, opp) => {
        const raw = Math.floor(opp.score / 2);
        const res = applyDisruptReduction(opp.score, raw, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          detail: res.blockedByShield
            ? `${opp.score} ÷ 2 halved by Shield → ${res.nextScore}`
            : `${opp.score} ÷ 2 = ${res.nextScore}`,
        };
      },
    },
    {
      id: 'root_drain',
      name: 'Root −√',
      symbol: '−√y',
      cost: 1,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'Foe − √Foe',
      baseWeight: 7.5,
      canPlay: (actor, opp) =>
        opp.score > 0 ? { ok: true } : { ok: false, reason: 'Foe is at 0', reasonKey: 'foeZero' },
      preview: (actor, opp) => {
        const loss = Math.round(Math.sqrt(opp.score));
        const res = applyDisruptReduction(opp.score, opp.score - loss, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          detail: res.blockedByShield
            ? `${opp.score} − √${opp.score} halved by Shield → ${res.nextScore}`
            : `${opp.score} − √${opp.score} (≈${loss}) = ${res.nextScore}`,
        };
      },
    },
    {
      id: 'expose',
      name: 'Expose −4',
      symbol: '−4 · ⌖',
      cost: 1,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'Foe −4 & +50% hit (2t)',
      baseWeight: 6.5,
      canPlay: (actor, opp) =>
        opp.score > 0 || !opp.exposed
          ? { ok: true }
          : { ok: false, reason: 'Foe already exposed', reasonKey: 'alreadyExposed' },
      preview: (actor, opp) => {
        const res = applyDisruptReduction(opp.score, opp.score - 4, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          applyExposed: 2,
          detail: `${opp.score} − 4 = ${res.nextScore} & Exposed (2t)`,
        };
      },
    },
    {
      id: 'poison_dart',
      name: 'Decay −4',
      symbol: '−4 · ☠',
      cost: 1,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'Foe −4 & −3/turn (2t)',
      baseWeight: 6.5,
      canPlay: () => ({ ok: true }),
      preview: (actor, opp) => {
        const res = applyDisruptReduction(opp.score, opp.score - 4, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          applyDecay: 2,
          detail: `${opp.score} − 4 = ${res.nextScore} & Decay −3/t (2t)`,
        };
      },
    },
    {
      id: 'shatter',
      name: 'Shatter',
      symbol: '⊘ −6',
      cost: 1,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'Break Shield/Trap & −6',
      baseWeight: 6.0,
      canPlay: (actor, opp) =>
        opp.score > 0 || opp.shields > 0 || opp.trap
          ? { ok: true }
          : { ok: false, reason: 'Foe is at 0', reasonKey: 'foeZero' },
      preview: (actor, opp) => {
        const hadDefense = opp.shields > 0 || Boolean(opp.trap);
        const dmg = hadDefense ? 10 : 6;
        const nextOpp = Math.max(0, opp.score - dmg);
        return {
          self: null,
          opp: nextOpp,
          shatterDefenses: true,
          detail: hadDefense
            ? `Shattered defense! ${opp.score} − 10 = ${nextOpp}`
            : `${opp.score} − 6 = ${nextOpp}`,
        };
      },
    },
    {
      id: 'finisher',
      name: 'Finisher',
      symbol: '≥50:−12',
      cost: 1,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'Foe ≥ 50 ? −12 : −6',
      baseWeight: 6.0,
      canPlay: (actor, opp) =>
        opp.score > 0 ? { ok: true } : { ok: false, reason: 'Foe is at 0', reasonKey: 'foeZero' },
      preview: (actor, opp) => {
        const dmg = opp.score >= 50 ? 12 : 6;
        const res = applyDisruptReduction(opp.score, opp.score - dmg, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          detail: `${opp.score} − ${dmg} = ${res.nextScore}`,
        };
      },
    },

    // --- TACTIC (Board-wide, fixed behavior) ---
    {
      id: 'steal_6',
      name: 'Steal 6',
      symbol: '+6 / −6',
      cost: 1,
      category: 'tactic',
      targetMode: 'board',
      formula: 'You +6, Foe −6',
      baseWeight: 7.5,
      canPlay: (actor, opp) =>
        opp.score > 0 ? { ok: true } : { ok: false, reason: 'Foe is at 0', reasonKey: 'foeZero' },
      preview: (actor, opp) => {
        const res = applyDisruptReduction(opp.score, opp.score - 6, opp.shields);
        return {
          self: actor.score + 6,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          detail: res.blockedByShield
            ? `You +6 (${actor.score + 6}), Foe −3 shielded (${res.nextScore})`
            : `You +6 (${actor.score + 6}), Foe −6 (${res.nextScore})`,
        };
      },
    },
    {
      id: 'arith_mean',
      name: 'Average',
      symbol: '(A+B)÷2',
      cost: 2,
      category: 'tactic',
      targetMode: 'board',
      formula: 'Both → Average',
      baseWeight: 4.5,
      canPlay: (actor, opp) =>
        Math.abs(actor.score - opp.score) >= 4
          ? { ok: true }
          : { ok: false, reason: 'Scores within 3 pts', reasonKey: 'gap3' },
      preview: (actor, opp) => {
        const m = Math.floor((actor.score + opp.score) / 2);
        return {
          self: m,
          opp: m,
          detail: `(${actor.score} + ${opp.score}) ÷ 2 = ${m} each`,
        };
      },
    },
    {
      id: 'gap_transfer',
      name: 'Catch-Up ⅓',
      symbol: '⅓ GAP',
      cost: 2,
      category: 'tactic',
      targetMode: 'board',
      formula: 'Trailer steals ⅓ gap',
      baseWeight: 4.8,
      canPlay: (actor, opp) =>
        Math.abs(actor.score - opp.score) >= 6
          ? { ok: true }
          : { ok: false, reason: 'Gap must be ≥ 6', reasonKey: 'gap6' },
      preview: (actor, opp) => {
        const shift = Math.floor(Math.abs(actor.score - opp.score) / 3);
        if (actor.score < opp.score) {
          return {
            self: actor.score + shift,
            opp: opp.score - shift,
            detail: `Steal ${shift}: ${actor.score + shift} vs ${opp.score - shift}`,
          };
        }
        return {
          self: actor.score - shift,
          opp: opp.score + shift,
          detail: `Yield ${shift}: ${actor.score - shift} vs ${opp.score + shift}`,
        };
      },
    },
    {
      id: 'both_plus_8',
      name: 'Shared +8',
      symbol: '+8 ALL',
      cost: 1,
      category: 'tactic',
      targetMode: 'board',
      formula: 'Both + 8',
      baseWeight: 6.5,
      canPlay: () => ({ ok: true }),
      preview: (actor, opp) => ({
        self: actor.score + 8,
        opp: opp.score + 8,
        detail: `Both +8 → ${actor.score + 8} vs ${opp.score + 8}`,
      }),
    },
    {
      id: 'vampiric',
      name: 'Siphon 7',
      symbol: '+5 / −7',
      cost: 2,
      category: 'tactic',
      targetMode: 'board',
      formula: 'You +5, Foe −7',
      baseWeight: 6.5,
      canPlay: (actor, opp) =>
        opp.score > 0 ? { ok: true } : { ok: false, reason: 'Foe is at 0', reasonKey: 'foeZero' },
      preview: (actor, opp) => {
        const res = applyDisruptReduction(opp.score, opp.score - 7, opp.shields);
        return {
          self: actor.score + 5,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          detail: res.blockedByShield
            ? `You +5 (${actor.score + 5}), Foe −3 shielded (${res.nextScore})`
            : `You +5 (${actor.score + 5}), Foe −7 (${res.nextScore})`,
        };
      },
    },

    // --- GUARD / UTILITY (Self) ---
    {
      id: 'mana_crystal',
      name: 'Mana Surge',
      symbol: '+1 MAX⚡',
      cost: 1,
      category: 'guard',
      targetMode: 'self',
      formula: 'You +2 & +1 Max EP (max 3)',
      baseWeight: 4.5,
      canPlay: (actor) =>
        actor.maxAp < 3
          ? { ok: true }
          : { ok: false, reason: 'Max EP limit (3)', reasonKey: 'maxApLimit' },
      preview: (actor) => ({
        self: actor.score + 2,
        opp: null,
        grantMaxAp: 1,
        detail: `${actor.score} + 2 = ${actor.score + 2} & +1 Max EP`,
      }),
    },
    {
      id: 'expand_hand',
      name: 'Expand Hand',
      symbol: '+2 · +1🃏',
      cost: 1,
      category: 'guard',
      targetMode: 'self',
      formula: 'You +2, +1 Hand Size & draw 1',
      baseWeight: 5.5,
      canPlay: (actor) =>
        actor.handTargetSize < 7
          ? { ok: true }
          : { ok: false, reason: 'Hand size max (7)', reasonKey: 'maxHandLimit' },
      preview: (actor) => ({
        self: actor.score + 2,
        opp: null,
        grantHandSize: 1,
        drawExtra: 1,
        detail: `${actor.score} + 2 = ${actor.score + 2} & +1 Hand Size`,
      }),
    },
    {
      id: 'sap_ep',
      name: 'Sap Energy',
      symbol: '−4 · −1⚡',
      cost: 1,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'Foe −4 & −1 EP next turn',
      baseWeight: 3.5,
      canPlay: (actor, opp) =>
        opp.score > 0 || opp.nextTurnApMod >= 0
          ? { ok: true }
          : { ok: false, reason: 'Foe already sapped', reasonKey: 'alreadySapped' },
      preview: (actor, opp) => {
        const res = applyDisruptReduction(opp.score, opp.score - 4, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          sapOppAp: 1,
          detail: `${opp.score} − 4 = ${res.nextScore} & Foe −1 EP next`,
        };
      },
    },
    {
      id: 'discard_foe',
      name: 'Mind Strip',
      symbol: '−3 · −1🃏',
      cost: 1,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'Foe −3 & discards 1 card',
      baseWeight: 3.5,
      canPlay: (actor, opp) =>
        opp.hand.length > 1 || opp.score > 0
          ? { ok: true }
          : { ok: false, reason: 'Foe hand too small', reasonKey: 'foeZero' },
      preview: (actor, opp) => {
        const res = applyDisruptReduction(opp.score, opp.score - 3, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          discardOpp: 1,
          detail: `${opp.score} − 3 = ${res.nextScore} & Foe discards 1`,
        };
      },
    },
    {
      id: 'raise_stakes',
      name: 'Raise Stakes',
      symbol: 'GOAL +10',
      cost: 1,
      category: 'tactic',
      targetMode: 'board',
      formula: 'Goal +8 & You +5',
      baseWeight: 2.0,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 5,
        opp: null,
        targetDelta: 8,
        detail: `Goal +8 & You +5 (${actor.score + 5})`,
      }),
    },
    {
      id: 'shorten_race',
      name: 'Shorten Race',
      symbol: 'GOAL −8',
      cost: 1,
      category: 'tactic',
      targetMode: 'board',
      formula: 'Goal −8 & You +3',
      baseWeight: 2.0,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 3,
        opp: null,
        targetDelta: -8,
        detail: `Goal −8 & You +3 (${actor.score + 3})`,
      }),
    },
    {
      id: 'barrier',
      name: 'Shield +3',
      symbol: '½ HIT',
      cost: 1,
      category: 'guard',
      targetMode: 'self',
      formula: 'You +3 & ½ next hit',
      baseWeight: 7.5,
      canPlay: (actor) =>
        actor.shields < 2
          ? { ok: true }
          : { ok: false, reason: 'Shield max (2)', reasonKey: 'shieldMax' },
      preview: (actor) => ({
        self: actor.score + 3,
        opp: null,
        grantShield: 1,
        detail: `${actor.score} + 3 = ${actor.score + 3} & +1 Shield`,
      }),
    },
    {
      id: 'cycle_4',
      name: 'Draw +4',
      symbol: '+4 · +1',
      cost: 1,
      category: 'guard',
      targetMode: 'self',
      formula: 'You +4 & draw 1',
      baseWeight: 8.5,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 4,
        opp: null,
        drawExtra: 1,
        detail: `${actor.score} + 4 = ${actor.score + 4} & draw 1 card`,
      }),
    },
    {
      id: 'energize',
      name: 'Energize',
      symbol: '+2 · +1⚡',
      cost: 1,
      category: 'guard',
      targetMode: 'self',
      formula: 'You +2 & +1 AP',
      baseWeight: 6.5,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 2,
        opp: null,
        grantAp: 1,
        detail: `${actor.score} + 2 = ${actor.score + 2} & +1 AP`,
      }),
    },
    {
      id: 'cleanse',
      name: 'Purify +5',
      symbol: '✦ +5',
      cost: 1,
      category: 'guard',
      targetMode: 'self',
      formula: 'Clear debuffs & +5',
      baseWeight: 5.5,
      canPlay: () => ({ ok: true }),
      preview: (actor) => {
        const hadDebuff = actor.decay > 0 || actor.exposed > 0;
        const gain = hadDebuff ? 8 : 5;
        return {
          self: actor.score + gain,
          opp: null,
          cleanseSelf: true,
          detail: hadDebuff
            ? `Purified! ${actor.score} + 8 = ${actor.score + 8}`
            : `${actor.score} + 5 = ${actor.score + 5}`,
        };
      },
    },

    // --- TRAP (Counter Secret) ---
    {
      id: 'mirror_trap',
      name: 'Mirror Trap',
      symbol: '↺ 50%',
      cost: 1,
      category: 'trap',
      targetMode: 'self',
      formula: 'Reflect 50% next attack',
      baseWeight: 6.5,
      canPlay: (actor) =>
        !actor.trap
          ? { ok: true }
          : { ok: false, reason: 'Trap already set', reasonKey: 'trapActive' },
      preview: (actor) => ({
        self: actor.score + 1,
        opp: null,
        setTrap: 'mirror',
        detail: `${actor.score} + 1 = ${actor.score + 1} & Mirror Trap set`,
      }),
    },
    {
      id: 'spike_trap',
      name: 'Spike Trap',
      symbol: '▲ −6',
      cost: 1,
      category: 'trap',
      targetMode: 'self',
      formula: 'If foe Boosts: Foe −6',
      baseWeight: 6.0,
      canPlay: (actor) =>
        !actor.trap
          ? { ok: true }
          : { ok: false, reason: 'Trap already set', reasonKey: 'trapActive' },
      preview: (actor) => ({
        self: actor.score + 1,
        opp: null,
        setTrap: 'spike',
        detail: `${actor.score} + 1 = ${actor.score + 1} & Spike Trap set`,
      }),
    },

    // --- AURA (3-Turn Ongoing Enchantment) ---
    {
      id: 'aura_boost',
      name: 'Momentum Aura',
      symbol: '+2 BOOST',
      cost: 1,
      category: 'aura',
      targetMode: 'self',
      formula: '3 turns: +2 to Boosts',
      baseWeight: 6.0,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 2,
        opp: null,
        setAura: { type: 'boost', turns: 3 },
        detail: `${actor.score} + 2 = ${actor.score + 2} & Boost +2 Aura (3t)`,
      }),
    },
    {
      id: 'aura_income',
      name: 'Income Aura',
      symbol: '+3/TURN',
      cost: 1,
      category: 'aura',
      targetMode: 'self',
      formula: '3 turns: +3 per turn',
      baseWeight: 6.0,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 2,
        opp: null,
        setAura: { type: 'income', turns: 3 },
        detail: `${actor.score} + 2 = ${actor.score + 2} & +3/Turn Aura (3t)`,
      }),
    },
    {
      id: 'aura_thorns',
      name: 'Thorns Aura',
      symbol: '✹ −3',
      cost: 1,
      category: 'aura',
      targetMode: 'self',
      formula: '3 turns: Attacker −3',
      baseWeight: 5.5,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 2,
        opp: null,
        setAura: { type: 'thorns', turns: 3 },
        detail: `${actor.score} + 2 = ${actor.score + 2} & Thorns −3 Aura (3t)`,
      }),
    },
    {
      id: 'aura_siphon',
      name: 'Siphon Aura',
      symbol: '◈ +2 ATK',
      cost: 1,
      category: 'aura',
      targetMode: 'self',
      formula: '3 turns: +2 on Attacks',
      baseWeight: 5.5,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 2,
        opp: null,
        setAura: { type: 'siphon', turns: 3 },
        detail: `${actor.score} + 2 = ${actor.score + 2} & Siphon +2 Aura (3t)`,
      }),
    },
  ];

  const CARD_BY_ID = Object.fromEntries(CARDS.map((c) => [c.id, c]));

  OpDeck.Cards = {
    CARDS,
    CARD_BY_ID,
    clampScore,
    applyDisruptReduction,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
