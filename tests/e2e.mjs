import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const urlPath = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const filePath = path.join(root, urlPath);
  if (!filePath.startsWith(root) || !fs.existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath);
  res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const baseUrl = `http://127.0.0.1:${port}/`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  // 1. Also verify file:// works directly without CORS errors
  await page.goto(`file://${path.join(root, 'index.html')}`);
  const p0Init = await page.textContent('#p0-score');
  const p1Init = await page.textContent('#p1-score');
  if (p0Init !== '0' || p1Init !== '0') {
    throw new Error(`Expected initial scores 0/0 on file://, got ${p0Init}/${p1Init}`);
  }

  // 2. HTTP test: verify no privacy gate in AI mode, intent badge, redraw, and auto-end turn
  await page.goto(baseUrl);
  const gateVisible = await page.locator('#privacy-gate').isVisible();
  if (gateVisible) throw new Error('Privacy gate must not be visible in AI mode');

  const intentVisible = await page.locator('#p1-intent').isVisible();
  if (!intentVisible) throw new Error('Expected Axiom intent badge to be visible');

  const lightingVisible = await page.locator('.felt-lighting').isVisible();
  if (!lightingVisible) throw new Error('Expected photoreal felt lighting overlay to be visible');

  const spotlightExists = await page.locator('.felt-spotlight').count();
  if (spotlightExists !== 1) throw new Error('Expected GPU-composited felt spotlight element');

  const bountyVisible = await page.locator('#bounty-pill').isVisible();
  if (!bountyVisible) throw new Error('Expected Halfway Bounty pill to be visible');

  const snapVisible = await page.locator('#btn-snap').isVisible();
  if (!snapVisible) throw new Error('Expected Snap! button to be visible');

  const reducedMotion = await page.evaluate(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  if (!reducedMotion) {
    const dealtCount = await page.locator('#hand-grid .play-card.is-dealt').count();
    if (dealtCount < 1) throw new Error('Expected hand cards to use the deal-in animation');
  }

  const skillVisible = await page.locator('#p1-skill').isVisible();
  if (!skillVisible) throw new Error('Expected adaptive skill badge to be visible in AI mode');

  const ambience = await page.evaluate(() => {
    const felt = document.querySelector('.table-felt');
    return { leader: felt?.dataset.leader, phase: felt?.dataset.phase };
  });
  if (!ambience.leader || !ambience.phase) {
    throw new Error(`Expected reactive table ambience state, got ${JSON.stringify(ambience)}`);
  }

  await page.click('#btn-redraw');
  const redrawText = await page.textContent('#btn-redraw');
  if (!redrawText?.includes('0')) throw new Error(`Expected Redraw (0), got ${redrawText}`);

  const cards = page.locator('#hand-grid .play-card:not([disabled])');
  const count = await cards.count();
  if (count < 1) throw new Error('Expected at least 1 playable card on Turn 1');

  await cards.first().click();
  const tableCardCount = await page.locator('#played-slot .play-card.is-table-card').count();
  if (tableCardCount !== 1) throw new Error('Expected played card to appear on center felt slot');

  // Auto-end turn should trigger without clicking End Turn on 1-AP Turn 1, advancing to Turn 2
  await page.waitForFunction(() => document.getElementById('turn-pill')?.textContent?.includes('Turn 2'), {
    timeout: 8000,
  });

  const logItems = await page.locator('#history-list .history-item').count();
  if (logItems < 1) throw new Error('Expected equation log entries after Turn 1');

  // 3. Rules modal + Turkish language toggle check
  await page.selectOption('#lang-select', 'tr');
  const rulesBtnTr = await page.textContent('#btn-rules');
  if (rulesBtnTr !== 'Kurallar') throw new Error(`Expected Turkish Rules button, got ${rulesBtnTr}`);

  await page.click('#btn-rules');
  const isOpen = await page.evaluate(() => document.getElementById('modal-rules').open);
  if (!isOpen) throw new Error('Rules dialog did not open');
  await page.click('#btn-close-rules');

  // 4. Mobile 320px overflow check
  await page.setViewportSize({ width: 320, height: 640 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  if (overflow) throw new Error('Horizontal overflow detected at 320px width');

  if (errors.length > 0) {
    throw new Error(`Browser errors detected:\n${errors.join('\n')}`);
  }
  console.log('Playwright E2E passed: file://, gameplay turn cycle, Rules modal, and 320px layout.');
} finally {
  await browser.close();
  server.close();
}
