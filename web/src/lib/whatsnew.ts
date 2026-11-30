// SPDX-License-Identifier: Apache-2.0
//
// What changed in Wave 3, as a list rather than as prose, so that a reviewer can check it item by
// item and so that a new item is a data change rather than a page rewrite.
//
// The only rule this file has: `status: 'shipped'` means it is in the build you are looking at.
// Anything still being built stays `'in-flight'` and is printed under its own heading, saying
// plainly that it has not landed. Nothing here may claim a network, a sponsorship or a federation
// read that does not exist yet.

export type ChangeStatus = 'shipped' | 'in-flight';

export interface ChangeLink {
  label: string;
  /** An in-app route. */
  to?: string;
  /** An external URL, or a same-document anchor. */
  href?: string;
}

export interface Change {
  id: string;
  /** The thing itself, named. */
  title: string;
  /** What it is, for somebody who has not seen it. */
  what: string;
  /** Why it exists. Where that is a review note, the note is quoted in `judge`. */
  why: string;
  /** The previous wave’s review, verbatim, when this item answers it. */
  judge?: { quote: string; source: string };
  status: ChangeStatus;
  /** Where to go and look. */
  links?: readonly ChangeLink[];
}

export const WAVE = {
  label: 'Wave 3',
  closes: '30 November 2026',
  previous: 'Wave 2',
} as const;

export const CHANGES: readonly Change[] = [
  {
    id: 'buyer-signature',
    title: 'The buyer never has to join',
    what: 'A debtor that will never hold a Midnight key does not need one. Its accounting system signs the invoice terms with the ECDSA key it already uses, the supplier files that signature, and `acknowledgeBySignature` checks it inside the proof against a key the operator admitted — without publishing the key, the signature, or any field of the invoice. Three things bind it: the key is in the debtor tree, the invoice’s debtor id is derived from that same key, and the signed message is recomputed in-circuit from the invoice being filed.',
    why: 'Buyer onboarding, not cryptography, is the hardest part of adopting a registry — our own adoption notes have said so since October. Ledger 9 added in-circuit ECDSA on 6 November, so the buyer’s existing signature can carry the acknowledgment instead.',
    judge: {
      quote: 'Today lenders manage it with UCC and PPSA lien searches, invoice verification and debtor notification.',
      source: 'Wave 2 review, Business Development',
    },
    status: 'shipped',
    links: [
      {
        label: 'The circuit, and the seven refusals that make it mean something',
        href: 'https://github.com/RaYYeR220/stock-and-foil/blob/main/contract/test/signature.test.ts',
      },
    ],
  },
  {
    id: 'baseline',
    title: 'Measured against what lenders do today',
    what: 'One synthetic book of 200 receivables, 40 of them planted frauds, run past a lien search, invoice verification, debtor notification and the registry. The contract refuses 40 of 40 with no false alarm. A lien search reaches 35 of 40 only by flagging 162 of the 200 — 22% precision — because nearly every actively financed supplier already carries a filing, so a hit is the default state rather than a signal. Verification at a 20% sample catches 5, and catches a duplicate pledge never.',
    why: 'The objection put to us in review was the right one, and it deserved a number rather than an argument — including the row that goes the other way: a lien registration creates legal priority, and this creates evidence, so a lender using it still files.',
    judge: {
      quote: 'Today lenders manage it with UCC and PPSA lien searches, invoice verification and debtor notification.',
      source: 'Wave 2 review, Business Development',
    },
    status: 'shipped',
    links: [
      {
        label: 'docs/BASELINE.md — the table and every assumption behind it',
        href: 'https://github.com/RaYYeR220/stock-and-foil/blob/main/docs/BASELINE.md',
      },
    ],
  },
  {
    id: 'mainnet',
    title: 'On mainnet',
    what: 'Contract ac1db048e1871ac6099421fb0f384d914f235c7001b1f86e2cff3b9dbbad10d4, thirteen staged transactions across blocks 3,679,859 to 3,679,896, deployed 30 November 2026. Verify it with npm run -w cli verify -- --network mainnet --deployment-only.',
    why: 'It was declared and missed for three waves. The blocker was never the contract: a mainnet wallet re-syncs from genesis on every command, and this run spent six hours and sixteen minutes doing that before it could spend anything. A deployment is not an audit — nothing here is audited, and the scenarios still run on preview.',
    status: 'shipped',
    links: [{ label: 'Every transaction', to: '/proof' }],
  },
  {
    id: 'ledger-9',
    title: 'The whole stack moved to ledger 9',
    what: 'Compact 0.31.1 → 0.36.1, midnight-js 4 → 5 under a new npm scope, wallet SDK 1 → 2, proof server 8 → 9, indexer v4. Circuit execution became asynchronous, the curve API became multi-curve so every scalar is typed, and the provider model gained an era. 403 tests pass on the other side of it.',
    why: 'Not a choice. Mainnet hard-forked on 6 November 2026 and preview relaunched as a new chain on 7 November, taking every ledger-8 contract with it — including both of ours. The alternative to migrating was having no running product at all.',
    status: 'shipped',
    links: [{ label: 'Every transaction of the new deployment', to: '/proof' }],
  },
  {
    id: 'settlement-provenance',
    title: 'The ledger says which settlements the debtor actually proved',
    what: 'A receivable acknowledged by signature could be pledged and never settled, because the settlement circuit binds the payer to the debtor the invoice names and a key-only debtor can prove nothing. There is a second path that does not ask — holding the invoice is what authorises it, since every field including the salt is needed to reach the acknowledgment leaf. Both pay only the payee tag, and the pledge now records which of the two settled it.',
    why: '“The buyer paid” and “somebody paid” are different facts, and a registry whose product is evidence must not quietly conflate them.',
    status: 'shipped',
    links: [{ label: 'The settlement step, in the replay', to: '/app/replay' }],
  },
  {
    id: 'team-and-ask',
    title: 'Who is building this, and what we are asking for',
    what: 'The deck now closes on one builder and three asks: one lender for a four-week pilot on their own synthetic invoices, an introduction to somebody who has sat in a credit committee and declined a facility, and the independent contract review that is the gate before any regulated lender can pay for this.',
    why: 'Asked for directly in review, and fair: a deck that never says who is behind it or what it wants is asking the reader to do the work.',
    judge: {
      quote: 'Add a team and ask to the deck, and show a real lender or factoring platform willing to test the product.',
      source: 'Wave 2 review, Communication',
    },
    status: 'shipped',
    links: [{ label: 'The deck', to: '/deck' }],
  },
  {
    id: 'design-partner',
    title: 'A lender willing to test it',
    what: 'Not landed. There is no design partner and we will not dress an intention up as one. What exists is a researched list where every address was read off the organisation’s own site, written approaches to six of them, and a four-week pilot that costs a lender nothing and about four hours of one person’s time.',
    why: 'This is the one thing in the project that engineering cannot produce. It needs a credit or risk lead to say yes.',
    judge: {
      quote: 'Show a real lender or factoring platform willing to test the product.',
      source: 'Wave 2 review, Communication',
    },
    status: 'in-flight',
  },
];

export const shipped = (): readonly Change[] => CHANGES.filter((c) => c.status === 'shipped');
export const inFlight = (): readonly Change[] => CHANGES.filter((c) => c.status === 'in-flight');
