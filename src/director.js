(function (root) {
  'use strict';

  const OpDeck = (root.OpDeck = root.OpDeck || {});

  function createRng(seed) {
    let a = (seed >>> 0) || 0x9e3779b9;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Hidden Match Director:
   * Samples cards using dynamic weighted probabilities + noise jitter so draws
   * feel authentically random while preventing dead hands, runaway blowouts,
   * and multi-turn stalemates.
   */
  function drawCardForActor({
    actor,
    opp,
    turnCount,
    targetScore,
    stagnantTurns,
    rng,
    telemetry,
  }) {
    const { CARDS } = OpDeck.Cards;
    const handIds = actor.hand.map((c) => c.id);
    const recent = actor.recentCardIds || [];
    const maxScore = Math.max(actor.score, opp.score);
    const progress = maxScore / Math.max(1, targetScore);
    const diff = actor.score - opp.score;
    const normDiff = diff / Math.max(1, targetScore);
    const trailingHard = normDiff <= -0.14;
    const trailingMild = normDiff <= -0.07 && !trailingHard;
    const leadingHard = normDiff >= 0.16;
    const leadingMild = normDiff >= 0.08 && !leadingHard;
    const earlyGame = turnCount <= 5 && progress < 0.45;
    const lateGame = progress >= 0.68 || turnCount >= 12;
    const stalled = stagnantTurns >= 3 || turnCount >= 14;
    const aheadOfPace = actor.score > turnCount * 10 && diff >= 0;

    const weights = [];
    let totalWeight = 0;

    for (const card of CARDS) {
      let w = card.baseWeight;

      // 1. Hand & anti-repeat hygiene
      const copiesInHand = handIds.filter((id) => id === card.id).length;
      if (copiesInHand >= 1) {
        w *= copiesInHand >= 2 ? 0.02 : 0.12;
      }
      if (recent.includes(card.id)) {
        w *= 0.28;
      }

      // 2. Anti-dead-hand guard
      if ((card.id === 'mul_1_5' || card.id === 'mul_2' || card.id === 'pct_25' || card.id === 'root_boost') && actor.score === 0) {
        w *= 0.03;
      }
      if ((card.id === 'sub_5' || card.id === 'sub_9' || card.id === 'sub_15' || card.id === 'root_drain' || card.id === 'steal_6' || card.id === 'vampiric' || card.id === 'finisher') && opp.score === 0) {
        w *= 0.08;
      }
      if ((card.id === 'div_2' || card.id === 'tax_25') && opp.score < 8) {
        w *= 0.06;
      }
      if (card.id === 'barrier' && actor.shields >= 2) {
        w *= 0.02;
      }
      if ((card.id === 'mirror_trap' || card.id === 'spike_trap') && actor.trap) {
        w *= 0.02;
      }
      if (card.id === 'empower' && actor.empowered) {
        w *= 0.02;
      }
      if (card.id === 'shatter' && opp.shields === 0 && !opp.trap) {
        w *= 0.45;
      }
      if (card.id === 'cleanse' && actor.decay === 0 && actor.exposed === 0) {
        w *= 0.5;
      }
      if (card.id === 'underdog' && actor.score >= opp.score) {
        w *= 0.55;
      }
      if (card.id === 'mana_crystal' && actor.maxAp >= 3) {
        w *= 0.02;
      }
      if ((card.id === 'sap_ep' || card.id === 'discard_foe') && diff > 10) {
        w *= 0.25;
      }
      if (card.id === 'expand_hand' && actor.handTargetSize >= 7) {
        w *= 0.02;
      }
      if (card.id === 'raise_stakes' && actor.score >= targetScore * 0.85 && diff > 0) {
        w *= 0.15;
      }
      if (card.id === 'shorten_race' && (diff < -10 || diff > 15)) {
        w *= 0.15;
      }
      if ((card.id === 'aura_boost' || card.id === 'aura_income' || card.id === 'aura_thorns' || card.id === 'aura_siphon') && actor.aura) {
        w *= 0.15;
      }
      if (card.id === 'arith_mean' && Math.abs(diff) < 8) {
        w *= 0.12;
      }
      if (card.id === 'gap_transfer' && Math.abs(diff) < 9) {
        w *= 0.10;
      }

      // 3. Early-game blowout guard
      if (earlyGame) {
        if (card.id === 'mul_2' || card.id === 'mul_1_5' || card.id === 'shorten_race' || card.id === 'raise_stakes') w *= 0.08;
        if (card.id === 'div_2' || card.id === 'mana_crystal' || card.id === 'expand_hand') w *= 0.25;
        if (card.id === 'add_4' || card.id === 'add_7' || card.id === 'cycle_4' || card.id === 'sub_5' || card.id === 'even_bonus') {
          w *= 1.40;
        }
      }
      if (aheadOfPace && !stalled) {
        if (card.id === 'mul_2' || card.id === 'mul_1_5' || card.id === 'add_16') {
          w *= 0.30;
        }
      }

      // 4. Symmetric rubber-band tension regulation
      if (trailingHard) {
        if (card.id === 'gap_transfer' || card.id === 'arith_mean') {
          w *= 5.5;
        } else if (card.id === 'mul_2' || card.id === 'mul_1_5' || card.id === 'div_2' || card.id === 'steal_6' || card.id === 'underdog') {
          w *= 3.0;
        } else if (card.category === 'boost' || card.category === 'disrupt') {
          w *= 1.6;
        }
        if (card.id === 'barrier') w *= 0.65;
      } else if (trailingMild) {
        if (card.id === 'gap_transfer' || card.id === 'arith_mean' || card.id === 'mul_1_5' || card.id === 'steal_6' || card.id === 'underdog') {
          w *= 2.1;
        }
      } else if (leadingHard) {
        if (card.id === 'mul_2' || card.id === 'mul_1_5' || card.id === 'sap_ep' || card.id === 'discard_foe' || card.id === 'shorten_race' || card.id === 'mana_crystal' || card.id === 'expand_hand') {
          w *= 0.1;
        }
        if (card.id === 'gap_transfer' || card.id === 'arith_mean') {
          w *= 0.1;
        }
        if (card.category === 'disrupt' && opp.score < targetScore * 0.72) {
          w *= 0.25;
        }
        if (card.category === 'guard' || card.id === 'add_4' || card.id === 'both_plus_8') {
          w *= 1.85;
        }
      } else if (leadingMild) {
        if (card.id === 'mul_2' || card.id === 'sap_ep' || card.id === 'discard_foe') w *= 0.45;
        if (card.id === 'gap_transfer') w *= 0.30;
      }

      // 5. Anti-stall escalation
      if (stalled) {
        if (card.category === 'disrupt') {
          w *= 0.50;
        } else if (card.category === 'boost') {
          w *= 1.85;
        }
        if (card.id === 'mul_1_5' || card.id === 'mul_2' || card.id === 'add_16') {
          w *= 1.45;
        }
      }

      // 6. Endgame climax protection
      if (lateGame) {
        if (opp.score >= targetScore * 0.78 && diff < 0) {
          if (card.category === 'disrupt' || card.id === 'arith_mean' || card.id === 'gap_transfer' || card.id === 'steal_6') {
            w *= 1.65;
          }
        }
        if (actor.score >= targetScore - 20 && card.cost === 1 && card.category === 'boost') {
          w *= 1.30;
        }
      }

      // 7. Subtle synergy sparking
      if (card.id === 'even_bonus' && actor.score % 2 === 0) {
        w *= 1.35;
      }
      if (card.id === 'round_up_10' && actor.score % 10 <= 4) {
        w *= 1.30;
      }

      // 8. Keep 1-AP cards flowing so 2-card combos stay common
      if (card.cost === 1) {
        const oneApCount = actor.hand.filter((c) => c.cost === 1).length;
        if (oneApCount === 0) w *= 1.65;
      }

      // 9. Stochastic jitter so draws feel like natural RNG
      const jitter = 0.72 + rng() * 0.56;
      const finalWeight = Math.max(0.01, w * jitter);
      weights.push({ card, weight: finalWeight });
      totalWeight += finalWeight;
    }

    let roll = rng() * totalWeight;
    let chosen = weights[weights.length - 1].card;
    for (const entry of weights) {
      roll -= entry.weight;
      if (roll <= 0) {
        chosen = entry.card;
        break;
      }
    }

    if (telemetry) {
      if (trailingHard && (chosen.id === 'gap_transfer' || chosen.id === 'arith_mean' || chosen.id === 'mul_2' || chosen.id === 'div_2')) {
        telemetry.comebackAssists += 1;
      }
      if (stalled && chosen.category === 'boost') {
        telemetry.stallBreaks += 1;
      }
    }

    return chosen;
  }

  OpDeck.Director = {
    createRng,
    drawCardForActor,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
