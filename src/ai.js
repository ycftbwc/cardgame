(function (root) {
  'use strict';

  const OpDeck = (root.OpDeck = root.OpDeck || {});

  function clonePlayerSlim(p) {
    return {
      score: p.score,
      shields: p.shields,
      trap: p.trap,
      empowered: p.empowered,
      exposed: p.exposed,
      decay: p.decay,
      maxAp: p.maxAp || 2,
      nextTurnApMod: p.nextTurnApMod || 0,
      handTargetSize: p.handTargetSize || 5,
      hand: p.hand.slice(),
    };
  }

  function simulatePlay(actor, opp, cardInst, target, targetScore = 100) {
    const { CARD_BY_ID } = OpDeck.Cards;
    const def = CARD_BY_ID[cardInst.id];
    const check = def.canPlay(actor, opp, target);
    if (!check.ok) return null;

    const preview = def.preview(actor, opp, target);
    const nextActor = clonePlayerSlim(actor);
    const nextOpp = clonePlayerSlim(opp);

    if (preview.self !== null && preview.self !== undefined) {
      let nextSelf = preview.self;
      if (actor.empowered && def.id !== 'empower') {
        const gain = nextSelf - actor.score;
        if (gain > 0) nextSelf = actor.score + Math.ceil(gain * 1.5);
      }
      nextActor.score = Math.max(0, nextSelf);
    }
    if (preview.opp !== null && preview.opp !== undefined) {
      let nextOppScore = preview.opp;
      if (def.category === 'disrupt' && actor.empowered) {
        const loss = Math.max(0, opp.score - nextOppScore);
        nextOppScore = Math.max(0, nextOppScore - Math.floor(loss * 0.5));
      }
      if (def.category === 'disrupt' && opp.exposed > 0) {
        const loss = Math.max(0, opp.score - nextOppScore);
        nextOppScore = Math.max(0, nextOppScore - Math.floor(loss * 0.5));
      }
      nextOpp.score = Math.max(0, nextOppScore);
    }
    if (preview.shatterDefenses) {
      nextOpp.shields = 0;
      nextOpp.trap = false;
    } else if (preview.blockedByShield && nextOpp.shields > 0) {
      nextOpp.shields -= 1;
    }
    if (preview.grantShield) {
      nextActor.shields = Math.min(2, nextActor.shields + preview.grantShield);
    }
    if (preview.setEmpowered) {
      nextActor.empowered = true;
    } else if (nextActor.empowered && def.id !== 'empower') {
      nextActor.empowered = false;
    }
    if (preview.cleanseSelf) {
      nextActor.decay = 0;
      nextActor.exposed = 0;
    }
    nextActor.hand = nextActor.hand.filter((c) => c.uid !== cardInst.uid);

    return {
      actor: nextActor,
      opp: nextOpp,
      grantAp: preview.grantAp || 0,
      drawBonus: preview.drawExtra ? 5.5 : 0,
      shieldBonus: preview.grantShield ? 4 : 0,
      trapBonus: preview.setTrap ? 4.5 : 0,
      auraBonus: preview.setAura ? 5.0 : 0,
      statusBonus:
        (preview.setEmpowered ? 4.5 : 0) +
        (preview.applyExposed ? 4.5 : 0) +
        (preview.applyDecay ? 5.0 : 0) +
        (preview.grantAp ? 4.0 : 0) +
        (preview.grantMaxAp ? 5.5 : 0) +
        (preview.grantHandSize ? 4.5 : 0) +
        (preview.sapOppAp ? 4.5 : 0) +
        (preview.discardOpp ? 4.0 : 0) +
        (preview.targetDelta && preview.targetDelta > 0 && opp.score >= targetScore * 0.72 && opp.score > actor.score ? 6.0 : 0) +
        (preview.targetDelta && preview.targetDelta < 0 && actor.score >= targetScore * 0.72 && actor.score > opp.score ? 5.0 : 0) +
        (preview.shatterDefenses && (opp.shields > 0 || opp.trap) ? 4.0 : 0),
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

  // Adaptive skill: tune sharpness to the human's persistent rating plus the
  // in-match score margin, so games stay tense without feeling brutal.
  // level 0 = warming up vs a struggling player, 3 = full sharpness vs an expert.
  const SKILL_SETTINGS = [
    { blunder: 0.16, jitter: 2.4, pairChance: 0.55, mercy: 0.5 },
    { blunder: 0.09, jitter: 1.7, pairChance: 0.78, mercy: 0.3 },
    { blunder: 0.04, jitter: 1.0, pairChance: 0.92, mercy: 0.12 },
    { blunder: 0.015, jitter: 0.55, pairChance: 1, mercy: 0 },
  ];

  function clampSkillLevel(level) {
    return Math.max(0, Math.min(3, Math.round(level)));
  }

  function getSkillState(state, aiIndex) {
    const profile = (state.config && state.config.profile) || {};
    const elo = Number(profile.elo);
    let level = Number.isFinite(elo) ? (elo < 1425 ? 0 : elo < 1525 ? 1 : elo < 1625 ? 2 : 3) : 1;
    const human = state.players[1 - aiIndex];
    const ai = state.players[aiIndex];
    const margin = human.score - ai.score;
    if (state.config.mode === 'ai') {
      if (margin >= 20) level += 1;
      else if (margin <= -20) level -= 1;
    }
    level = clampSkillLevel(level);
    return { level, margin, settings: SKILL_SETTINGS[level] };
  }

  function getSkillLevel(state, aiIndex) {
    return getSkillState(state, aiIndex === undefined ? 1 : aiIndex).level;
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

    const skill = getSkillState(state, aiIndex);
    const settings = skill.settings;
    const candidates = [];

    // Candidate 1st moves
    for (const card1 of actor.hand) {
      if (card1.cost > ap) continue;
      const def1 = CARD_BY_ID[card1.id];
      const targets1 = resolveTargetsForCard(def1);

      for (const t1 of targets1) {
        const sim1 = simulatePlay(actor, opp, card1, t1, targetScore);
        if (!sim1) continue;

        const val1Only = evaluateBoard(
          sim1.actor,
          sim1.opp,
          actor,
          opp,
          targetScore,
          sim1.drawBonus + sim1.shieldBonus + sim1.trapBonus + sim1.auraBonus + sim1.statusBonus
        );

        // Immediate winning 1st card always wins priority
        if (val1Only >= 9000) {
          candidates.push({ cardUid: card1.uid, target: t1, value: val1Only, category: card1.category });
          continue;
        }

        let lineBest = val1Only;
        const remAp = ap - card1.cost + (sim1.grantAp || 0);
        const considerPairs = remAp >= 0 && (settings.pairChance >= 1 || state.rng() <= settings.pairChance);
        if (considerPairs) {
          for (const card2 of sim1.actor.hand) {
            if (card2.cost > remAp) continue;
            const def2 = CARD_BY_ID[card2.id];
            const targets2 = resolveTargetsForCard(def2);
            for (const t2 of targets2) {
              const sim2 = simulatePlay(sim1.actor, sim1.opp, card2, t2, targetScore);
              if (!sim2) continue;
              const val2 = evaluateBoard(
                sim2.actor,
                sim2.opp,
                actor,
                opp,
                targetScore,
                sim1.drawBonus + sim1.shieldBonus + sim1.trapBonus + sim1.auraBonus + sim1.statusBonus +
                  sim2.drawBonus + sim2.shieldBonus + sim2.trapBonus + sim2.auraBonus + sim2.statusBonus +
                  2 // 2-card chain bonus
              );
              if (val2 > lineBest) {
                lineBest = val2;
              }
            }
          }
        }

        // Adaptive jitter: wider vs newer/struggling players, tighter vs experts
        const jitter = (state.rng() - 0.5) * settings.jitter;
        candidates.push({
          cardUid: card1.uid,
          target: t1,
          value: lineBest + jitter,
          category: card1.category,
        });
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.value - a.value);
    let chosen = candidates[0];

    // Occasional human-like imperfection at lower skill levels (never on a lethal line)
    if (
      chosen.value < 9000 &&
      candidates.length > 1 &&
      settings.blunder > 0 &&
      state.rng() < settings.blunder
    ) {
      const topCount = Math.min(3, candidates.length);
      const pick = candidates[Math.floor(state.rng() * topCount)];
      if (pick && pick.value > 0.5) chosen = pick;
    }

    // Mercy: when well ahead of a struggling player, prefer a constructive
    // play over piling on with an attack.
    if (
      skill.level <= 1 &&
      skill.margin <= -20 &&
      chosen.category === 'disrupt' &&
      settings.mercy > 0 &&
      state.rng() < settings.mercy
    ) {
      const safe = candidates.find((c) => c.value > 0.5 && c.category !== 'disrupt');
      if (safe) chosen = safe;
    }

    // Don't play a net-harmful card just to spend AP
    if (chosen.value <= 0.5) return null;
    return { cardUid: chosen.cardUid, target: chosen.target };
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
    getSkillLevel,
    getSkillState,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
