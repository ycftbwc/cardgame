import '../src/cards.js';
import '../src/director.js';
import '../src/engine.js';
import '../src/ai.js';
import '../src/i18n.js';

const { OpDeck } = globalThis;

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

// 1. Unit tests for math helpers & cards
{
  const { CARD_BY_ID } = OpDeck.Cards;
  // Shield halving test
  const m = OpDeck.Engine.createMatch({ seed: 42 });
  m.players[1].score = 40;
  m.players[1].shields = 1;
  const prev = CARD_BY_ID.sub_15.preview(m.players[0], m.players[1], 'opp');
  assert(prev.opp === 33 && prev.blockedByShield === true, `Shield should halve 15 to 7 (got ${prev.opp})`);

  // Fixed targetMode check (no dual target selection)
  for (const card of OpDeck.Cards.CARDS) {
    assert(
      card.targetMode === 'self' || card.targetMode === 'opp' || card.targetMode === 'board',
      `Card ${card.id} must have a fixed targetMode, got ${card.targetMode}`
    );
    assert(OpDeck.I18n.CARD_TR[card.id]?.name, `Card ${card.id} is missing a Turkish translation`);
  }

  // English/Turkish UI string parity
  const enKeys = Object.keys(OpDeck.I18n.STRINGS.en).sort();
  const trKeys = Object.keys(OpDeck.I18n.STRINGS.tr).sort();
  assert(JSON.stringify(enKeys) === JSON.stringify(trKeys), 'EN/TR i18n keys must match');

  // Adaptive AI skill levels follow the persistent rating and in-match margin
  const skillOf = (elo, p0Score, p1Score) => {
    const sm = OpDeck.Engine.createMatch({ seed: 123, profile: { elo } });
    sm.players[0].score = p0Score;
    sm.players[1].score = p1Score;
    return OpDeck.AI.getSkillLevel(sm, 1);
  };
  assert(skillOf(1200, 0, 0) === 0, 'Low-rated player should face warming-up Axiom');
  assert(skillOf(1500, 0, 0) === 1, 'Mid-rated player should face steady Axiom');
  assert(skillOf(1700, 0, 0) === 3, 'High-rated player should face expert Axiom');
  assert(skillOf(1700, 0, 30) === 2, 'Axiom should ease off while far ahead');
  assert(skillOf(1500, 30, 0) === 2, 'Axiom should sharpen while behind');

  // Redraw test
  const r = OpDeck.Engine.redrawHand(m, 0);
  assert(r.ok && m.redrawsLeft === 0 && m.players[0].hand.length === 5, 'Redraw should refresh 5 cards once');
  const r2 = OpDeck.Engine.redrawHand(m, 0);
  assert(!r2.ok, 'Second redraw in same turn must be rejected');

  // Mirror Trap reflection test
  const trapMatch = OpDeck.Engine.createMatch({ seed: 99, location: 'classic' });
  trapMatch.players[0].score = 30;
  trapMatch.players[1].score = 30;
  trapMatch.players[1].trap = 'mirror';
  trapMatch.players[0].hand = [{ uid: 't1', id: 'sub_9', name: 'Cut −9', symbol: '−9', cost: 1, category: 'disrupt', targetMode: 'opp', formula: 'Foe − 9' }];
  const trapPlay = OpDeck.Engine.playCard(trapMatch, 0, 't1', 'opp');
  assert(trapPlay.ok && trapMatch.players[1].score === 21 && trapMatch.players[0].score === 26 && !trapMatch.players[1].trap, 'Mirror Trap should reflect 4 pts back');

  // Spike Trap, Overclock, Decay, Shatter & Resonance tests
  const spikeMatch = OpDeck.Engine.createMatch({ seed: 101, location: 'classic' });
  spikeMatch.players[0].score = 20;
  spikeMatch.players[1].trap = 'spike';
  spikeMatch.players[0].hand = [{ uid: 's1', id: 'add_4', name: 'Quick +4', symbol: '+4', cost: 1, category: 'boost', targetMode: 'self', formula: 'You + 4' }];
  OpDeck.Engine.playCard(spikeMatch, 0, 's1', 'self');
  assert(spikeMatch.players[0].score === 18 && !spikeMatch.players[1].trap, `Spike Trap should deal -6 on Boost (got ${spikeMatch.players[0].score})`);

  const mechMatch = OpDeck.Engine.createMatch({ seed: 102, location: 'classic' });
  mechMatch.ap = 3;
  mechMatch.players[0].score = 10;
  mechMatch.players[1].score = 40;
  mechMatch.players[1].shields = 2;
  mechMatch.players[1].trap = 'mirror';
  mechMatch.players[0].hand = [
    { uid: 'm1', id: 'empower', name: 'Overclock', symbol: '⚡+50%', cost: 1, category: 'boost', targetMode: 'self', formula: 'You +3 & next card +50%' },
    { uid: 'm2', id: 'add_4', name: 'Quick +4', symbol: '+4', cost: 1, category: 'boost', targetMode: 'self', formula: 'You + 4' },
    { uid: 'm3', id: 'shatter', name: 'Shatter', symbol: '⊘ −6', cost: 1, category: 'disrupt', targetMode: 'opp', formula: 'Break Shield/Trap & −6' },
  ];
  OpDeck.Engine.playCard(mechMatch, 0, 'm1', 'self'); // 10 + 3 = 13, empowered
  OpDeck.Engine.playCard(mechMatch, 0, 'm2', 'self'); // 13 + 6(overclock) + 2(chain) + 2(resonance) = 23
  assert(mechMatch.players[0].score === 23 && !mechMatch.players[0].empowered, `Overclock + Chain + Resonance should reach 23 (got ${mechMatch.players[0].score})`);
  OpDeck.Engine.playCard(mechMatch, 0, 'm3', 'opp'); // Shatter breaks shields+trap, -10 on P1, +4 mega chain on P0 -> 27
  assert(mechMatch.players[1].shields === 0 && !mechMatch.players[1].trap && mechMatch.players[1].score === 30, 'Shatter should break defenses and deal 10');
  assert(mechMatch.players[0].score === 27, `Mega Chain should grant +4 (got ${mechMatch.players[0].score})`);

  // Dynamic Target, Max EP, Hand Size, and Snap tests
  const dynMatch = OpDeck.Engine.createMatch({ seed: 103, location: 'classic' });
  const snapRes = OpDeck.Engine.snapMatch(dynMatch, 0);
  assert(snapRes.ok && dynMatch.config.targetScore === 115 && dynMatch.ap === 2, 'Snap should raise Goal by +15 and grant +1 AP');
  assert(!OpDeck.Engine.snapMatch(dynMatch, 0).ok, 'Snap can only be used once per match');
  dynMatch.players[0].hand = [
    { uid: 'd1', id: 'mana_crystal', name: 'Mana Surge', symbol: '+1 MAX⚡', cost: 1, category: 'guard', targetMode: 'self', formula: 'You +2 & +1 Max EP' },
    { uid: 'd2', id: 'expand_hand', name: 'Expand Hand', symbol: '+2 · +1🃏', cost: 1, category: 'guard', targetMode: 'self', formula: 'You +2, +1 Hand Size & draw 1' },
  ];
  OpDeck.Engine.playCard(dynMatch, 0, 'd1', 'self');
  OpDeck.Engine.playCard(dynMatch, 0, 'd2', 'self');
  assert(dynMatch.players[0].maxAp === 3, `Mana Surge should raise maxAp to 3 (got ${dynMatch.players[0].maxAp})`);
  assert(dynMatch.players[0].handTargetSize === 6, `Expand Hand should raise handTargetSize to 6 (got ${dynMatch.players[0].handTargetSize})`);

  // Momentum Aura adds +2 to Boost cards
  const auraMatch = OpDeck.Engine.createMatch({ seed: 7, location: 'classic' });
  auraMatch.players[0].aura = { type: 'boost', turns: 3 };
  auraMatch.players[0].hand = [{ uid: 'a1', id: 'add_4', name: 'Quick +4', symbol: '+4', cost: 1, category: 'boost', targetMode: 'self', formula: 'You + 4' }];
  const auraPlay = OpDeck.Engine.playCard(auraMatch, 0, 'a1', 'self');
  assert(auraPlay.ok && auraMatch.players[0].score === 6, `Momentum Aura should add +2 (got ${auraMatch.players[0].score})`);

  // Income Aura ticks +3 when it becomes the owner's turn, then expires after 3 ticks
  const incomeMatch = OpDeck.Engine.createMatch({ seed: 8, location: 'classic' });
  incomeMatch.players[0].aura = { type: 'income', turns: 2 };
  incomeMatch.players[0].score = 10;
  OpDeck.Engine.endTurn(incomeMatch); // -> P2 turn, no tick for P0
  OpDeck.Engine.endTurn(incomeMatch); // -> P0 turn, tick +3
  assert(incomeMatch.players[0].score === 13, `Income Aura should tick +3 (got ${incomeMatch.players[0].score})`);
  OpDeck.Engine.endTurn(incomeMatch);
  OpDeck.Engine.endTurn(incomeMatch);
  assert(incomeMatch.players[0].aura === null, 'Income Aura should expire after its turns run out');
}

