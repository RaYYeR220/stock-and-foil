<!-- SPDX-License-Identifier: Apache-2.0 -->

# What lenders do today, and what it catches

Every registry pitch deserves the same question: *you are not the first person to notice invoice
fraud — what do lenders already do, and why isn't that enough?*

Three controls are standard. They are not strawmen; they are real, they are cheap, and each of them
genuinely catches something. This page states what each one catches, what it cannot catch, and where
it beats us. The scoreboard at the end is produced by a script, not by hand.

---

## The three frauds

A receivable can be financed fraudulently in three ways, and on paper they look identical:

| | What happens |
|---|---|
| **Forged** | An invoice the buyer never owed. The supplier invents a debtor, or invents the trade. |
| **Inflated** | A real trade, a real buyer, a real invoice — for ten times the amount actually owed. |
| **Double-pledged** | One genuine receivable financed by two or more financiers who cannot see each other's books. |

First Brands entered Chapter 11 in September 2025 owing roughly $2.3bn in receivables-finance
liabilities, with invoices alleged to have been forged, inflated tenfold, and pledged more than once.

---

## Control 1 — the lien search (UCC-1 in the US, PPSA in Canada, Australia, New Zealand)

**What it is.** Before advancing, a financier searches the public collateral registry for existing
security interests against the supplier, and files its own.

**What it catches.** That *someone else has a security interest in this supplier's assets*. That is
genuinely useful: it establishes priority, and it is what makes the claim enforceable.

**What it cannot catch.** It is a **notice** filing, indexed by **debtor**, not by invoice. UCC
§9-504 lets the collateral be described as "all assets", and the official comment to §9-210 says a
financing statement "will contain no indication of the obligation (if any) secured, whether any
security interest actually exists, or the particular property subject to a security interest."

So a lien search can tell you that this supplier has financed *something* before. It cannot tell
you whether **invoice 4471 for €18,400 due 14 March** is already pledged. Two factors can both file
against the same supplier, in good faith, against the same receivable, and neither filing reveals
the collision. And because nearly every actively financed supplier already carries a blanket
filing, a hit is not a signal — it is the default state.

**Where it beats us, and this matters: perfection.** A UCC-1 or PPSA registration creates a legal
priority a court will recognise. Stock & Foil creates **evidence**, not priority. A lender using
this registry still files. We are not a replacement for the lien registry and we never claim to be.

## Control 2 — invoice verification

**What it is.** Someone in the credit team contacts the buyer and asks whether the invoice is real
and what is outstanding.

**What it catches.** Forged and inflated invoices — when the buyer can be reached, answers, and
answers honestly.

**What it cannot catch.** Double-pledging, at all: the buyer owes the money once and has no idea how
many financiers hold a claim against it. It also costs a human contact per invoice, which is why in
practice it is sampled rather than applied to every invoice — and sampling is a policy a fraudster
can plan around. Collusive buyer fraud defeats it entirely.

## Control 3 — debtor notification

**What it is.** Notified factoring: the buyer is told to pay the financier directly rather than the
supplier.

**What it catches.** It genuinely protects the **proceeds** — the money arrives at the financier,
not the supplier. Of the three controls this is the strongest.

**What it cannot catch.** It does not stop the second pledge from being *made*; it decides who gets
paid in a race. More to the point it is commercially unavailable where most of the volume is:
confidential invoice discounting exists precisely because suppliers will not have their customers
told they are financing their book. The control that works is the one the market mostly refuses
to use.

---

## What the registry adds

A pledge writes a one-time marker `N = H("pledge", F)` derived from the invoice fingerprint `F`,
which binds buyer, supplier, invoice number, amount, due date and the supplier's secret salt. The
proof that accompanies it shows, without revealing any of those fields, that the buyer really
acknowledged **that exact invoice for that exact amount**, that `N` is unused, and that the
financier is a licensed member.

