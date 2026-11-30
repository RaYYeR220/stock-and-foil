// Re-photograph the deck's live-product screenshots from the deployed site.
//
//   node docs/deck/shoot-shots.mjs            # against https://stock-and-foil.vercel.app
//   SF_APP=http://localhost:4173 node docs/deck/shoot-shots.mjs
//
// Why this exists: the two panel shots in the deck were taken by hand during Wave 2 and still
// showed that chain's transaction ids and block heights after preview was relaunched on
// 2026-11-07 — numbers a reader can click and find nothing behind. A deck that cites the chain
// has to be re-shot whenever the chain moves, so the shot is a command rather than a memory.
//
// Each shot is clipped to a named element at 2x and written at the same pixel size the deck's
// layout already expects, so index.html needs no change when they are refreshed.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'assets', 'shots');
const APP = process.env.SF_APP ?? 'https://stock-and-foil.vercel.app';
const SCALE = 2;

mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 1280, height: 1400 },
  deviceScaleFactor: SCALE,
});
const page = await ctx.newPage();

/** Hold the page still: no caret blink, no transition mid-capture. */
const freeze = () =>
  page.addStyleTag({
    content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}',
  });

const shot = async (name, selector, { waitFor, reveal, settleMs = 1200 } = {}) => {
  // The cross-registry panel does not read the chain until it is scrolled into view, so waiting
  // for its answer before revealing it waits forever. Reveal first, then wait.
  if (reveal) {
    await page.evaluate((sel) => document.querySelector(sel)?.scrollIntoView({ block: 'center' }), reveal);
    await page.waitForTimeout(500);
  }
  if (waitFor) await page.waitForSelector(waitFor, { timeout: 180_000 });
  await page.waitForTimeout(settleMs);
  const el = page.locator(selector).first();
  await el.waitFor({ state: 'visible', timeout: 60_000 });
  await el.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const box = await el.boundingBox();
  await el.screenshot({ path: join(OUT, `${name}.png`) });
  console.log(`${name}.png  ${Math.round(box.width * SCALE)}x${Math.round(box.height * SCALE)}  <- ${selector}`);
};

await page.goto(APP + '/', { waitUntil: 'networkidle', timeout: 240_000 });
await freeze();

// The cross-registry verdict, once both registries have actually answered. Waiting on the
// encumbered row rather than on a timeout is what makes this shot reproducible.
await shot('w2-federation-verdict', '.fed-rows, .fed-answer, [data-testid="fed-row"]', {
  reveal: '#check',
  waitFor: '[data-testid="fed-row"][data-verdict="encumbered"]',
  settleMs: 2500,
});

// The zero-DUST sponsorship panel, read out of the newest sponsorship evidence in the repo.
await shot('w2-sponsorship', '.spons-proof');

// The guided replay, stopped on the refusal this wave is about. Shot from the real app rather
// than mocked: the step counter alone dates a screenshot, and the Wave 2 shot still read
// "6 of 17 run" after the replay grew to nineteen steps.
await page.goto(APP + '/app/replay', { waitUntil: 'networkidle', timeout: 240_000 });
await freeze();
await page.waitForSelector('[data-testid="run-all"]', { timeout: 180_000 });
await page.click('[data-testid="run-all"]');
await page.waitForFunction(() => /19 of 19 run/.test(document.body.innerText), null, { timeout: 300_000 });

// Rewind to step 3, signed-forged. rewindTo keeps results for 0..target-1 and drops the rest,
// so the step becomes runnable again and the stepnav button is enabled.
await page.locator('.stepnav button').nth(2).click();
await page.waitForSelector('[data-testid="run-step"]', { timeout: 60_000 });
await page.click('[data-testid="run-step"]');
await page.waitForSelector('[data-outcome="refused"]', { timeout: 180_000 });
await shot('replay-refusal', '[data-testid="step-card"]', { settleMs: 1500 });

await ctx.close();
await browser.close();
console.log('done —', OUT);
