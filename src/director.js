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

  function hasSetupCard(handIds) {
    return (
      handIds.includes('nudge_5') ||
      handIds.includes('swap_ones') ||
      handIds.includes('add_6') ||
      handIds.includes('cycle_4')
    );
  }

  function hasPayoffCard(handIds) {
    return (
      handIds.includes('prime_pulse') ||
      handIds.includes('even_factorial') ||
      handIds.includes('unit_double') ||
      handIds.includes('rev_digits')
    );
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
    const { CARDS, isPrime } = OpDeck.Cards;
    const handIds = actor.hand.map((c) => c.id);
    const recent = actor.recentCardIds || [];
    const maxScore = Math.max(actor.score, opp.score);
    const progress = maxScore / Math.max(1, targetScore);
    const diff = actor.score - opp.score; // >0 leading, <0 trailing
    const normDiff = diff / Math.max(1, targetScore);
    const trailingHard = normDiff <= -0.18;
    const trailingMild = normDiff <= -0.08 && !trailingHard;
    const leadingHard = normDiff >= 0.20;
    const leadingMild = normDiff >= 0.09 && !leadingHard;
    const earlyGame = turnCount <= 5 && progress < 0.45;
    const lateGame = progress >= 0.68 || turnCount >= 12;
    const stalled = stagnantTurns >= 3 || turnCount >= 14;
    const aheadOfPace = actor.score > turnCount * 11 && diff >= 0;

    const weights = [];
    let totalWeight = 0;

    for (const card of CARDS) {
      let w = card.baseWeight;

      // 1. Hand & anti-repeat hygiene (prevents unnatural duplicates)
      const copiesInHand = handIds.filter((id) => id === card.id).length;
      if (copiesInHand >= 1) {
        w *= copiesInHand >= 2 ? 0.02 : 0.12;
      }
      if (recent.includes(card.id)) {
        w *= 0.28;
      }

      // 2. Playability / anti-dead-hand guard
      if ((card.id === 'mul_1_5' || card.id === 'mul_2' || card.id === 'root_boost') && actor.score === 0) {
        w *= 0.03;
      }
      if (card.id === 'rev_digits' && actor.score < 10 && opp.score < 10) {
        w *= 0.06;
      }
      if ((card.id === 'sub_7' || card.id === 'sub_14' || card.id === 'root_drain') && opp.score === 0) {
        w *= 0.08;
      }
      if ((card.id === 'div_2' || card.id === 'tax_25') && opp.score < 8) {
        w *= 0.06;
      }
      if (card.id === 'mod10_strip' && opp.score % 10 <= 1) {
        w *= 0.20;
      }
      if (card.id === 'unit_double' && actor.score % 10 === 0) {
        w *= 0.15;
      }
      if (card.id === 'barrier' && actor.shields >= 2) {
        w *= 0.02;
      }
      if (card.id === 'arith_mean' && Math.abs(diff) < 8) {
        w *= 0.12;
      }
      if (card.id === 'gap_transfer' && Math.abs(diff) < 9) {
        w *= 0.10;
      }

      // 3. Early-game blowout guard (keeps matches strategic past Turn 6)
      if (earlyGame) {
        if (card.id === 'mul_2' || card.id === 'mul_1_5') w *= 0.08;
        if (card.id === 'div_2') w *= 0.25;
        if (card.id === 'rev_digits' && actor.score >= 15 && actor.score % 10 >= 5) {
          w *= 0.12;
        }
        if (card.id === 'add_6' || card.id === 'add_11' || card.id === 'nudge_5' || card.id === 'cycle_4' || card.id === 'sub_7') {
          w *= 1.45;
        }
      }
      if (aheadOfPace && !stalled) {
        if (card.id === 'mul_2' || card.id === 'mul_1_5' || card.id === 'add_18') {
          w *= 0.30;
        }
      }

      // 4. Rubber-band pacing (fair symmetric tension regulation)
      if (trailingHard) {
        if (card.id === 'gap_transfer' || card.id === 'arith_mean') {
          w *= 2.8;
        } else if (card.id === 'mul_2' || card.id === 'mul_1_5' || card.id === 'div_2') {
          w *= 2.1;
        } else if (card.category === 'boost' || card.category === 'disrupt') {
          w *= 1.35;
        }
        if (card.id === 'barrier') w *= 0.65;
      } else if (trailingMild) {
        if (card.id === 'gap_transfer' || card.id === 'arith_mean' || card.id === 'mul_1_5') {
          w *= 1.6;
        }
      } else if (leadingHard) {
        // Leader receives steadier tactical/utility cards instead of runaway multipliers
        if (card.id === 'mul_2' || card.id === 'mul_1_5') {
          w *= 0.25;
        }
        if (card.id === 'gap_transfer' || card.id === 'arith_mean') {
          w *= 0.15;
        }
        if (card.category === 'disrupt' && opp.score < targetScore * 0.4) {
          w *= 0.55;
        }
        if (card.category === 'guard' || card.id === 'add_6' || card.id === 'nudge_5') {
          w *= 1.45;
        }
      } else if (leadingMild) {
        if (card.id === 'mul_2') w *= 0.55;
        if (card.id === 'gap_transfer') w *= 0.30;
      }

      // 5. Anti-stall escalation (prevents slogging past ~18 turns)
      if (stalled) {
        if (card.category === 'disrupt') {
          w *= 0.50;
        } else if (card.category === 'boost') {
          w *= 1.85;
        }
        if (card.id === 'mul_1_5' || card.id === 'mul_2' || card.id === 'add_18' || card.id === 'even_factorial') {
          w *= 1.45;
        }
      }

      // 6. Climax protection & tension in endgame
      if (lateGame) {
        // Ensure a trailing player within reach gets tactical answers
        if (opp.score >= targetScore * 0.78 && diff < 0) {
          if (card.category === 'disrupt' || card.id === 'arith_mean' || card.id === 'gap_transfer') {
            w *= 1.65;
          }
        }
        // Keep exact/near-finish 1-AP nudges available
        if (actor.score >= targetScore - 22 && (card.cost === 1 && card.category === 'boost' || card.id === 'nudge_5')) {
          w *= 1.35;
        }
      }

      // 7. Subtle synergy sparking (makes hands feel cleverly connected)
      if (hasSetupCard(handIds) && (card.id === 'prime_pulse' || card.id === 'even_factorial' || card.id === 'unit_double')) {
        w *= 1.40;
      }
      if (hasPayoffCard(handIds) && (card.id === 'nudge_5' || card.id === 'swap_ones' || card.id === 'add_6')) {
        w *= 1.35;
      }
      if (card.id === 'prime_pulse' && (isPrime(actor.score) || isPrime(actor.score + 5) || isPrime(actor.score - 5))) {
        w *= 1.40;
      }
      if (card.id === 'unit_double' && actor.score % 10 >= 7) {
        w *= 1.35;
      }

      // 8. Cost balance: keep at least ~60% 1-AP cards in average hands so turns have 2-card combos
      if (card.cost === 1) {
        const oneApCount = actor.hand.filter((c) => c.cost === 1).length;
        if (oneApCount === 0) w *= 1.65;
      }

      // 9. Stochastic jitter so draws never feel mechanical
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
