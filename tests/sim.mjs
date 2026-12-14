import '../src/cards.js';
import '../src/director.js';
import '../src/engine.js';
import '../src/ai.js';

const { OpDeck } = globalThis;

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

// 1. Unit tests for math helpers & cards
{
  const { isPrime, sumDigits, flipLastTwo, CARD_BY_ID } = OpDeck.Cards;
  assert(isPrime(2) && isPrime(17) && isPrime(97), 'primes should be true');
  assert(!isPrime(0) && !isPrime(1) && !isPrime(9) && !isPrime(91), 'non-primes should be false');
  assert(sumDigits(89) === 17 && sumDigits(0) === 0, 'sumDigits accuracy');
  assert(flipLastTwo(19) === 91 && flipLastTwo(129) === 192 && flipLastTwo(7) === 7, 'flipLastTwo accuracy');

  // Shield halving test
  const m = OpDeck.Engine.createMatch({ seed: 42 });
  m.players[1].score = 40;
  m.players[1].shields = 1;
  const prev = CARD_BY_ID.sub_14.preview(m.players[0], m.players[1], 'opp');
  assert(prev.opp === 33 && prev.blockedByShield === true, `Shield should halve 14 to 7 (got ${prev.opp})`);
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
  if (loserScore >= TARGET * 0.7) closeGames++;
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

