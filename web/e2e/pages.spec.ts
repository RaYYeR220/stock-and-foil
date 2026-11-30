// SPDX-License-Identifier: Apache-2.0
//
// The pages a reviewer reads rather than drives: the landing page has to name who benefits, run
// the cross-registry check for real and say what that check cannot do, the changelog has to
// separate what shipped from what did not, and nothing anywhere may claim mainnet.
//
// Every test here stubs the Midnight preview indexer. The panel really does read two deployed
// contracts in production — that is the point of it — but a test that depends on a public
// testnet being up is a test that fails for reasons that have nothing to do with this code. The
// fixture is the real state of both registries, captured once and trimmed to the state data the
// panel actually decodes.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page, type Route } from '@playwright/test';

const INDEXER = '**/indexer.preview.midnight.network/**';

const FIXTURE = JSON.parse(
  readFileSync(fileURLToPath(new URL('./fixtures/preview-registries.json', import.meta.url)), 'utf8'),
) as { block: { height: number; timestamp: number }; states: Record<string, string> };

const REGISTRY_A = '6c42fa7d268dd9012eeec62d262689fd6a624d1cb7b7cd7f5357cdb1c84ef418';
const REGISTRY_B = '6b6b80197fae97705885899bef7a13b5bd90641a1b9a1428b2e2cfa8c02d9c0b';
/** Pledged in A; offered in B afterwards, which is the finding the panel owns up to. */
const MARKER_PLEDGED = '43e125bfb1c6fa6135222d0d97b6517d6d5de13b0bd8ca6fab2e4c5920dd45fb';
/** Never offered, never pledged, anywhere. */
const MARKER_FREE = 'a1e8607652bb9a6be43ceede530430a53d8922faade8ecac0787317e98a4fe42';

/** Answers the two queries the panel makes, from the captured fixture. */
async function serveFixture(route: Route): Promise<void> {
  const query = String((route.request().postDataJSON() as { query?: string } | null)?.query ?? '');
  if (query.includes('block {')) {
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { block: FIXTURE.block } }) });
    return;
  }
  const address = Object.keys(FIXTURE.states).find((candidate) => query.includes(candidate));
  await route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ data: { contractAction: address ? { state: FIXTURE.states[address] } : null } }),
  });
}

const stubIndexer = (page: Page) => page.route(INDEXER, serveFixture);

/** Brings the live panel into view, which is what triggers its first read. */
async function openCheck(page: Page) {
  const panel = page.getByTestId('fed-check');
  await panel.scrollIntoViewIfNeeded();
  return panel;
}

const verdictOf = (page: Page, peer: 'a' | 'b') =>
  page.locator(`[data-testid="fed-row"][data-peer="${peer}"] [data-testid="fed-verdict"]`);

test.beforeEach(async ({ page }) => {
  await stubIndexer(page);
});

