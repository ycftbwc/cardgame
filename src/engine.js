(function (root) {
  'use strict';

  const OpDeck = (root.OpDeck = root.OpDeck || {});

  const DEFAULT_CONFIG = {
    targetScore: 100,
    mode: 'ai', // 'ai' | 'local'
    startingAp: 2,
    handTargetSize: 5,
    maxHandSize: 7,
  };

  const LOCATIONS = [
    'classic',
    'fast_chain',
    'tens_bonus',
    'generous_guard',
    'blood_moon',
    'surge_felt',
  ];

  function makePlayerState(id, name, isAi, config) {
    return {
      id,
      name,
      isAi,
      score: 0,
      shields: 0,
      trap: false,
      aura: null,
      empowered: false,
      exposed: 0,
      decay: 0,
      maxAp: (config && config.startingAp) || 2,
      nextTurnApMod: 0,
      handTargetSize: (config && config.handTargetSize) || 5,
      snapped: false,
      hand: [],
      recentCardIds: [],
      cardsPlayed: 0,
    };
  }

  let uidCounter = 1;
  function instantiateCard(cardDef) {
    return {
      uid: `c${uidCounter++}`,
      id: cardDef.id,
      name: cardDef.name,
      symbol: cardDef.symbol,
      cost: cardDef.cost,
      category: cardDef.category,
      targetMode: cardDef.targetMode,
      formula: cardDef.formula,
    };
  }

  function drawCards(state, playerIndex, count) {
    const { CARD_BY_ID } = OpDeck.Cards;
    const { drawCardForActor } = OpDeck.Director;
    const actor = state.players[playerIndex];
    const opp = state.players[1 - playerIndex];
    const drawn = [];

    for (let i = 0; i < count; i++) {
      if (actor.hand.length >= state.config.maxHandSize) break;
      const def = drawCardForActor({
        actor,
        opp,
        turnCount: state.turn,
        targetScore: state.config.targetScore,
        stagnantTurns: state.stagnantTurns,
        rng: state.rng,
        telemetry: state.telemetry,
      });
      const inst = instantiateCard(def);
      actor.hand.push(inst);
      actor.recentCardIds = [...actor.recentCardIds.slice(-3), def.id];
      drawn.push(inst);
    }
    return drawn;
  }

  function createMatch(options = {}) {
    const config = { ...DEFAULT_CONFIG, ...options };
    const seed =
      options.seed !== undefined
        ? options.seed >>> 0
        : (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    const rng = OpDeck.Director.createRng(seed);

    const p1 = makePlayerState('p1', config.mode === 'local' ? 'Player 1' : 'You', false, config);
    const p2 = makePlayerState(
      'p2',
      config.mode === 'local' ? 'Player 2' : 'Axiom',
      config.mode === 'ai',
      config
    );

    const location = options.location || LOCATIONS[Math.floor(rng() * LOCATIONS.length)];

    const state = {
      seed,
      rng,
      config,
      location,
      turn: 1,
      activeIndex: 0,
      ap: 1, // Opening Turn 1 starts at 1 AP to balance first-mover tempo; 2 AP thereafter
      turnMaxAp: 1,
      cardsPlayedThisTurn: 0,
      categoriesPlayedThisTurn: [],
      resonanceTriggeredThisTurn: false,
      bountyClaimed: false,
      redrawsLeft: 1,
      players: [p1, p2],
      peakScore: 0,
      stagnantTurns: 0,
      suddenDeath: false,
      winnerIndex: null,
      exactHit: false,
      history: [],
      scoreTimeline: [{ turn: 0, p1: 0, p2: 0 }],
      leadChanges: 0,
      lastLeader: null,
      telemetry: {
        comebackAssists: 0,
        stallBreaks: 0,
      },
    };

    drawCards(state, 0, config.handTargetSize);
    drawCards(state, 1, config.handTargetSize);
    return state;
  }

  function resolveTargetsForCard(cardDef) {
    if (cardDef.targetMode === 'dual') return ['self', 'opp'];
    if (cardDef.targetMode === 'self') return ['self'];
    if (cardDef.targetMode === 'opp') return ['opp'];
    return ['board'];
  }

  function getPlayPreview(state, playerIndex, cardUid, chosenTarget) {
    const { CARD_BY_ID } = OpDeck.Cards;
    const actor = state.players[playerIndex];
    const opp = state.players[1 - playerIndex];
    const cardInst = actor.hand.find((c) => c.uid === cardUid);
    if (!cardInst) return { ok: false, reason: 'Card not in hand' };
    if (state.winnerIndex !== null) return { ok: false, reason: 'Match already finished' };
    if (state.activeIndex !== playerIndex) return { ok: false, reason: 'Not your turn' };
    if (state.ap < cardInst.cost) return { ok: false, reason: `Needs ${cardInst.cost} AP` };

    const def = CARD_BY_ID[cardInst.id];
    const validTargets = resolveTargetsForCard(def);
    const target = chosenTarget || validTargets[0];
    if (!validTargets.includes(target)) {
      return { ok: false, reason: 'Invalid target' };
    }

    const check = def.canPlay(actor, opp, target);
    if (!check.ok) return check;

    const preview = def.preview(actor, opp, target);
    // Apply live modifiers (Overclock, Exposed, Blood Moon) to preview so hover matches playCard
    const effective = { ...preview };
    if (effective.self !== null && effective.self !== undefined && actor.empowered && def.id !== 'empower') {
      const gain = effective.self - actor.score;
      if (gain > 0) {
        effective.self = actor.score + Math.ceil(gain * 1.5);
      }
    }
    if (effective.opp !== null && effective.opp !== undefined && def.category === 'disrupt') {
      let extraDmg = 0;
      if (state.location === 'blood_moon') extraDmg += 2;
      if (actor.empowered) {
        const baseLoss = Math.max(0, opp.score - effective.opp);
        extraDmg += Math.floor(baseLoss * 0.5);
      }
      if (opp.exposed > 0) {
        const curLoss = Math.max(0, opp.score - effective.opp) + extraDmg;
        extraDmg += Math.floor(curLoss * 0.5);
      }
      if (extraDmg > 0) {
        const rawNext = Math.max(0, effective.opp - extraDmg);
        if (effective.shatterDefenses) {
          effective.opp = rawNext;
        } else {
          const shieldCount = opp.shields || 0;
          if (shieldCount > 0) {
            const totalRawLoss = Math.max(0, opp.score - rawNext);
            effective.opp = Math.max(0, opp.score - Math.floor(totalRawLoss / 2));
            effective.blockedByShield = true;
          } else {
            effective.opp = rawNext;
          }
        }
      }
    }

    return {
      ok: true,
      card: def,
      target,
      preview: effective,
    };
  }

  function checkVictory(state) {
    const p1 = state.players[0].score;
    const p2 = state.players[1].score;
    const target = state.config.targetScore;

    if (p1 < target && p2 < target) return;

    if (p1 >= target && p2 >= target) {
      if (p1 === p2) {
        state.suddenDeath = true;
        return;
      }
      state.winnerIndex = p1 > p2 ? 0 : 1;
      state.exactHit = state.players[state.winnerIndex].score === target;
      return;
    }

    state.winnerIndex = p1 >= target ? 0 : 1;
    state.exactHit = state.players[state.winnerIndex].score === target;
  }

  function updateLeaderTracking(state) {
    const p1 = state.players[0].score;
    const p2 = state.players[1].score;
    const leader = p1 === p2 ? null : p1 > p2 ? 0 : 1;
    if (leader !== null && state.lastLeader !== null && leader !== state.lastLeader) {
      state.leadChanges += 1;
    }
    if (leader !== null) {
      state.lastLeader = leader;
    }
  }

  function playCard(state, playerIndex, cardUid, chosenTarget) {
    const res = getPlayPreview(state, playerIndex, cardUid, chosenTarget);
    if (!res.ok) return res;

    const actor = state.players[playerIndex];
    const opp = state.players[1 - playerIndex];
    const { card, target, preview } = res;

    const beforeSelf = actor.score;
    const beforeOpp = opp.score;

    state.ap -= card.cost;
    state.cardsPlayedThisTurn += 1;
    actor.hand = actor.hand.filter((c) => c.uid !== cardUid);
    actor.cardsPlayed += 1;
    const extras = [];

    // Apply base preview changes
    if (preview.self !== null && preview.self !== undefined) {
      actor.score = Math.max(0, preview.self);
    }
    if (preview.opp !== null && preview.opp !== undefined) {
      opp.score = Math.max(0, preview.opp);
    }
    if (preview.shatterDefenses) {
      opp.shields = 0;
      opp.trap = false;
    } else if (preview.blockedByShield && opp.shields > 0) {
      opp.shields -= 1;
    }
    if (preview.grantShield) {
      actor.shields = Math.min(2, actor.shields + preview.grantShield);
    }
    if (preview.setTrap) {
      actor.trap = preview.setTrap;
    }
    if (preview.setAura) {
      actor.aura = { ...preview.setAura };
    }
    if (preview.setEmpowered) {
      actor.empowered = true;
    } else if (actor.empowered && card.id !== 'empower' && (preview.self !== null || preview.opp !== null)) {
      actor.empowered = false;
      extras.push('Overclock');
    }
    if (preview.applyExposed) {
      opp.exposed = Math.max(opp.exposed, preview.applyExposed);
    }
    if (preview.applyDecay) {
      opp.decay = Math.max(opp.decay, preview.applyDecay);
    }
    if (preview.cleanseSelf) {
      actor.decay = 0;
      actor.exposed = 0;
    }
    if (preview.grantAp) {
      state.ap += preview.grantAp;
    }
    if (preview.grantMaxAp) {
      actor.maxAp = Math.min(3, actor.maxAp + preview.grantMaxAp);
    }
    if (preview.grantHandSize) {
      actor.handTargetSize = Math.min(state.config.maxHandSize, actor.handTargetSize + preview.grantHandSize);
    }
    if (preview.sapOppAp) {
      opp.nextTurnApMod -= preview.sapOppAp;
    }
    if (preview.discardOpp && opp.hand.length > 0) {
      const dropIdx = Math.floor(state.rng() * opp.hand.length);
      opp.hand.splice(dropIdx, 1);
    }
    if (preview.targetDelta) {
      state.config.targetScore = Math.max(35, Math.min(250, state.config.targetScore + preview.targetDelta));
    }
    if (preview.drawExtra) {
      drawCards(state, playerIndex, preview.drawExtra);
    }

    // Trigger Mirror Trap if actor attacked opponent with a disruptor
    if (card.category === 'disrupt' && opp.trap === 'mirror' && opp.score < beforeOpp) {
      const dmg = beforeOpp - opp.score;
      const reflected = Math.max(1, Math.floor(dmg / 2));
      actor.score = Math.max(0, actor.score - reflected);
      opp.trap = false;
      extras.push(`Trap -${reflected}`);
    }

    // Trigger Spike Trap if actor played a Boost while foe has Spike Trap
    if (card.category === 'boost' && opp.trap === 'spike') {
      actor.score = Math.max(0, actor.score - 6);
      opp.trap = false;
      extras.push('Spike -6');
    }

    // Trigger Thorns Aura if actor attacked opponent with a disruptor
    if (card.category === 'disrupt' && opp.aura && opp.aura.type === 'thorns') {
      actor.score = Math.max(0, actor.score - 3);
      extras.push('Thorns -3');
    }

    // Trigger Siphon Aura when actor attacks
    if (card.category === 'disrupt' && actor.aura && actor.aura.type === 'siphon') {
      actor.score += 2;
      extras.push('+2 Siphon');
    }

    // Trigger Momentum Aura on Boost cards
    if (card.category === 'boost' && actor.aura && actor.aura.type === 'boost') {
      actor.score += 2;
      extras.push('+2 Aura');
    }

    // Table Rule: Bastion Felt (+2 on Guard or Trap)
    if (state.location === 'generous_guard' && (card.category === 'guard' || card.category === 'trap')) {
      actor.score += 2;
      extras.push('+2 Bastion');
    }

    // Chain Bonus: 2nd card = +2 (+3 on Fast Felt), 3rd+ card = +4 Mega Chain
    let chainBonus = 0;
    if (state.cardsPlayedThisTurn === 2) {
      chainBonus = state.location === 'fast_chain' ? 3 : 2;
      actor.score += chainBonus;
      extras.push(`+${chainBonus} Chain`);
    } else if (state.cardsPlayedThisTurn >= 3) {
      chainBonus = 4;
      actor.score += chainBonus;
      extras.push('+4 Mega Chain');
    }

    // Suit Resonance: 2 cards of same category in one turn grants +2 once
    if (!state.resonanceTriggeredThisTurn && state.categoriesPlayedThisTurn.includes(card.category)) {
      state.resonanceTriggeredThisTurn = true;
      actor.score += 2;
      extras.push('+2 Resonance');
    }
    state.categoriesPlayedThisTurn.push(card.category);

    // Table Rule: Round-Number Felt (+2 if score ends in 0 and > 0)
    if (state.location === 'tens_bonus' && actor.score > 0 && actor.score % 10 === 0) {
      actor.score += 2;
      extras.push('+2 Round-10');
    }

    // Halfway Bounty: first player to reach 50% of goal claims +4
    if (!state.bountyClaimed && actor.score >= Math.ceil(state.config.targetScore * 0.5)) {
      state.bountyClaimed = true;
      actor.score += 4;
      extras.push('+4 Bounty');
    }

    updateLeaderTracking(state);
    checkVictory(state);

    const detailStr = extras.length > 0 ? `${preview.detail} (${extras.join(', ')})` : preview.detail;

    const logEntry = {
      turn: state.turn,
      actorIndex: playerIndex,
      actorName: actor.name,
      cardId: card.id,
      cardName: card.name,
      cardSymbol: card.symbol,
      cost: card.cost,
      category: card.category,
      target,
      detail: detailStr,
      chainBonus,
      deltaSelf: actor.score - beforeSelf,
      deltaOpp: opp.score - beforeOpp,
      scoresAfter: [state.players[0].score, state.players[1].score],
      blockedByShield: Boolean(preview.blockedByShield),
    };
    state.history.unshift(logEntry);

    return { ok: true, entry: logEntry };
  }

  function snapMatch(state, playerIndex) {
    if (state.winnerIndex !== null) return { ok: false, reason: 'Match finished' };
    if (state.activeIndex !== playerIndex) return { ok: false, reason: 'Not your turn' };
    const actor = state.players[playerIndex];
    if (actor.snapped) return { ok: false, reason: 'Already snapped this match' };
    actor.snapped = true;
    state.config.targetScore = Math.min(250, state.config.targetScore + 15);
    state.ap += 1;
    state.turnMaxAp = Math.max(state.turnMaxAp || state.ap, state.ap);
    updateLeaderTracking(state);
    checkVictory(state);
    return { ok: true, targetScore: state.config.targetScore, ap: state.ap };
  }

  function redrawHand(state, playerIndex) {
    if (state.winnerIndex !== null) return { ok: false, reason: 'Match finished' };
    if (state.activeIndex !== playerIndex) return { ok: false, reason: 'Not your turn' };
    if (state.redrawsLeft <= 0) return { ok: false, reason: 'No redraws left this turn' };

    const actor = state.players[playerIndex];
    const count = Math.max(1, actor.hand.length);
    actor.hand = [];
    state.redrawsLeft -= 1;
    drawCards(state, playerIndex, count);
    return { ok: true, count };
  }

  function endTurn(state) {
    if (state.winnerIndex !== null) return { ok: false, reason: 'Match already finished' };

    // Record timeline at end of full round (when P2 finishes) or every turn
    const finishedPlayerIndex = state.activeIndex;
    const nextIndex = 1 - finishedPlayerIndex;

    if (finishedPlayerIndex === 1) {
      const currentPeak = Math.max(state.players[0].score, state.players[1].score);
      if (currentPeak > state.peakScore) {
        state.peakScore = currentPeak;
        state.stagnantTurns = 0;
      } else {
        state.stagnantTurns += 1;
      }

      state.scoreTimeline.push({
        turn: state.turn,
        p1: state.players[0].score,
        p2: state.players[1].score,
      });

      state.turn += 1;

      // Dynamic Felt Shift: every 4 turns, rotate to a different table rule
      if (state.turn > 1 && state.turn % 4 === 1) {
        const others = LOCATIONS.filter((l) => l !== state.location);
        if (others.length > 0) {
          state.location = others[Math.floor(state.rng() * others.length)];
        }
      }
    }

    state.activeIndex = nextIndex;
    const nextPlayer = state.players[nextIndex];
    const baseAp = nextPlayer.maxAp + (nextPlayer.nextTurnApMod || 0);
    nextPlayer.nextTurnApMod = 0;
    const surgeBonus = state.location === 'surge_felt' && state.turn % 3 === 0 ? 1 : 0;
    state.ap = Math.max(1, baseAp + surgeBonus);
    state.turnMaxAp = state.ap;
    state.cardsPlayedThisTurn = 0;
    state.categoriesPlayedThisTurn = [];
    state.resonanceTriggeredThisTurn = false;
    state.redrawsLeft = 1;

    // Tick active Aura & status effects for the upcoming player
    if (nextPlayer.decay > 0) {
      nextPlayer.score = Math.max(0, nextPlayer.score - 3);
      nextPlayer.decay -= 1;
    }
    if (nextPlayer.exposed > 0) {
      nextPlayer.exposed -= 1;
    }
    if (nextPlayer.aura) {
      if (nextPlayer.aura.type === 'income') {
        nextPlayer.score += 3;
        checkVictory(state);
      }
      nextPlayer.aura.turns -= 1;
      if (nextPlayer.aura.turns <= 0) {
        nextPlayer.aura = null;
      }
    }

    // Refill next player's hand up to dynamic handTargetSize (minimum 1 fresh draw if below maxHandSize)
    const needed = Math.max(1, nextPlayer.handTargetSize - nextPlayer.hand.length);
    drawCards(state, nextIndex, needed);

    return { ok: true, activeIndex: state.activeIndex, turn: state.turn };
  }

  OpDeck.Engine = {
    DEFAULT_CONFIG,
    createMatch,
    resolveTargetsForCard,
    getPlayPreview,
    playCard,
    snapMatch,
    redrawHand,
    endTurn,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
