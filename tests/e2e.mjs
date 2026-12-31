import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8' };
const server = http.createServer((req, res) => {
  const file = path.join(root, req.url === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/`;

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const PLAYABLE = '#hand-grid .card:not([hidden]):not(.is-empty):not([aria-disabled="true"])';
const errors = [];
async function open(browser, options = {}, target = url) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 650 }, locale: 'en-US', ...options });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('favicon') && errors.push(m.text()));
  await page.goto(target);
  return page;
}
const turnIs = (page, n) => page.waitForFunction((t) => document.getElementById('turn-pill').textContent.includes(t), `Turn ${n}`, { timeout: 10000 });

const browser = await chromium.launch();
try {
  // 1. Opens straight from disk, without a server
  let page = await open(browser, {}, `file://${path.join(root, 'index.html')}`);
  assert((await page.textContent('#p0-score')) === '0' && (await page.locator(PLAYABLE).count()) > 0, 'Game must start from file://');
  await page.context().close();

  // 2. A turn: hover preview is exact, play animates cheaply, turn passes by itself
  page = await open(browser);
  assert(!(await page.locator('#privacy-gate').isVisible()), 'No privacy gate against the AI');
  assert(await page.locator('.badge[data-k="intent"]').isVisible(), 'Axiom shows its next card');

  const card = page.locator(PLAYABLE).first();
  await card.hover();
  const previewed = await page.evaluate(() => [0, 1].map((i) => {
    const pill = document.getElementById(`p${i}-preview`);
    return pill.hidden ? document.getElementById(`p${i}-score`).textContent : pill.textContent.match(/\d+/)[0];
  }));
  const animated = await card.evaluate((el) => {
    el.click();
    const props = new Set();
    for (const a of document.getAnimations()) {
      if (a.transitionProperty) props.add(a.transitionProperty);
      else a.effect.getKeyframes().forEach((k) => Object.keys(k).forEach((p) => props.add(p)));
    }
    return [...props];
  });
  const scores = await page.evaluate(() => [0, 1].map((i) => document.getElementById(`p${i}-score`).textContent));
  assert(previewed.join() === scores.join(), `Preview ${previewed} must equal result ${scores}`);
  const cheap = ['transform', 'opacity', 'offset', 'computedOffset', 'easing', 'composite'];
  assert(animated.includes('transform'), 'Playing a card should animate');
  assert(animated.every((p) => cheap.includes(p)), `Only transform/opacity may animate, got ${animated}`);
  assert(await page.locator('#played-slot .card').isVisible(), 'Played card lies on the table');
  // Free cards leave energy over, so keep playing until the turn passes by itself
  for (let i = 0; i < 12 && (await page.textContent('#turn-pill')) === 'Turn 1'; i++) {
    await page.evaluate((sel) => document.querySelector(sel)?.click(), PLAYABLE);
    await page.waitForTimeout(500);
  }
  await turnIs(page, 2);

  const infinite = await page.evaluate(() => document.getAnimations().filter((a) => a.effect.getTiming().iterations === Infinity).length);
  assert(infinite === 0, 'No endless animations');

  await page.click('#btn-log');
  assert((await page.locator('#history-list li').count()) >= 1, 'Log lists plays');
  await page.click('#modal-log .close');

  // 3. New Deal while Axiom is thinking must cancel its pending moves
  await page.waitForSelector('#hand-grid:not(.is-waiting)');
  await page.click('#btn-end-turn');
  await page.click('#btn-new-match');
  await page.waitForTimeout(2200);
  const fresh = await page.evaluate(() => ({
    turn: document.getElementById('turn-pill').textContent,
    scores: document.getElementById('p0-score').textContent + document.getElementById('p1-score').textContent,
    waiting: document.getElementById('hand-grid').classList.contains('is-waiting'),
  }));
  assert(fresh.turn === 'Turn 1' && fresh.scores === '00' && !fresh.waiting, `Old AI turn leaked into the new match: ${JSON.stringify(fresh)}`);

  // 4. Redraw, Snap, Turkish
  await page.keyboard.press('s');
  assert((await page.textContent('#p0-goal')) === '/ 115', 'Snap raises the goal');
  await page.keyboard.press('r');
  assert(await page.locator('#btn-redraw').isDisabled(), 'Redraw works once per turn');
  await page.selectOption('#lang-select', 'tr');
  assert((await page.textContent('#btn-rules')) === 'Kurallar', 'Turkish labels');
  await page.click('#btn-rules');
  assert(await page.locator('#modal-rules').isVisible(), 'Rules open');
  await page.click('#btn-close-rules');
  await page.context().close();

  // 5. A whole match, fast-forwarded, reaches the result screen
  page = await open(browser, { reducedMotion: 'reduce' });
  for (let i = 0; i < 400 && !(await page.locator('#modal-result').isVisible()); i++) {
    await page.evaluate((sel) => document.querySelector(sel)?.click(), PLAYABLE);
    await page.waitForTimeout(40);
  }
  assert(await page.locator('#modal-result').isVisible(), 'Match should end with a result');
  await page.click('#btn-play-again');
  assert((await page.textContent('#turn-pill')) === 'Turn 1', 'Deal Again starts over');

  // 6. Two players: the hand is hidden while the device changes hands
  await page.selectOption('#mode-select', 'local');
  await page.click('#btn-end-turn');
  assert(await page.locator('#privacy-gate').isVisible() && !(await page.locator('#hand-grid').isVisible()), 'Gate hides the hand');
  await page.click('#btn-reveal-hand');
  assert((await page.locator(PLAYABLE).count()) > 0, 'Player 2 can play');
  await page.context().close();

  // 7. Layout: desktop fits one screen, nothing overflows sideways or gets cut off
  for (const [width, height, locale] of [[1366, 650, 'en-US'], [1366, 768, 'tr-TR'], [1920, 1080, 'en-US'], [390, 780, 'tr-TR'], [320, 640, 'tr-TR']]) {
    page = await open(browser, { viewport: { width, height }, locale });
    // Deal every card in the game through the hand, five at a time
    const box = await page.evaluate(() => {
      const { Cards, Director } = window.OpDeck;
      let next = 0;
      Director.drawCardForActor = ({ actor }) => Cards.CARDS[(actor.id === 'p1' ? next++ : 0) % Cards.CARDS.length];
      const cut = new Set();
      let w = 0, h = 0;
      while (next < Cards.CARDS.length) {
        document.getElementById('btn-new-match').click();
        const d = document.documentElement;
        w = Math.max(w, d.scrollWidth - d.clientWidth);
        h = Math.max(h, d.scrollHeight - d.clientHeight);
        for (const c of document.querySelectorAll('#hand-grid .card:not([hidden])')) {
          const text = [...c.querySelectorAll('.card-top, .card-mid, .card-rule')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect());
          const overlap = text.some((r, i) => i && r.top < text[i - 1].bottom - 3);
          if (overlap || c.scrollWidth > c.clientWidth + 1 || c.scrollHeight > c.clientHeight + 2) cut.add(c.textContent);
        }
      }
      return { w, h, cut: [...cut] };
    });
    assert(box.w <= 0, `${width}px wide layout overflows by ${box.w}px`);
    if (width > 680) assert(box.h <= 0, `${width}x${height} needs ${box.h}px of scrolling`);
    assert(box.cut.length === 0, `Card text cut off at ${width}px: ${box.cut}`);
    await page.context().close();
  }

  assert(errors.length === 0, `Browser errors:\n${errors.join('\n')}`);
  console.log('E2E passed');
} finally {
  await browser.close();
  server.close();
}