- **Forged** → there is no acknowledgment leaf to prove against.
- **Inflated** → change the amount by one cent and the fingerprint, and therefore the leaf, is a
  different value. There is nothing to prove against.
- **Double-pledged** → `N` is already on the ledger. The second pledge is refused.

Three properties follow that no control above has:

1. **The refusal happens before the transaction exists.** The proof cannot be built, so there is no
   transaction to submit, no fee, and nothing on chain.
2. **Asking costs nobody anything.** `N` is a function of the invoice alone, so the same receivable
   has the same marker in every Stock & Foil registry. A lender reads another operator's marker set
   with no permission, no API key, no data-sharing contract and no consortium agreement. Reading
   public ledger state needs nobody's consent.
3. **Nothing is disclosed.** The public ledger carries commitments, markers and ciphertexts. This is
   the part that matters commercially: Singapore's Trade Finance Registry has a national mandate and
   forty-plus institutions, and reporting from December 2025 says it still may not detect duplicate
   financing, because lenders will not submit the volume that would make it work. Submitting means
   disclosing your book. That is the cap, and it is the cap this removes.

And the honest limit on our side, stated before anyone asks: **a registry cannot refuse what it
cannot see.** We ran two independently operated registries against each other and the second one
accepted a receivable already pledged in the first, because no ledger reads another ledger's state
for you. That is exactly why the asking party must ask everyone — and why asking is free.

---

## The scoreboard

200 receivables, 40 of them planted frauds — forged, inflated and double-pledged in equal measure —
and 160 that must **not** be refused. Reproduce with `npm run -w cli baseline -- --invoices 200`;
every figure below is read off `results/baseline.json`, which the command writes.

| control | caught | missed | false alarms | flagged | precision |
|---|---|---|---|---|---|
| UCC / PPSA lien search | 35/40 | 5 | 127/160 | 162 | **22%** |
| invoice verification, sampled at 20% | 5/40 | 35 | 0/160 | 5 | 100% |
| debtor notification | 0/40 | 40 | 0/160 | 0 | — |
| **Stock & Foil** | **40/40** | **0** | **0/160** | **40** | **100%** |

Read the lien-search row carefully, because "35 of 40" flatters it: it reached that by flagging
**162 of 200** receivables. Nearly every actively financed supplier already carries a filing, so a
hit is the default state rather than a signal — which is the whole point. It never names the
invoice, and the five it missed are the ones whose supplier happened to have no prior filing.

What the contract itself answered, verbatim from its own asserts: **`NOT_ACKNOWLEDGED` on every
forged and inflated invoice, `ALREADY_ENCUMBERED` on every second pledge.** No transaction was
produced for any of them; the proof could not be built.

Two figures that belong beside the table, because the table is not the whole truth:

- **Debtor notification protected the proceeds on 15 of the 40** after the fact, which the "caught"
  column does not credit it for. It refuses nothing at origination; it decides who gets paid.
- **Legal priority created: the lien search, every time. Stock & Foil, never.** A lender using this
  registry still files. We are evidence, not perfection.

### How to argue with these numbers

**Only the Stock & Foil row is a measurement.** It drives the real compiled contract through the
simulator and each refusal is the contract's own assert. The other three model controls that live
in people and paperwork, and a model is only as good as its rules — so the rules are parameters,
printed with every run and stored in the output:

| parameter | default | what it means |
|---|---|---|
| `--prior-filing-rate` | 0.8 | share of suppliers already carrying a security-interest filing |
| `--sample` | 0.2 | share of invoices someone actually verifies with the buyer |
| `--collusion-rate` | 0.1 | share of buyers who would confirm an invoice that is not real |
| `--notifiable-rate` | 0.35 | share of facilities where telling the buyer is commercially possible |
| `--seed` | 20261129 | the book is deterministic; a published figure can be reproduced exactly |

Set them to whatever your own book looks like and run it again. The one rule that is not a
parameter is the one that matters: **the lien search is never told which invoice it is looking at**,
because a notice filing indexed by debtor does not know.
