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
  function applyDisruptReduction(targetScore, rawNextScore, shieldCount) {
    const clampedRaw = clampScore(rawNextScore);
    const rawLoss = Math.max(0, targetScore - clampedRaw);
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
      nextScore: clampedRaw,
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

    // --- GUARD / UTILITY (Self) ---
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
        setTrap: true,
        detail: `${actor.score} + 1 = ${actor.score + 1} & Mirror Trap set`,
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
  ];

  const CARD_BY_ID = Object.fromEntries(CARDS.map((c) => [c.id, c]));

  OpDeck.Cards = {
    CARDS,
    CARD_BY_ID,
    clampScore,
    applyDisruptReduction,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
