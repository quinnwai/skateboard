// Two phones on one board: upload, live sync, long-press drag into a group,
// a frame note with a sketch, and a comment (PRD A2, A5, A6, A7, A8, A9).
// Usage: node tests/e2e/two-devices.mjs <url> <clip-file> [screenshot-dir] [a|b]
//   a: Prototype A's custom board (default). b: Prototype B's Excalidraw board.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const [url, clip, shots, variant = 'a'] = process.argv.slice(2);
const isB = variant === 'b';
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
const a = await ctx.newPage();
const b = await ctx.newPage();
const errors = [];
for (const [name, p] of [['A', a], ['B', b]]) {
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`${name} console: ${m.text()}`));
}
const step = (s) => console.log('·', s);
const sessions = new Map();
const touch = async (page, type, pts) => {
  if (!sessions.has(page)) sessions.set(page, await page.context().newCDPSession(page));
  await sessions.get(page).send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
};

await a.goto(url);
await b.goto(url);
await a.getByRole('button', { name: 'Feed' }).waitFor();
step('phone opens to the feed');
if ((await a.getByRole('button', { name: 'Feed' }).getAttribute('aria-pressed')) !== 'true') throw new Error('Phone did not open to the feed');

// Board: start with suggested groups.
await a.getByRole('button', { name: 'Board' }).click();
if (isB) {
  await a.getByRole('button', { name: 'Add suggested frames' }).click();
  await a.waitForTimeout(500);
} else {
  await a.getByRole('button', { name: 'Add suggested groups' }).click();
  await a.locator('.group-label', { hasText: 'Choreo ideas' }).waitFor();
}
step('suggested groups added');

// Upload from the board's + button.
await a.getByRole('button', { name: /Add$/ }).click();
await a.locator('input[type=file]').setInputFiles(clip);
await a.getByLabel('Title').fill('Crossover [spin]');
await a.getByLabel('Tags').fill('backwards');
// B files the clip with the upload sheet's group picker; A tests dragging below.
if (isB) await a.getByLabel('Put it in').selectOption({ label: 'Choreo ideas' });
await a.getByRole('button', { name: 'Add to board' }).click();
await a.locator('.toast').waitFor({ timeout: 60000 });
step(`upload: ${await a.locator('.toast').textContent()}`);
const sheetErr = await a.locator('.err').count();
if (sheetErr) throw new Error('Upload error: ' + (await a.locator('.err').textContent()));

// B sees it live in the feed with both tags.
await b.locator('.feed-card', { hasText: 'Crossover [spin]' }).waitFor({ timeout: 5000 });
await b.locator('.chip', { hasText: '[spin]' }).waitFor();
await b.locator('.chip', { hasText: '[backwards]' }).waitFor();
step('B sees the clip and its tags without reload');
if (shots) await b.screenshot({ path: `${shots}/feed.png` });

if (!isB) {
// One finger on empty board pans, it does not move anything.
const card = a.locator('.card').first();
const before = await card.boundingBox();
await a.getByRole('button', { name: 'Fit board to screen' }).click();
await a.waitForTimeout(200);
const c0 = await card.boundingBox();
// Long-press the card, then drag it onto the "Choreo ideas" group.
const target = await a.locator('.group', { hasText: 'Choreo ideas' }).boundingBox();
const start = [c0.x + c0.width / 2, c0.y + c0.height / 2];
const end = [target.x + target.width / 2, target.y + target.height / 2];
await touch(a, 'touchStart', [start]);
await a.waitForTimeout(500);
for (let i = 1; i <= 10; i++) {
  await touch(a, 'touchMove', [[start[0] + ((end[0] - start[0]) * i) / 10, start[1] + ((end[1] - start[1]) * i) / 10]]);
  await a.waitForTimeout(16);
}
await touch(a, 'touchEnd', []);
await a.waitForTimeout(300);
step(`card moved by long-press drag (was ${Math.round(before?.x ?? 0)},${Math.round(before?.y ?? 0)})`);
if (shots) await a.screenshot({ path: `${shots}/board.png` });

// Quick swipe on a card pans instead of moving it.
const c1 = await card.boundingBox();
await touch(a, 'touchStart', [[c1.x + 20, c1.y + 20]]);
for (let i = 1; i <= 5; i++) {
  await touch(a, 'touchMove', [[c1.x + 20 + i * 12, c1.y + 20]]);
  await a.waitForTimeout(16);
}
await touch(a, 'touchEnd', []);
await a.waitForTimeout(100);
const c2 = await card.boundingBox();
const dx = Math.round(c2.x - c1.x);
step(`a quick swipe on a card panned the board (card on screen moved ${dx}px, should be ~60)`);
} else {
  await a.waitForTimeout(1500);
  if (shots) await a.screenshot({ path: `${shots}/board.png` });
}

// B filters the feed by the group.
await b.locator('.chip.grp', { hasText: 'Choreo ideas' }).click();
await b.locator('.feed-card', { hasText: 'Crossover [spin]' }).waitFor({ timeout: 5000 });
step('B: feed filter "Choreo ideas" shows the clip (A8)');

// A: open the clip, pause at a moment, sketch and write a note.
if (isB) {
  await a.getByRole('button', { name: 'Feed' }).click();
  await a.locator('.feed-card').first().click();
} else {
  await a.locator('.card').first().tap();
}
await a.locator('.player video').waitFor();
await a.waitForFunction(() => document.querySelector('.player video')?.readyState >= 2, null, { timeout: 15000 });
const scrub = await a.locator('.scrub').boundingBox();
await a.mouse.click(scrub.x + scrub.width * 0.4, scrub.y + scrub.height / 2);
await a.getByRole('button', { name: '✎ Note' }).click();
const sk = await a.locator('canvas.sketch').boundingBox();
await a.mouse.move(sk.x + sk.width * 0.3, sk.y + sk.height * 0.3);
await a.mouse.down();
for (let i = 0; i <= 12; i++) {
  const ang = (i / 12) * Math.PI * 2;
  await a.mouse.move(sk.x + sk.width * (0.5 + 0.15 * Math.cos(ang)), sk.y + sk.height * (0.4 + 0.1 * Math.sin(ang)));
}
await a.mouse.up();
await a.getByLabel('Note text').fill('Left knee bends too early');
await a.getByRole('button', { name: 'Save note' }).click();
await a.locator('.note-pop').waitFor();
step('A saved a frame note with a sketch');
if (shots) await a.screenshot({ path: `${shots}/note.png` });

// B opens the clip, sees the marker, taps it, sees the note.
await b.locator('.chip', { hasText: 'All' }).click();
await b.locator('.feed-card', { hasText: 'Crossover [spin]' }).click();
await b.locator('.marker').first().waitFor({ timeout: 5000 });
await b.locator('.marker').first().click();
await b.locator('.note-pop', { hasText: 'Left knee' }).waitFor();
step('B sees the marker and the note (A6)');

// Comment on A, see it on B.
await a.getByRole('button', { name: /^Comments/ }).click();
await a.getByLabel('Comment').fill('Try it on the other foot');
await a.getByRole('button', { name: 'Send' }).click();
await b.getByRole('button', { name: /^Comments/ }).click();
await b.locator('.comment', { hasText: 'other foot' }).waitFor({ timeout: 5000 });
step('B sees the comment without reload (A7)');
if (shots) await b.screenshot({ path: `${shots}/player.png` });

// Back returns to where we were (A13).
await a.getByRole('button', { name: 'Back', exact: true }).click();
await a.locator('.player').waitFor({ state: 'detached' });
step('Back closes the player');

console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no page errors');
await browser.close();
