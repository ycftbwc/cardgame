(function (root) {
  'use strict';

  const OpDeck = (root.OpDeck = root.OpDeck || {});

  function isPrime(n) {
    if (n < 2 || !Number.isInteger(n)) return false;
    if (n === 2) return true;
    if (n % 2 === 0) return false;
    const limit = Math.floor(Math.sqrt(n));
    for (let i = 3; i <= limit; i += 2) {
      if (n % i === 0) return false;
    }
    return true;
  }

  function sumDigits(n) {
    let v = Math.abs(Math.trunc(n));
    let s = 0;
    while (v > 0) {
      s += v % 10;
      v = Math.floor(v / 10);
    }
    return s;
  }

  function flipLastTwo(n) {
    const v = Math.max(0, Math.trunc(n));
    if (v < 10) return v;
    const prefix = Math.floor(v / 100) * 100;
    const tail = v % 100;
    const tens = Math.floor(tail / 10);
    const ones = tail % 10;
    return prefix + ones * 10 + tens;
  }

  function clampScore(n) {
    return Math.max(0, Math.round(n));
  }

  /**
   * Apply a disruptor reduction to an opponent's score, honoring Barrier shields.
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
   * Card categories:
   * - boost: targets actor (self)
   * - disrupt: targets opponent
   * - tactic: dual-target ('self' | 'opp') or board-wide ('board')
   * - guard: utility / defense targeting self
   */
  const CARDS = [
    // --- BOOST ---
    {
      id: 'add_6',
      name: '+5 Shift',
      cost: 1,
      category: 'boost',
      targetMode: 'self',
      formula: 'x + 5',
      shortHint: 'Reliable climb & digit setup',
      baseWeight: 12,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 5,
        opp: null,
        detail: `${actor.score} + 5 = ${actor.score + 5}`,
      }),
    },
    {
      id: 'add_11',
      name: '+9 Leap',
      cost: 1,
      category: 'boost',
      targetMode: 'self',
      formula: 'x + 9',
      shortHint: 'Efficient mid-tempo gain',
      baseWeight: 9,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 9,
        opp: null,
        detail: `${actor.score} + 9 = ${actor.score + 9}`,
      }),
    },
    {
      id: 'add_18',
      name: '+15 Surge',
      cost: 2,
      category: 'boost',
      targetMode: 'self',
      formula: 'x + 15',
      shortHint: 'Heavy unconditional burst',
      baseWeight: 7,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 15,
        opp: null,
        detail: `${actor.score} + 15 = ${actor.score + 15}`,
      }),
    },
    {
      id: 'mul_1_5',
      name: '×1.5 Scale',
      cost: 2,
      category: 'boost',
      targetMode: 'self',
      formula: 'round(x × 1.5)',
      shortHint: 'Scales sharply past 30 pts',
      baseWeight: 5.5,
      canPlay: (actor) =>
        actor.score > 0 ? { ok: true } : { ok: false, reason: 'Requires score > 0' },
      preview: (actor) => {
        const next = Math.max(actor.score + 4, Math.round(actor.score * 1.5));
        return {
          self: next,
          opp: null,
          detail: `round(${actor.score} × 1.5) = ${next}`,
        };
      },
    },
    {
      id: 'mul_2',
      name: '×2 Double',
      cost: 2,
      category: 'boost',
      targetMode: 'self',
      formula: 'x × 2',
      shortHint: 'Rare finisher or comeback',
      baseWeight: 2.2,
      canPlay: (actor) =>
        actor.score > 0 ? { ok: true } : { ok: false, reason: 'Requires score > 0' },
      preview: (actor) => ({
        self: actor.score * 2,
        opp: null,
        detail: `${actor.score} × 2 = ${actor.score * 2}`,
      }),
    },
    {
      id: 'root_boost',
      name: '+√x Root',
      cost: 1,
      category: 'boost',
      targetMode: 'self',
      formula: 'x + round(√x)',
      shortHint: 'Steady square-root bonus',
      baseWeight: 8,
      canPlay: (actor) =>
        actor.score > 0 ? { ok: true } : { ok: false, reason: 'Requires score > 0' },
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
      id: 'log_surge',
      name: 'Log₂ Surge',
      cost: 1,
      category: 'boost',
      targetMode: 'self',
      formula: 'x + 2⌊log₂(x+1)⌋',
      shortHint: '+2 to +14 scaling by magnitude',
      baseWeight: 7.5,
      canPlay: () => ({ ok: true }),
      preview: (actor) => {
        const bonus = 2 * Math.floor(Math.log2(actor.score + 1));
        return {
          self: actor.score + bonus,
          opp: null,
          detail: `${actor.score} + 2×${bonus / 2} = ${actor.score + bonus}`,
        };
      },
    },
    {
      id: 'even_factorial',
      name: 'Even 4!−6',
      cost: 2,
      category: 'boost',
      targetMode: 'self',
      formula: 'even ? +18 : +5',
      shortHint: 'Setup an even score for +18 (4!−6)',
      baseWeight: 6,
      canPlay: () => ({ ok: true }),
      preview: (actor) => {
        const even = actor.score % 2 === 0;
        const bonus = even ? 18 : 5;
        return {
          self: actor.score + bonus,
          opp: null,
          detail: even
            ? `${actor.score} is even → +18 = ${actor.score + 18}`
            : `${actor.score} is odd → +5 = ${actor.score + 5}`,
        };
      },
    },
    {
      id: 'prime_pulse',
      name: 'Prime +15',
      cost: 1,
      category: 'boost',
      targetMode: 'self',
      formula: 'prime ? +15 : +4',
      shortHint: 'Big payoff when your score is prime',
      baseWeight: 6.5,
      canPlay: () => ({ ok: true }),
      preview: (actor) => {
        const p = isPrime(actor.score);
        const bonus = p ? 15 : 4;
        return {
          self: actor.score + bonus,
          opp: null,
          detail: p
            ? `${actor.score} is prime → +15 = ${actor.score + 15}`
            : `${actor.score} not prime → +4 = ${actor.score + 4}`,
        };
      },
    },
    {
      id: 'unit_double',
      name: 'Ones +4',
      cost: 1,
      category: 'boost',
      targetMode: 'self',
      formula: 'x + (x mod 10) + 4',
      shortHint: 'Rewards ending your score in 7–9',
      baseWeight: 7,
      canPlay: (actor) =>
        actor.score % 10 > 0
          ? { ok: true }
          : { ok: false, reason: 'Ones digit is 0' },
      preview: (actor) => {
        const ones = actor.score % 10;
        const bonus = ones + 4;
        return {
          self: actor.score + bonus,
          opp: null,
          detail: `${actor.score} + ${ones} + 4 = ${actor.score + bonus}`,
        };
      },
    },
    {
      id: 'digit_sum',
      name: 'Digit Sum',
      cost: 1,
      category: 'tactic',
      targetMode: 'dual',
      formula: 'x ± Σdigits(x)',
      shortHint: 'Add digit sum to you, or subtract from foe',
      baseWeight: 7.5,
      canPlay: (actor, opp, chosenTarget) => {
        if (chosenTarget === 'opp' && opp.score === 0) {
          return { ok: false, reason: 'Opponent is already at 0' };
        }
        return { ok: true };
      },
      preview: (actor, opp, chosenTarget) => {
        if (chosenTarget === 'opp') {
          const sd = sumDigits(opp.score);
          const res = applyDisruptReduction(opp.score, opp.score - sd, opp.shields);
          return {
            self: null,
            opp: res.nextScore,
            blockedByShield: res.blockedByShield,
            detail: res.blockedByShield
              ? `${opp.score} − Σ(${sd}) halved by Barrier → ${res.nextScore}`
              : `${opp.score} − Σ(${sd}) = ${res.nextScore}`,
          };
        }
        const sd = sumDigits(actor.score);
        return {
          self: actor.score + sd,
          opp: null,
          detail: `${actor.score} + Σ(${sd}) = ${actor.score + sd}`,
        };
      },
    },

    // --- DISRUPT ---
    {
      id: 'sub_7',
      name: '−7 Cut',
      cost: 1,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'max(0, y − 7)',
      shortHint: 'Cheap chip damage & digit break',
      baseWeight: 10,
      canPlay: (actor, opp) =>
        opp.score > 0 ? { ok: true } : { ok: false, reason: 'Opponent is at 0' },
      preview: (actor, opp) => {
        const res = applyDisruptReduction(opp.score, opp.score - 7, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          detail: res.blockedByShield
            ? `${opp.score} − 7 halved by Barrier → ${res.nextScore}`
            : `max(0, ${opp.score} − 7) = ${res.nextScore}`,
        };
      },
    },
    {
      id: 'sub_14',
      name: '−14 Break',
      cost: 2,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'max(0, y − 14)',
      shortHint: 'Direct heavy setback',
      baseWeight: 6.5,
      canPlay: (actor, opp) =>
        opp.score > 0 ? { ok: true } : { ok: false, reason: 'Opponent is at 0' },
      preview: (actor, opp) => {
        const res = applyDisruptReduction(opp.score, opp.score - 14, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          detail: res.blockedByShield
            ? `${opp.score} − 14 halved by Barrier → ${res.nextScore}`
            : `max(0, ${opp.score} − 14) = ${res.nextScore}`,
        };
      },
    },
    {
      id: 'div_2',
      name: '÷2 Halve',
      cost: 2,
      category: 'disrupt',
      targetMode: 'opp',
      formula: '⌊y / 2⌋',
      shortHint: 'Crushes runaway leads',
      baseWeight: 3.2,
      canPlay: (actor, opp) =>
        opp.score >= 4 ? { ok: true } : { ok: false, reason: 'Requires opponent ≥ 4' },
      preview: (actor, opp) => {
        const raw = Math.floor(opp.score / 2);
        const res = applyDisruptReduction(opp.score, raw, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          detail: res.blockedByShield
            ? `⌊${opp.score}/2⌋ halved by Barrier → ${res.nextScore}`
            : `⌊${opp.score} / 2⌋ = ${res.nextScore}`,
        };
      },
    },
    {
      id: 'tax_25',
      name: '−25% Tax',
      cost: 2,
      category: 'disrupt',
      targetMode: 'opp',
      formula: '⌊y × 0.75⌋',
      shortHint: 'Proportional late-game check',
      baseWeight: 5.5,
      canPlay: (actor, opp) =>
        opp.score >= 4 ? { ok: true } : { ok: false, reason: 'Requires opponent ≥ 4' },
      preview: (actor, opp) => {
        const raw = Math.floor(opp.score * 0.75);
        const res = applyDisruptReduction(opp.score, raw, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          detail: res.blockedByShield
            ? `⌊${opp.score}×0.75⌋ halved by Barrier → ${res.nextScore}`
            : `⌊${opp.score} × 0.75⌋ = ${res.nextScore}`,
        };
      },
    },
    {
      id: 'root_drain',
      name: '−√y Drain',
      cost: 1,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'y − round(√y)',
      shortHint: 'Efficient 1-AP percentage chip',
      baseWeight: 7.5,
      canPlay: (actor, opp) =>
        opp.score > 0 ? { ok: true } : { ok: false, reason: 'Opponent is at 0' },
      preview: (actor, opp) => {
        const loss = Math.round(Math.sqrt(opp.score));
        const res = applyDisruptReduction(opp.score, opp.score - loss, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          detail: res.blockedByShield
            ? `${opp.score} − √${opp.score} halved by Barrier → ${res.nextScore}`
            : `${opp.score} − √${opp.score} (≈${loss}) = ${res.nextScore}`,
        };
      },
    },
    {
      id: 'mod10_strip',
      name: 'Mod 10 Strip',
      cost: 1,
      category: 'disrupt',
      targetMode: 'opp',
      formula: 'y − (y mod 10)',
      shortHint: 'Snipes high ones digits & Prime setups',
      baseWeight: 7,
      canPlay: (actor, opp) =>
        opp.score % 10 > 0
          ? { ok: true }
          : { ok: false, reason: 'Opponent ones digit is 0' },
      preview: (actor, opp) => {
        const rem = opp.score % 10;
        const res = applyDisruptReduction(opp.score, opp.score - rem, opp.shields);
        return {
          self: null,
          opp: res.nextScore,
          blockedByShield: res.blockedByShield,
          detail: res.blockedByShield
            ? `${opp.score} − (${opp.score} mod 10) halved by Barrier → ${res.nextScore}`
            : `${opp.score} − ${rem} = ${res.nextScore}`,
        };
      },
    },

    // --- TACTIC ---
    {
      id: 'nudge_5',
      name: '±5 Nudge',
      cost: 1,
      category: 'tactic',
      targetMode: 'dual',
      formula: 'x + 5 or y − 5',
      shortHint: 'Hit a prime, even, or spoil foe setup',
      baseWeight: 10,
      canPlay: (actor, opp, chosenTarget) => {
        if (chosenTarget === 'opp' && opp.score === 0) {
          return { ok: false, reason: 'Opponent is at 0' };
        }
        return { ok: true };
      },
      preview: (actor, opp, chosenTarget) => {
        if (chosenTarget === 'opp') {
          const res = applyDisruptReduction(opp.score, opp.score - 5, opp.shields);
          return {
            self: null,
            opp: res.nextScore,
            blockedByShield: res.blockedByShield,
            detail: res.blockedByShield
              ? `${opp.score} − 5 halved by Barrier → ${res.nextScore}`
              : `${opp.score} − 5 = ${res.nextScore}`,
          };
        }
        return {
          self: actor.score + 5,
          opp: null,
          detail: `${actor.score} + 5 = ${actor.score + 5}`,
        };
      },
    },
    {
      id: 'rev_digits',
      name: 'Flip Last 2',
      cost: 2,
      category: 'tactic',
      targetMode: 'dual',
      formula: 'swap tens ↔ ones',
      shortHint: 'Turn 19→91 on self, or 81→18 on foe',
      baseWeight: 4.5,
      canPlay: (actor, opp, chosenTarget) => {
        if (chosenTarget === 'self') {
          return actor.score >= 10
            ? { ok: true }
            : { ok: false, reason: 'Requires your score ≥ 10' };
        }
        if (chosenTarget === 'opp') {
          return opp.score >= 10
            ? { ok: true }
            : { ok: false, reason: 'Requires opponent ≥ 10' };
        }
        return actor.score >= 10 || opp.score >= 10
          ? { ok: true }
          : { ok: false, reason: 'Requires a score ≥ 10' };
      },
      preview: (actor, opp, chosenTarget) => {
        if (chosenTarget === 'opp') {
          const flipped = flipLastTwo(opp.score);
          if (flipped < opp.score) {
            const res = applyDisruptReduction(opp.score, flipped, opp.shields);
            return {
              self: null,
              opp: res.nextScore,
              blockedByShield: res.blockedByShield,
              detail: res.blockedByShield
                ? `flip(${opp.score})→${flipped} halved by Barrier → ${res.nextScore}`
                : `flip(${opp.score}) = ${res.nextScore}`,
            };
          }
          return {
            self: null,
            opp: flipped,
            detail: `flip(${opp.score}) = ${flipped}`,
          };
        }
        const flipped = flipLastTwo(actor.score);
        return {
          self: flipped,
          opp: null,
          detail: `flip(${actor.score}) = ${flipped}`,
        };
      },
    },
    {
      id: 'swap_ones',
      name: 'Swap Ones',
      cost: 1,
      category: 'tactic',
      targetMode: 'board',
      formula: 'swap (x mod 10, y mod 10)',
      shortHint: 'Steal a high ones digit for combos',
      baseWeight: 6.5,
      canPlay: (actor, opp) =>
        actor.score % 10 !== opp.score % 10
          ? { ok: true }
          : { ok: false, reason: 'Ones digits are identical' },
      preview: (actor, opp) => {
        const aOnes = actor.score % 10;
        const bOnes = opp.score % 10;
        const nextSelf = actor.score - aOnes + bOnes;
        const nextOpp = opp.score - bOnes + aOnes;
        return {
          self: nextSelf,
          opp: nextOpp,
          detail: `Swap ones (${aOnes} ↔ ${bOnes}): ${nextSelf} vs ${nextOpp}`,
        };
      },
    },
    {
      id: 'arith_mean',
      name: 'Mean (A+B)/2',
      cost: 2,
      category: 'tactic',
      targetMode: 'board',
      formula: 'Both → ⌊(A + B) / 2⌋',
      shortHint: 'Equalizes the board instantly',
      baseWeight: 4.0,
      canPlay: (actor, opp) =>
        Math.abs(actor.score - opp.score) >= 4
          ? { ok: true }
          : { ok: false, reason: 'Scores already within 3 pts' },
      preview: (actor, opp) => {
        const m = Math.floor((actor.score + opp.score) / 2);
        return {
          self: m,
          opp: m,
          detail: `⌊(${actor.score} + ${opp.score}) / 2⌋ = ${m} each`,
        };
      },
    },
    {
      id: 'gap_transfer',
      name: 'Gap Steal ⅓',
      cost: 2,
      category: 'tactic',
      targetMode: 'board',
      formula: 'transfer ⌊|A−B|/3⌋',
      shortHint: 'Transfers ⅓ of the gap from leader to trailer',
      baseWeight: 4.5,
      canPlay: (actor, opp) =>
        Math.abs(actor.score - opp.score) >= 6
          ? { ok: true }
          : { ok: false, reason: 'Gap must be ≥ 6 pts' },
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
          detail: `Leader yields ${shift}: ${actor.score - shift} vs ${opp.score + shift}`,
        };
      },
    },

    // --- GUARD / UTILITY ---
    {
      id: 'barrier',
      name: '|x| Barrier',
      cost: 1,
      category: 'guard',
      targetMode: 'self',
      formula: '+3 & ½ next hit',
      shortHint: 'Halves next Disruptor loss (max 2 stacks)',
      baseWeight: 7,
      canPlay: (actor) =>
        actor.shields < 2
          ? { ok: true }
          : { ok: false, reason: 'Barrier already at max (2)' },
      preview: (actor) => ({
        self: actor.score + 3,
        opp: null,
        grantShield: 1,
        detail: `${actor.score} + 3 = ${actor.score + 3} & +1 Barrier`,
      }),
    },
    {
      id: 'cycle_4',
      name: 'Cycle +4',
      cost: 1,
      category: 'guard',
      targetMode: 'self',
      formula: 'x + 4 & draw +1',
      shortHint: 'Gain +4 and immediately draw a card',
      baseWeight: 8,
      canPlay: () => ({ ok: true }),
      preview: (actor) => ({
        self: actor.score + 4,
        opp: null,
        drawExtra: 1,
        detail: `${actor.score} + 4 = ${actor.score + 4} & draw 1 card`,
      }),
    },
  ];

  const CARD_BY_ID = Object.fromEntries(CARDS.map((c) => [c.id, c]));

  OpDeck.Cards = {
    CARDS,
    CARD_BY_ID,
    isPrime,
    sumDigits,
    flipLastTwo,
    clampScore,
    applyDisruptReduction,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
