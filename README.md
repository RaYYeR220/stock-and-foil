<!-- SPDX-License-Identifier: Apache-2.0 -->

# Stock & Foil

**A collateral registry that proves things it cannot read.** Suppliers pledge invoices, financiers
check them, and the register refuses a forged, an inflated or a second pledge of the same invoice —
while the public ledger holds nothing but commitments, one-time markers and sealed records.

This project is built on the Midnight Network. The registry is written in Compact and named after
the medieval exchequer tally: a stick notched with a debt and split in two, the **stock** kept by
the lender and the **foil** by the debtor. Halves that don't match are a forgery, and a stick
already split cannot be split again.

| | |
|---|---|
| Live app, no wallet needed | **https://stock-and-foil.vercel.app** |
| Walkthrough video | https://youtu.be/aHc4QGMr4ck |
| Deployed contract (Midnight preview) | `6c42fa7d268dd9012eeec62d262689fd6a624d1cb7b7cd7f5357cdb1c84ef418` |
| A second, independent registry (Harbour) | `6b6b80197fae97705885899bef7a13b5bd90641a1b9a1428b2e2cfa8c02d9c0b` |
| Ask both about one receivable, live in your browser | https://stock-and-foil.vercel.app/#check |
| Every transaction, with explorer links | [PROOF.md](./PROOF.md) · `npm run verify:onchain` |
| Review it in five minutes | [JUDGES.md](./JUDGES.md) |

---

## The problem

Supply-chain finance loses billions to a handful of frauds that look identical on paper:

| Fraud | What happens | Stock & Foil |
|---|---|---|
| **Forged invoice** | Financing raised against an invoice the buyer never owed | `NOT_ACKNOWLEDGED` |
| **Inflated invoice** | The buyer owes $2,300; the financier is shown $23,000 | `NOT_ACKNOWLEDGED` |
| **A real signature, the wrong invoice** | The buyer genuinely signed — for $610, and $6,100 is filed | `BAD_ACK_SIGNATURE` |
| **Double pledge** | One invoice financed by several financiers at once | `ALREADY_ENCUMBERED` |
| **Diverted proceeds** | The buyer pays, the supplier keeps the cash | proceeds are claimable only by the pledge holder |

