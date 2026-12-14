(function () {
  'use strict';

  const { Cards, Engine, AI, I18n } = window.OpDeck;

  let lang = I18n.detectLang();
  function t() {
    return I18n.STRINGS[lang] || I18n.STRINGS.en;
  }

  function cardText(card) {
    if (lang === 'tr' && I18n.CARD_TR[card.id]) {
      return I18n.CARD_TR[card.id];
    }
    return { name: card.name, formula: card.formula };
  }

  function detailText(detail) {
    return I18n.localizeDetail(detail, lang);
  }

  function suitClass(category) {
    return `suit-${category}`;
  }

  function makeSuitIcon(category) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '12');
    svg.setAttribute('height', '12');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.5');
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
    } else if (category === 'trap') {
      path.setAttribute('d', 'M9 14l-4-4 4-4M5 10h11a4 4 0 0 1 0 8h-1');
    } else if (category === 'aura') {
      path.setAttribute('d', 'M12 3v3M12 18v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M3 12h3M18 12h3');
    } else {
      path.setAttribute('d', 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z');
    }
    svg.appendChild(path);
    return svg;
  }

  let state = Engine.createMatch({ mode: 'ai', targetScore: 100 });
  let hoveredCardUid = null;
  let lastPlayedCard = null;
  let aiBusy = false;
  let autoEndTimer = null;
  let privacyPending = false;
  let resultShown = false;

  const els = {
    langSelect: document.getElementById('lang-select'),
    turnPill: document.getElementById('turn-pill'),
    modeSelect: document.getElementById('mode-select'),
    targetSelect: document.getElementById('target-select'),
    btnRules: document.getElementById('btn-rules'),
    btnNewMatch: document.getElementById('btn-new-match'),

    locationName: document.getElementById('location-name'),
    locationDesc: document.getElementById('location-desc'),

    panels: [document.getElementById('panel-p0'), document.getElementById('panel-p1')],
    names: [document.getElementById('p0-name'), document.getElementById('p1-name')],
    turnBadges: [document.getElementById('p0-turn-badge'), document.getElementById('p1-turn-badge')],
    p1Intent: document.getElementById('p1-intent'),
    shieldsWrap: [document.getElementById('p0-shields'), document.getElementById('p1-shields')],
    shieldsText: [document.getElementById('p0-shield-text'), document.getElementById('p1-shield-text')],
    traps: [document.getElementById('p0-trap'), document.getElementById('p1-trap')],
    auras: [document.getElementById('p0-aura'), document.getElementById('p1-aura')],
    scores: [document.getElementById('p0-score'), document.getElementById('p1-score')],
    goals: [document.getElementById('p0-goal'), document.getElementById('p1-goal')],
    progress: [document.getElementById('p0-progress'), document.getElementById('p1-progress')],
    previews: [document.getElementById('p0-preview'), document.getElementById('p1-preview')],

    oppHandFan: document.getElementById('opp-hand-fan'),
    playedSlot: document.getElementById('played-slot'),
    lastEquation: document.getElementById('last-equation'),

    apLabel: document.querySelector('.ap-label'),
    apPips: document.getElementById('ap-pips'),
    apText: document.getElementById('ap-text'),
    btnRedraw: document.getElementById('btn-redraw'),
    btnEndTurn: document.getElementById('btn-end-turn'),

    privacyGate: document.getElementById('privacy-gate'),
    privacyLabel: document.getElementById('privacy-label'),
    btnRevealHand: document.getElementById('btn-reveal-hand'),
    handGrid: document.getElementById('hand-grid'),

    logTitle: document.getElementById('log-title'),
    logCount: document.getElementById('log-count'),
    historyList: document.getElementById('history-list'),
    srAnnouncer: document.getElementById('sr-announcer'),

    modalRules: document.getElementById('modal-rules'),
    rulesHeading: document.getElementById('rules-heading'),
    rulesIntro: document.getElementById('rules-intro'),
    rulesList: document.getElementById('rules-list'),
    btnCloseRules: document.getElementById('btn-close-rules'),

    modalResult: document.getElementById('modal-result'),
    resultHeading: document.getElementById('result-heading'),
    resultBadge: document.getElementById('result-badge'),
    resultSummary: document.getElementById('result-summary'),
    resultMetrics: document.getElementById('result-metrics'),
    chartCaption: document.getElementById('chart-caption'),
    resultChart: document.getElementById('result-chart'),
    btnResultClose: document.getElementById('btn-result-close'),
    btnPlayAgain: document.getElementById('btn-play-again'),
  };

  function playerDisplayName(idx) {
    const tr = t();
    if (state.config.mode === 'local') {
      return idx === 0 ? tr.p1 : tr.p2;
    }
    return idx === 0 ? tr.you : tr.axiom;
  }

  function announce(msg) {
    els.srAnnouncer.textContent = msg;
  }

  function reducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function formatDelta(delta) {
    if (delta > 0) return `+${delta}`;
    if (delta < 0) return `${delta}`;
    return '±0';
  }

  function clearAutoEndTimer() {
    if (autoEndTimer !== null) {
      clearTimeout(autoEndTimer);
      autoEndTimer = null;
    }
  }

  function applyStaticTranslations() {
    const tr = t();
    document.documentElement.lang = lang;
    document.title = tr.appTitle;
    els.langSelect.value = lang;

    els.modeSelect.options[0].textContent = tr.modeAi;
    els.modeSelect.options[1].textContent = tr.modeLocal;
    els.targetSelect.options[0].textContent = tr.goalOption(75);
    els.targetSelect.options[1].textContent = tr.goalOption(100);
    els.targetSelect.options[2].textContent = tr.goalOption(150);

    els.btnRules.textContent = tr.rulesBtn;
    els.btnNewMatch.textContent = tr.newDealBtn;
    els.apLabel.textContent = tr.energy;
    els.btnEndTurn.textContent = tr.endTurnBtn;
    els.btnRevealHand.textContent = tr.revealHand;
    els.logTitle.textContent = tr.tableLog;

    els.rulesHeading.textContent = tr.rulesHeading;
    els.btnCloseRules.textContent = tr.closeBtn;
    els.rulesIntro.textContent = tr.rulesIntro;
    els.rulesList.replaceChildren();
    for (const item of tr.rulesItems) {
      const li = document.createElement('li');
      li.textContent = item;
      els.rulesList.appendChild(li);
    }

    els.resultBadge.textContent = tr.exactBadge;
    els.chartCaption.textContent = tr.chartCaption;
    els.btnResultClose.textContent = tr.inspectBtn;
    els.btnPlayAgain.textContent = tr.dealAgainBtn;
  }

  function startNewMatch() {
    clearAutoEndTimer();
    const mode = els.modeSelect.value;
    const targetScore = Number(els.targetSelect.value) || 100;
    aiBusy = false;
    hoveredCardUid = null;
    lastPlayedCard = null;
    privacyPending = false;
    resultShown = false;
    if (els.modalResult.open) els.modalResult.close();
    state = Engine.createMatch({ mode, targetScore });
    render();
  }

  function renderPreviewBadge(el, beforeScore, nextScore) {
    if (nextScore === null || nextScore === undefined) {
      el.hidden = true;
      return;
    }
    const delta = nextScore - beforeScore;
    el.hidden = false;
    el.textContent = `→ ${nextScore} (${formatDelta(delta)})`;
    el.className = 'preview-pill tabular';
    if (delta > 0) el.classList.add('is-gain');
    else if (delta < 0) el.classList.add('is-loss');
  }

  function updateHoverPreviews() {
    const active = state.activeIndex;
    const panelPreviews = [null, null];

    if (hoveredCardUid && !aiBusy && !privacyPending && state.winnerIndex === null) {
      const actor = state.players[active];
      const card = actor.hand.find((c) => c.uid === hoveredCardUid);
      if (card) {
        const def = Cards.CARD_BY_ID[card.id];
        const res = Engine.getPlayPreview(state, active, card.uid, def.targetMode);
        if (res.ok) {
          if (res.preview.self !== null && res.preview.self !== undefined) {
            panelPreviews[active] = res.preview.self;
          }
          if (res.preview.opp !== null && res.preview.opp !== undefined) {
            panelPreviews[1 - active] = res.preview.opp;
          }
        }
      }
    }

    for (let i = 0; i < 2; i++) {
      renderPreviewBadge(els.previews[i], state.players[i].score, panelPreviews[i]);
    }
  }

  function renderPanels() {
    const tr = t();
    const target = state.config.targetScore;
    const active = state.activeIndex;

    const loc = tr.locations[state.location] || tr.locations.classic;
    els.locationName.textContent = `${tr.locationPrefix}: ${loc.name}`;
    els.locationDesc.textContent = loc.desc;

    for (let i = 0; i < 2; i++) {
      const p = state.players[i];
      els.names[i].textContent = playerDisplayName(i);
      els.scores[i].textContent = String(p.score);
      els.goals[i].textContent = `/ ${target}`;

      const pct = Math.min(100, Math.round((p.score / target) * 100));
      els.progress[i].style.width = `${pct}%`;

      if (p.shields > 0) {
        els.shieldsWrap[i].hidden = false;
        els.shieldsText[i].textContent = tr.shieldText(p.shields);
      } else {
        els.shieldsWrap[i].hidden = true;
      }

      if (p.trap) {
        els.traps[i].hidden = false;
        els.traps[i].textContent = tr.trapText;
      } else {
        els.traps[i].hidden = true;
      }

      if (p.aura) {
        els.auras[i].hidden = false;
        els.auras[i].textContent =
          p.aura.type === 'boost'
            ? tr.auraBoostText(p.aura.turns)
            : tr.auraIncomeText(p.aura.turns);
      } else {
        els.auras[i].hidden = true;
      }

      if (state.winnerIndex === i) {
        els.turnBadges[i].hidden = false;
        els.turnBadges[i].textContent = state.exactHit ? tr.winnerExactTag : tr.winnerTag;
      } else if (state.winnerIndex === null && active === i) {
        els.turnBadges[i].hidden = false;
        els.turnBadges[i].textContent = p.isAi && aiBusy ? tr.thinkingTag : tr.activeTag;
      } else {
        els.turnBadges[i].hidden = true;
      }

      els.panels[i].classList.toggle('is-active', active === i && state.winnerIndex === null);
      els.panels[i].classList.toggle('is-winner', state.winnerIndex === i);
    }

    if (state.config.mode === 'ai' && state.winnerIndex === null && active === 0 && !aiBusy) {
      const intent = AI.peekIntent(state, 1);
      if (intent) {
        els.p1Intent.hidden = false;
        const lbl = tr.intentLabels[intent.category] || intent.label;
        els.p1Intent.textContent = `${tr.intentPrefix}: ${lbl} (${intent.symbol})`;
        els.p1Intent.className = 'intent-badge' + (intent.category === 'disrupt' ? ' is-attack' : '');
      } else {
        els.p1Intent.hidden = true;
      }
    } else {
      els.p1Intent.hidden = true;
    }

    const oppIndex = state.config.mode === 'ai' ? 1 : 1 - active;
    const oppCount = state.players[oppIndex].hand.length;
    els.oppHandFan.replaceChildren();
    for (let i = 0; i < oppCount; i++) {
      const back = document.createElement('div');
      back.className = 'card-back';
      els.oppHandFan.appendChild(back);
    }

    updateHoverPreviews();
  }

  function buildCardFace(card, opts = {}) {
    const tr = t();
    const { isTableCard = false, hotkey = null, footerText = '', blocked = false } = opts;
    const ct = cardText(card);

    const el = document.createElement(isTableCard ? 'div' : 'button');
    if (!isTableCard) el.type = 'button';
    el.className = 'play-card' + (isTableCard ? ' is-table-card' : '');

    const inner = document.createElement('div');
    inner.className = 'play-card-inner';

    const top = document.createElement('div');
    top.className = 'card-corner-top';

    const suit = document.createElement('span');
    suit.className = `card-suit ${suitClass(card.category)}`;
    suit.appendChild(makeSuitIcon(card.category));
    const suitLabel = document.createElement('span');
    suitLabel.textContent = tr.suits[card.category] || card.category;
    suit.appendChild(suitLabel);

    const ap = document.createElement('span');
    ap.className = 'card-ap tabular';
    ap.textContent = lang === 'tr' ? `${card.cost} EP` : `${card.cost} AP`;
    top.append(suit, ap);

    const center = document.createElement('div');
    center.className = 'card-center';

    const sym = document.createElement('div');
    sym.className = 'card-symbol tabular';
    sym.textContent = card.symbol;

    const title = document.createElement('div');
    title.className = 'card-title';
    title.textContent = ct.name;
    center.append(sym, title);

    const rule = document.createElement('div');
    rule.className = 'card-rule tabular' + (blocked ? ' is-blocked' : '');
    rule.textContent = footerText || ct.formula;

    inner.append(top, center, rule);

    if (!isTableCard && hotkey !== null) {
      const bot = document.createElement('div');
      bot.className = 'card-corner-bot';
      const f = document.createElement('span');
      f.className = 'card-hotkey';
      f.textContent = ct.formula;
      const k = document.createElement('span');
      k.className = 'card-hotkey';
      k.textContent = `[${hotkey}]`;
      bot.append(f, k);
      inner.appendChild(bot);
    }

    el.appendChild(inner);
    return el;
  }

  function renderCenterTable() {
    const tr = t();
    const turnMaxAp =
      state.turn === 1 && state.activeIndex === 0 ? 1 : state.config.startingAp;
    els.apPips.replaceChildren();
    for (let i = 0; i < turnMaxAp; i++) {
      const pip = document.createElement('span');
      pip.className = 'ap-pip' + (i < state.ap ? ' is-full' : '');
      els.apPips.appendChild(pip);
    }
    els.apText.textContent =
      state.turn === 1 && state.activeIndex === 0
        ? tr.apOpener(state.ap)
        : tr.apNormal(state.ap, turnMaxAp);

    const canAct = !aiBusy && !privacyPending && state.winnerIndex === null && autoEndTimer === null;
    els.btnRedraw.disabled = !canAct || state.redrawsLeft <= 0;
    els.btnRedraw.textContent = tr.redrawBtn(state.redrawsLeft);
    els.btnEndTurn.disabled = !canAct;

    els.playedSlot.replaceChildren();
    if (!lastPlayedCard) {
      const empty = document.createElement('div');
      empty.className = 'slot-empty';
      empty.textContent = tr.emptySlot;
      els.playedSlot.appendChild(empty);
      els.lastEquation.textContent = tr.hoverHint;
    } else {
      els.playedSlot.appendChild(
        buildCardFace(lastPlayedCard.card, { isTableCard: true })
      );
      els.lastEquation.textContent = `${playerDisplayName(lastPlayedCard.actorIndex)}: ${detailText(lastPlayedCard.detail)}`;
    }
  }

  function localizeReason(res, cost) {
    const tr = t();
    if (res.reasonKey && tr.reasons[res.reasonKey]) {
      const r = tr.reasons[res.reasonKey];
      return typeof r === 'function' ? r(cost) : r;
    }
    return res.reason;
  }

  function describeCardEffect(cardInst, actorIndex) {
    const tr = t();
    const def = Cards.CARD_BY_ID[cardInst.id];
    if (state.ap < cardInst.cost) {
      return { playable: false, text: tr.reasons.needAp(cardInst.cost), blocked: true };
    }
    const res = Engine.getPlayPreview(state, actorIndex, cardInst.uid, def.targetMode);
    if (!res.ok) {
      return { playable: false, text: localizeReason(res, cardInst.cost), blocked: true };
    }
    return { playable: true, text: res.preview.detail, blocked: false };
  }

  function renderHand() {
    const tr = t();
    const active = state.activeIndex;
    const actor = state.players[active];

    if (state.config.mode === 'local' && privacyPending && state.winnerIndex === null) {
      els.privacyGate.hidden = false;
      els.privacyLabel.textContent = tr.passDevice(playerDisplayName(active));
      els.handGrid.hidden = true;
      return;
    }

    privacyPending = false;
    els.privacyGate.hidden = true;
    els.handGrid.hidden = false;
    els.handGrid.replaceChildren();

    const interactive = !aiBusy && !actor.isAi && state.winnerIndex === null;

    actor.hand.forEach((card, idx) => {
      const effect = describeCardEffect(card, active);
      const ct = cardText(card);
      const cardEl = buildCardFace(card, {
        isTableCard: false,
        hotkey: idx + 1,
        footerText: effect.blocked ? effect.text : ct.formula,
        blocked: effect.blocked,
      });

      cardEl.setAttribute('role', 'listitem');
      cardEl.disabled = !interactive || !effect.playable;

      cardEl.addEventListener('mouseenter', () => {
        hoveredCardUid = card.uid;
        updateHoverPreviews();
      });
      cardEl.addEventListener('mouseleave', () => {
        if (hoveredCardUid === card.uid) {
          hoveredCardUid = null;
          updateHoverPreviews();
        }
      });
      cardEl.addEventListener('focus', () => {
        hoveredCardUid = card.uid;
        updateHoverPreviews();
      });
      cardEl.addEventListener('blur', () => {
        if (hoveredCardUid === card.uid) {
          hoveredCardUid = null;
          updateHoverPreviews();
        }
      });

      cardEl.addEventListener('click', () => playCardDirect(card));
      els.handGrid.appendChild(cardEl);
    });
  }

  function renderHistory() {
    const tr = t();
    const count = state.history.length;
    els.logCount.textContent = tr.playsCount(count);

    els.historyList.replaceChildren();
    if (count === 0) {
      const empty = document.createElement('li');
      empty.className = 'history-empty';
      empty.textContent = tr.noPlaysYet;
      els.historyList.appendChild(empty);
      return;
    }

    for (const item of state.history.slice(0, 24)) {
      const li = document.createElement('li');
      li.className = 'history-item';

      const def = Cards.CARD_BY_ID[item.cardId];
      const name = def ? cardText(def).name : item.cardName;

      const left = document.createElement('span');
      const actorStrong = document.createElement('strong');
      actorStrong.textContent = `T${item.turn} · ${playerDisplayName(item.actorIndex)}`;
      left.appendChild(actorStrong);
      left.append(` ${tr.playedVerb} ${name}`);

      const right = document.createElement('span');
      right.className = 'history-eq tabular';
      right.textContent = `${detailText(item.detail)} (${item.scoresAfter[0]}–${item.scoresAfter[1]})`;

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

    const xOf = (tVal) => padX + (tVal / maxTurn) * (w - padX * 2);
    const yOf = (sVal) => h - padY - (sVal / maxScore) * (h - padY * 2);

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

    drawSeries('p1', '#48d18f');
    drawSeries('p2', '#6ea8fe');
  }

  function showVictoryModal() {
    if (resultShown || state.winnerIndex === null) return;
    resultShown = true;
    const tr = t();
    const wIdx = state.winnerIndex;
    const lIdx = 1 - wIdx;
    const winnerName = playerDisplayName(wIdx);
    const loserName = playerDisplayName(lIdx);
    const winnerScore = state.players[wIdx].score;
    const loserScore = state.players[lIdx].score;

    els.resultHeading.textContent = tr.winsTitle(winnerName);
    els.resultBadge.hidden = !state.exactHit;
    els.resultSummary.textContent = state.exactHit
      ? tr.winExactDesc(winnerName, state.config.targetScore, loserName, loserScore)
      : tr.winDesc(winnerName, winnerScore, loserName, loserScore);

    els.resultMetrics.replaceChildren();
    const metrics = [
      { label: tr.metricTurns, val: String(state.turn) },
      { label: tr.metricLeads, val: String(state.leadChanges) },
      { label: tr.metricScore, val: `${winnerScore} – ${loserScore}` },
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
    const tr = t();
    applyStaticTranslations();
    els.turnPill.textContent = tr.turnLabel(state.turn, state.suddenDeath);
    renderPanels();
    renderCenterTable();
    renderHand();
    renderHistory();
    if (state.winnerIndex !== null) {
      showVictoryModal();
    }
  }

  function hasAnyPlayableCard(playerIndex) {
    const actor = state.players[playerIndex];
    return actor.hand.some((c) => describeCardEffect(c, playerIndex).playable);
  }

  function maybeAutoEndTurn() {
    if (aiBusy || privacyPending || state.winnerIndex !== null) return;
    const active = state.activeIndex;
    if (state.players[active].isAi) return;

    const noApLeft = state.ap <= 0;
    const noMovesAndNoRedraw = !hasAnyPlayableCard(active) && state.redrawsLeft <= 0;
    if (noApLeft || noMovesAndNoRedraw) {
      clearAutoEndTimer();
      render();
      autoEndTimer = setTimeout(() => {
        autoEndTimer = null;
        handleEndTurn();
      }, reducedMotion() ? 90 : 420);
    }
  }

  function playCardDirect(card) {
    if (aiBusy || privacyPending || state.winnerIndex !== null || autoEndTimer !== null) return;
    const active = state.activeIndex;
    const def = Cards.CARD_BY_ID[card.id];
    const res = Engine.playCard(state, active, card.uid, def.targetMode);
    if (!res.ok) {
      announce(res.reason);
      return;
    }
    hoveredCardUid = null;
    lastPlayedCard = {
      card,
      actorIndex: active,
      detail: res.entry.detail,
    };
    announce(`${playerDisplayName(active)}: ${detailText(res.entry.detail)}`);
    render();
    maybeAutoEndTurn();
  }

  function handleRedraw() {
    if (aiBusy || privacyPending || state.winnerIndex !== null || autoEndTimer !== null) return;
    const res = Engine.redrawHand(state, state.activeIndex);
    if (!res.ok) {
      announce(res.reason);
      return;
    }
    hoveredCardUid = null;
    render();
    maybeAutoEndTurn();
  }

  function runAiTurn() {
    aiBusy = true;
    hoveredCardUid = null;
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
        const playedInst = state.players[1].hand.find((c) => c.uid === action.cardUid);
        const res = Engine.playCard(state, 1, action.cardUid, action.target);
        if (res.ok && playedInst) {
          lastPlayedCard = {
            card: playedInst,
            actorIndex: 1,
            detail: res.entry.detail,
          };
          announce(`${playerDisplayName(1)}: ${detailText(res.entry.detail)}`);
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
    clearAutoEndTimer();
    if (aiBusy || privacyPending || state.winnerIndex !== null) return;
    hoveredCardUid = null;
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

  els.langSelect.addEventListener('change', () => {
    lang = els.langSelect.value === 'tr' ? 'tr' : 'en';
    try {
      window.localStorage.setItem('opdeck_lang', lang);
    } catch (_) {}
    render();
  });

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

  els.btnRedraw.addEventListener('click', handleRedraw);
  els.btnEndTurn.addEventListener('click', handleEndTurn);

  document.addEventListener('keydown', (e) => {
    if (els.modalRules.open || els.modalResult.open) return;
    if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (aiBusy || privacyPending || state.winnerIndex !== null || autoEndTimer !== null) return;

    if (e.key >= '1' && e.key <= '6') {
      const idx = Number(e.key) - 1;
      const actor = state.players[state.activeIndex];
      const card = actor.hand[idx];
      if (card) {
        const eff = describeCardEffect(card, state.activeIndex);
        if (eff.playable) playCardDirect(card);
      }
      return;
    }

    if (e.key === 'r' || e.key === 'R') {
      handleRedraw();
      return;
    }

    if (e.key === 'e' || e.key === 'E') {
      handleEndTurn();
    }
  });

  render();
})();
