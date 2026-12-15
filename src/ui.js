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

  const SKILL_STORAGE_KEY = 'opdeck_skill_v1';

  function loadSkillProfile() {
    const fallback = { elo: 1500, games: 0, wins: 0, losses: 0 };
    try {
      const raw = window.localStorage && window.localStorage.getItem(SKILL_STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      const elo = Number(parsed && parsed.elo);
      return {
        elo: Number.isFinite(elo) ? Math.max(800, Math.min(2400, Math.round(elo))) : fallback.elo,
        games: Math.max(0, Number(parsed && parsed.games) || 0),
        wins: Math.max(0, Number(parsed && parsed.wins) || 0),
        losses: Math.max(0, Number(parsed && parsed.losses) || 0),
      };
    } catch (_) {
      return fallback;
    }
  }

  let skillProfile = loadSkillProfile();

  let state = Engine.createMatch({ mode: 'ai', targetScore: 100, profile: skillProfile });
  let hoveredCardUid = null;
  let lastPlayedCard = null;
  let aiBusy = false;
  let autoEndTimer = null;
  let privacyPending = false;
  let resultShown = false;
  let handCacheKey = '';
  let lastDealKey = '';
  let matchSeq = 0;
  let redrawSeq = 0;
  let intentCacheKey = '';
  let intentCacheValue = null;
  let historyCacheKey = '';
  let appliedLang = '';
  let flashTimer = null;
  let spotRaf = null;
  let lastOppCount = -1;
  let lastPlayAt = 0;

  const els = {
    langSelect: document.getElementById('lang-select'),
    turnPill: document.getElementById('turn-pill'),
    modeSelect: document.getElementById('mode-select'),
    targetSelect: document.getElementById('target-select'),
    btnRules: document.getElementById('btn-rules'),
    btnNewMatch: document.getElementById('btn-new-match'),

    locationName: document.getElementById('location-name'),
    locationDesc: document.getElementById('location-desc'),
    bountyPill: document.getElementById('bounty-pill'),

    panels: [document.getElementById('panel-p0'), document.getElementById('panel-p1')],
    names: [document.getElementById('p0-name'), document.getElementById('p1-name')],
    turnBadges: [document.getElementById('p0-turn-badge'), document.getElementById('p1-turn-badge')],
    p1Intent: document.getElementById('p1-intent'),
    p1Skill: document.getElementById('p1-skill'),
    shieldsWrap: [document.getElementById('p0-shields'), document.getElementById('p1-shields')],
    shieldsText: [document.getElementById('p0-shield-text'), document.getElementById('p1-shield-text')],
    traps: [document.getElementById('p0-trap'), document.getElementById('p1-trap')],
    auras: [document.getElementById('p0-aura'), document.getElementById('p1-aura')],
    empowered: [document.getElementById('p0-empowered'), document.getElementById('p1-empowered')],
    exposed: [document.getElementById('p0-exposed'), document.getElementById('p1-exposed')],
    decay: [document.getElementById('p0-decay'), document.getElementById('p1-decay')],
    scores: [document.getElementById('p0-score'), document.getElementById('p1-score')],
    goals: [document.getElementById('p0-goal'), document.getElementById('p1-goal')],
    progress: [document.getElementById('p0-progress'), document.getElementById('p1-progress')],
    previews: [document.getElementById('p0-preview'), document.getElementById('p1-preview')],

    tableFelt: document.querySelector('.table-felt'),
    feltSpotlight: document.querySelector('.felt-spotlight'),
    playMat: document.querySelector('.play-mat'),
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

  function setText(el, value) {
    if (el && el.textContent !== value) el.textContent = value;
  }

  function setDataset(el, key, value) {
    if (el && el.dataset[key] !== value) el.dataset[key] = value;
  }

  function auraKey(player) {
    return player && player.aura ? `${player.aura.type}:${player.aura.turns}` : '';
  }

  function saveSkillProfile() {
    try {
      window.localStorage && window.localStorage.setItem(SKILL_STORAGE_KEY, JSON.stringify(skillProfile));
    } catch (_) {}
  }

  function recordMatchResult(winnerIndex) {
    if (state.config.mode !== 'ai' || winnerIndex === null || winnerIndex === undefined) return;
    const humanWon = winnerIndex === 0;
    const aiElo = 1600;
    const expected = 1 / (1 + Math.pow(10, (aiElo - skillProfile.elo) / 400));
    const delta = Math.round(24 * ((humanWon ? 1 : 0) - expected));
    skillProfile.elo = Math.max(800, Math.min(2400, skillProfile.elo + delta));
    skillProfile.games += 1;
    if (humanWon) skillProfile.wins += 1;
    else skillProfile.losses += 1;
    saveSkillProfile();
  }

  function getIntentCached() {
    const human = state.players[0];
    const ai = state.players[1];
    const key = [
      state.turn,
      state.config.startingAp,
      state.config.targetScore,
      state.location,
      (state.config.profile && state.config.profile.elo) || '',
      human.score, human.shields, human.trap || '', auraKey(human),
      human.empowered ? 1 : 0, human.exposed, human.decay,
      ai.score, ai.shields, ai.trap || '', auraKey(ai),
      ai.empowered ? 1 : 0, ai.exposed, ai.decay,
      ai.hand.map((c) => c.uid).join(','),
    ].join('|');
    if (key === intentCacheKey) return intentCacheValue;
    intentCacheKey = key;
    intentCacheValue = AI.peekIntent(state, 1);
    return intentCacheValue;
  }

  function flashTable(category) {
    if (!category || !els.tableFelt || reducedMotion()) return;
    els.tableFelt.dataset.flash = category;
    els.tableFelt.classList.remove('is-flashing');
    requestAnimationFrame(() => {
      if (els.tableFelt) els.tableFelt.classList.add('is-flashing');
    });
    if (flashTimer) window.clearTimeout(flashTimer);
    flashTimer = window.setTimeout(() => {
      els.tableFelt.classList.remove('is-flashing');
      els.tableFelt.dataset.flash = '';
    }, 650);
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

  function restartCssAnimation(el, className) {
    if (!el || reducedMotion()) return;
    el.classList.remove(className);
    requestAnimationFrame(() => {
      if (el) el.classList.add(className);
    });
  }

  function animateScore(el, target) {
    if (!el) return;
    const current = el._displayValue;
    if (current === undefined || reducedMotion() || current === target) {
      if (el._scoreRaf) cancelAnimationFrame(el._scoreRaf);
      el._scoreRaf = null;
      el._displayValue = target;
      el.textContent = String(target);
      el.classList.remove('is-counting');
      return;
    }
    if (el._scoreRaf) cancelAnimationFrame(el._scoreRaf);
    const start = current;
    const startTime = performance.now();
    const duration = 430;
    el.classList.remove('is-counting');
    requestAnimationFrame(() => {
      if (el && el._scoreRaf) el.classList.add('is-counting');
    });
    const step = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const value = Math.round(start + (target - start) * eased);
      el._displayValue = value;
      el.textContent = String(value);
      if (t < 1) {
        el._scoreRaf = requestAnimationFrame(step);
      } else {
        el._scoreRaf = null;
        el._displayValue = target;
        el.textContent = String(target);
        el.classList.remove('is-counting');
      }
    };
    el._scoreRaf = requestAnimationFrame(step);
  }

  function spawnScoreFloats(entry) {
    if (!entry || reducedMotion()) return;
    for (let i = 0; i < 2; i++) {
      const delta = i === entry.actorIndex ? entry.deltaSelf : entry.deltaOpp;
      if (!delta) continue;
      const floater = document.createElement('span');
      floater.className = 'score-float tabular' + (delta > 0 ? ' is-gain' : ' is-loss');
      floater.setAttribute('aria-hidden', 'true');
      floater.textContent = formatDelta(delta);
      const stacked = els.panels[i].querySelectorAll('.score-float').length;
      floater.style.top = `${34 + stacked * 20}px`;
      els.panels[i].appendChild(floater);
      window.setTimeout(() => floater.remove(), 1250);
      if (Math.abs(delta) >= 12) {
        const scoreEl = els.scores[i];
        scoreEl.classList.add('is-shaken');
        window.setTimeout(() => scoreEl.classList.remove('is-shaken'), 360);
      }
    }
  }

  function setCardPointerGlow(el, clientX, clientY) {
    if (el._tiltRaf) cancelAnimationFrame(el._tiltRaf);
    el._tiltRaf = requestAnimationFrame(() => {
      el._tiltRaf = null;
      const rect = el._cachedRect || (el._cachedRect = el.getBoundingClientRect());
      if (!rect.width || !rect.height) return;
      const px = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const py = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
      el.style.setProperty('--ry', `${((px - 0.5) * 14).toFixed(2)}deg`);
      el.style.setProperty('--rx', `${((0.5 - py) * 10).toFixed(2)}deg`);
    });
  }

  function resetCardPointerGlow(el) {
    if (el._tiltRaf) {
      cancelAnimationFrame(el._tiltRaf);
      el._tiltRaf = null;
    }
    el._cachedRect = null;
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--rx', '0deg');
  }

  function flyPlayedCard(cardInst, fromRect) {
    if (!cardInst || !fromRect || reducedMotion()) return;
    const slotCard = els.playedSlot.querySelector('.play-card.is-table-card');
    if (!slotCard) return;
    const toRect = slotCard.getBoundingClientRect();
    if (!toRect.width || !fromRect.width) return;

    const clone = buildCardFace(cardInst, { isTableCard: true });
    clone.classList.add('is-flight-card');
    clone.setAttribute('aria-hidden', 'true');
    clone.style.left = `${fromRect.left}px`;
    clone.style.top = `${fromRect.top}px`;
    clone.style.width = `${fromRect.width}px`;
    clone.style.height = `${fromRect.height}px`;
    clone.style.minHeight = `${fromRect.height}px`;
    document.body.appendChild(clone);

    const dx = toRect.left + toRect.width / 2 - (fromRect.left + fromRect.width / 2);
    const dy = toRect.top + toRect.height / 2 - (fromRect.top + fromRect.height / 2);
    const scaleX = Math.max(0.35, Math.min(2.1, toRect.width / fromRect.width));
    const scaleY = Math.max(0.35, Math.min(2.1, toRect.height / fromRect.height));

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        clone.style.transition =
          'transform 360ms cubic-bezier(0.22, 1, 0.36, 1), opacity 90ms ease 305ms';
        clone.style.transform = `translate(${dx}px, ${dy}px) rotate(-2deg) scale(${scaleX}, ${scaleY})`;
        clone.style.opacity = '0';
      });
    });

    window.setTimeout(() => clone.remove(), 395);
  }

  function applyStaticTranslations() {
    if (appliedLang === lang) return;
    appliedLang = lang;
    const tr = t();
    document.documentElement.lang = lang;
    document.title = tr.appTitle;
    els.langSelect.value = lang;

    els.modeSelect.options[0].textContent = tr.modeAi;
    els.modeSelect.options[1].textContent = tr.modeLocal;
    els.targetSelect.options[0].textContent = tr.goalOption(75);
    els.targetSelect.options[1].textContent = tr.goalOption(100);
    els.targetSelect.options[2].textContent = tr.goalOption(150);

    setText(els.btnRules, tr.rulesBtn);
    setText(els.btnNewMatch, tr.newDealBtn);
    setText(els.apLabel, tr.energy);
    setText(els.btnEndTurn, tr.endTurnBtn);
    setText(els.btnRevealHand, tr.revealHand);
    setText(els.logTitle, tr.tableLog);
    els.btnRedraw.title = tr.redrawTitle || '';

    setText(els.rulesHeading, tr.rulesHeading);
    setText(els.btnCloseRules, tr.closeBtn);
    setText(els.rulesIntro, tr.rulesIntro);
    els.rulesList.replaceChildren();
    for (const item of tr.rulesItems) {
      const li = document.createElement('li');
      li.textContent = item;
      els.rulesList.appendChild(li);
    }

    setText(els.resultBadge, tr.exactBadge);
    setText(els.chartCaption, tr.chartCaption);
    setText(els.btnResultClose, tr.inspectBtn);
    setText(els.btnPlayAgain, tr.dealAgainBtn);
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
    matchSeq += 1;
    redrawSeq = 0;
    handCacheKey = '';
    lastDealKey = '';
    intentCacheKey = '';
    intentCacheValue = null;
    historyCacheKey = '';
    lastOppCount = -1;
    if (flashTimer) window.clearTimeout(flashTimer);
    if (els.tableFelt) {
      els.tableFelt.classList.remove('is-flashing');
      els.tableFelt.dataset.flash = '';
    }
    document.querySelectorAll('.score-float').forEach((el) => el.remove());
    for (const scoreEl of els.scores) {
      if (scoreEl._scoreRaf) cancelAnimationFrame(scoreEl._scoreRaf);
      scoreEl._scoreRaf = null;
      scoreEl._displayValue = 0;
      scoreEl.textContent = '0';
      scoreEl.classList.remove('is-counting', 'is-shaken');
    }
    if (els.modalResult.open) els.modalResult.close();
    state = Engine.createMatch({ mode, targetScore, profile: mode === 'ai' ? skillProfile : undefined });
    render();
  }

  function renderPreviewBadge(el, beforeScore, nextScore) {
    if (nextScore === null || nextScore === undefined) {
      el.hidden = true;
      return;
    }
    const delta = nextScore - beforeScore;
    el.hidden = false;
    setText(el, `→ ${nextScore} (${formatDelta(delta)})`);
    const nextClass = 'preview-pill tabular' + (delta > 0 ? ' is-gain' : delta < 0 ? ' is-loss' : '');
    if (el.className !== nextClass) el.className = nextClass;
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
    setText(els.locationName, `${tr.locationPrefix}: ${loc.name}`);
    setText(els.locationDesc, loc.desc);
    if (els.bountyPill) {
      setText(els.bountyPill, state.bountyClaimed ? tr.bountyClaimedTag : tr.bountyTag);
      els.bountyPill.classList.toggle('is-claimed', !!state.bountyClaimed);
    }

    for (let i = 0; i < 2; i++) {
      const p = state.players[i];
      setText(els.names[i], playerDisplayName(i));
      animateScore(els.scores[i], p.score);
      setText(els.goals[i], `/ ${target}`);

      const pct = Math.min(100, Math.round((p.score / target) * 100));
      const widthText = `${pct}%`;
      if (els.progress[i].style.width !== widthText) els.progress[i].style.width = widthText;

      if (p.shields > 0) {
        els.shieldsWrap[i].hidden = false;
        setText(els.shieldsText[i], tr.shieldText(p.shields));
      } else {
        els.shieldsWrap[i].hidden = true;
      }

      if (p.trap) {
        els.traps[i].hidden = false;
        setText(els.traps[i], tr.trapText(p.trap));
      } else {
        els.traps[i].hidden = true;
      }

      if (p.aura) {
        els.auras[i].hidden = false;
        const auraLabel =
          p.aura.type === 'boost'
            ? tr.auraBoostText(p.aura.turns)
            : p.aura.type === 'income'
            ? tr.auraIncomeText(p.aura.turns)
            : p.aura.type === 'thorns'
            ? tr.auraThornsText(p.aura.turns)
            : tr.auraSiphonText(p.aura.turns);
        setText(els.auras[i], auraLabel);
      } else {
        els.auras[i].hidden = true;
      }

      if (els.empowered[i]) {
        els.empowered[i].hidden = !p.empowered;
        if (p.empowered) setText(els.empowered[i], tr.empoweredText);
      }
      if (els.exposed[i]) {
        els.exposed[i].hidden = !(p.exposed > 0);
        if (p.exposed > 0) setText(els.exposed[i], tr.exposedText(p.exposed));
      }
      if (els.decay[i]) {
        els.decay[i].hidden = !(p.decay > 0);
        if (p.decay > 0) setText(els.decay[i], tr.decayText(p.decay));
      }

      if (state.winnerIndex === i) {
        els.turnBadges[i].hidden = false;
        setText(els.turnBadges[i], state.exactHit ? tr.winnerExactTag : tr.winnerTag);
      } else if (state.winnerIndex === null && active === i) {
        els.turnBadges[i].hidden = false;
        setText(els.turnBadges[i], p.isAi && aiBusy ? tr.thinkingTag : tr.activeTag);
      } else {
        els.turnBadges[i].hidden = true;
      }

      els.panels[i].classList.toggle('is-active', active === i && state.winnerIndex === null);
      els.panels[i].classList.toggle('is-winner', state.winnerIndex === i);
    }

    if (els.p1Skill) {
      const showSkill = state.config.mode === 'ai' && state.winnerIndex === null;
      els.p1Skill.hidden = !showSkill;
      if (showSkill) {
        const level = AI.getSkillLevel ? AI.getSkillLevel(state, 1) : 1;
        const levelName = (tr.skillLevels && tr.skillLevels[level]) || '';
        setText(els.p1Skill, levelName ? `${tr.adaptiveTag} · ${levelName}` : tr.adaptiveTag);
      }
    }

    if (state.config.mode === 'ai' && state.winnerIndex === null && active === 0 && !aiBusy) {
      const intent = getIntentCached();
      if (intent) {
        els.p1Intent.hidden = false;
        const lbl = tr.intentLabels[intent.category] || intent.label;
        setText(els.p1Intent, `${tr.intentPrefix}: ${lbl} (${intent.symbol})`);
        const nextClass = 'intent-badge' + (intent.category === 'disrupt' ? ' is-attack' : '');
        if (els.p1Intent.className !== nextClass) els.p1Intent.className = nextClass;
      } else {
        els.p1Intent.hidden = true;
      }
    } else {
      els.p1Intent.hidden = true;
    }

    const oppIndex = state.config.mode === 'ai' ? 1 : 1 - active;
    const oppCount = state.players[oppIndex].hand.length;
    if (els.oppHandFan.children.length !== oppCount) {
      const fanAnimating = oppCount !== lastOppCount;
      els.oppHandFan.replaceChildren();
      for (let i = 0; i < oppCount; i++) {
        const back = document.createElement('div');
        back.className = 'card-back' + (fanAnimating && !reducedMotion() ? ' is-dealt' : '');
        const offset = i - (oppCount - 1) / 2;
        back.style.setProperty('--fan-rot', `${(offset * 3.4).toFixed(2)}deg`);
        back.style.setProperty('--fan-lift', `${(Math.abs(offset) * 2.2).toFixed(1)}px`);
        back.style.setProperty('--fan-delay', `${i * 45}ms`);
        els.oppHandFan.appendChild(back);
      }
    }
    lastOppCount = oppCount;

    updateHoverPreviews();
  }

  function buildCardFace(card, opts = {}) {
    const tr = t();
    const { isTableCard = false, hotkey = null, footerText = '', blocked = false } = opts;
    const ct = cardText(card);

    const el = document.createElement(isTableCard ? 'div' : 'button');
    if (!isTableCard) el.type = 'button';
    el.className = 'play-card' + (isTableCard ? ' is-table-card' : '');
    el.dataset.category = card.category;

    const inner = document.createElement('div');
    inner.className = 'play-card-inner';

    const top = document.createElement('div');
    top.className = 'card-corner-top';

    const suit = document.createElement('span');
    suit.className = `card-suit ${suitClass(card.category)}`;
    suit.appendChild(makeSuitIcon(card.category));
    const suitLabel = document.createElement('span');
    suitLabel.className = 'card-suit-label';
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
      const k = document.createElement('span');
      k.className = 'card-hotkey';
      k.textContent = `[${hotkey}]`;
      bot.appendChild(k);
      inner.appendChild(bot);
    }

    el.appendChild(inner);
    return el;
  }

  function renderCenterTable() {
    const tr = t();
    const turnMaxAp =
      state.turn === 1 && state.activeIndex === 0
        ? 1
        : state.location === 'surge_felt' && state.turn % 3 === 0
        ? state.config.startingAp + 1
        : state.config.startingAp;
    while (els.apPips.children.length < turnMaxAp) {
      const pip = document.createElement('span');
      els.apPips.appendChild(pip);
    }
    while (els.apPips.children.length > turnMaxAp) {
      els.apPips.lastElementChild.remove();
    }
    for (let i = 0; i < turnMaxAp; i++) {
      els.apPips.children[i].className = 'ap-pip' + (i < state.ap ? ' is-full' : '');
    }
    setText(
      els.apText,
      state.turn === 1 && state.activeIndex === 0
        ? tr.apOpener(state.ap)
        : tr.apNormal(state.ap, turnMaxAp)
    );

    const canAct = !aiBusy && !privacyPending && state.winnerIndex === null && autoEndTimer === null;
    els.btnRedraw.disabled = !canAct || state.redrawsLeft <= 0;
    setText(els.btnRedraw, tr.redrawBtn(state.redrawsLeft));
    els.btnEndTurn.disabled = !canAct;

    const existingTableCard = els.playedSlot.querySelector(':scope > .play-card.is-table-card');
    const keepTableCard =
      !!lastPlayedCard &&
      !!existingTableCard &&
      existingTableCard.dataset.playedAt === String(lastPlayedCard.playedAt || 0) &&
      existingTableCard.dataset.cardId === lastPlayedCard.card.id &&
      existingTableCard.dataset.lang === lang;
    const existingEmpty = els.playedSlot.querySelector(':scope > .slot-empty');
    const keepEmpty =
      !lastPlayedCard && !!existingEmpty && existingEmpty.textContent === tr.emptySlot;

    if (!keepTableCard && !keepEmpty) els.playedSlot.replaceChildren();

    if (els.playMat) {
      if (lastPlayedCard) setDataset(els.playMat, 'lastCategory', lastPlayedCard.card.category);
      else delete els.playMat.dataset.lastCategory;
    }

    if (!lastPlayedCard) {
      if (!keepEmpty) {
        const empty = document.createElement('div');
        empty.className = 'slot-empty';
        empty.textContent = tr.emptySlot;
        els.playedSlot.appendChild(empty);
      }
      setText(els.lastEquation, tr.hoverHint);
    } else {
      if (!keepTableCard) {
        const tableCard = buildCardFace(lastPlayedCard.card, { isTableCard: true });
        tableCard.dataset.playedAt = String(lastPlayedCard.playedAt || 0);
        tableCard.dataset.cardId = lastPlayedCard.card.id;
        tableCard.dataset.lang = lang;
        const fresh =
          !lastPlayedCard.landCounted && Date.now() - (lastPlayedCard.playedAt || 0) < 900;
        if (fresh && !reducedMotion()) {
          tableCard.classList.add('is-land-in');
          tableCard.style.setProperty('--land-delay', `${lastPlayedCard.landDelayMs || 0}ms`);
          const ring = document.createElement('span');
          ring.className = 'play-ring';
          ring.setAttribute('aria-hidden', 'true');
          els.playedSlot.appendChild(ring);
        }
        if (fresh) lastPlayedCard.landCounted = true;
        els.playedSlot.appendChild(tableCard);
      }
      setText(
        els.lastEquation,
        `${playerDisplayName(lastPlayedCard.actorIndex)}: ${detailText(lastPlayedCard.detail)}`
      );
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

    if (state.config.mode === 'local' && privacyPending && state.winnerIndex === null) {
      els.privacyGate.hidden = false;
      setText(els.privacyLabel, tr.passDevice(playerDisplayName(active)));
      els.handGrid.hidden = true;
      return;
    }

    privacyPending = false;
    els.privacyGate.hidden = true;
    els.handGrid.hidden = false;

    // In AI mode the bottom tray always shows the human hand (greyed out
    // during Axiom's turn) instead of leaking Axiom's face-up cards.
    const displayedIndex = state.config.mode === 'ai' && active === 1 ? 0 : active;
    const actor = state.players[displayedIndex];
    const opp = state.players[1 - displayedIndex];
    const isViewingActive = displayedIndex === active;

    const signature = [
      displayedIndex, active, state.turn, state.ap, state.winnerIndex,
      state.location, state.bountyClaimed ? 1 : 0, state.cardsPlayedThisTurn,
      aiBusy ? 1 : 0, lang, actor.isAi ? 1 : 0,
      actor.score, actor.shields, actor.trap || '', auraKey(actor),
      actor.empowered ? 1 : 0, actor.exposed, actor.decay,
      opp.score, opp.shields, opp.trap || '', auraKey(opp),
      opp.empowered ? 1 : 0, opp.exposed, opp.decay,
      actor.hand.map((c) => `${c.uid}:${c.id}`).join(','),
    ].join('|');
    if (signature === handCacheKey && els.handGrid.children.length === actor.hand.length) {
      return;
    }
    handCacheKey = signature;

    const dealKey = `${matchSeq}:${displayedIndex}:${state.turn}:${redrawSeq}`;
    const shouldDeal = dealKey !== lastDealKey && !reducedMotion();
    lastDealKey = dealKey;

    els.handGrid.replaceChildren();
    const interactive = !aiBusy && isViewingActive && !actor.isAi && state.winnerIndex === null;

    actor.hand.forEach((card, idx) => {
      const ct = cardText(card);
      const effect = isViewingActive
        ? describeCardEffect(card, active)
        : { playable: false, text: ct.formula, blocked: false };
      const cardEl = buildCardFace(card, {
        isTableCard: false,
        hotkey: idx + 1,
        footerText: effect.blocked ? effect.text : ct.formula,
        blocked: effect.blocked,
      });

      cardEl.setAttribute('role', 'listitem');
      cardEl.dataset.uid = card.uid;
      cardEl.style.setProperty('--rest-rot', `${((idx - (actor.hand.length - 1) / 2) * 1.15).toFixed(2)}deg`);
      cardEl.style.setProperty('--deal-delay', `${idx * 55}ms`);
      if (shouldDeal) cardEl.classList.add('is-dealt');
      cardEl.disabled = !interactive || !effect.playable;

      cardEl.addEventListener('pointermove', (event) => {
        if (event.pointerType === 'touch') return;
        setCardPointerGlow(cardEl, event.clientX, event.clientY);
      });
      cardEl.addEventListener('pointerleave', () => resetCardPointerGlow(cardEl));
      cardEl.addEventListener('mouseenter', (event) => {
        hoveredCardUid = card.uid;
        setCardPointerGlow(cardEl, event.clientX, event.clientY);
        updateHoverPreviews();
      });
      cardEl.addEventListener('mouseleave', () => {
        resetCardPointerGlow(cardEl);
        if (hoveredCardUid === card.uid) {
          hoveredCardUid = null;
          updateHoverPreviews();
        }
      });
      cardEl.addEventListener('focus', () => {
        hoveredCardUid = card.uid;
        resetCardPointerGlow(cardEl);
        updateHoverPreviews();
      });
      cardEl.addEventListener('blur', () => {
        resetCardPointerGlow(cardEl);
        if (hoveredCardUid === card.uid) {
          hoveredCardUid = null;
          updateHoverPreviews();
        }
      });

      cardEl.addEventListener('click', () => playCardDirect(card, cardEl));
      els.handGrid.appendChild(cardEl);
    });
  }

  function renderHistory() {
    const tr = t();
    const count = state.history.length;
    setText(els.logCount, tr.playsCount(count));

    const first = state.history[0];
    const historyKey = [
      lang, count,
      first ? `${first.turn}:${first.actorIndex}:${first.cardId}:${first.detail}:${first.scoresAfter.join('-')}` : '',
    ].join('|');
    const expectedChildren = count === 0 ? 1 : Math.min(24, count);
    if (historyKey === historyCacheKey && els.historyList.children.length === expectedChildren) {
      return;
    }
    historyCacheKey = historyKey;

    els.historyList.replaceChildren();
    if (count === 0) {
      const empty = document.createElement('li');
      empty.className = 'history-empty';
      empty.textContent = tr.noPlaysYet;
      els.historyList.appendChild(empty);
      return;
    }

    const historyEntries = state.history.slice(0, 24);
    for (let entryIndex = 0; entryIndex < historyEntries.length; entryIndex++) {
      const item = historyEntries[entryIndex];
      const li = document.createElement('li');
      li.className = 'history-item' + (entryIndex === 0 && Date.now() - lastPlayAt < 950 ? ' is-new' : '');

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

    const drawSeries = (key, color, delayClass) => {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', color);
      path.setAttribute('stroke-width', '2.5');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      path.setAttribute('pathLength', '1');
      path.setAttribute('class', 'chart-line' + (delayClass ? ' chart-line-delay' : ''));
      const coords = pts.map((p) => `${xOf(p.turn).toFixed(1)},${yOf(p[key]).toFixed(1)}`);
      path.setAttribute('d', coords.map((coord, idx) => `${idx === 0 ? 'M' : 'L'}${coord}`).join(' '));
      svg.appendChild(path);
    };

    drawSeries('p1', '#48d18f', false);
    drawSeries('p2', '#6ea8fe', true);
  }

  function showVictoryModal() {
    if (resultShown || state.winnerIndex === null) return;
    resultShown = true;
    recordMatchResult(state.winnerIndex);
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
    const turnText = tr.turnLabel(state.turn, state.suddenDeath);
    if (els.turnPill.textContent !== turnText) {
      els.turnPill.textContent = turnText;
      restartCssAnimation(els.turnPill, 'is-turn-changed');
    }
    els.turnPill.classList.toggle('is-sudden', !!state.suddenDeath);

    if (els.tableFelt) {
      const target = Math.max(1, state.config.targetScore);
      const scores = state.players.map((p) => p.score);
      const leader = scores[0] > scores[1] ? 'p0' : scores[1] > scores[0] ? 'p1' : 'tie';
      const topShare = Math.max(scores[0], scores[1]) / target;
      const phase = state.suddenDeath
        ? 'sudden'
        : topShare >= 0.85 ? 'closing'
        : topShare >= 0.7 ? 'late'
        : topShare >= 0.35 ? 'mid'
        : 'early';
      setDataset(els.tableFelt, 'leader', leader);
      setDataset(els.tableFelt, 'phase', phase);
      setDataset(els.tableFelt, 'sudden', String(!!state.suddenDeath));
    }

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
      autoEndTimer = setTimeout(() => {
        autoEndTimer = null;
        handleEndTurn();
      }, reducedMotion() ? 90 : 420);
    }
  }

  function playCardDirect(card, sourceEl) {
    if (aiBusy || privacyPending || state.winnerIndex !== null || autoEndTimer !== null) return;
    const active = state.activeIndex;
    const def = Cards.CARD_BY_ID[card.id];
    const source =
      sourceEl || document.querySelector(`#hand-grid .play-card[data-uid="${card.uid}"]`);
    const fromRect = source ? source.getBoundingClientRect() : null;
    const flightDelay = fromRect && !reducedMotion() ? 340 : 0;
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
      playedAt: Date.now(),
      landDelayMs: flightDelay,
      landCounted: false,
    };
    lastPlayAt = lastPlayedCard.playedAt;
    announce(`${playerDisplayName(active)}: ${detailText(res.entry.detail)}`);
    render();
    spawnScoreFloats(res.entry);
    flashTable(res.entry.category);
    if (flightDelay) flyPlayedCard(card, fromRect);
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
    redrawSeq += 1;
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
        const backEl = els.oppHandFan.querySelector('.card-back') || document.querySelector('.deck-top');
        const fromRect = backEl ? backEl.getBoundingClientRect() : null;
        const flightDelay = fromRect && !reducedMotion() ? 340 : 0;
        const res = Engine.playCard(state, 1, action.cardUid, action.target);
        if (res.ok && playedInst) {
          lastPlayedCard = {
            card: playedInst,
            actorIndex: 1,
            detail: res.entry.detail,
            playedAt: Date.now(),
            landDelayMs: flightDelay,
            landCounted: false,
          };
          lastPlayAt = lastPlayedCard.playedAt;
          announce(`${playerDisplayName(1)}: ${detailText(res.entry.detail)}`);
        }
        render();
        if (res.ok && playedInst) {
          spawnScoreFloats(res.entry);
          flashTable(res.entry.category);
          if (flightDelay) flyPlayedCard(playedInst, fromRect);
        }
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

  if (els.tableFelt && els.feltSpotlight) {
    let cachedFeltRect = null;
    window.addEventListener('resize', () => {
      cachedFeltRect = null;
    }, { passive: true });
    els.tableFelt.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerType === 'touch' || spotRaf || reducedMotion()) return;
        const clientX = event.clientX;
        const clientY = event.clientY;
        spotRaf = requestAnimationFrame(() => {
          spotRaf = null;
          const rect = cachedFeltRect || (cachedFeltRect = els.tableFelt.getBoundingClientRect());
          if (!rect.width || !rect.height) return;
          const dx = Math.round(clientX - (rect.left + rect.width * 0.5));
          const dy = Math.round(clientY - (rect.top + rect.height * 0.42));
          els.feltSpotlight.style.setProperty('--spot-dx', `${dx}px`);
          els.feltSpotlight.style.setProperty('--spot-dy', `${dy}px`);
        });
      },
      { passive: true }
    );
    els.tableFelt.addEventListener('pointerleave', () => {
      cachedFeltRect = null;
      els.feltSpotlight.style.setProperty('--spot-dx', '0px');
      els.feltSpotlight.style.setProperty('--spot-dy', '0px');
    });
  }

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
