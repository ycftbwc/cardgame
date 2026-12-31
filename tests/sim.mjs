import '../src/cards.js';
import '../src/director.js';
import '../src/engine.js';
import '../src/ai.js';
import '../src/i18n.js';

const { Cards, Engine, AI, I18n } = globalThis.OpDeck;

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}
function eq(actual, expected, msg) {
  assert(actual === expected, `${msg}: expected ${expected}, got ${actual}`);
}

let uid = 0;
const inst = (id) => {
  const def = Cards.CARD_BY_ID[id];
  assert(def, `unknown card ${id}`);
  return { uid: `t${uid++}`, id, cost: def.cost, category: def.category };
};
/** Match with fixed scores/hand on the classic felt; bounty already claimed unless asked. */
function setup({ s0 = 0, s1 = 0, hand = [], ap = 3, location = 'classic', bounty = false, ...opts } = {}) {
  const m = Engine.createMatch({ seed: 42, location, ...opts });
  m.players[0].score = s0;
  m.players[1].score = s1;
  m.players[0].hand = hand.map(inst);
  m.ap = ap;
  m.bountyClaimed = !bounty;
  return m;
}
const play = (m, i = 0) => {
  const res = Engine.playCard(m, m.activeIndex, m.players[m.activeIndex].hand[i].uid);
  assert(res.ok, `play rejected: ${res.reasonKey}`);
  return res.entry;
};

// 1. Card data and translations
for (const card of Cards.CARDS) {
  assert(['self', 'opp', 'board'].includes(card.targetMode), `${card.id} needs a fixed targetMode`);
  const tr = I18n.CARD_TR[card.id];
  assert(tr && tr.name && tr.formula, `${card.id} is missing a Turkish translation`);
  // Numbers printed on the card must match in both languages (this drifted before)
  const nums = (s) => (s.replace(/%(\d+)/g, '$1%').match(/\d+(\.\d+)?/g) || []).sort().join();
  eq(nums(tr.formula), nums(card.formula), `${card.id} EN/TR numbers`);
  assert(!/[\u2300-\u23ff\u2600-\u27bf\u{1f000}-\u{1ffff}]/u.test(card.symbol + card.formula + tr.formula), `${card.id} uses a glyph most fonts lack`);
}
eq(Object.keys(I18n.CARD_TR).length, Cards.CARDS.length, 'no stale Turkish card entries');
{
  const shape = (o) => JSON.stringify(Object.keys(o).sort().map((k) =>
    o[k] && typeof o[k] === 'object' && !Array.isArray(o[k]) ? [k, shape(o[k])] : [k, typeof o[k], Array.isArray(o[k]) ? o[k].length : 0]));
  eq(shape(I18n.STRINGS.en), shape(I18n.STRINGS.tr), 'EN/TR string keys');
}

// 2. Rules
{
  let m = setup({ s1: 40, hand: ['sub_15'] });
  m.players[1].shields = 1;
  play(m);
  eq(m.players[1].score, 33, 'Shield halves 15 to 7');
  eq(m.players[1].shields, 0, 'Shield is used up');

  m = setup({ s0: 30, s1: 30, hand: ['sub_9'] });
  m.players[1].trap = 'mirror';
  play(m);
  eq(m.players[1].score, 21, 'Strike hits');
  eq(m.players[0].score, 26, 'Mirror reflects half');
  eq(m.players[1].trap, null, 'Mirror is used up');

  m = setup({ s0: 20, hand: ['add_4'] });
  m.players[1].trap = 'spike';
  play(m);
  eq(m.players[0].score, 18, 'Spike Trap costs 6');

  m = setup({ s0: 10, s1: 40, hand: ['empower', 'add_4', 'shatter'] });
  m.players[1].shields = 2;
  m.players[1].trap = 'mirror';
  play(m);
  play(m); // 13 + 4 + 2 overclock + 2 chain + 2 resonance
  eq(m.players[0].score, 23, 'Overclock, Chain and Resonance');
  play(m);
  eq(m.players[1].score, 30, 'Shatter deals 10 to a defended foe');
  assert(!m.players[1].shields && !m.players[1].trap, 'Shatter breaks defenses');
  eq(m.players[0].score, 27, 'Mega Chain');

  m = setup({ hand: ['add_4'] });
  m.players[0].aura = { type: 'boost', turns: 3 };
  play(m);
  eq(m.players[0].score, 6, 'Momentum adds 2');

  m = setup({ s0: 10 });
  m.players[0].aura = { type: 'income', turns: 1 };
  Engine.endTurn(m);
  const { ticks } = Engine.endTurn(m);
  eq(m.players[0].score, 13, 'Income pays 3');
  eq(m.players[0].aura, null, 'Aura expires');
  eq(JSON.stringify(ticks), JSON.stringify([{ player: 0, k: 'income', v: 3 }]), 'Income is reported to the UI');

  m = setup({ s0: 45, hand: ['add_7'], bounty: true });
  play(m);
  eq(m.players[0].score, 56, 'Bounty pays 4');

  m = setup({ hand: ['mana_crystal', 'expand_hand'], ap: 1 });
  assert(Engine.snapMatch(m, 0).ok && m.config.targetScore === 115 && m.ap === 2, 'Snap: goal +15, +1 EP');
  assert(!Engine.snapMatch(m, 0).ok, 'Snap works once');
  play(m);
  play(m);
  eq(m.players[0].maxAp, 3, 'Mana Surge raises max EP');
  eq(m.players[0].handTargetSize, 6, 'Expand Hand raises hand size');

  m = Engine.createMatch({ seed: 5 });
  assert(Engine.redrawHand(m, 0).ok && m.players[0].hand.length === 5, 'Redraw refreshes the hand');
  assert(!Engine.redrawHand(m, 0).ok, 'Redraw works once per turn');

  // Free cards stay playable at 0 EP, so the turn must not auto-end
  m = setup({ hand: ['spark_3', 'add_4'], ap: 0 });
  assert(Engine.hasPlayableCard(m, 0), 'A free card is still playable at 0 EP');
}

