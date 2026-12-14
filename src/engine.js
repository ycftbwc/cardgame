(function (root) {
  'use strict';

  const OpDeck = (root.OpDeck = root.OpDeck || {});

  const DEFAULT_CONFIG = {
    targetScore: 100,
    mode: 'ai', // 'ai' | 'local'
    startingAp: 2,
    handTargetSize: 5,
    maxHandSize: 6,
  };

  const LOCATIONS = ['classic', 'fast_chain', 'tens_bonus', 'generous_guard'];

  function makePlayerState(id, name, isAi) {
    return {
      id,
      name,
      isAi,
      score: 0,
      shields: 0,
      trap: false,
      aura: null,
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

    const p1 = makePlayerState('p1', config.mode === 'local' ? 'Player 1' : 'You', false);
    const p2 = makePlayerState(
      'p2',
      config.mode === 'local' ? 'Player 2' : 'Axiom',
      config.mode === 'ai'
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
      cardsPlayedThisTurn: 0,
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
    return {
      ok: true,
      card: def,
      target,
      preview,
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

    // Apply base preview changes
    if (preview.self !== null && preview.self !== undefined) {
      actor.score = Math.max(0, preview.self);
    }
    if (preview.opp !== null && preview.opp !== undefined) {
      opp.score = Math.max(0, preview.opp);
    }
    if (preview.blockedByShield && opp.shields > 0) {
      opp.shields -= 1;
    }
    if (preview.grantShield) {
      actor.shields = Math.min(2, actor.shields + preview.grantShield);
    }
    if (preview.setTrap) {
      actor.trap = true;
    }
    if (preview.setAura) {
      actor.aura = { ...preview.setAura };
    }
    if (preview.drawExtra) {
      drawCards(state, playerIndex, preview.drawExtra);
    }

    const extras = [];

    // Trigger Mirror Trap if actor attacked opponent with a disruptor
    if (card.category === 'disrupt' && opp.trap && opp.score < beforeOpp) {
      const dmg = beforeOpp - opp.score;
      const reflected = Math.max(1, Math.floor(dmg / 2));
      actor.score = Math.max(0, actor.score - reflected);
      opp.trap = false;
      extras.push(`Trap -${reflected}`);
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

    // 2-Card Chain Bonus (Fast Felt gives +3, otherwise +2)
    let chainBonus = 0;
    if (state.cardsPlayedThisTurn >= 2) {
      chainBonus = state.location === 'fast_chain' ? 3 : 2;
      actor.score += chainBonus;
      extras.push(`+${chainBonus} Chain`);
    }

    // Table Rule: Round-Number Felt (+2 if score ends in 0 and > 0)
    if (state.location === 'tens_bonus' && actor.score > 0 && actor.score % 10 === 0) {
      actor.score += 2;
      extras.push('+2 Round-10');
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
    }

    state.activeIndex = nextIndex;
    state.ap = state.config.startingAp;
    state.cardsPlayedThisTurn = 0;
    state.redrawsLeft = 1;

    // Tick active Aura for the upcoming player
    const nextPlayer = state.players[nextIndex];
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

    // Refill next player's hand up to handTargetSize (minimum 1 fresh draw if below maxHandSize)
    const needed = Math.max(1, state.config.handTargetSize - nextPlayer.hand.length);
    drawCards(state, nextIndex, needed);

    return { ok: true, activeIndex: state.activeIndex, turn: state.turn };
  }

  OpDeck.Engine = {
    DEFAULT_CONFIG,
    createMatch,
    resolveTargetsForCard,
    getPlayPreview,
    playCard,
    redrawHand,
    endTurn,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
