(function () {
  'use strict';

  const { Cards, Engine, AI } = window.OpDeck;

  const CATEGORY_META = {
    boost: { label: 'Boost', cls: 'cat-boost' },
    disrupt: { label: 'Disrupt', cls: 'cat-disrupt' },
    tactic: { label: 'Tactic', cls: 'cat-tactic' },
    guard: { label: 'Guard', cls: 'cat-guard' },
  };

  function makeCategoryIcon(category) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.3');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    if (category === 'boost') {
      path.setAttribute('d', 'M12 19V5M5 12l7-7 7 7');
    } else if (category === 'disrupt') {
      path.setAttribute('d', 'M12 5v14M5 12l7 7 7-7');
    } else if (category === 'tactic') {
      path.setAttribute('d', 'M7 16l-4-4 4-4M17 8l4 4-4 4M3 12h18');
    } else {
      path.setAttribute('d', 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z');
    }
    svg.appendChild(path);
    return svg;
  }

  let state = Engine.createMatch({ mode: 'ai', targetScore: 100 });
  let selectedCardUid = null;
  let aiBusy = false;
  let privacyPending = false;
  let resultShown = false;

  const els = {
    turnPill: document.getElementById('turn-pill'),
    modeSelect: document.getElementById('mode-select'),
    targetSelect: document.getElementById('target-select'),
    btnRules: document.getElementById('btn-rules'),
    btnNewMatch: document.getElementById('btn-new-match'),

    panels: [document.getElementById('panel-p0'), document.getElementById('panel-p1')],
    names: [document.getElementById('p0-name'), document.getElementById('p1-name')],
    turnBadges: [document.getElementById('p0-turn-badge'), document.getElementById('p1-turn-badge')],
    shieldsWrap: [document.getElementById('p0-shields'), document.getElementById('p1-shields')],
    shieldsText: [document.getElementById('p0-shield-text'), document.getElementById('p1-shield-text')],
    scores: [document.getElementById('p0-score'), document.getElementById('p1-score')],
    goals: [document.getElementById('p0-goal'), document.getElementById('p1-goal')],
    progress: [document.getElementById('p0-progress'), document.getElementById('p1-progress')],
    traits: [document.getElementById('p0-traits'), document.getElementById('p1-traits')],
    previews: [document.getElementById('p0-preview'), document.getElementById('p1-preview')],

    apPips: document.getElementById('ap-pips'),
    apText: document.getElementById('ap-text'),
    promptText: document.getElementById('prompt-text'),
    btnPlaySelf: document.getElementById('btn-play-self'),
    btnPlayOpp: document.getElementById('btn-play-opp'),
    btnPlayBoard: document.getElementById('btn-play-board'),
    btnCancelSelect: document.getElementById('btn-cancel-select'),
    btnEndTurn: document.getElementById('btn-end-turn'),

    privacyGate: document.getElementById('privacy-gate'),
    privacyLabel: document.getElementById('privacy-label'),
    btnRevealHand: document.getElementById('btn-reveal-hand'),
    handGrid: document.getElementById('hand-grid'),

    logCount: document.getElementById('log-count'),
    historyList: document.getElementById('history-list'),
    srAnnouncer: document.getElementById('sr-announcer'),

    modalRules: document.getElementById('modal-rules'),
    btnCloseRules: document.getElementById('btn-close-rules'),
    modalResult: document.getElementById('modal-result'),
    resultHeading: document.getElementById('result-heading'),
    resultBadge: document.getElementById('result-badge'),
    resultSummary: document.getElementById('result-summary'),
    resultMetrics: document.getElementById('result-metrics'),
    resultChart: document.getElementById('result-chart'),
    btnResultClose: document.getElementById('btn-result-close'),
    btnPlayAgain: document.getElementById('btn-play-again'),
  };

  function announce(msg) {
    els.srAnnouncer.textContent = msg;
  }

  function reducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function getSelectedCard() {
    if (!selectedCardUid) return null;
    const actor = state.players[state.activeIndex];
    return actor.hand.find((c) => c.uid === selectedCardUid) || null;
  }

  function startNewMatch() {
    const mode = els.modeSelect.value;
    const targetScore = Number(els.targetSelect.value) || 100;
    aiBusy = false;
    selectedCardUid = null;
    privacyPending = false;
    resultShown = false;
    if (els.modalResult.open) els.modalResult.close();
    state = Engine.createMatch({ mode, targetScore });
    announce(`New match started. Goal ${targetScore} points.`);
    render();
  }

  function formatDelta(delta) {
    if (delta > 0) return `+${delta}`;
    if (delta < 0) return `${delta}`;
    return '±0';
  }

  function renderTraits(container, score) {
    container.replaceChildren();
    const chips = [];
    if (Cards.isPrime(score)) {
      chips.push({ text: 'Prime', cls: 'trait-chip is-prime' });
    }
    chips.push({ text: score % 2 === 0 ? 'Even' : 'Odd', cls: 'trait-chip' });
    chips.push({ text: `Ones: ${score % 10}`, cls: 'trait-chip tabular' });

    for (const c of chips) {
      const span = document.createElement('span');
      span.className = c.cls;
      span.textContent = c.text;
      container.appendChild(span);
    }
  }

  function renderPreviewBadge(el, beforeScore, nextScore) {
    if (nextScore === null || nextScore === undefined) {
      el.hidden = true;
      return;
    }
    const delta = nextScore - beforeScore;
    el.hidden = false;
    el.textContent = `${beforeScore} → ${nextScore} (${formatDelta(delta)})`;
    el.className = 'preview-pill tabular';
    if (delta > 0) el.classList.add('is-gain');
    else if (delta < 0) el.classList.add('is-loss');
  }

  function renderPanels() {
    const target = state.config.targetScore;
    const active = state.activeIndex;
    const selCard = getSelectedCard();
    const selDef = selCard ? Cards.CARD_BY_ID[selCard.id] : null;
    const validTargets = selDef ? Engine.resolveTargetsForCard(selDef) : [];
    const actor = state.players[active];
    const opp = state.players[1 - active];

    // Precompute preview values for active player & opponent panels
    const panelPreviews = [null, null];
    const panelTargetable = [false, false];

    if (selDef && !aiBusy && !privacyPending && state.winnerIndex === null) {
      if (validTargets.includes('self')) {
        const res = Engine.getPlayPreview(state, active, selCard.uid, 'self');
        if (res.ok) {
          panelPreviews[active] = res.preview.self;
          panelTargetable[active] = true;
        }
      }
      if (validTargets.includes('opp')) {
        const res = Engine.getPlayPreview(state, active, selCard.uid, 'opp');
        if (res.ok) {
          panelPreviews[1 - active] = res.preview.opp;
          panelTargetable[1 - active] = true;
        }
      }
      if (validTargets.includes('board')) {
        const res = Engine.getPlayPreview(state, active, selCard.uid, 'board');
        if (res.ok) {
          panelPreviews[active] = res.preview.self;
          panelPreviews[1 - active] = res.preview.opp;
          panelTargetable[0] = true;
          panelTargetable[1] = true;
        }
      }
    }

    for (let i = 0; i < 2; i++) {
      const p = state.players[i];
      const panel = els.panels[i];
      els.names[i].textContent = p.name;
      els.scores[i].textContent = String(p.score);
      els.goals[i].textContent = `/ ${target}`;

      const pct = Math.min(100, Math.round((p.score / target) * 100));
      els.progress[i].style.width = `${pct}%`;

      if (p.shields > 0) {
        els.shieldsWrap[i].hidden = false;
        els.shieldsText[i].textContent = `Barrier ×${p.shields}`;
      } else {
        els.shieldsWrap[i].hidden = true;
      }

      if (state.winnerIndex === i) {
        els.turnBadges[i].hidden = false;
        els.turnBadges[i].textContent = state.exactHit ? 'Winner · Exact' : 'Winner';
      } else if (state.winnerIndex === null && active === i) {
        els.turnBadges[i].hidden = false;
        els.turnBadges[i].textContent = p.isAi && aiBusy ? 'Thinking…' : 'Active';
      } else {
        els.turnBadges[i].hidden = true;
      }

      panel.classList.toggle('is-active', active === i && state.winnerIndex === null);
      panel.classList.toggle('is-winner', state.winnerIndex === i);
      panel.classList.toggle('is-targetable', panelTargetable[i]);
      panel.tabIndex = panelTargetable[i] ? 0 : -1;

      renderTraits(els.traits[i], p.score);
      renderPreviewBadge(els.previews[i], p.score, panelPreviews[i]);
    }
  }

  function renderCommandStrip() {
    const turnMaxAp =
      state.turn === 1 && state.activeIndex === 0 ? 1 : state.config.startingAp;
    els.apPips.replaceChildren();
    for (let i = 0; i < turnMaxAp; i++) {
      const pip = document.createElement('span');
      pip.className = 'ap-pip' + (i < state.ap ? ' is-full' : '');
      els.apPips.appendChild(pip);
    }

    const turnLabel =
      state.turn === 1 && state.activeIndex === 0
        ? `${state.ap} / 1 AP (Turn 1 opener)`
        : `${state.ap} / ${turnMaxAp} AP`;
    els.apText.textContent = turnLabel;

    const selCard = getSelectedCard();
    els.btnPlaySelf.hidden = true;
    els.btnPlayOpp.hidden = true;
    els.btnPlayBoard.hidden = true;
    els.btnCancelSelect.hidden = true;

    if (state.winnerIndex !== null) {
      const winner = state.players[state.winnerIndex];
      els.promptText.textContent = `${winner.name} wins ${winner.score} to ${state.players[1 - state.winnerIndex].score}.`;
      els.btnEndTurn.disabled = true;
      return;
    }

    if (aiBusy) {
      els.promptText.textContent = 'Axiom is evaluating operations…';
      els.btnEndTurn.disabled = true;
      return;
    }

    if (privacyPending) {
      els.promptText.textContent = `Hand hidden for ${state.players[state.activeIndex].name}.`;
      els.btnEndTurn.disabled = true;
      return;
    }

    els.btnEndTurn.disabled = false;

    if (!selCard) {
      if (state.ap === 0) {
        els.promptText.textContent = '0 AP left — click End Turn (E) to continue.';
      } else if (state.suddenDeath) {
        els.promptText.textContent = 'Sudden Death! Break the tie above the goal to win.';
      } else {
        els.promptText.textContent = 'Select a card (1–5) to preview its math, then pick a target.';
      }
      return;
    }

    const def = Cards.CARD_BY_ID[selCard.id];
    const validTargets = Engine.resolveTargetsForCard(def);
    els.btnCancelSelect.hidden = false;

    if (validTargets.includes('board')) {
      const res = Engine.getPlayPreview(state, state.activeIndex, selCard.uid, 'board');
      els.promptText.textContent = res.ok ? res.preview.detail : res.reason;
      els.btnPlayBoard.hidden = false;
      els.btnPlayBoard.disabled = !res.ok;
      return;
    }

    if (validTargets.includes('self') && validTargets.includes('opp')) {
      const selfRes = Engine.getPlayPreview(state, state.activeIndex, selCard.uid, 'self');
      const oppRes = Engine.getPlayPreview(state, state.activeIndex, selCard.uid, 'opp');
      els.promptText.textContent = `Choose target for ${selCard.name} (S = Self, O = Foe), or click a score panel.`;
      els.btnPlaySelf.hidden = false;
      els.btnPlaySelf.disabled = !selfRes.ok;
      els.btnPlaySelf.textContent = `Self (${selfRes.ok ? selfRes.preview.self : selfRes.reason})`;
      els.btnPlayOpp.hidden = false;
      els.btnPlayOpp.disabled = !oppRes.ok;
      els.btnPlayOpp.textContent = `${state.players[1 - state.activeIndex].name} (${oppRes.ok ? oppRes.preview.opp : oppRes.reason})`;
      return;
    }

    const onlyTarget = validTargets[0];
    const res = Engine.getPlayPreview(state, state.activeIndex, selCard.uid, onlyTarget);
    els.promptText.textContent = res.ok ? res.preview.detail : res.reason;
    if (onlyTarget === 'self') {
      els.btnPlaySelf.hidden = false;
      els.btnPlaySelf.disabled = !res.ok;
      els.btnPlaySelf.textContent = `Play on ${state.players[state.activeIndex].name}`;
    } else {
      els.btnPlayOpp.hidden = false;
      els.btnPlayOpp.disabled = !res.ok;
      els.btnPlayOpp.textContent = `Play on ${state.players[1 - state.activeIndex].name}`;
    }
  }

  function describeCardEffect(cardInst, actorIndex) {
    const def = Cards.CARD_BY_ID[cardInst.id];
    const targets = Engine.resolveTargetsForCard(def);

    if (state.ap < cardInst.cost) {
      return { playable: false, text: `Needs ${cardInst.cost} AP`, blocked: true };
    }

    if (targets.length === 2) {
      const s = Engine.getPlayPreview(state, actorIndex, cardInst.uid, 'self');
      const o = Engine.getPlayPreview(state, actorIndex, cardInst.uid, 'opp');
      if (!s.ok && !o.ok) {
        return { playable: false, text: s.reason, blocked: true };
      }
      const sPart = s.ok ? `Self→${s.preview.self}` : 'Self N/A';
      const oPart = o.ok ? `Foe→${o.preview.opp}` : 'Foe N/A';
      return { playable: true, text: `${sPart} · ${oPart}`, blocked: false };
    }

    const res = Engine.getPlayPreview(state, actorIndex, cardInst.uid, targets[0]);
    if (!res.ok) {
      return { playable: false, text: res.reason, blocked: true };
    }
    return { playable: true, text: res.preview.detail, blocked: false };
  }

  function renderHand() {
    const active = state.activeIndex;
    const actor = state.players[active];

    if (privacyPending && state.winnerIndex === null) {
      els.privacyGate.hidden = false;
      els.privacyLabel.textContent = `Pass device to ${actor.name} before revealing cards.`;
      els.handGrid.hidden = true;
      return;
    }

    els.privacyGate.hidden = true;
    els.handGrid.hidden = false;
    els.handGrid.replaceChildren();

    const interactive = !aiBusy && !actor.isAi && state.winnerIndex === null;

    actor.hand.forEach((card, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'op-card';
      btn.setAttribute('role', 'listitem');
      if (card.uid === selectedCardUid) {
        btn.classList.add('is-selected');
      }

      const effect = describeCardEffect(card, active);
      btn.disabled = !interactive || !effect.playable;

      const meta = CATEGORY_META[card.category] || CATEGORY_META.tactic;

      const top = document.createElement('div');
      top.className = 'card-top';

      const cat = document.createElement('span');
      cat.className = `cat-badge ${meta.cls}`;
      cat.appendChild(makeCategoryIcon(card.category));
      const catText = document.createElement('span');
      catText.textContent = meta.label;
      cat.appendChild(catText);

      const cost = document.createElement('span');
      cost.className = 'cost-pill tabular';
      cost.textContent = `${card.cost} AP`;

      top.append(cat, cost);

      const main = document.createElement('div');
      main.className = 'card-main';

      const name = document.createElement('div');
      name.className = 'card-name';
      name.textContent = card.name;

      const formula = document.createElement('div');
      formula.className = 'card-formula';
      formula.textContent = card.formula;

      main.append(name, formula);

      const foot = document.createElement('div');
      foot.className = 'card-foot';

      const eff = document.createElement('span');
      eff.className = 'card-effect tabular' + (effect.blocked ? ' is-blocked' : '');
      eff.textContent = effect.text;

      const key = document.createElement('span');
      key.className = 'card-hotkey';
      key.textContent = `[${idx + 1}]`;

      foot.append(eff, key);
      btn.append(top, main, foot);

      btn.addEventListener('click', () => handleCardClick(card));
      els.handGrid.appendChild(btn);
    });
  }

  function renderHistory() {
    const count = state.history.length;
    const plural = new Intl.PluralRules('en').select(count);
    els.logCount.textContent = `${count} ${plural === 'one' ? 'play' : 'plays'}`;

    els.historyList.replaceChildren();
    if (count === 0) {
      const empty = document.createElement('li');
      empty.className = 'history-empty';
      empty.textContent = 'No operations played yet.';
      els.historyList.appendChild(empty);
      return;
    }

    for (const item of state.history.slice(0, 24)) {
      const li = document.createElement('li');
      li.className = 'history-item';

      const left = document.createElement('span');
      const actorStrong = document.createElement('strong');
      actorStrong.textContent = `T${item.turn} · ${item.actorName}`;
      left.appendChild(actorStrong);
      left.append(` played ${item.cardName}`);

      const right = document.createElement('span');
      right.className = 'history-eq tabular';
      right.textContent = `${item.detail} (${item.scoresAfter[0]}–${item.scoresAfter[1]})`;

      li.append(left, right);
      els.historyList.appendChild(li);
    }
  }

  function renderResultChart() {
    const svg = els.resultChart;
    svg.replaceChildren();
    const pts = state.scoreTimeline.slice();
    pts.push({
      turn: state.turn,
      p1: state.players[0].score,
      p2: state.players[1].score,
    });

    const w = 360;
    const h = 120;
    const padX = 24;
    const padY = 14;
    const maxScore = Math.max(
      state.config.targetScore,
      ...pts.map((p) => Math.max(p.p1, p.p2))
    );
    const maxTurn = Math.max(1, pts[pts.length - 1].turn);

    const xOf = (t) => padX + (t / maxTurn) * (w - padX * 2);
    const yOf = (s) => h - padY - (s / maxScore) * (h - padY * 2);

    // Target threshold line
    const goalY = yOf(state.config.targetScore);
    const goalLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    goalLine.setAttribute('x1', String(padX));
    goalLine.setAttribute('x2', String(w - padX));
    goalLine.setAttribute('y1', goalY.toFixed(1));
    goalLine.setAttribute('y2', goalY.toFixed(1));
    goalLine.setAttribute('stroke', '#e5a93b');
    goalLine.setAttribute('stroke-dasharray', '4 3');
    goalLine.setAttribute('stroke-opacity', '0.6');
    svg.appendChild(goalLine);

    const drawSeries = (key, color) => {
      const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      poly.setAttribute('fill', 'none');
      poly.setAttribute('stroke', color);
      poly.setAttribute('stroke-width', '2.5');
      poly.setAttribute('stroke-linecap', 'round');
      poly.setAttribute('stroke-linejoin', 'round');
      const coords = pts.map((p) => `${xOf(p.turn).toFixed(1)},${yOf(p[key]).toFixed(1)}`).join(' ');
      poly.setAttribute('points', coords);
      svg.appendChild(poly);
    };

    drawSeries('p1', '#45c486');
    drawSeries('p2', '#6fa8ff');
  }

  function showVictoryModal() {
    if (resultShown || state.winnerIndex === null) return;
    resultShown = true;
    const winner = state.players[state.winnerIndex];
    const loser = state.players[1 - state.winnerIndex];

    els.resultHeading.textContent = `${winner.name} Wins`;
    els.resultBadge.hidden = !state.exactHit;
    els.resultSummary.textContent = state.exactHit
      ? `${winner.name} landed squarely on ${state.config.targetScore} to defeat ${loser.name} (${loser.score}).`
      : `${winner.name} reached ${winner.score} against ${loser.name}'s ${loser.score}.`;

    els.resultMetrics.replaceChildren();
    const metrics = [
      { label: 'Turns', val: String(state.turn) },
      { label: 'Lead Changes', val: String(state.leadChanges) },
      { label: 'Final Score', val: `${winner.score} – ${loser.score}` },
    ];
    for (const m of metrics) {
      const box = document.createElement('div');
      box.className = 'metric-box';
      const l = document.createElement('span');
      l.className = 'metric-label';
      l.textContent = m.label;
      const v = document.createElement('span');
      v.className = 'metric-val tabular';
      v.textContent = m.val;
      box.append(l, v);
      els.resultMetrics.appendChild(box);
    }

    renderResultChart();
    if (!els.modalResult.open) {
      els.modalResult.showModal();
    }
  }

  function render() {
    els.turnPill.textContent = state.suddenDeath
      ? `Turn ${state.turn} · Sudden Death`
      : `Turn ${state.turn}`;
    renderPanels();
    renderCommandStrip();
    renderHand();
    renderHistory();
    if (state.winnerIndex !== null) {
      showVictoryModal();
    }
  }

  function executeCardPlay(cardUid, target) {
    const active = state.activeIndex;
    const res = Engine.playCard(state, active, cardUid, target);
    if (!res.ok) {
      announce(res.reason);
      return;
    }
    selectedCardUid = null;
    announce(`${res.entry.actorName} played ${res.entry.cardName}: ${res.entry.detail}`);
    render();
  }

  function handleCardClick(card) {
    if (aiBusy || privacyPending || state.winnerIndex !== null) return;
    const def = Cards.CARD_BY_ID[card.id];
    const targets = Engine.resolveTargetsForCard(def);

    if (selectedCardUid === card.uid) {
      // Second click on a single-target or board card confirms immediately
      if (targets.length === 1) {
        executeCardPlay(card.uid, targets[0]);
      } else {
        selectedCardUid = null;
        render();
      }
      return;
    }

    selectedCardUid = card.uid;
    render();
  }

  function handlePanelTargetClick(panelIndex) {
    const card = getSelectedCard();
    if (!card || aiBusy || privacyPending || state.winnerIndex !== null) return;
    const def = Cards.CARD_BY_ID[card.id];
    const targets = Engine.resolveTargetsForCard(def);

    if (targets.includes('board')) {
      executeCardPlay(card.uid, 'board');
      return;
    }

    const mapped = panelIndex === state.activeIndex ? 'self' : 'opp';
    if (targets.includes(mapped)) {
      executeCardPlay(card.uid, mapped);
    }
  }

  function runAiTurn() {
    aiBusy = true;
    selectedCardUid = null;
    render();

    const stepDelay = reducedMotion() ? 90 : 540;

    function step() {
      if (state.winnerIndex !== null) {
        aiBusy = false;
        render();
        return;
      }
      const action = AI.chooseNextAction(state, 1);
      if (action) {
        const res = Engine.playCard(state, 1, action.cardUid, action.target);
        if (res.ok) {
          announce(`Axiom played ${res.entry.cardName}: ${res.entry.detail}`);
        }
        render();
        if (state.winnerIndex === null && state.ap > 0) {
          setTimeout(step, stepDelay);
          return;
        }
      }

      if (state.winnerIndex === null) {
        setTimeout(() => {
          Engine.endTurn(state);
          aiBusy = false;
          announce(`Turn ${state.turn}. Your turn with 2 AP.`);
          render();
        }, reducedMotion() ? 60 : 320);
      } else {
        aiBusy = false;
        render();
      }
    }

    setTimeout(step, stepDelay);
  }

  function handleEndTurn() {
    if (aiBusy || privacyPending || state.winnerIndex !== null) return;
    selectedCardUid = null;
    Engine.endTurn(state);

    if (state.players[state.activeIndex].isAi) {
      runAiTurn();
      return;
    }

    if (state.config.mode === 'local') {
      privacyPending = true;
    }
    render();
  }

  // Event bindings
  els.modeSelect.addEventListener('change', startNewMatch);
  els.targetSelect.addEventListener('change', startNewMatch);
  els.btnNewMatch.addEventListener('click', startNewMatch);
  els.btnPlayAgain.addEventListener('click', startNewMatch);

  els.btnRules.addEventListener('click', () => els.modalRules.showModal());
  els.btnCloseRules.addEventListener('click', () => els.modalRules.close());
  els.btnResultClose.addEventListener('click', () => els.modalResult.close());

  els.btnRevealHand.addEventListener('click', () => {
    privacyPending = false;
    render();
  });

  els.btnCancelSelect.addEventListener('click', () => {
    selectedCardUid = null;
    render();
  });

  els.btnPlaySelf.addEventListener('click', () => {
    const c = getSelectedCard();
    if (c) executeCardPlay(c.uid, 'self');
  });

  els.btnPlayOpp.addEventListener('click', () => {
    const c = getSelectedCard();
    if (c) executeCardPlay(c.uid, 'opp');
  });

  els.btnPlayBoard.addEventListener('click', () => {
    const c = getSelectedCard();
    if (c) executeCardPlay(c.uid, 'board');
  });

  els.btnEndTurn.addEventListener('click', handleEndTurn);

  els.panels.forEach((panel, idx) => {
    panel.addEventListener('click', () => handlePanelTargetClick(idx));
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handlePanelTargetClick(idx);
      }
    });
  });

  document.addEventListener('keydown', (e) => {
    if (els.modalRules.open || els.modalResult.open) return;
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (aiBusy || privacyPending || state.winnerIndex !== null) return;

    if (e.key >= '1' && e.key <= '6') {
      const idx = Number(e.key) - 1;
      const actor = state.players[state.activeIndex];
      const card = actor.hand[idx];
      if (card) {
        const eff = describeCardEffect(card, state.activeIndex);
        if (eff.playable) handleCardClick(card);
      }
      return;
    }

    const sel = getSelectedCard();
    if (sel) {
      const def = Cards.CARD_BY_ID[sel.id];
      const targets = Engine.resolveTargetsForCard(def);
      if (e.key === 'Escape') {
        selectedCardUid = null;
        render();
      } else if ((e.key === 's' || e.key === 'S') && targets.includes('self')) {
        executeCardPlay(sel.uid, 'self');
      } else if ((e.key === 'o' || e.key === 'O') && targets.includes('opp')) {
        executeCardPlay(sel.uid, 'opp');
      } else if (
        e.key === 'Enter' &&
        targets.length === 1 &&
        !(e.target && e.target.closest && e.target.closest('button, [role="button"]'))
      ) {
        executeCardPlay(sel.uid, targets[0]);
      }
      return;
    }

    if (e.key === 'e' || e.key === 'E') {
      handleEndTurn();
    }
  });

  render();
})();
