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

  const LOCATIONS = ['classic', 'fast_chain', 'tens_bonus', 'generous_guard', 'blood_moon', 'surge_felt'];
  const SNAP_GOAL = 15;
  const BOUNTY = 4;

  function makePlayerState(id, isAi, config) {
    return {
      id,
      isAi,
      score: 0,
      shields: 0,
      trap: null, // null | 'mirror' | 'spike'
      aura: null, // null | { type, turns }
      empowered: false,
      exposed: 0,
      decay: 0,
      maxAp: config.startingAp,
      nextTurnApMod: 0,
      handTargetSize: config.handTargetSize,
      snapped: false,
      hand: [],
      recentCardIds: [],
    };
  }

  let uidCounter = 1;

  function drawCards(state, playerIndex, count) {
    const actor = state.players[playerIndex];
    const opp = state.players[1 - playerIndex];
    for (let i = 0; i < count && actor.hand.length < state.config.maxHandSize; i++) {
      const def = OpDeck.Director.drawCardForActor({
        actor,
        opp,
        turnCount: state.turn,
        targetScore: state.config.targetScore,
        stagnantTurns: state.stagnantTurns,
        rng: state.rng,
        telemetry: state.telemetry,
      });
      actor.hand.push({ uid: `c${uidCounter++}`, id: def.id, cost: def.cost, category: def.category });
      actor.recentCardIds = [...actor.recentCardIds.slice(-3), def.id];
    }
  }

  function createMatch(options = {}) {
    const config = { ...DEFAULT_CONFIG, ...options };
    const seed =
      options.seed !== undefined
        ? options.seed >>> 0
        : (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    const rng = OpDeck.Director.createRng(seed);

    const state = {
      seed,
      rng,
      config,
      location: options.location || LOCATIONS[Math.floor(rng() * LOCATIONS.length)],
      turn: 1,
      activeIndex: 0,
      ap: 1, // the opener gets 1 EP to offset going first
      turnMaxAp: 1,
      cardsPlayedThisTurn: 0,
      categoriesPlayedThisTurn: [],
      resonanceTriggeredThisTurn: false,
      bountyClaimed: false,
      redrawsLeft: 1,
      players: [makePlayerState('p1', false, config), makePlayerState('p2', config.mode === 'ai', config)],
      intent: null, // the AI's announced next card, see ai.js
      peakScore: 0,
      stagnantTurns: 0,
      suddenDeath: false,
      winnerIndex: null,
      exactHit: false,
      history: [],
      scoreTimeline: [{ turn: 0, p1: 0, p2: 0 }],
      leadChanges: 0,
      lastLeader: null,
      telemetry: { comebackAssists: 0, stallBreaks: 0 },
    };

    drawCards(state, 0, config.handTargetSize);
    drawCards(state, 1, config.handTargetSize);
    return state;
  }

  /** Null when the card can be played now, otherwise a reason key (see i18n `reasons`). */
  function blockReason(state, playerIndex, cardUid) {
    if (state.winnerIndex !== null) return 'matchOver';
    if (state.activeIndex !== playerIndex) return 'notYourTurn';
    const actor = state.players[playerIndex];
    const inst = actor.hand.find((c) => c.uid === cardUid);
    if (!inst) return 'notInHand';
    if (state.ap < inst.cost) return 'needAp';
    const def = OpDeck.Cards.CARD_BY_ID[inst.id];
    return def.blocked ? def.blocked(actor, state.players[1 - playerIndex]) : null;
  }

  function hasPlayableCard(state, playerIndex) {
    return state.players[playerIndex].hand.some((c) => blockReason(state, playerIndex, c.uid) === null);
  }

  function checkVictory(state) {
    const [p1, p2] = state.players.map((p) => p.score);
    const target = state.config.targetScore;
    if (p1 < target && p2 < target) {
      state.suddenDeath = false;
      return;
    }
    if (p1 === p2) {
      state.suddenDeath = true;
      return;
    }
    state.winnerIndex = p1 > p2 ? 0 : 1;
    state.exactHit = state.players[state.winnerIndex].score === target;
  }

  function updateLeaderTracking(state) {
    const [p1, p2] = state.players.map((p) => p.score);
    if (p1 === p2) return;
    const leader = p1 > p2 ? 0 : 1;
    if (state.lastLeader !== null && leader !== state.lastLeader) state.leadChanges += 1;
    state.lastLeader = leader;
  }

  /**
   * The single implementation of "what happens when this card is played". Real plays, hover
   * previews and AI lookahead all go through here, so they can never disagree.
   * On a simulated state (state.sim) nothing touches the RNG; draws are only counted.
   */
  function resolvePlay(state, playerIndex, cardUid) {
    const actor = state.players[playerIndex];
    const opp = state.players[1 - playerIndex];
    const inst = actor.hand.find((c) => c.uid === cardUid);
    const def = OpDeck.Cards.CARD_BY_ID[inst.id];
    const isAttack = def.category === 'disrupt';
    const raw = def.play(actor, opp);
    const beforeSelf = actor.score;
    const beforeOpp = opp.score;
    const extras = [];
    const bonus = (k, v) => {
      actor.score = Math.max(0, actor.score + v);
      extras.push({ k, v });
    };

    state.ap -= inst.cost;
    state.cardsPlayedThisTurn += 1;
    actor.hand = actor.hand.filter((c) => c.uid !== cardUid);

    const overclocked = actor.empowered && !raw.empower;

    if (raw.self !== undefined) {
      const gain = raw.self - actor.score;
      actor.score = Math.max(0, raw.self);
      if (overclocked && gain > 0) bonus('overclock', Math.ceil(gain * 0.5));
    }

    if (raw.opp !== undefined && raw.opp < opp.score) {
      let loss = opp.score - raw.opp;
      if (isAttack) {
        const amplify = (k, v) => {
          if (v <= 0) return;
          loss += v;
          extras.push({ k, v: -v });
        };
        if (overclocked) amplify('overclock', Math.floor(loss * 0.5));
        if (state.location === 'blood_moon') amplify('highStakes', 2);
        if (opp.exposed > 0) amplify('exposed', Math.floor(loss * 0.5));
      }
      if (opp.shields > 0 && !raw.shatter && !raw.pierce) {
        const kept = Math.ceil(loss / 2);
        loss -= kept;
        opp.shields -= 1;
        extras.push({ k: 'shield', v: kept });
      }
      opp.score = Math.max(0, opp.score - loss);
    } else if (raw.opp !== undefined) {
      opp.score = raw.opp;
    }

    // Effects
    if (overclocked) actor.empowered = false;
    if (raw.empower) actor.empowered = true;
    if (raw.shield) actor.shields = Math.min(2, actor.shields + raw.shield);
    if (raw.trap) actor.trap = raw.trap;
    if (raw.aura) actor.aura = { type: raw.aura, turns: 3 };
    if (raw.expose) opp.exposed = Math.max(opp.exposed, raw.expose);
    if (raw.decay) opp.decay = Math.max(opp.decay, raw.decay);
    if (raw.cleanse) {
      actor.decay = 0;
      actor.exposed = 0;
    }
    if (raw.ap) state.ap += raw.ap;
    if (raw.maxAp) actor.maxAp = Math.min(3, actor.maxAp + raw.maxAp);
    if (raw.handSize) actor.handTargetSize = Math.min(state.config.maxHandSize, actor.handTargetSize + raw.handSize);
    if (raw.sapAp) opp.nextTurnApMod -= raw.sapAp;
    if (raw.goal) state.config.targetScore = Math.max(35, Math.min(250, state.config.targetScore + raw.goal));
    if (raw.discard && opp.hand.length > 0) {
      const at = state.sim ? 0 : Math.floor(state.rng() * opp.hand.length);
      opp.hand = opp.hand.filter((_, i) => i !== at);
    }
    if (raw.draw) {
      if (state.sim) state.simDraws += raw.draw;
      else drawCards(state, playerIndex, raw.draw);
    }

    // Reactions from the other side
    if (isAttack && opp.trap === 'mirror' && !raw.shatter && opp.score < beforeOpp) {
      opp.trap = null;
      bonus('mirror', -Math.max(1, Math.floor((beforeOpp - opp.score) / 2)));
    }
    if (def.category === 'boost' && opp.trap === 'spike') {
      opp.trap = null;
      bonus('spike', -6);
    }
    if (raw.shatter) {
      opp.shields = 0;
      opp.trap = null;
    }
    if (isAttack && opp.aura && opp.aura.type === 'thorns') bonus('thorns', -3);

    // Own bonuses
    if (isAttack && actor.aura && actor.aura.type === 'siphon') bonus('siphon', 2);
    if (def.category === 'boost' && actor.aura && actor.aura.type === 'boost') bonus('momentum', 2);
    if (state.location === 'generous_guard' && (def.category === 'guard' || def.category === 'trap')) bonus('bastion', 2);
    if (state.cardsPlayedThisTurn === 2) bonus('chain', state.location === 'fast_chain' ? 3 : 2);
    else if (state.cardsPlayedThisTurn >= 3) bonus('megaChain', 4);
    if (!state.resonanceTriggeredThisTurn && state.categoriesPlayedThisTurn.includes(def.category)) {
      state.resonanceTriggeredThisTurn = true;
      bonus('resonance', 2);
    }
    state.categoriesPlayedThisTurn = [...state.categoriesPlayedThisTurn, def.category];
    if (state.location === 'tens_bonus' && actor.score > 0 && actor.score % 10 === 0) bonus('round10', 2);
    if (!state.bountyClaimed && actor.score >= Math.ceil(state.config.targetScore * 0.5)) {
      state.bountyClaimed = true;
      bonus('bounty', BOUNTY);
    }

    checkVictory(state);

    return {
      turn: state.turn,
      actorIndex: playerIndex,
      cardId: def.id,
      category: def.category,
      eq: raw.eq,
      extras,
      goalDelta: raw.goal || 0,
      deltaSelf: actor.score - beforeSelf,
      deltaOpp: opp.score - beforeOpp,
      scoresAfter: state.players.map((p) => p.score),
    };
  }

  function playCard(state, playerIndex, cardUid) {
    const reasonKey = blockReason(state, playerIndex, cardUid);
    if (reasonKey) return { ok: false, reasonKey };
    const entry = resolvePlay(state, playerIndex, cardUid);
    updateLeaderTracking(state);
    state.history.unshift(entry);
    return { ok: true, entry };
  }

  /** A disposable copy that resolvePlay may mutate freely. */
  function simClone(state) {
    return {
      ...state,
      sim: true,
      simDraws: state.simDraws || 0,
      config: { ...state.config },
      players: state.players.map((p) => ({ ...p })), // hand/aura are replaced, never mutated, in a play
    };
  }

  /** What would happen if this card were played: { ok, entry, state } without changing anything. */
  function previewPlay(state, playerIndex, cardUid) {
    const reasonKey = blockReason(state, playerIndex, cardUid);
    if (reasonKey) return { ok: false, reasonKey };
    const sim = simClone(state);
    const entry = resolvePlay(sim, playerIndex, cardUid);
    return { ok: true, entry, state: sim };
  }

  function snapMatch(state, playerIndex) {
    if (state.winnerIndex !== null) return { ok: false, reasonKey: 'matchOver' };
    if (state.activeIndex !== playerIndex) return { ok: false, reasonKey: 'notYourTurn' };
    const actor = state.players[playerIndex];
    if (actor.snapped) return { ok: false, reasonKey: 'alreadySnapped' };
    actor.snapped = true;
    state.config.targetScore = Math.min(250, state.config.targetScore + SNAP_GOAL);
    state.ap += 1;
    state.turnMaxAp = Math.max(state.turnMaxAp, state.ap);
    return { ok: true, targetScore: state.config.targetScore };
  }

  function redrawHand(state, playerIndex) {
    if (state.winnerIndex !== null) return { ok: false, reasonKey: 'matchOver' };
    if (state.activeIndex !== playerIndex) return { ok: false, reasonKey: 'notYourTurn' };
    if (state.redrawsLeft <= 0) return { ok: false, reasonKey: 'noRedraw' };
    const actor = state.players[playerIndex];
    const count = Math.max(1, actor.hand.length);
    actor.hand = [];
    state.redrawsLeft -= 1;
    drawCards(state, playerIndex, count);
    return { ok: true, count };
  }

  /** Passes the turn. `ticks` lists start-of-turn score changes so the UI can show them. */
  function endTurn(state) {
    if (state.winnerIndex !== null) return { ok: false, reasonKey: 'matchOver' };

    if (state.activeIndex === 1) {
      const peak = Math.max(state.players[0].score, state.players[1].score);
      if (peak > state.peakScore) {
        state.peakScore = peak;
        state.stagnantTurns = 0;
      } else {
        state.stagnantTurns += 1;
      }
      state.scoreTimeline.push({ turn: state.turn, p1: state.players[0].score, p2: state.players[1].score });
      state.turn += 1;

      // Every 4 turns the table moves to a different rule
      if (state.turn % 4 === 1) {
        const others = LOCATIONS.filter((l) => l !== state.location);
        state.location = others[Math.floor(state.rng() * others.length)];
      }
    }

    const nextIndex = 1 - state.activeIndex;
    const next = state.players[nextIndex];
    state.activeIndex = nextIndex;
    state.ap = turnEnergy(state, nextIndex);
    next.nextTurnApMod = 0;
    state.turnMaxAp = state.ap;
    state.cardsPlayedThisTurn = 0;
    state.categoriesPlayedThisTurn = [];
    state.resonanceTriggeredThisTurn = false;
    state.redrawsLeft = 1;

    const ticks = [];
    if (next.decay > 0) {
      const loss = Math.min(3, next.score);
      next.score -= loss;
      next.decay -= 1;
      if (loss > 0) ticks.push({ player: nextIndex, k: 'decay', v: -loss });
    }
    if (next.exposed > 0) next.exposed -= 1;
    if (next.aura) {
      if (next.aura.type === 'income') {
        next.score += 3;
        ticks.push({ player: nextIndex, k: 'income', v: 3 });
      }
      const turns = next.aura.turns - 1;
      next.aura = turns > 0 ? { type: next.aura.type, turns } : null;
    }
    if (ticks.length > 0) {
      updateLeaderTracking(state);
      checkVictory(state);
    }

    if (state.winnerIndex === null) {
      drawCards(state, nextIndex, Math.max(1, next.handTargetSize - next.hand.length));
    }
    return { ok: true, ticks };
  }

  /** Energy a player gets when their next turn starts. */
  function turnEnergy(state, playerIndex) {
    const p = state.players[playerIndex];
    const surge = state.location === 'surge_felt' && state.turn % 3 === 0 ? 1 : 0;
    return Math.max(1, p.maxAp + p.nextTurnApMod + surge);
  }

  OpDeck.Engine = {
    DEFAULT_CONFIG,
    LOCATIONS,
    createMatch,
    blockReason,
    hasPlayableCard,
    previewPlay,
    playCard,
    snapMatch,
    redrawHand,
    endTurn,
    simClone,
    turnEnergy,
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