test('the landing page names who benefits, above the fold and below it', async ({ page }) => {
  await page.goto('/');

  // The claim stays exactly as it is.
  await expect(page.getByRole('heading', { level: 1, name: 'Every invoice can be pledged once.' })).toBeVisible();

  // The hero says who it is for before it says what it does, and names the seats.
  const lede = page.locator('.lede').first();
  await expect(lede).toContainText('For the people who lend money against unpaid invoices.');
  await expect(page.locator('.lede-who')).toContainText('Credit officers');

  const who = page.locator('#who');
  await expect(who.getByRole('heading', { name: 'Who stands to benefit.' })).toBeVisible();
  await expect(who.locator('.who-card')).toHaveCount(4);
  for (const name of ['The credit officer', 'The CFO', 'The accounts-payable team', 'The insolvency practitioner']) {
    await expect(who.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  // Every seat says what it gets and what it stops sending.
  await expect(who.getByText('What they get')).toHaveCount(4);
  await expect(who.getByText('What they stop sending')).toHaveCount(4);
});

test('the cold-start objection is answered on the page, and the gap it leaves is admitted', async ({ page }) => {
  await page.goto('/');
  const fed = page.locator('#federation');
  await expect(fed.getByRole('heading', { name: 'It does not need a consortium.' })).toBeVisible();

  // Three independent registries, one lender, one marker.
  const svg = fed.locator('.fed-svg');
  await expect(svg).toBeVisible();
  for (const label of ['Registry A', 'Registry B', 'Registry C']) await expect(svg).toContainText(label);
  await expect(svg).toContainText('One lender. One marker.');

  // And the thing a single ledger cannot do is stated, with the transaction that shows it.
  const own = fed.locator('.fed-own');
  await expect(own).toContainText('Harbour accepted a receivable that was already pledged in Stock & Foil.');
  await expect(own).toContainText('one ledger cannot see another');
  await expect(own.getByRole('link', { name: /block 318359/ })).toHaveAttribute(
    'href',
    /preview\.midnightexplorer\.com\/transactions\//,
  );
  await expect(own).toContainText('ALREADY_ENCUMBERED');
});

test('the federation panel reads both registries and prints one bit', async ({ page }) => {
  await page.goto('/');
  const panel = await openCheck(page);

  // Both deployed registries are named, with their addresses linked to the explorer.
  await expect(panel).toContainText('Stock & Foil');
  await expect(panel).toContainText('Harbour');
  for (const address of [REGISTRY_A, REGISTRY_B]) {
    await expect(panel.locator(`a[href$="${address}"]`)).toBeVisible();
  }

  // The receivable pledged in A is encumbered, and B says so too because it took the offer later.
  await expect(verdictOf(page, 'a')).toHaveText('ENCUMBERED');
  await expect(verdictOf(page, 'b')).toHaveText('ENCUMBERED');
  await expect(page.getByTestId('fed-bit-word')).toHaveText('ENCUMBERED');
  await expect(page.getByTestId('fed-bit')).toContainText('not for how much');
  await expect(panel).toContainText('2 of 2 registries answered');
  // Each registry reports the peer it declared on chain, read from its own state.
  await expect(panel.getByText('declares the other a peer')).toHaveCount(2);

  // The control receivable is free in both, which is the other half of the claim.
  await panel.getByRole('button', { name: 'Invoice #772001' }).click();
  await expect(verdictOf(page, 'a')).toHaveText('FREE');
  await expect(verdictOf(page, 'b')).toHaveText('FREE');
  await expect(page.getByTestId('fed-bit-word')).toHaveText('FREE');

  // A pasted marker is checked, not trusted: 64 hex characters or nothing is read.
  await panel.getByRole('textbox').fill('not-a-marker');
  await panel.getByRole('button', { name: /Read both registries/ }).click();
  await expect(panel).toContainText('A pledge marker is 64 hexadecimal characters');
  await expect(page.getByTestId('fed-bit-word')).toHaveText('FREE');

  // A well-formed marker nobody has pledged is read, and comes back free.
  await panel.getByRole('textbox').fill(`0x${'ab'.repeat(32)}`);
  await panel.getByRole('button', { name: /Read both registries/ }).click();
  await expect(page.getByTestId('fed-bit-word')).toHaveText('FREE');
  await expect(verdictOf(page, 'a')).toHaveText('FREE');
});

test('an indexer that does not answer produces no verdict at all', async ({ page }) => {
  await page.unroute(INDEXER);
  await page.route(INDEXER, (route) => route.abort('failed'));

  await page.goto('/');
  await openCheck(page);

  await expect(verdictOf(page, 'a')).toHaveText('NO ANSWER');
  await expect(verdictOf(page, 'b')).toHaveText('NO ANSWER');
  const bit = page.getByTestId('fed-bit');
  await expect(page.getByTestId('fed-bit-word')).toHaveText('NO ANSWER');
  await expect(bit).toContainText('An unread registry is not a free one');
  // Nothing anywhere in the panel reports an encumbrance it could not have read.
  await expect(page.getByTestId('fed-check')).toContainText('0 of 2 registries answered');
  await expect(page.locator('[data-testid="fed-row"][data-verdict="free"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="fed-row"][data-verdict="encumbered"]')).toHaveCount(0);
});

test('a slow indexer says it is reading, and never guesses', async ({ page }) => {
  await page.unroute(INDEXER);
  let release: (() => void) | undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(INDEXER, async (route) => {
    await held;
    await serveFixture(route);
  });

  await page.goto('/');
  const panel = await openCheck(page);

  // While the reads are in flight the panel says so, and prints no verdict.
  await expect(panel.locator('.fed-answers')).toHaveAttribute('aria-busy', 'true');
  await expect(verdictOf(page, 'a')).toHaveText('asking…');
  await expect(page.getByTestId('fed-bit-word')).toHaveText('…');

  release?.();
  await expect(verdictOf(page, 'a')).toHaveText('ENCUMBERED');
  await expect(panel.locator('.fed-answers')).toHaveAttribute('aria-busy', 'false');
});

test('the sponsorship section links the transaction a wallet with no DUST made', async ({ page }) => {
  await page.goto('/');
  const section = page.locator('#sponsorship');
  await expect(section.getByRole('heading', { name: 'Nobody has to buy a token first.' })).toBeVisible();
  await expect(section).toContainText('0 SPECK');
  await expect(section.getByRole('link', { name: /^0x2792e29d13/ })).toHaveAttribute(
    'href',
    'https://preview.midnightexplorer.com/transactions/2792e29d13c19930b819f95ef0043f442a63bb3da71c620ce7d5eae598f71525',
  );
  // No sponsor endpoint ships with the public build, and the page says that rather than implying one.
  await expect(section).toContainText('No sponsor endpoint is hosted with this site');
});

test('the changelog says what shipped, what did not, and quotes the review', async ({ page }) => {
  await page.goto('/whats-new');
  await expect(page.getByRole('heading', { level: 1, name: 'What changed in Wave 3.' })).toBeVisible();

  const shipped = page.locator('.change[data-status="shipped"]');
  const open = page.locator('.change[data-status="in-flight"]');
  expect(await shipped.count()).toBeGreaterThan(2);

  // Three items answer a Wave 1 note, quoted.
  expect(await page.locator('.judge').count()).toBeGreaterThanOrEqual(3);
  await expect(page.locator('.judge').first()).toContainText('UCC and PPSA lien searches');

  // What landed this wave is listed as shipped, not as an intention.
  for (const title of [
    'The buyer never has to join',
    'Measured against what lenders do today',
    'The whole stack moved to ledger 9',
    'The ledger says which settlements the debtor actually proved',
    'Who is building this, and what we are asking for',
  ]) {
    await expect(shipped.filter({ hasText: title })).toHaveCount(1);
  }
  // The one thing engineering cannot produce is the one thing still open, and it says so rather
  // than being quietly dropped or dressed up as a pilot.
  const lender = open.filter({ hasText: 'A lender willing to test it' });
  await expect(lender).toHaveCount(1);

  // Nothing is outstanding, so the unshipped section is absent rather than empty. While
  // something is, it is printed there and says "Not shipped yet" on the item itself.
  const declared = page.getByRole('heading', { name: 'Declared, and not shipped.' });
  if ((await open.count()) > 0) {
    await expect(declared).toBeVisible();
    await expect(open.first()).toContainText('Not shipped yet');
  } else {
    await expect(declared).toHaveCount(0);
  }

  // Every shipped item links to the thing itself.
  for (let i = 0; i < (await shipped.count()); i += 1) {
    await expect(shipped.nth(i).locator('.change-links a')).not.toHaveCount(0);
  }
});

test('the proof page reports both registries, their peers and the sponsored transaction', async ({ page }) => {
  await page.goto('/proof');

  await expect(page.getByRole('heading', { name: /Registry A — Stock & Foil, on preview/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Registry B — Harbour, on preview/ })).toBeVisible();
  await expect(page.getByText('Peers declared on chain')).toHaveCount(2);

  const federation = page.locator('section').filter({ hasText: 'Two registries, and the question a lender puts to both' });
  await expect(federation.getByText('Keyed identically by both')).toBeVisible();
  await expect(federation).toContainText(MARKER_PLEDGED);
  await expect(federation).toContainText(MARKER_FREE);
  await expect(federation).toContainText('Encumbered somewhere.');
  await expect(federation).toContainText('Free everywhere asked.');
  // The acceptance that a single ledger could not refuse is in the record, not hidden.
  await expect(federation).toContainText('ACCEPTED, and that is the finding');

  const sponsored = page.locator('section').filter({ hasText: 'A party holding zero DUST transacted anyway' });
  await expect(sponsored.getByText('Its DUST before')).toBeVisible();
  await expect(sponsored).toContainText('0 SPECK');
  await expect(sponsored.getByRole('link', { name: /^0x2792e29d13/ })).toBeVisible();

  // And the limit that goes with it is stated where the limits are stated.
  await expect(page.locator('.seelist')).toContainText('One registry cannot see another.');
});

test('the mainnet claim is exact, and is not dressed up as an audit', async ({ page }) => {
  // This replaced 'nothing on the site claims mainnet' on 2026-11-30, the day the registry was
  // deployed to mainnet. That test was a guard against claiming a deployment we did not have; it
  // failed by design when we got one. The guard is kept, pointed at the next thing worth guarding:
  // a deployment is not an audit, and the scenarios still run on preview.
  await page.goto('/proof');
  // Wait for the page to render before reading it: innerText on a React route that has not
  // painted yet returns an empty string, which fails as "the claim is missing" rather than as
  // "the page was not ready".
  await expect(page.getByRole('heading', { name: 'Show your working.' })).toBeVisible();
  const body = await page.locator('body').innerText();

  // The claim is the contract address, not an adjective.
  expect(body).toContain('ac1db048e1871ac6099421fb0f384d914f235c7001b1f86e2cff3b9dbbad10d4');
  expect(body).toMatch(/blocks 3,679,859 to 3,679,896/);

  // And the two things it must not be read as.
  expect(body).toMatch(/not an audit/i);
  expect(body).toMatch(/nothing here has been audited/i);
  expect(body).toMatch(/still preview/i);

  // The removed gate is still not given as a reason for anything.
  expect(body).not.toMatch(/mainnet deployment goes through the Foundation/i);
  expect(body).not.toMatch(/gated by the Foundation/i);
});

test('the pages a reviewer reads do not scroll sideways on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ['/', '/whats-new', '/proof']) {
    await page.goto(route);
    if (route === '/') await openCheck(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${route} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(1);
  }
});