// 2. Monte Carlo 500-match simulation (AI vs AI) to measure pacing & fun metrics
const MATCHES = 500;
const TARGET = 100;
let p1Wins = 0;
let p2Wins = 0;
let exactHits = 0;
let totalTurns = 0;
let totalLeadChanges = 0;
let totalLoserScore = 0;
let quickBlowouts = 0; // < 6 turns
let stalls = 0; // > 25 turns
let closeGames = 0; // loser >= 70% of target
let minTurns = Infinity;
let maxTurns = 0;

for (let i = 0; i < MATCHES; i++) {
  const state = OpDeck.Engine.createMatch({ seed: 1000 + i, targetScore: TARGET });
  let safety = 0;

  while (state.winnerIndex === null && safety < 120) {
    safety++;
    const active = state.activeIndex;
    let steps = 0;
    while (state.winnerIndex === null && state.ap > 0 && steps < 4) {
      steps++;
      const action = OpDeck.AI.chooseNextAction(state, active);
      if (!action) break;
      const res = OpDeck.Engine.playCard(state, active, action.cardUid, action.target);
      assert(res.ok, `Play failed in sim: ${res.reason}`);
      assert(
        Number.isFinite(state.players[0].score) && Number.isFinite(state.players[1].score),
        'Scores must remain finite'
      );
      assert(
        state.players[0].score >= 0 && state.players[1].score >= 0,
        'Scores must remain >= 0'
      );
    }
    if (state.winnerIndex === null) {
      OpDeck.Engine.endTurn(state);
    }
  }

  assert(state.winnerIndex !== null, `Match ${i} did not finish within safety limit (turn ${state.turn})`);
  if (state.winnerIndex === 0) p1Wins++;
  else p2Wins++;
  if (state.exactHit) exactHits++;

  const loserScore = state.players[1 - state.winnerIndex].score;
  totalTurns += state.turn;
  totalLeadChanges += state.leadChanges;
  totalLoserScore += loserScore;
  minTurns = Math.min(minTurns, state.turn);
  maxTurns = Math.max(maxTurns, state.turn);
  if (state.turn < 6) quickBlowouts++;
  if (state.turn > 25) stalls++;
  if (loserScore >= state.config.targetScore * 0.7) closeGames++;
}