In September 2025 First Brands filed for Chapter 11 owing roughly **$2.3 billion** in
receivables-finance liabilities, with invoices alleged to have been forged, inflated tenfold and
presented to more than one financier ([Global Trade Review](https://www.gtreview.com/news/americas/first-brands-accuses-founder-of-receivables-and-inventory-finance-fraud/)).
Financiers cannot cross-check each other today, because sharing invoice data hands client lists and
pricing to competitors — and a central fingerprint registry asks everyone to trust one operator
with all of it.

Midnight's dual ledger removes the trade-off. The checks run in zero knowledge against private
state; the public ledger sees only what it needs to enforce uniqueness.

## How it works

Four parties, one registry contract, eighteen circuits.

1. **The buyer acknowledges — or never joins at all.** The debtor proves membership of the registry
   anonymously and writes one leaf into an acknowledgment tree: a commitment to the exact invoice —
   buyer, supplier, number, amount, due date and a secret salt. A second acknowledgment of the same
   invoice number is refused.

   A buyer that will never hold a key here does not have to. Its accounting system signs the
   invoice terms with the ECDSA key it already uses, the supplier files that signature, and the
   proof checks it **inside the circuit** against a key the operator admitted — without publishing
   the key, the signature, or any field of the invoice. Buyer onboarding is the hardest part of
   adopting a registry, and this is the path that removes it.
2. **The supplier offers.** In one proof the supplier shows that the invoice is theirs, that this
   exact invoice was acknowledged by the buyer (so a forged or inflated one has no leaf), that its
   one-time marker is unused (so it isn't already pledged), and that the offer expires before the
   invoice is due. The same circuit seals the pledge record to the registry's disclosure key.
3. **The financier accepts.** The financier proves membership anonymously and that the offer was
   addressed to it, using a fresh per-pledge tag that cannot be linked to its other pledges.
4. **Settlement runs through the contract.** The buyer pays the registry; the money is claimable by
   the pledge holder, not the supplier. A settled invoice can never be pledged again. A buyer
   identified only by a public key cannot prove who it is, so there is a second settlement path
   that does not ask — holding the invoice is what authorises it, and the ledger records which of
   the two settled, so "the buyer paid" is never confused with "somebody paid".

Two more mechanisms complete it:

- **Borrowing-base certificate.** A supplier proves to one lender that a pool of up to four
  acknowledged, unencumbered, current receivables clears a floor — and locks exactly those invoices
  to that lender in the same transaction. The lender learns the floor, never the line items.
- **Disclosure that nobody can do alone.** Every pledge record is sealed to a key split 2-of-3
  between keyholders (operator, court, regulator). An auditor requests one record on-chain; two
  keyholders each publish a decryption share, sealed to the auditor, proved correct in-circuit. The
  opened record recomputes the ledger's own marker, so a doctored disclosure fails. No single party
  can read a record, and no record can be read without the request being public.

```mermaid
flowchart LR
  D[Debtor] -->|acknowledge| T[(ack tree)]
  B[Buyer's own ECDSA key] -.->|signature checked in-circuit| T
  S[Supplier] -->|offer: proves ack + unused marker| P[(pledge markers)]
  S -.->|sealed record| R[(sealed records)]
  F[Financier] -->|accept| P
  B[Buyer's own ECDSA key] -.->|signature verified in-circuit| T
  D -->|payInvoice| C{{settlement}}
  C -->|claim| F
  A[Auditor] -->|request| Q[(requests)]
  K1[Keyholder 1] -->|share| Q
  K2[Keyholder 2] -->|share| Q
  Q -.->|2 of 3| A
```

## What the ledger shows, and what it never shows

| On the public ledger | Never on the ledger |
|---|---|
| Acknowledgment leaves (one per acknowledged invoice) | The invoice: buyer, supplier, number, amount, due date |
| Pledge markers and status (offered / pledged / released / settled) | Which invoice a marker belongs to |
| Per-pledge holder tags | Which financier holds which pledge, or how big its book is |
| Sealed records and their ephemeral keys | The record contents, without 2 of 3 keyholders |
| Certificate floors, pool size, validity | The receivables inside a borrowing base |
| Disclosure requests and approvals | Anything the auditor learns, to anyone else |
| Settlement amounts and addresses (unshielded) | — see *Honest limits* |

A financier who is refused learns exactly one bit: this receivable is already encumbered. Not by
whom, not for how much, not since when.

## Try it

- **[stock-and-foil.vercel.app/app/replay](https://stock-and-foil.vercel.app/app/replay)** — press
  *Run the rest*. Seventeen steps against the real compiled circuits, in your browser tab: no wallet,
  no install, and the three frauds refused in front of you.
- **[What the chain sees](https://stock-and-foil.vercel.app/app/ledger)** · **[the workspaces](https://stock-and-foil.vercel.app/app/seller)** · **[the evidence](https://stock-and-foil.vercel.app/proof)** · **[the deck](https://stock-and-foil.vercel.app/deck)**
- **On a public network:** [PROOF.md](./PROOF.md) has the deployed contract on Midnight preview,
  every transaction with explorer links, and the one command that re-verifies them.
- **Walkthrough video:** [youtu.be/aHc4QGMr4ck](https://youtu.be/aHc4QGMr4ck) — three and a half minutes, most of it live capture.
- **In five minutes:** [JUDGES.md](./JUDGES.md).

```bash
npm install
npm test                       # contract + SDK suites, no Docker needed
npm run -w contract compile    # rebuild the circuits with proving keys (needs Docker)
npm run -w cli scenario -- --network preview   # full lifecycle on a public network
npm run -w cli verify -- --network preview     # re-check the chain against the recorded evidence
```

## Repository

```
contract/   Compact contract, witnesses, simulator test suite (see contract/README.md)
sdk/        role clients over two interchangeable backends: in-process simulator and midnight-js
cli/        key ceremony, staged deployment, the evidence scenario, on-chain verification
web/        landing page and the app: guided replay, ledger explorer, persona workspaces
cli/        key ceremony, staged deployment, the evidence scenario, on-chain verification
docs/       architecture, threat model, privacy boundary, and what today's controls catch
```

## Testing

| Suite | What it covers |
|---|---|
| `contract/test/lifecycle.test.ts` | happy path for every circuit |
| `contract/test/refusals.test.ts` | one scenario per refusal code, plus lying-witness attacks |
| `contract/test/model.property.test.ts` | random lifecycles against a reference model (fast-check) |
| `contract/test/disclosure.test.ts` | 2-of-3 decryption, with single-share and wrong-key negative controls |
| `contract/test/signature.test.ts` | acknowledgment by the buyer's own ECDSA key, and the controls that make it mean something: a valid signature over a *different* invoice is refused, as are a signature by another key, a garbage signature, an unadmitted key, another buyer's invoice, a replay, and a replay under a fresh salt |
| `sdk/test/*` | record codec, key ceremony, the full scenario through the role clients |
| `sdk/test/network.devnet.test.ts` | deploy and transact with real proofs on a local node (`DEVNET=1`) |

Counts and the live evidence are in [PROOF.md](./PROOF.md).

## Honest limits

- A buyer who colludes with a supplier can still acknowledge an invoice that does not exist. The
  registry makes that acknowledgment non-repudiable; it does not prevent it.
- Settlement is in an unshielded token, so amounts and payer/payee addresses are public at payment
  time. Contract custody of shielded coins became possible on ledger 9 and the bug that blocked it
  was fixed on 17 November 2026, but a contract-owned coin's Merkle index still has no supported
  API, so shielded settlement is not shipped here.
- **The signature path trusts what the key signs, not who holds it.** A buyer's accounting system
  signs the invoice terms; if that key is compromised, so is every acknowledgment made under it.
  The statement the buyer signs also omits the supplier's secret salt, because the buyer cannot
  know it — which is why filing is restricted to the supplier the invoice names, and why the
  one-acknowledgment rule is enforced by a nullifier the supplier alone can compute.
- **Real e-invoicing formats are not plugged in yet.** The circuit verifies secp256k1 and
  secp256r1 (P-256) signatures, which is the curve real HSMs and qualified certificates use — but
  national formats mostly sign with RSA inside X.509, and a signature is not even mandatory in
  most of the EU. A production bridge needs a per-format adapter, and this ships none.
- **A settlement nobody proved is marked as such.** Holding the invoice is what authorises the open
  settlement path, so a receivable acknowledged by signature can be paid at all; the ledger records
  that the payer did not prove it was the debtor, rather than letting it look like one that did.
- The timing of an acknowledgment and a later offer can be correlated by an observer.
- The operator is trusted to admit participants; disclosure keys are dealt by a ceremony rather than
  generated by a distributed protocol, and two colluding keyholders could open a record off-chain
  without a public request.
- A borrowing-base certificate publishes the markers of the invoices it locks — that is what makes
  the lock verifiable.
- Record sealing uses Poseidon masks, which the platform does not promise to keep stable across
  upgrades; records carry a version for that reason.
- The registry is young: it has been exercised end to end on a public network and in a property
  model, not by a lender's back office.
- **Not on mainnet, after three waves of trying.** In Wave 2, three attempts were proved, balanced
  and accepted by a mainnet node, then marked `Invalid` by the pool about 75 seconds later;
  nothing landed and nothing was spent. The most likely cause has since been fixed upstream — the
  single-DUST-spend `OutsideTimeToDismiss` rejection, repaired on 17 November 2026 — so that
  diagnosis is no longer the open question it was. What stopped this wave is different and duller:
  a mainnet wallet sync runs for hours against the only remaining public route, and nothing
  persists wallet state between CLI invocations, so every command starts the sync again. Both
  timings we have were taken while the machine was also running a preview deploy, so we will not
  publish them as a measurement of anything. Preview is therefore the deployment this submission
  stands on. [PROOF.md](./PROOF.md#mainnet-attempted-not-deployed) and
  [docs/MAINNET.md](./docs/MAINNET.md).
- Not audited.

## Roadmap

- **Done since the first submission:** federation — a second, independent registry and the
  cross-registry check that makes a consortium unnecessary; fee sponsorship, so a party holding no
  DUST can still transact; batch acceptance; case-scoped disclosure for an insolvency practitioner.
  See [what changed](https://stock-and-foil.vercel.app/whats-new).
- **Done in this wave:** the whole stack moved to **ledger 9** — Compact 0.36.1, midnight-js 5,
  wallet SDK 2 — which is not optional, because mainnet hard-forked on 6 November 2026 and preview
  relaunched as a new chain the day after. On top of that: **acknowledgment by the buyer's own
  ECDSA signature**, verified in-circuit, so a buyer never has to join the registry at all; an open
  settlement path for receivables acknowledged that way, with the ledger recording which
  settlements the debtor actually proved; and a measured comparison against what lenders do today
  ([docs/BASELINE.md](./docs/BASELINE.md)).
- **Next:** distributed key generation, removing the dealer the ceremony still trusts; contract
  events as a lender's live audit feed, now that ledger 9 has them; and an adapter for one real
  e-invoicing format, since the circuit verifies the signature but nothing yet speaks UBL or
  FatturaPA.
- **The part only a real desk can give:** a pilot on a live book, measuring what the check refuses
  that the current process would have funded, and an independent review of the contract — the gate
  before any regulated lender can pay for this.

## Built with

[Midnight](https://midnight.network) · Compact 0.36.1 (language 0.28) · compact-runtime 0.21.0 ·
midnight-js 5.0.3 · Midnight wallet SDK 2.0.1 · DApp Connector 4.1.0 · proof server 9.0.2 ·
indexer API v4 · TypeScript · React · Vite · Vitest · fast-check · Playwright.

Everything above is the ledger 9 toolchain. The previous line of this file named the ledger 8 one
long after the migration had shipped, which is the sort of claim a reader checks first.

Licensed under [Apache 2.0](./LICENSE).
