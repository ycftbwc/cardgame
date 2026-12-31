(function (root) {
  'use strict';

  const OpDeck = (root.OpDeck = root.OpDeck || {});

  // Adaptive skill: tuned to the human's persistent rating plus the live score margin.
  // level 0 = warming up against a struggling player, 3 = full sharpness.
  const SKILL_SETTINGS = [
    { blunder: 0.16, jitter: 2.4, pairChance: 0.55, mercy: 0.5 },
    { blunder: 0.09, jitter: 1.7, pairChance: 0.78, mercy: 0.3 },
    { blunder: 0.04, jitter: 1.0, pairChance: 0.92, mercy: 0 },
    { blunder: 0.015, jitter: 0.55, pairChance: 1, mercy: 0 },
  ];

  const WIN = 10000;
  const MIN_VALUE = 0.5; // below this a play is not worth making

  function getSkillState(state, aiIndex) {
    const elo = Number(state.config.profile && state.config.profile.elo);
    let level = Number.isFinite(elo) ? (elo < 1425 ? 0 : elo < 1525 ? 1 : elo < 1625 ? 2 : 3) : 1;
    const margin = state.players[1 - aiIndex].score - state.players[aiIndex].score;
    if (state.config.mode === 'ai') {
      if (margin >= 20) level += 1;
      else if (margin <= -20) level -= 1;
    }
    level = Math.max(0, Math.min(3, level));
    return { level, margin, settings: SKILL_SETTINGS[level] };
  }

  function getSkillLevel(state, aiIndex = 1) {
    return getSkillState(state, aiIndex).level;
  }

  /** Worth, in points, of everything about a player except the score itself. */
  function standing(p) {
    let v = p.shields * 4 + p.maxAp * 5.5 + p.nextTurnApMod * 4.5 + p.handTargetSize * 2.5 + p.hand.length * 2;
    if (p.trap) v += 4.5;
    if (p.aura) v += p.aura.turns * (p.aura.type === 'income' ? 2.4 : 1.7);
    if (p.empowered) v += 4.5;
    v -= p.exposed * 2.2 + p.decay * 2.6;
    return v;
  }

  /** Value of moving from `before` to the simulated state `after`, seen from player `me`. */
  function evaluate(before, after, me) {
    if (after.winnerIndex === me) return WIN + (after.exactHit ? 250 : 0);
    if (after.winnerIndex === 1 - me) return -WIN;

    const a0 = before.players[me], a1 = after.players[me];
    const o0 = before.players[1 - me], o1 = after.players[1 - me];
    const target = after.config.targetScore;
    const threat = o1.score >= target * 0.72 ? 1.15 : 0.85;

    let v = a1.score - a0.score - (o1.score - o0.score) * threat;
    v += standing(a1) - standing(a0) - (standing(o1) - standing(o0));
    v += (after.simDraws - (before.simDraws || 0)) * 3.5 + (after.ap - before.ap) * 0.5;
    if (a1.score >= target * 0.85) v += 4;

    // Moving the goal helps whoever is behind when it goes up, whoever is ahead when it goes down
    const goalDelta = target - before.config.targetScore;
    if (goalDelta > 0 && o1.score >= target * 0.65 && o1.score > a1.score) v += 6;
    if (goalDelta < 0 && a1.score >= target * 0.65 && a1.score > o1.score) v += 5;
    return v;
  }

  /** Every legal play with its value, looking one further card ahead. Best first. */
  function rankPlays(state, me, settings) {
    const { previewPlay } = OpDeck.Engine;
    const ranked = [];
    for (const card of state.players[me].hand) {
      const first = previewPlay(state, me, card.uid);
      if (!first.ok) continue;
      let value = evaluate(state, first.state, me);
      if (Math.abs(value) < WIN && (settings.pairChance >= 1 || state.rng() <= settings.pairChance)) {
        for (const next of first.state.players[me].hand) {
          const second = previewPlay(first.state, me, next.uid);
          if (second.ok) value = Math.max(value, evaluate(state, second.state, me));
        }
      }
      if (value < WIN) value += (state.rng() - 0.5) * settings.jitter;
      ranked.push({ uid: card.uid, category: card.category, value, wins: first.state.winnerIndex === me });
    }
    return ranked.sort((x, y) => y.wins - x.wins || y.value - x.value);
  }

  /** Best single play as { uid, category, value }, or null when nothing is worth playing. */
  function choosePlay(state, me) {
    const skill = getSkillState(state, me);
    const ranked = rankPlays(state, me, skill.settings);
    if (ranked.length === 0) return null;
    let chosen = ranked[0];

    if (chosen.value < WIN / 2) {
      // Human-like slips at lower levels, never on a winning line
      if (state.rng() < skill.settings.blunder) {
        chosen = ranked[Math.floor(state.rng() * Math.min(3, ranked.length))];
      }
      // Well ahead of a struggling player: build instead of piling on
      if (skill.margin <= -20 && chosen.category === 'disrupt' && state.rng() < skill.settings.mercy) {
        chosen = ranked.find((c) => c.value > MIN_VALUE && c.category !== 'disrupt') || chosen;
      }
      if (chosen.value <= MIN_VALUE) chosen = ranked[0];
    }
    return chosen.value > MIN_VALUE ? chosen : null;
  }

  /**
   * Next step of the active AI turn: { type: 'play', uid } | { type: 'snap' | 'redraw' | 'end' }.
   * The announced intent is honoured on the first play unless the card is gone, blocked,
   * or a win is on the table, so players can plan around it.
   */
  function nextStep(state, me) {
    if (state.winnerIndex !== null) return { type: 'end' };
    const actor = state.players[me];
    const opp = state.players[1 - me];
    const goal = state.config.targetScore;

    if (
      !actor.snapped &&
      state.cardsPlayedThisTurn === 0 &&
      getSkillLevel(state, me) >= 1 &&
      opp.score >= goal * 0.6 &&
      opp.score - actor.score >= 12
    ) {
      return { type: 'snap' };
    }

    const best = choosePlay(state, me);
    const intent = state.intent;
    if (
      intent &&
      intent.player === me &&
      state.cardsPlayedThisTurn === 0 &&
      !(best && best.wins) &&
      OpDeck.Engine.blockReason(state, me, intent.uid) === null
    ) {
      return { type: 'play', uid: intent.uid };
    }
    if (best) return { type: 'play', uid: best.uid };
    if (state.ap > 0 && state.redrawsLeft > 0) return { type: 'redraw' };
    return { type: 'end' };
  }

  /** Pick (and commit to) the card this player will open their next turn with. */
  function planIntent(state, me) {
    const sim = OpDeck.Engine.simClone(state);
    sim.activeIndex = me;
    sim.ap = OpDeck.Engine.turnEnergy(state, me);
    sim.cardsPlayedThisTurn = 0;
    sim.categoriesPlayedThisTurn = [];
    sim.resonanceTriggeredThisTurn = false;
    const best = choosePlay(sim, me);
    state.intent = best ? { player: me, uid: best.uid } : null;
    return state.intent;
  }

  /** The announced card instance, re-planned if it has left the hand. Null if none. */
  function currentIntentCard(state, me) {
    const find = () => state.intent && state.players[me].hand.find((c) => c.uid === state.intent.uid);
    let card = find();
    if (state.intent && !card) {
      planIntent(state, me);
      card = find();
    }
    return card || null;
  }

  OpDeck.AI = { nextStep, planIntent, currentIntentCard, getSkillLevel };
})(typeof globalThis !== 'undefined' ? globalThis : window);
