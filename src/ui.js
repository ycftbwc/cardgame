(function () {
  'use strict';

  const { Cards, Engine, AI, I18n } = window.OpDeck;
  const SVG = 'http://www.w3.org/2000/svg';
  const $ = (id) => document.getElementById(id);
  const pair = (suffix) => [$(`p0-${suffix}`), $(`p1-${suffix}`)];

  const ui = {
    lang: $('lang-select'), mode: $('mode-select'), goal: $('target-select'),
    turn: $('turn-pill'), felt: $('felt'),
    panels: [$('panel-p0'), $('panel-p1')],
    names: pair('name'), tags: pair('tag'), badges: pair('badges'), scores: pair('score'),
    goals: pair('goal'), previews: pair('preview'), bars: pair('bar'), floats: pair('float'),
    skill: $('p1-skill'), fan: [...$('opp-hand-fan').children],
    locName: $('location-name'), locDesc: $('location-desc'), bounty: $('bounty-pill'),
    slot: $('played-slot'), slotEmpty: $('slot-empty'), ring: $('slot-ring'), equation: $('equation'),
    recentTitle: $('recent-title'), recent: [...$('recent').children],
    apLabel: $('ap-label'), apText: $('ap-text'), pips: [...document.querySelectorAll('.pips i')],
    redraw: $('btn-redraw'), snap: $('btn-snap'), end: $('btn-end-turn'),
    gate: $('privacy-gate'), gateLabel: $('privacy-label'), reveal: $('btn-reveal-hand'), hand: $('hand-grid'),
    sr: $('sr-announcer'),
    logModal: $('modal-log'), history: $('history-list'), rulesModal: $('modal-rules'), resultModal: $('modal-result'),
  };

  // --- Small helpers ------------------------------------------------------------------------

  // DOM writes are skipped when the value is unchanged; the last value is kept on the node
  // so nothing has to be read back from the document.
  function text(el, value) {
    if (el._text !== value) {
      el._text = value;
      el.textContent = value;
    }
  }
  function attr(el, name, value) {
    const cache = el._attrs || (el._attrs = {});
    if (cache[name] === value) return;
    cache[name] = value;
    if (value === null) el.removeAttribute(name);
    else el.setAttribute(name, value);
  }
  const show = (el, visible) => attr(el, 'hidden', visible ? null : '');
  const flag = (el, cls, on) => {
    const cache = el._flags || (el._flags = {});
    if (cache[cls] !== on) {
      cache[cls] = on;
      el.classList.toggle(cls, on);
    }
  };

  const hoverQuery = window.matchMedia('(hover: hover)');
  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  /** One-shot animation. Only transform/opacity keyframes, so the compositor runs it alone. */
  function animate(el, frames, duration, delay = 0) {
    if (motionQuery.matches) return;
    if (el._anim) el._anim.cancel();
    el._anim = el.animate(frames, { duration, delay, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' });
  }

  // Every delayed game step goes through later(), so a new match can cancel all of them.
  const timers = new Set();
  function later(ms, fn) {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, motionQuery.matches ? Math.min(ms, 120) : ms);
    timers.add(id);
  }
  function cancelTimers() {
    timers.forEach(clearTimeout);
    timers.clear();
  }

  function make(tag, cls, parent) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (parent) parent.appendChild(el);
    return el;
  }
  function makeIcon(parent) {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    svg.appendChild(document.createElementNS(SVG, 'use'));
    parent.appendChild(svg);
    return svg;
  }
  const setIcon = (svg, name) => attr(svg.firstChild, 'href', `#i-${name}`);

  function readStore(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }
  function writeStore(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (_) { /* storage may be blocked on file:// */ }
  }

  // --- State --------------------------------------------------------------------------------

  const SKILL_KEY = 'opdeck_skill_v1';
  const skill = loadSkill();
  let lang = I18n.detectLang();
  let tr = I18n.STRINGS[lang];
  let state;
  let busy = false; // Axiom is playing, or the turn is about to end by itself
  let gated = false; // 2P: waiting for the device to change hands
  let hovered = -1; // hand slot under the pointer or keyboard focus
  let slots = []; // hand slot -> card uid or null; a played card leaves a gap, nothing shifts
  let lastEntry = null;
  let notice = ''; // non-card event shown in the equation line (Snap, Redraw)

  function loadSkill() {
    let saved = {};
    try {
      saved = JSON.parse(readStore(SKILL_KEY)) || {};
    } catch (_) { /* start fresh */ }
    const elo = Number(saved.elo);
    return {
      elo: Number.isFinite(elo) && elo > 0 ? Math.max(800, Math.min(2400, Math.round(elo))) : 1500,
      games: Number(saved.games) || 0,
      wins: Number(saved.wins) || 0,
      losses: Number(saved.losses) || 0,
    };
  }

  function recordResult() {
    if (state.config.mode !== 'ai') return;
    const won = state.winnerIndex === 0;
    const expected = 1 / (1 + Math.pow(10, (1600 - skill.elo) / 400));
    skill.elo = Math.max(800, Math.min(2400, skill.elo + Math.round(24 * ((won ? 1 : 0) - expected))));
    skill.games += 1;
    skill[won ? 'wins' : 'losses'] += 1;
    writeStore(SKILL_KEY, JSON.stringify(skill));
  }

  // --- Wording ------------------------------------------------------------------------------

  const isAiMode = () => state.config.mode === 'ai';
  const playerName = (i) => (isAiMode() ? [tr.you, tr.axiom] : [tr.p1, tr.p2])[i];
  const cardWords = (id) => (lang === 'tr' ? I18n.CARD_TR[id] : Cards.CARD_BY_ID[id]);
  const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');

  function reasonText(key, cost) {
    const r = tr.reasons[key];
    return typeof r === 'function' ? r(cost) : r;
  }
  /** "13 + 4 = 17 · Overclock +2 · Chain +2" */
  function entryText(entry) {
    const parts = [entry.eq];
    for (const { k, v } of entry.extras) parts.push(`${tr.extras[k]} ${signed(v)}`);
    if (entry.goalDelta) parts.push(`${tr.extras.goal} ${signed(entry.goalDelta)}`);
    return parts.join(' · ');
  }

  // --- Cards --------------------------------------------------------------------------------

  /** A reusable card element. Seven for the hand and one for the table, created once. */
  function createCard(tag, parent) {
    const el = make(tag, 'card', parent);
    const top = make('div', 'card-top', el);
    const suit = make('div', 'card-suit', top);
    const view = {
      el,
      suitIcon: makeIcon(suit),
      suitName: make('span', 'suit-label', suit),
      shortName: make('span', 'name-label', suit), // replaces suit and name on phones
    };
    const cost = make('span', 'card-cost num', top);
    view.cost = make('span', '', cost);
    make('span', 'unit', cost).textContent = ' EP';
    const mid = make('div', 'card-mid', el);
    view.symbol = make('div', 'card-symbol num', mid);
    view.symbolText = make('span', '', view.symbol);
    view.symbolIcon = makeIcon(view.symbol);
    view.name = make('div', 'card-name', mid);
    view.rule = make('div', 'card-rule', el);
    view.key = make('span', 'card-key', el);
    return view;
  }

  function paintCard(view, id, rule) {
    const def = Cards.CARD_BY_ID[id];
    const words = cardWords(id);
    attr(view.el, 'data-c', def.category);
    setIcon(view.suitIcon, def.category);
    text(view.suitName, tr.suits[def.category]);
    text(view.shortName, words.name);
    text(view.cost, String(def.cost));
    text(view.symbolText, def.symbol);
    flag(view.symbol, 'is-long', def.symbol.length > 5);
    show(view.symbolIcon, !!def.icon);
    if (def.icon) setIcon(view.symbolIcon, def.icon);
    text(view.name, words.name);
    // Keep signs glued to their number when a rule wraps
    text(view.rule, rule || words.formula.replace(/([+−×÷]) (?=[\d%√])/g, '$1\u00a0'));
  }

  const handViews = [];
  for (let i = 0; i < Engine.DEFAULT_CONFIG.maxHandSize; i++) {
    const view = createCard('button', ui.hand);
    view.el.type = 'button';
    view.el._slot = i;
    text(view.key, String(i + 1));
    show(view.el, false);
    handViews.push(view);
  }
  const tableCard = createCard('div', null);
  show(tableCard.el, false);
  ui.slot.insertBefore(tableCard.el, ui.ring);

  // --- Rendering ----------------------------------------------------------------------------

  const viewer = () => (isAiMode() ? 0 : state.activeIndex);
  const canAct = () => !busy && !gated && state.winnerIndex === null && !state.players[state.activeIndex].isAi;

  function render() {
    text(ui.turn, tr.turnLabel(state.turn, state.suddenDeath));
    flag(ui.turn, 'is-sudden', state.suddenDeath);
    const lead = Math.max(state.players[0].score, state.players[1].score) / state.config.targetScore;
    attr(ui.felt, 'data-phase', state.suddenDeath ? 'sudden' : lead >= 0.75 ? 'late' : 'early');
    attr(ui.felt, 'data-location', state.location);
    text(ui.locName, tr.locations[state.location].name);
    text(ui.locDesc, tr.locations[state.location].desc);
    text(ui.bounty, state.bountyClaimed ? tr.bountyClaimedTag : tr.bountyTag);
    flag(ui.bounty, 'is-claimed', state.bountyClaimed);

    renderSeat(0);
    renderSeat(1);
    const hidden = state.players[1 - viewer()].hand.length;
    ui.fan.forEach((back, i) => show(back, i < hidden));

    renderControls();
    renderTable();
    renderHand();
    renderPreview();
  }

  function renderSeat(i) {
    const p = state.players[i];
    const over = state.winnerIndex !== null;
    const active = !over && state.activeIndex === i;
    text(ui.names[i], playerName(i));
    text(ui.scores[i], String(p.score));
    text(ui.goals[i], `/ ${state.config.targetScore}`);
    const share = Math.min(1, p.score / state.config.targetScore).toFixed(3);
    if (ui.bars[i]._share !== share) {
      ui.bars[i]._share = share;
      ui.bars[i].style.transform = `scaleX(${share})`;
    }
    flag(ui.panels[i], 'is-active', active);
    flag(ui.panels[i], 'is-winner', state.winnerIndex === i);

    show(ui.tags[i], active || state.winnerIndex === i);
    if (state.winnerIndex === i) text(ui.tags[i], state.exactHit ? tr.winnerExactTag : tr.winnerTag);
    else if (active) text(ui.tags[i], p.isAi ? tr.thinkingTag : tr.activeTag);

    const badges = [];
    if (p.isAi && !over && !active) {
      const card = AI.currentIntentCard(state, i);
      if (card) {
        const def = Cards.CARD_BY_ID[card.id];
        const label = `${cardWords(card.id).name} ${def.symbol}`;
        badges.push(['intent', def.category, tr.intentText(label), cardWords(card.id).name, def.category]);
      }
    }
    if (p.shields) badges.push(['shield', 'guard', tr.shieldText(p.shields), p.shields]);
    if (p.trap) badges.push(['trap', 'trap', tr.trapText(p.trap), '']);
    if (p.aura) badges.push(['aura', 'aura', tr.auraText(p.aura.type, p.aura.turns), p.aura.turns]);
    if (p.empowered) badges.push(['empowered', 'bolt', tr.empoweredText, '']);
    if (p.exposed) badges.push(['exposed', 'target', tr.exposedText(p.exposed), p.exposed]);
    if (p.decay) badges.push(['decay', 'drop', tr.decayText(p.decay), p.decay]);
    const box = ui.badges[i];
    const key = badges.join('|');
    if (box._key !== key) {
      box._key = key;
      box.replaceChildren(...badges.map(([k, icon, label, short, category]) => {
        const el = make('span', 'badge');
        el.dataset.k = k;
        if (category) el.dataset.c = category;
        el.title = k === 'intent' ? tr.intentTitle : label;
        setIcon(makeIcon(el), icon);
        make('span', 'long', el).textContent = label;
        make('span', 'short', el).textContent = short;
        return el;
      }));
    }

    if (i === 1) {
      show(ui.skill, p.isAi && !over);
      if (p.isAi) {
        text(ui.skill, tr.skillLevels[AI.getSkillLevel(state, 1)]);
        attr(ui.skill, 'title', tr.skillTitle);
      }
    }
  }

  function renderControls() {
    const act = canAct();
    const actor = state.players[state.activeIndex];
    ui.pips.forEach((pip, i) => {
      show(pip, i < Math.max(state.turnMaxAp, state.ap));
      flag(pip, 'is-full', i < state.ap);
    });
    text(ui.apText, tr.apText(state.ap, Math.max(state.turnMaxAp, state.ap)));
    text(ui.snap, state.players[viewer()].snapped ? tr.snapUsedBtn : tr.snapBtn);
    ui.redraw.disabled = !act || state.redrawsLeft <= 0;
    ui.snap.disabled = !act || actor.snapped;
    ui.end.disabled = !act;
  }

  function renderTable() {
    show(ui.slotEmpty, !lastEntry);
    show(tableCard.el, !!lastEntry);
    if (lastEntry) paintCard(tableCard, lastEntry.cardId);
    ui.recent.forEach((li, i) => {
      const e = state.history[i];
      text(li, e ? `${playerName(e.actorIndex)}: ${cardWords(e.cardId).name} → ${e.scoresAfter.join('–')}` : '');
    });
    if (ui.logModal.open) renderLog();
  }

  /** Map the hand onto fixed slots: kept cards stay put, new cards fill the gaps. */
  function layoutHand(hand, fresh) {
    const dealt = [];
    const uids = new Set(hand.map((c) => c.uid));
    slots = fresh ? [] : slots.map((uid) => (uids.has(uid) ? uid : null));
    const placed = new Set(slots);
    for (const card of hand) {
      if (placed.has(card.uid)) continue;
      const gap = slots.indexOf(null);
      const at = gap >= 0 ? gap : slots.length;
      slots[at] = card.uid;
      dealt.push(at);
    }
    return dealt;
  }

  let handOwner = null;
  let handTurn = '';
  function renderHand() {
    show(ui.gate, gated);
    show(ui.hand, !gated);
    if (gated) {
      text(ui.gateLabel, tr.passDevice(playerName(state.activeIndex)));
      handOwner = null;
      return;
    }

    const who = viewer();
    const hand = state.players[who].hand;
    const act = canAct();
    const dealt = layoutHand(hand, handOwner !== `${state.seed}:${who}`);
    handOwner = `${state.seed}:${who}`;
    // Gaps close only when a turn starts, never under the player's pointer
    const turnKey = `${state.turn}:${state.activeIndex}`;
    if (handTurn !== turnKey) {
      handTurn = turnKey;
      if (state.activeIndex === who && slots.includes(null)) {
        slots = slots.filter(Boolean);
        dealt.length = 0;
      }
    }

    attr(ui.hand, 'data-n', String(slots.length));
    if (ui.hand._n !== slots.length) {
      ui.hand._n = slots.length;
      ui.hand.style.setProperty('--n', slots.length);
    }
    flag(ui.hand, 'is-waiting', !act);

    handViews.forEach((view, i) => {
      show(view.el, i < slots.length);
      const card = slots[i] && hand.find((c) => c.uid === slots[i]);
      flag(view.el, 'is-empty', !card);
      if (!card) return;
      const reason = act ? Engine.blockReason(state, who, card.uid) : null;
      paintCard(view, card.id, reason && reasonText(reason, card.cost));
      flag(view.el, 'is-blocked', !!reason);
      attr(view.el, 'aria-disabled', String(!act || !!reason));
    });
    dealt.forEach((at, order) => {
      animate(handViews[at].el, [{ opacity: 0, transform: 'translateY(26px)' }, { opacity: 1, transform: 'none' }], 240, order * 35);
    });
  }

  /** Exact outcome of the hovered card on both placards, straight from the engine. */
  function renderPreview() {
    const uid = hovered >= 0 && canAct() ? slots[hovered] : null;
    const res = uid ? Engine.previewPlay(state, state.activeIndex, uid) : null;
    const entry = res && res.ok ? res.entry : null;
    for (let i = 0; i < 2; i++) {
      const now = state.players[i].score;
      const next = entry ? entry.scoresAfter[i] : now;
      const wins = !!entry && res.state.winnerIndex === i;
      show(ui.previews[i], next !== now || wins);
      if (next === now && !wins) continue;
      text(ui.previews[i], `→ ${next} (${signed(next - now)})`);
      flag(ui.previews[i], 'is-gain', next > now);
      flag(ui.previews[i], 'is-loss', next < now);
      flag(ui.previews[i], 'is-win', wins);
    }
    if (entry) text(ui.equation, entryText(entry));
    else if (notice) text(ui.equation, notice);
    else if (lastEntry) text(ui.equation, `${playerName(lastEntry.actorIndex)}: ${entryText(lastEntry)}`);
    else text(ui.equation, hoverQuery.matches ? tr.hoverHint : tr.tapHint);
  }

  function renderLog() {
    const rows = state.history.map((e) => {
      const li = make('li');
      make('span', '', li).textContent = `${e.turn}. ${playerName(e.actorIndex)}: ${cardWords(e.cardId).name}`;
      make('span', '', li).textContent = `${entryText(e)} (${e.scoresAfter.join('–')})`;
      return li;
    });
    if (rows.length === 0) {
      const li = make('li');
      li.textContent = tr.noPlaysYet;
      rows.push(li);
    }
    ui.history.replaceChildren(...rows);
  }

  // --- Effects ------------------------------------------------------------------------------

  function floatDelta(i, delta) {
    if (!delta) return;
    const el = ui.floats[i];
    text(el, signed(delta));
    flag(el, 'is-gain', delta > 0);
    flag(el, 'is-loss', delta < 0);
    animate(el, [
      { opacity: 0, transform: 'translateY(10px)' },
      { opacity: 1, transform: 'none', offset: 0.2 },
      { opacity: 1, transform: 'translateY(-3px)', offset: 0.65 },
      { opacity: 0, transform: 'translateY(-16px)' },
    ], 1000);
    if (Math.abs(delta) >= 12) {
      animate(ui.scores[i], [
        { transform: 'none' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'none' },
      ], 280);
    }
  }

  function showPlay(entry) {
    const from = entry.actorIndex === viewer() ? 90 : -90;
    animate(tableCard.el, [{ opacity: 0.2, transform: `translateY(${from}px)` }, { opacity: 1, transform: 'none' }], 260);
    animate(ui.ring, [{ opacity: 0 }, { opacity: 0.9, transform: 'scale(0.9)', offset: 0.35 }, { opacity: 0, transform: 'scale(1.16)' }], 560);
    floatDelta(entry.actorIndex, entry.deltaSelf);
    floatDelta(1 - entry.actorIndex, entry.deltaOpp);
    ui.sr.textContent = `${playerName(entry.actorIndex)}: ${cardWords(entry.cardId).name}. ${entryText(entry)}. ${entry.scoresAfter.join('–')}`;
  }

  // --- Game flow ----------------------------------------------------------------------------

  function startMatch() {
    cancelTimers();
    if (ui.resultModal.open) ui.resultModal.close();
    const mode = ui.mode.value;
    state = Engine.createMatch({ mode, targetScore: Number(ui.goal.value) || 100, profile: mode === 'ai' ? skill : undefined });
    busy = false;
    gated = false;
    hovered = -1;
    lastEntry = null;
    notice = '';
    if (mode === 'ai') AI.planIntent(state, 1);
    render();
  }

  /** After any change: end the match, or pass the turn when nothing is left to play. */
  function settle() {
    if (state.winnerIndex !== null) {
      busy = false;
      recordResult();
      render();
      later(700, showResult); // let the winning card land first
      return;
    }
    if (!canAct()) return;
    const stuck = !Engine.hasPlayableCard(state, state.activeIndex);
    if (stuck && (state.ap <= 0 || state.redrawsLeft <= 0)) {
      busy = true;
      later(480, () => {
        busy = false;
        passTurn();
      });
    }
  }

  function applyPlay(uid) {
    const res = Engine.playCard(state, state.activeIndex, uid);
    if (!res.ok) return false;
    lastEntry = res.entry;
    notice = '';
    render();
    showPlay(res.entry);
    return true;
  }

  function playSlot(i) {
    if (!canAct() || !slots[i]) return;
    const uid = slots[i];
    const reason = Engine.blockReason(state, state.activeIndex, uid);
    if (reason) {
      ui.sr.textContent = reasonText(reason, state.players[state.activeIndex].hand.find((c) => c.uid === uid).cost);
      return;
    }
    hovered = -1;
    applyPlay(uid);
    settle();
    if (busy) renderControls();
  }

  function say(message) {
    notice = message;
    ui.sr.textContent = message;
  }

  function snap() {
    if (!canAct()) return;
    const res = Engine.snapMatch(state, state.activeIndex);
    if (!res.ok) return;
    say(tr.snapLog(playerName(state.activeIndex), res.targetScore));
    render();
  }

  function redraw() {
    if (!canAct() || !Engine.redrawHand(state, state.activeIndex).ok) return;
    hovered = -1;
    say(tr.redrawLog(playerName(state.activeIndex)));
    render();
    settle();
  }

  function passTurn() {
    if (!canAct()) return;
    const wasAi = finishTurn();
    if (state.winnerIndex !== null || wasAi) return;
    if (isAiMode()) {
      busy = true;
      render();
      later(620, axiomStep);
    } else {
      gated = true;
      render();
    }
  }

  /** Ends the active turn and shows start-of-turn effects (Income, Decay). */
  function finishTurn() {
    const wasAi = state.players[state.activeIndex].isAi;
    hovered = -1;
    const { ticks } = Engine.endTurn(state);
    if (wasAi) {
      busy = false;
      AI.planIntent(state, 1);
    }
    if (wasAi || state.winnerIndex !== null) render();
    const net = [0, 0];
    ticks.forEach((t) => (net[t.player] += t.v));
    net.forEach((delta, i) => floatDelta(i, delta));
    if (wasAi || state.winnerIndex !== null) settle();
    return wasAi;
  }

  function axiomStep() {
    const step = AI.nextStep(state, 1);
    if (step.type === 'play' && applyPlay(step.uid)) {
      if (state.winnerIndex !== null) settle();
      else later(760, axiomStep);
    } else if (step.type === 'snap') {
      say(tr.snapLog(playerName(1), Engine.snapMatch(state, 1).targetScore));
      render();
      later(760, axiomStep);
    } else if (step.type === 'redraw') {
      Engine.redrawHand(state, 1);
      say(tr.redrawLog(playerName(1)));
      render();
      later(500, axiomStep);
    } else {
      finishTurn();
    }
  }

  // --- Dialogs ------------------------------------------------------------------------------

  function showResult() {
    const w = state.winnerIndex;
    const names = [playerName(w), playerName(1 - w)];
    const [ws, ls] = [state.players[w].score, state.players[1 - w].score];
    text($('result-heading'), tr.winsTitle(names[0]));
    show($('result-badge'), state.exactHit);
    text($('result-summary'), state.exactHit
      ? tr.winExactDesc(names[0], state.config.targetScore, names[1], ls)
      : tr.winDesc(names[0], ws, names[1], ls));
    $('result-metrics').replaceChildren(...[
      [tr.metricTurns, state.turn],
      [tr.metricLeads, state.leadChanges],
      [tr.metricScore, `${ws} – ${ls}`],
    ].map(([label, value]) => {
      const box = make('div');
      make('span', '', box).textContent = label;
      make('strong', '', box).textContent = value;
      return box;
    }));
    drawChart();
    ui.resultModal.showModal();
  }

  function drawChart() {
    const pts = [...state.scoreTimeline, { turn: state.turn, p1: state.players[0].score, p2: state.players[1].score }];
    const goal = state.config.targetScore;
    const top = Math.max(goal, ...pts.map((p) => Math.max(p.p1, p.p2)));
    const x = (t) => (16 + (t / state.turn) * 328).toFixed(1);
    const y = (s) => (108 - (s / top) * 96).toFixed(1);
    const line = (d, stroke, dash) => {
      const el = document.createElementNS(SVG, 'path');
      const set = { d, stroke, fill: 'none', 'stroke-width': dash ? 1.2 : 2.5, 'stroke-linejoin': 'round' };
      if (dash) set['stroke-dasharray'] = '4 3';
      for (const k in set) el.setAttribute(k, set[k]);
      return el;
    };
    const series = (key) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.turn)},${y(p[key])}`).join('');
    $('result-chart').replaceChildren(
      line(`M16,${y(goal)}H344`, '#e5a93b', true),
      line(series('p1'), '#48d18f'),
      line(series('p2'), '#6ea8fe')
    );
  }

  function applyLanguage() {
    tr = I18n.STRINGS[lang];
    document.documentElement.lang = lang;
    document.title = tr.appTitle;
    ui.lang.value = lang;
    [tr.modeAi, tr.modeLocal].forEach((label, i) => text(ui.mode.options[i], label));
    [75, 100, 150].forEach((n, i) => text(ui.goal.options[i], tr.goalOption(n)));
    const labels = {
      'btn-log': tr.logBtn, 'btn-rules': tr.rulesBtn, 'btn-new-match': tr.newDealBtn, 'ap-label': tr.energy,
      'btn-end-turn': tr.endTurnBtn, 'btn-redraw': tr.redrawBtn, 'btn-reveal-hand': tr.revealHand, 'slot-empty': tr.emptySlot,
      'recent-title': tr.tableLog, 'log-heading': tr.tableLog, 'rules-heading': tr.rulesHeading, 'rules-intro': tr.rulesIntro,
      'result-badge': tr.exactBadge, 'chart-caption': tr.chartCaption, 'btn-result-close': tr.inspectBtn,
      'btn-play-again': tr.dealAgainBtn,
    };
    for (const id in labels) text($(id), labels[id]);
    document.querySelectorAll('dialog .close').forEach((b) => text(b, tr.closeBtn));
    ui.redraw.title = tr.redrawTitle;
    ui.snap.title = tr.snapTitle;
    $('rules-list').replaceChildren(...tr.rulesItems.map((item) => {
      const li = make('li');
      li.textContent = item;
      return li;
    }));
  }

  // --- Input --------------------------------------------------------------------------------

  const slotOf = (target) => {
    const el = target instanceof Element ? target.closest('.card') : null;
    return el && el._slot !== undefined ? el._slot : -1;
  };
  function hover(i) {
    if (i === hovered) return;
    hovered = i;
    renderPreview();
  }
  // One set of delegated listeners instead of five per card
  ui.hand.addEventListener('pointerover', (e) => e.pointerType !== 'touch' && hover(slotOf(e.target)));
  ui.hand.addEventListener('pointerleave', () => hover(-1));
  ui.hand.addEventListener('focusin', (e) => e.target.matches(':focus-visible') && hover(slotOf(e.target)));
  ui.hand.addEventListener('focusout', () => hover(-1));
  ui.hand.addEventListener('click', (e) => playSlot(slotOf(e.target)));

  ui.redraw.addEventListener('click', redraw);
  ui.snap.addEventListener('click', snap);
  ui.end.addEventListener('click', passTurn);
  ui.reveal.addEventListener('click', () => {
    gated = false;
    render();
    settle();
  });

  ui.lang.addEventListener('change', () => {
    lang = ui.lang.value === 'tr' ? 'tr' : 'en';
    writeStore('opdeck_lang', lang);
    notice = '';
    applyLanguage();
    render();
  });
  ui.mode.addEventListener('change', startMatch);
  ui.goal.addEventListener('change', startMatch);
  $('btn-new-match').addEventListener('click', startMatch);
  $('btn-play-again').addEventListener('click', startMatch);
  $('btn-rules').addEventListener('click', () => ui.rulesModal.showModal());
  $('btn-log').addEventListener('click', () => {
    renderLog();
    ui.logModal.showModal();
  });
  $('btn-result-close').addEventListener('click', () => ui.resultModal.close());
  document.querySelectorAll('dialog .close').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

  document.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector('dialog[open]') || (e.target instanceof Element && e.target.matches('select'))) return;
    const key = e.key.toLowerCase();
    if (key >= '1' && key <= '7') playSlot(Number(key) - 1);
    else if (key === 'r') redraw();
    else if (key === 's') snap();
    else if (key === 'e') passTurn();
  });

  applyLanguage();
  startMatch();
})();
