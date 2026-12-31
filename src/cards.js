(function (root) {
  'use strict';

  const OpDeck = (root.OpDeck = root.OpDeck || {});

  /**
   * Card definitions. Every card has one fixed targetMode ('self' | 'opp' | 'board').
   *
   * play(actor, opp) returns the card's *raw* result, before table modifiers:
   *   self / opp  next scores (omit when untouched)
   *   eq          the arithmetic, written with symbols only so it needs no translation
   *   ...effects  shield, trap, aura, empower, expose, decay, ap, maxAp, handSize,
   *               sapAp, discard, goal, draw, cleanse, shatter, pierce (ignores Shield)
   * Shields, Overclock, Exposed, traps, chains and so on are applied in one place: engine.js.
   *
   * Symbols stick to glyphs every system font has. Rare ones (skulls, card emoji) force a slow
   * font search on the main thread and may render as empty boxes, so `icon` uses the SVG sprite.
   */
  const add = (a, n) => ({ self: a + n, eq: `${a} + ${n} = ${a + n}` });
  const cut = (b, n) => {
    const next = Math.max(0, b - n);
    return { opp: next, eq: `${b} − ${n} ${b >= n ? '=' : '→'} ${next}` };
  };

  const needScore = (actor) => (actor.score > 0 ? null : 'needScorePos');
  const foeHasScore = (actor, opp) => (opp.score > 0 ? null : 'foeZero');
  const foeHas4 = (actor, opp) => (opp.score >= 4 ? null : 'needFoe4');
  const noTrap = (actor) => (actor.trap ? 'trapActive' : null);

  const CARDS = [
    // --- BOOST ---
    { id: 'spark_3', name: 'Spark', symbol: '+3', cost: 0, category: 'boost', targetMode: 'self', formula: 'Free: You + 3', baseWeight: 6.5,
      play: (a) => add(a.score, 3) },
    { id: 'add_4', name: 'Quick', symbol: '+4', cost: 1, category: 'boost', targetMode: 'self', formula: 'You + 4', baseWeight: 10,
      play: (a) => add(a.score, 4) },
    { id: 'add_7', name: 'Boost', symbol: '+7', cost: 1, category: 'boost', targetMode: 'self', formula: 'You + 7', baseWeight: 11,
      play: (a) => add(a.score, 7) },
    { id: 'add_11', name: 'Surge', symbol: '+11', cost: 1, category: 'boost', targetMode: 'self', formula: 'You + 11', baseWeight: 8,
      play: (a) => add(a.score, 11) },
    { id: 'add_16', name: 'Power', symbol: '+16', cost: 2, category: 'boost', targetMode: 'self', formula: 'You + 16', baseWeight: 7,
      play: (a) => add(a.score, 16) },
    { id: 'pct_25', name: 'Grow', symbol: '+25%', cost: 1, category: 'boost', targetMode: 'self', formula: 'You + 25% (at least 3)', baseWeight: 8,
      blocked: needScore,
      play: (a) => add(a.score, Math.max(3, Math.round(a.score * 0.25))) },
    { id: 'mul_1_5', name: 'Scale', symbol: '×1.5', cost: 2, category: 'boost', targetMode: 'self', formula: 'You × 1.5 (at least +5)', baseWeight: 5.5,
      blocked: needScore,
      play: (a) => {
        const next = Math.max(a.score + 5, Math.round(a.score * 1.5));
        return { self: next, eq: `${a.score} × 1.5 → ${next}` };
      } },
    { id: 'mul_2', name: 'Double', symbol: '×2', cost: 2, category: 'boost', targetMode: 'self', formula: 'You × 2', baseWeight: 2.2,
      blocked: needScore,
      play: (a) => ({ self: a.score * 2, eq: `${a.score} × 2 = ${a.score * 2}` }) },
    { id: 'root_boost', name: 'Root Up', symbol: '+√', cost: 1, category: 'boost', targetMode: 'self', formula: 'You + √You', baseWeight: 8,
      blocked: needScore,
      play: (a) => {
        const next = a.score + Math.round(Math.sqrt(a.score));
        return { self: next, eq: `${a.score} + √${a.score} → ${next}` };
      } },
    { id: 'round_up_10', name: 'Round Up', symbol: '→10 +4', cost: 1, category: 'boost', targetMode: 'self', formula: 'Up to next 10, then + 4', baseWeight: 7.5,
      play: (a) => {
        const ten = (Math.floor(a.score / 10) + 1) * 10;
        return { self: ten + 4, eq: `${a.score} → ${ten} + 4 = ${ten + 4}` };
      } },
    { id: 'even_bonus', name: 'Even Bonus', symbol: '+12 / +5', cost: 1, category: 'boost', targetMode: 'self', formula: 'Even: + 12, odd: + 5', baseWeight: 7.5,
      play: (a) => add(a.score, a.score % 2 === 0 ? 12 : 5) },
    { id: 'underdog', name: 'Underdog', symbol: '+6 / +13', cost: 1, category: 'boost', targetMode: 'self', formula: '+ 6, or + 13 if behind', baseWeight: 6.5,
      play: (a, o) => add(a.score, a.score < o.score ? 13 : 6) },
    { id: 'empower', name: 'Overclock', symbol: '+3', icon: 'bolt', cost: 1, category: 'boost', targetMode: 'self', formula: 'You + 3, next card +50%', baseWeight: 6,
      blocked: (a) => (a.empowered ? 'alreadyEmpowered' : null),
      play: (a) => ({ ...add(a.score, 3), empower: true }) },

    // --- ATTACK ---
    { id: 'sub_5', name: 'Cut', symbol: '−5', cost: 1, category: 'disrupt', targetMode: 'opp', formula: 'Foe − 5', baseWeight: 10,
      blocked: foeHasScore, play: (a, o) => cut(o.score, 5) },
    { id: 'sub_9', name: 'Strike', symbol: '−9', cost: 1, category: 'disrupt', targetMode: 'opp', formula: 'Foe − 9', baseWeight: 8.5,
      blocked: foeHasScore, play: (a, o) => cut(o.score, 9) },
    { id: 'sub_15', name: 'Crush', symbol: '−15', cost: 2, category: 'disrupt', targetMode: 'opp', formula: 'Foe − 15', baseWeight: 6.5,
      blocked: foeHasScore, play: (a, o) => cut(o.score, 15) },
    { id: 'tax_25', name: 'Tax', symbol: '−25%', cost: 2, category: 'disrupt', targetMode: 'opp', formula: 'Foe − 25%', baseWeight: 6,
      blocked: foeHas4,
      play: (a, o) => cut(o.score, o.score - Math.floor(o.score * 0.75)) },
    { id: 'div_2', name: 'Halve', symbol: '÷2', cost: 2, category: 'disrupt', targetMode: 'opp', formula: 'Foe ÷ 2', baseWeight: 3.2,
      blocked: foeHas4,
      play: (a, o) => {
        const next = Math.floor(o.score / 2);
        return { opp: next, eq: `${o.score} ÷ 2 ${o.score % 2 ? '→' : '='} ${next}` };
      } },
    { id: 'root_drain', name: 'Root Down', symbol: '−√', cost: 1, category: 'disrupt', targetMode: 'opp', formula: 'Foe − √Foe', baseWeight: 7.5,
      blocked: foeHasScore,
      play: (a, o) => {
        const next = o.score - Math.round(Math.sqrt(o.score));
        return { opp: next, eq: `${o.score} − √${o.score} → ${next}` };
      } },
    { id: 'expose', name: 'Expose', symbol: '−4', icon: 'target', cost: 1, category: 'disrupt', targetMode: 'opp', formula: 'Foe − 4, takes +50% (2 turns)', baseWeight: 6.5,
      blocked: (a, o) => (o.score <= 0 && o.exposed ? 'alreadyExposed' : null),
      play: (a, o) => ({ ...cut(o.score, 4), expose: 2 }) },
    { id: 'poison_dart', name: 'Decay', symbol: '−4', icon: 'drop', cost: 1, category: 'disrupt', targetMode: 'opp', formula: 'Foe − 4, 2 turns of − 3', baseWeight: 6.5,
      play: (a, o) => ({ ...cut(o.score, 4), decay: 2 }) },
    { id: 'shatter', name: 'Shatter', symbol: '−6', icon: 'break', cost: 1, category: 'disrupt', targetMode: 'opp', formula: '− 6, or − 10 and break Shield/Trap', baseWeight: 6,
      blocked: (a, o) => (o.score > 0 || o.shields > 0 || o.trap ? null : 'foeZero'),
      play: (a, o) => ({ ...cut(o.score, o.shields > 0 || o.trap ? 10 : 6), shatter: true }) },
    { id: 'finisher', name: 'Finisher', symbol: '−6 / −12', cost: 1, category: 'disrupt', targetMode: 'opp', formula: 'Foe − 6, or − 12 at 50+', baseWeight: 6,
      blocked: foeHasScore, play: (a, o) => cut(o.score, o.score >= 50 ? 12 : 6) },
    { id: 'sap_ep', name: 'Sap Energy', symbol: '−4', icon: 'bolt', cost: 1, category: 'disrupt', targetMode: 'opp', formula: 'Foe − 4 and − 1 EP next turn', baseWeight: 3.5,
      blocked: (a, o) => (o.score <= 0 && o.nextTurnApMod < 0 ? 'alreadySapped' : null),
      play: (a, o) => ({ ...cut(o.score, 4), sapAp: 1 }) },
    { id: 'discard_foe', name: 'Mind Strip', symbol: '−3', icon: 'cards', cost: 1, category: 'disrupt', targetMode: 'opp', formula: 'Foe − 3, discards 1 card', baseWeight: 3.5,
      blocked: (a, o) => (o.score <= 0 && o.hand.length < 2 ? 'foeZero' : null),
      play: (a, o) => ({ ...cut(o.score, 3), discard: 1 }) },

    // --- TACTIC (both sides) ---
    { id: 'steal_6', name: 'Steal', symbol: '+6 / −6', cost: 1, category: 'tactic', targetMode: 'board', formula: 'You + 6, Foe − 6', baseWeight: 7.5,
      blocked: foeHasScore,
      play: (a, o) => {
        const s = add(a.score, 6), c = cut(o.score, 6);
        return { self: s.self, opp: c.opp, eq: `${s.eq}, ${c.eq}` };
      } },
    { id: 'vampiric', name: 'Siphon', symbol: '+7 / −9', cost: 2, category: 'tactic', targetMode: 'board', formula: 'You + 7, Foe − 9', baseWeight: 6.5,
      blocked: foeHasScore,
      play: (a, o) => {
        const s = add(a.score, 7), c = cut(o.score, 9);
        return { self: s.self, opp: c.opp, eq: `${s.eq}, ${c.eq}` };
      } },
    { id: 'arith_mean', name: 'Average', symbol: '(A+B)÷2', cost: 2, category: 'tactic', targetMode: 'board', formula: 'Both become the average', baseWeight: 4.5,
      blocked: (a, o) => (Math.abs(a.score - o.score) >= 4 ? null : 'gap3'),
      play: (a, o) => {
        const m = Math.floor((a.score + o.score) / 2);
        return { self: m, opp: m, pierce: true, eq: `(${a.score} + ${o.score}) ÷ 2 → ${m}` };
      } },
    { id: 'gap_transfer', name: 'Catch-Up', symbol: 'A−B ÷3', cost: 2, category: 'tactic', targetMode: 'board', formula: 'Trailer takes a third of the gap', baseWeight: 4.8,
      blocked: (a, o) => (Math.abs(a.score - o.score) >= 6 ? null : 'gap6'),
      play: (a, o) => {
        const gap = Math.abs(a.score - o.score);
        const shift = Math.floor(gap / 3) * (a.score < o.score ? 1 : -1);
        return { self: a.score + shift, opp: o.score - shift, pierce: true, eq: `${gap} ÷ 3 → ${Math.abs(shift)}` };
      } },
    { id: 'both_plus_8', name: 'Shared', symbol: '+8 / +8', cost: 1, category: 'tactic', targetMode: 'board', formula: 'Both + 8', baseWeight: 6.5,
      play: (a, o) => ({ self: a.score + 8, opp: o.score + 8, eq: `${a.score} + 8 = ${a.score + 8}, ${o.score} + 8 = ${o.score + 8}` }) },
    { id: 'raise_stakes', name: 'Raise Stakes', symbol: '+8', icon: 'flag', cost: 1, category: 'tactic', targetMode: 'board', formula: 'Goal + 8, You + 5', baseWeight: 2,
      play: (a) => ({ ...add(a.score, 5), goal: 8 }) },
    { id: 'shorten_race', name: 'Shorten Race', symbol: '−8', icon: 'flag', cost: 1, category: 'tactic', targetMode: 'board', formula: 'Goal − 8, You + 3', baseWeight: 2,
      play: (a) => ({ ...add(a.score, 3), goal: -8 }) },

    // --- GUARD / UTILITY ---
    { id: 'mana_crystal', name: 'Mana Surge', symbol: '+1 max', icon: 'bolt', cost: 1, category: 'guard', targetMode: 'self', formula: 'You + 2, +1 max EP (up to 3)', baseWeight: 4.5,
      blocked: (a) => (a.maxAp < 3 ? null : 'maxApLimit'),
      play: (a) => ({ ...add(a.score, 2), maxAp: 1 }) },
    { id: 'expand_hand', name: 'Expand Hand', symbol: '+1 max', icon: 'cards', cost: 1, category: 'guard', targetMode: 'self', formula: 'You + 2, bigger hand, draw 1', baseWeight: 5.5,
      blocked: (a) => (a.handTargetSize < 7 ? null : 'maxHandLimit'),
      play: (a) => ({ ...add(a.score, 2), handSize: 1, draw: 1 }) },
    { id: 'barrier', name: 'Shield', symbol: '+3', icon: 'guard', cost: 1, category: 'guard', targetMode: 'self', formula: 'You + 3, halve next hit', baseWeight: 7.5,
      blocked: (a) => (a.shields < 2 ? null : 'shieldMax'),
      play: (a) => ({ ...add(a.score, 3), shield: 1 }) },
    { id: 'cycle_4', name: 'Draw', symbol: '+4', icon: 'cards', cost: 1, category: 'guard', targetMode: 'self', formula: 'You + 4, draw 1', baseWeight: 8.5,
      play: (a) => ({ ...add(a.score, 4), draw: 1 }) },
    { id: 'energize', name: 'Energize', symbol: '+1', icon: 'bolt', cost: 1, category: 'guard', targetMode: 'self', formula: 'You + 2, + 1 EP', baseWeight: 6.5,
      play: (a) => ({ ...add(a.score, 2), ap: 1 }) },
    { id: 'cleanse', name: 'Purify', symbol: '+5', icon: 'spark', cost: 1, category: 'guard', targetMode: 'self', formula: '+ 5, or + 8 if debuffed', baseWeight: 5.5,
      play: (a) => ({ ...add(a.score, a.decay > 0 || a.exposed > 0 ? 8 : 5), cleanse: true }) },

    // --- TRAP ---
    { id: 'mirror_trap', name: 'Mirror Trap', symbol: '50%', icon: 'trap', cost: 1, category: 'trap', targetMode: 'self', formula: 'You + 1, reflect half a hit', baseWeight: 6.5,
      blocked: noTrap, play: (a) => ({ ...add(a.score, 1), trap: 'mirror' }) },
    { id: 'spike_trap', name: 'Spike Trap', symbol: '−6', icon: 'trap', cost: 1, category: 'trap', targetMode: 'self', formula: 'You + 1, foe Boost costs 6', baseWeight: 6,
      blocked: noTrap, play: (a) => ({ ...add(a.score, 1), trap: 'spike' }) },

    // --- AURA (3 turns) ---
    { id: 'aura_boost', name: 'Momentum', symbol: '+2', icon: 'boost', cost: 1, category: 'aura', targetMode: 'self', formula: '3 turns: Boosts give + 2', baseWeight: 6,
      play: (a) => ({ ...add(a.score, 2), aura: 'boost' }) },
    { id: 'aura_income', name: 'Income', symbol: '+3', icon: 'aura', cost: 1, category: 'aura', targetMode: 'self', formula: '3 turns: + 3 each turn', baseWeight: 6,
      play: (a) => ({ ...add(a.score, 2), aura: 'income' }) },
    { id: 'aura_thorns', name: 'Thorns', symbol: '−3', icon: 'aura', cost: 1, category: 'aura', targetMode: 'self', formula: '3 turns: attackers lose 3', baseWeight: 5.5,
      play: (a) => ({ ...add(a.score, 2), aura: 'thorns' }) },
    { id: 'aura_siphon', name: 'Leech', symbol: '+2', icon: 'disrupt', cost: 1, category: 'aura', targetMode: 'self', formula: '3 turns: Attacks give + 2', baseWeight: 5.5,
      play: (a) => ({ ...add(a.score, 2), aura: 'siphon' }) },
  ];

  OpDeck.Cards = {
    CARDS,
    CARD_BY_ID: Object.fromEntries(CARDS.map((c) => [c.id, c])),
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
