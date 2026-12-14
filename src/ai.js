(function (root) {
  'use strict';

  const OpDeck = (root.OpDeck = root.OpDeck || {});

  function clonePlayerSlim(p) {
    return {
      score: p.score,
      shields: p.shields,
      hand: p.hand.slice(),
    };
  }

  function simulatePlay(actor, opp, cardInst, target) {
    const { CARD_BY_ID } = OpDeck.Cards;
    const def = CARD_BY_ID[cardInst.id];
    const check = def.canPlay(actor, opp, target);
    if (!check.ok) return null;

    const preview = def.preview(actor, opp, target);
    const nextActor = clonePlayerSlim(actor);
    const nextOpp = clonePlayerSlim(opp);

    if (preview.self !== null && preview.self !== undefined) {
      nextActor.score = Math.max(0, preview.self);
    }
    if (preview.opp !== null && preview.opp !== undefined) {
      nextOpp.score = Math.max(0, preview.opp);
    }
    if (preview.blockedByShield && nextOpp.shields > 0) {
      nextOpp.shields -= 1;
    }
    if (preview.grantShield) {
      nextActor.shields = Math.min(2, nextActor.shields + preview.grantShield);
    }
    nextActor.hand = nextActor.hand.filter((c) => c.uid !== cardInst.uid);

    return {
      actor: nextActor,
      opp: nextOpp,
      drawBonus: preview.drawExtra ? 5.5 : 0,
      shieldBonus: preview.grantShield ? 4 : 0,
      trapBonus: preview.setTrap ? 4.5 : 0,
      auraBonus: preview.setAura ? 5.0 : 0,
    };
  }

  function evaluateBoard(actor, opp, baseActor, baseOpp, targetScore, bonus) {
    // Immediate win check
    if (actor.score >= targetScore && (actor.score > opp.score || opp.score < targetScore)) {
      return 10000 + (actor.score === targetScore ? 250 : 0) + (actor.score - opp.score);
    }

    const selfGain = actor.score - baseActor.score;
    const oppDelta = opp.score - baseOpp.score; // negative is good
    const threatWeight = opp.score >= targetScore * 0.72 ? 1.15 : 0.85;

    let score = selfGain - oppDelta * threatWeight + bonus;

    if (actor.score >= targetScore * 0.85) {
      score += 4;
    }
    if (actor.shields > baseActor.shields && actor.score > opp.score) {
      score += 3.5;
    }

    return score;
  }

  /**
   * Choose the best next single action { cardUid, target } for the AI given its current AP,
   * looking ahead up to 2 cards within the turn. Returns null if no worthwhile play exists.
   */
  function chooseNextAction(state, aiIndex) {
    const { CARD_BY_ID } = OpDeck.Cards;
    const { resolveTargetsForCard } = OpDeck.Engine;
    const actor = state.players[aiIndex];
    const opp = state.players[1 - aiIndex];
    const targetScore = state.config.targetScore;
    const ap = state.ap;

    if (ap <= 0 || actor.hand.length === 0 || state.winnerIndex !== null) {
      return null;
    }

    let bestAction = null;
    let bestValue = -Infinity;

    // Candidate 1st moves
    for (const card1 of actor.hand) {
      if (card1.cost > ap) continue;
      const def1 = CARD_BY_ID[card1.id];
      const targets1 = resolveTargetsForCard(def1);

      for (const t1 of targets1) {
        const sim1 = simulatePlay(actor, opp, card1, t1);
        if (!sim1) continue;

        const val1Only = evaluateBoard(
          sim1.actor,
          sim1.opp,
          actor,
          opp,
          targetScore,
          sim1.drawBonus + sim1.shieldBonus + sim1.trapBonus + sim1.auraBonus
        );

        // Immediate winning 1st card always wins priority
        if (val1Only >= 9000) {
          if (val1Only > bestValue) {
            bestValue = val1Only;
            bestAction = { cardUid: card1.uid, target: t1 };
          }
          continue;
        }

        let lineBest = val1Only;
        const remAp = ap - card1.cost;
        if (remAp > 0) {
          for (const card2 of sim1.actor.hand) {
            if (card2.cost > remAp) continue;
            const def2 = CARD_BY_ID[card2.id];
            const targets2 = resolveTargetsForCard(def2);
            for (const t2 of targets2) {
              const sim2 = simulatePlay(sim1.actor, sim1.opp, card2, t2);
              if (!sim2) continue;
              const val2 = evaluateBoard(
                sim2.actor,
                sim2.opp,
                actor,
                opp,
                targetScore,
                sim1.drawBonus + sim1.shieldBonus + sim1.trapBonus + sim1.auraBonus +
                  sim2.drawBonus + sim2.shieldBonus + sim2.trapBonus + sim2.auraBonus
              );
              if (val2 > lineBest) {
                lineBest = val2;
              }
            }
          }
        }

        // Tiny deterministic-friendly jitter so equal lines vary naturally
        const jitter = (state.rng() - 0.5) * 1.4;
        if (lineBest + jitter > bestValue) {
          bestValue = lineBest + jitter;
          bestAction = { cardUid: card1.uid, target: t1 };
        }
      }
    }

    // Don't play a net-harmful card just to spend AP
    if (bestValue <= 0.5) return null;
    return bestAction;
  }

  function peekIntent(state, aiIndex) {
    const savedAp = state.ap;
    const savedIndex = state.activeIndex;
    state.ap = state.config.startingAp;
    state.activeIndex = aiIndex;
    const action = chooseNextAction(state, aiIndex);
    state.ap = savedAp;
    state.activeIndex = savedIndex;

    if (!action) return null;
    const card = state.players[aiIndex].hand.find((c) => c.uid === action.cardUid);
    if (!card) return null;
    const labelMap = {
      boost: 'Boost',
      disrupt: 'Attack',
      tactic: 'Tactic',
      guard: 'Guard',
      trap: 'Trap',
      aura: 'Aura',
    };
    return {
      category: card.category,
      label: labelMap[card.category] || 'Play',
      symbol: card.symbol,
    };
  }

  OpDeck.AI = {
    chooseNextAction,
    peekIntent,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