// 3. AI: skill levels, and the announced intent is kept
{
  const skill = (elo, a, b) => {
    const m = setup({ s0: a, s1: b, profile: { elo } });
    return AI.getSkillLevel(m, 1);
  };
  eq(skill(1200, 0, 0), 0, 'Low rating');
  eq(skill(1500, 0, 0), 1, 'Mid rating');
  eq(skill(1700, 0, 0), 3, 'High rating');
  eq(skill(1700, 0, 30), 2, 'Eases off when far ahead');
  eq(skill(1500, 30, 0), 2, 'Sharpens when behind');

  for (let seed = 0; seed < 60; seed++) {
    const m = Engine.createMatch({ seed });
    const intent = AI.planIntent(m, 1);
    if (!intent) continue;
    Engine.endTurn(m);
    if (Engine.blockReason(m, 1, intent.uid)) continue;
    const step = AI.nextStep(m, 1);
    assert(step.uid === intent.uid, `Axiom must open with its announced card (seed ${seed})`);
  }

  const m = setup({ s1: 10, hand: ['spark_3'], ap: 0 });
  eq(AI.nextStep(m, 0).type, 'play', 'AI uses free cards at 0 EP');
}

// 4. 500 AI-vs-AI matches: pacing, balance, and preview === result on every single play
const MATCHES = 500;
const stat = { p1: 0, exact: 0, turns: 0, leads: 0, loser: 0, close: 0, quick: 0, stalls: 0, min: Infinity, max: 0, plays: 0, snaps: 0, redraws: 0 };
for (let i = 0; i < MATCHES; i++) {
  const m = Engine.createMatch({ seed: 1000 + i, targetScore: 100 });
  for (let guard = 0; m.winnerIndex === null; guard++) {
    assert(guard < 1500, `Match ${i} never finished`);
    const me = m.activeIndex;
    const step = AI.nextStep(m, me);
    if (step.type === 'play') {
      const pre = Engine.previewPlay(m, me, step.uid);
      const res = Engine.playCard(m, me, step.uid);
      assert(pre.ok && res.ok, `Illegal AI play: ${res.reasonKey}`);
      eq(pre.entry.scoresAfter.join(), res.entry.scoresAfter.join(), `Preview of ${res.entry.cardId}`);
      assert(res.entry.scoresAfter.every((s) => Number.isInteger(s) && s >= 0), 'Scores stay whole and >= 0');
      stat.plays++;
    } else if (step.type === 'snap') {
      assert(Engine.snapMatch(m, me).ok, 'Illegal snap');
      stat.snaps++;
    } else if (step.type === 'redraw') {
      assert(Engine.redrawHand(m, me).ok, 'Illegal redraw');
      stat.redraws++;
    } else {
      Engine.endTurn(m);
    }
  }
  const loser = m.players[1 - m.winnerIndex].score;
  stat.p1 += m.winnerIndex === 0;
  stat.exact += m.exactHit;
  stat.turns += m.turn;
  stat.leads += m.leadChanges;
  stat.loser += loser;
  stat.close += loser >= m.config.targetScore * 0.7;
  stat.quick += m.turn < 6;
  stat.stalls += m.turn > 25;
  stat.min = Math.min(stat.min, m.turn);
  stat.max = Math.max(stat.max, m.turn);
}
const avg = (n) => +(n / MATCHES).toFixed(3);
const summary = {
  matches: MATCHES,
  p1WinRate: avg(stat.p1),
  avgTurns: avg(stat.turns),
  turnRange: `${stat.min}-${stat.max}`,
  avgLoserScore: avg(stat.loser),
  avgLeadChanges: avg(stat.leads),
  closeGameRate: avg(stat.close),
  under6Turns: stat.quick,
  over25Turns: stat.stalls,
  exactHits: stat.exact,
  playsPerMatch: avg(stat.plays),
  snapsPerMatch: avg(stat.snaps),
  redrawsPerMatch: avg(stat.redraws),
};
console.log(JSON.stringify(summary, null, 2));

assert(summary.p1WinRate >= 0.42 && summary.p1WinRate <= 0.58, `Unbalanced: ${summary.p1WinRate}`);
assert(summary.avgTurns >= 7.5 && summary.avgTurns <= 16, `avgTurns ${summary.avgTurns}`);
assert(summary.over25Turns === 0, `Stalled matches: ${summary.over25Turns}`);
assert(summary.closeGameRate >= 0.7, `closeGameRate ${summary.closeGameRate}`);
assert(summary.avgLeadChanges >= 4, `avgLeadChanges ${summary.avgLeadChanges}`);
