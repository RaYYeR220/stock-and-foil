// SPDX-License-Identifier: Apache-2.0
//
// What today's controls catch, measured against the registry on the same book.
//
//   npm run -w cli baseline
//   npm run -w cli baseline -- --invoices 400 --sample 0.2 --seed 7
//
// The objection this answers is the right one, and it was put to us in review: lenders already
// manage invoice fraud with UCC and PPSA lien searches, invoice verification and debtor
// notification. So run all four against one book and publish both numbers — what each control
// catches, and how often it cries wolf.
//
// **Read this before quoting the output.** Only the registry arm is a measurement: it drives the
// real compiled contract through the simulator, and every refusal is the contract's own assert.
// The other three arms are MODELS of controls that live in people and paperwork, and a model is
// only as good as its rules. Every rule is stated below, printed with the results and written into
// results/baseline.json, so the assumptions can be argued with rather than guessed at. The point
// is not that the models are precise; it is that each control is given exactly the information it
// has in reality, and invoice identity is the information a lien search does not have.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { SimulatorBackend } from '@stockandfoil/sdk';
import {
  FinancierClient,
  generatePersona,
  generateRegistryKeys,
  OperatorClient,
  Refusal,
  SellerClient,
  type Invoice,
} from '@stockandfoil/sdk';
import { DebtorClient } from '@stockandfoil/sdk';
import { flagValue, heading, note, REPO_ROOT, say, type Args } from './common.js';

const DAY = 86_400n;
/** 2026-09-21T00:00:00Z — the same epoch the evidence scenario uses. */
const T0 = 1_790_035_200n;

/** A deterministic 32-bit generator, so a published number can be reproduced exactly. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 0x1_0000_0000;
  };
}

type FraudKind = 'forged' | 'inflated' | 'duplicate';

interface Attempt {
  /** Index of the supplier presenting it. */
  supplier: number;
  kind: FraudKind | 'legitimate';
  /** The invoice as presented to the financier. */
  presented: Invoice;
  /** The invoice the buyer actually agreed, when one exists. */
  agreed?: Invoice;
  /** True when this supplier already had a security interest filed against it. */
  priorFiling: boolean;
  /** True when the buyer would answer a verification call honestly. */
  buyerHonest: boolean;
  /** True when the facility permits telling the buyer to pay the financier directly. */
  notifiable: boolean;
}

interface ArmResult {
  caught: number;
  falseAlarms: number;
  note: string;
}

/**
 * The lien search: a notice filing indexed by DEBTOR, not by invoice.
 *
 * UCC §9-504 allows the collateral to be described as "all assets", and the official comment to
 * §9-210 says a financing statement will typically carry no indication of the particular property
 * subject to a security interest. So this arm is given exactly one fact per attempt — whether any
 * prior filing exists against that supplier — and nothing about the invoice. It flags on a prior
 * filing, which is the only signal it has.
 */
function lienSearch(attempts: Attempt[]): ArmResult {
  let caught = 0;
  let falseAlarms = 0;
  for (const a of attempts) {
    const flagged = a.priorFiling;
    if (!flagged) continue;
    if (a.kind === 'legitimate') falseAlarms += 1;
    else caught += 1;
  }
  return {
    caught,
    falseAlarms,
    note:
      'Flags any supplier with a prior filing, which is nearly every actively financed supplier, ' +
      'and can never name the invoice. Its real product is legal priority, which this registry ' +
      'does not provide at all.',
  };
}

/**
 * Invoice verification: somebody contacts the buyer about a sample of invoices.
 *
 * Catches a forged or inflated invoice when that invoice is sampled and the buyer answers
 * honestly. It cannot catch a duplicate pledge at any sampling rate: the buyer owes the money
 * once and has no idea how many financiers hold a claim against it.
 */
function invoiceVerification(attempts: Attempt[], sample: number, draw: () => number): ArmResult {
  let caught = 0;
  let falseAlarms = 0;
  for (const a of attempts) {
    if (draw() >= sample) continue;
    if (a.kind === 'forged' || a.kind === 'inflated') {
      if (a.buyerHonest) caught += 1;
    }
    // A sampled legitimate invoice is confirmed, so verification does not raise false alarms —
    // its cost is a human contact per sampled invoice, which this does not try to price.
  }
  return {
    caught,
    falseAlarms,
    note:
      `Sampled at ${Math.round(sample * 100)}%. Catches a forged or inflated invoice when the buyer ` +
      'is reached and answers honestly; catches a duplicate pledge never, at any sampling rate.',
  };
}