const summary = {
  matches: MATCHES,
  targetScore: TARGET,
  p1WinRate: +(p1Wins / MATCHES).toFixed(3),
  p2WinRate: +(p2Wins / MATCHES).toFixed(3),
  avgTurns: +(totalTurns / MATCHES).toFixed(2),
  minTurns,
  maxTurns,
  avgLoserScore: +(totalLoserScore / MATCHES).toFixed(1),
  avgLeadChanges: +(totalLeadChanges / MATCHES).toFixed(2),
  closeGameRate: +(closeGames / MATCHES).toFixed(3),
  quickBlowoutsUnder6Turns: quickBlowouts,
  stallsOver25Turns: stalls,
  exactHits,
};

console.log(JSON.stringify(summary, null, 2));

assert(summary.p1WinRate >= 0.40 && summary.p1WinRate <= 0.60, `Unbalanced P1 win rate: ${summary.p1WinRate}`);
assert(summary.avgTurns >= 7.5 && summary.avgTurns <= 16.0, `Unexpected avgTurns: ${summary.avgTurns}`);
assert(summary.stallsOver25Turns === 0, `Stalled matches detected: ${summary.stallsOver25Turns}`);
assert(summary.closeGameRate >= 0.70, `Close game rate too low: ${summary.closeGameRate}`);
assert(summary.avgLeadChanges >= 4.0, `Lead changes too low: ${summary.avgLeadChanges}`);