/**
 * Debtor notification: the buyer is told to pay the financier directly.
 *
 * It does not refuse anything at origination, so it catches none of the three frauds before the
 * money goes out. What it does is protect the proceeds, and only on facilities that allow it —
 * confidential invoice discounting, which is where most of the volume is, exists precisely so the
 * supplier's customers are not told.
 */
function debtorNotification(attempts: Attempt[]): ArmResult & { proceedsProtected: number } {
  let proceedsProtected = 0;
  for (const a of attempts) if (a.notifiable && a.kind !== 'legitimate') proceedsProtected += 1;
  return {
    caught: 0,
    falseAlarms: 0,
    proceedsProtected,
    note:
      'Refuses nothing at origination; it decides who gets paid afterwards, and only where the ' +
      'facility permits telling the buyer at all.',
  };
}

export async function baseline(args: Args): Promise<number> {
  const invoices = Number(flagValue(args, 'invoices') ?? 120);
  const sample = Number(flagValue(args, 'sample') ?? 0.2);
  const seed = Number(flagValue(args, 'seed') ?? 20_261_129);
  const priorFilingRate = Number(flagValue(args, 'prior-filing-rate') ?? 0.8);
  const collusionRate = Number(flagValue(args, 'collusion-rate') ?? 0.1);
  const notifiableRate = Number(flagValue(args, 'notifiable-rate') ?? 0.35);

  heading('what today\'s controls catch, on one book');
  say(`  receivables               ${invoices}`);
  say(`  verification sampling     ${Math.round(sample * 100)}%`);
  say(`  suppliers already filed   ${Math.round(priorFilingRate * 100)}%`);
  say(`  buyers that would collude ${Math.round(collusionRate * 100)}%`);
  say(`  facilities that notify    ${Math.round(notifiableRate * 100)}%`);
  say(`  seed                      ${seed}`);
  say('');

  const draw = rng(seed);
  const keys = generateRegistryKeys();
  const backend = await SimulatorBackend.deploy({ constructorArgs: keys.constructorArgs, operator: keys.operator, now: T0 });
  const operator = new OperatorClient(backend, keys.operator);
  const debtor = new DebtorClient(backend, generatePersona('debtor'));
  const seller = new SellerClient(backend, generatePersona('seller'));
  const financierA = new FinancierClient(backend, generatePersona('financier'));
  const financierB = new FinancierClient(backend, generatePersona('financier'));
  await operator.admitDebtor(debtor.leaf);
  await operator.admitFinancier(financierA.leaf);
  await operator.admitFinancier(financierB.leaf);

  // The book. Every fifth receivable is a fraud attempt, rotating through the three kinds, which
  // keeps the planted set balanced and the arithmetic easy to check by hand.
  const attempts: Attempt[] = [];
  const agreedPool: Invoice[] = [];
  for (let i = 0; i < invoices; i += 1) {
    const kind: Attempt['kind'] =
      i % 5 === 4 ? (['forged', 'inflated', 'duplicate'] as const)[Math.floor(i / 5) % 3]! : 'legitimate';
    const agreed = seller.issueInvoice({
      debtorId: debtor.id,
      invoiceNo: BigInt(100_000 + i),
      amount: BigInt(5_000 + Math.floor(draw() * 95_000)),
      dueDate: T0 + 90n * DAY,
    });
    let presented = agreed;
    let agreedForReal: Invoice | undefined = agreed;
    if (kind === 'forged') {
      agreedForReal = undefined;
    } else if (kind === 'inflated') {
      presented = { ...agreed, amount: agreed.amount * 10n };
    } else if (kind === 'duplicate') {
      const earlier = agreedPool[Math.floor(draw() * agreedPool.length)];
      if (earlier) {
        presented = earlier;
        agreedForReal = earlier;
      }
    }
    attempts.push({
      supplier: 0,
      kind,
      presented,
      agreed: agreedForReal,
      priorFiling: draw() < priorFilingRate,
      buyerHonest: draw() >= collusionRate,
      notifiable: draw() < notifiableRate,
    });
    if (kind === 'legitimate') agreedPool.push(agreed);
  }

  // The registry arm. Acknowledge what the buyer really agreed, then present every attempt as a
  // real pledge and record what the contract answers.
  for (const a of attempts) if (a.agreed) await debtor.acknowledge(a.agreed).catch(() => undefined);

  let registryCaught = 0;
  let registryFalseAlarms = 0;
  const refusalCodes = new Map<string, number>();
  let done = 0;
  for (const a of attempts) {
    const tag = financierA.holderTag(seller.nullifierOf(a.presented));
    const outcome = await seller
      .offer(a.presented, tag, T0 + 60n * DAY)
      .then(() => 'accepted' as const)
      .catch((e: unknown) => (e instanceof Refusal ? e.code : 'error'));
    if (outcome !== 'accepted') refusalCodes.set(outcome, (refusalCodes.get(outcome) ?? 0) + 1);
    if (a.kind === 'legitimate') {
      if (outcome !== 'accepted') registryFalseAlarms += 1;
    } else if (outcome !== 'accepted') {
      registryCaught += 1;
    }
    done += 1;
    if (done % 25 === 0) note(`registry arm ${done}/${attempts.length}`);
  }

  const planted = attempts.filter((a) => a.kind !== 'legitimate').length;
  const legitimate = attempts.length - planted;
  const lien = lienSearch(attempts);
  const verify = invoiceVerification(attempts, sample, rng(seed ^ 0x5f5e));
  const notify = debtorNotification(attempts);

  const rows: Array<[string, ArmResult]> = [
    ['UCC / PPSA lien search', lien],
    ['invoice verification', verify],
    ['debtor notification', notify],
    ['Stock & Foil', { caught: registryCaught, falseAlarms: registryFalseAlarms, note: 'The real contract; every refusal is its own assert.' }],
  ];

  // Caught alone flatters a control that flags everything, so precision is printed beside it:
  // of everything this control raised, how much of it was actually fraud.
  const pct = (n: number, d: number): string => (d === 0 ? '--' : `${Math.round((100 * n) / d)}%`);
  say('');
  say(
    `  ${'control'.padEnd(26)}${'caught'.padStart(10)}${'missed'.padStart(9)}` +
      `${'false alarms'.padStart(14)}${'flagged'.padStart(9)}${'precision'.padStart(11)}`,
  );
  for (const [name, r] of rows) {
    const flagged = r.caught + r.falseAlarms;
    say(
      `  ${name.padEnd(26)}${`${r.caught}/${planted}`.padStart(10)}${String(planted - r.caught).padStart(9)}` +
        `${`${r.falseAlarms}/${legitimate}`.padStart(14)}${String(flagged).padStart(9)}${pct(r.caught, flagged).padStart(11)}`,
    );
  }
  say('');
  for (const [name, r] of rows) say(`  ${name}: ${r.note}`);
  say('');
  say(`  Proceeds protected after the fact by notification: ${notify.proceedsProtected} of ${planted}.`);
  say('  Legal priority created: lien search, every time. Stock & Foil, never — it is evidence, not perfection.');
  if (refusalCodes.size > 0) {
    say('');
    say('  What the contract actually answered:');
    for (const [code, n] of [...refusalCodes].sort((a, b) => b[1] - a[1])) say(`    ${code.padEnd(24)} ${n}`);
  }

  const out = join(REPO_ROOT, 'results', 'baseline.json');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(
    out,
    `${JSON.stringify(
      {
        ranAt: new Date().toISOString(),
        inputs: { invoices, sample, seed, priorFilingRate, collusionRate, notifiableRate },
        book: { planted, legitimate },
        arms: Object.fromEntries(
          rows.map(([name, r]) => [
            name,
            {
              caught: r.caught,
              missed: planted - r.caught,
              falseAlarms: r.falseAlarms,
              flagged: r.caught + r.falseAlarms,
              precision: r.caught + r.falseAlarms === 0 ? null : (r.caught / (r.caught + r.falseAlarms)),
              note: r.note,
            },
          ]),
        ),
        proceedsProtectedByNotification: notify.proceedsProtected,
        refusalCodes: Object.fromEntries(refusalCodes),
        modelled: ['UCC / PPSA lien search', 'invoice verification', 'debtor notification'],
        measured: ['Stock & Foil'],
      },
      null,
      2,
    )}\n`,
  );
  say('');
  say(`  written to ${out}`);
  return 0;
}
