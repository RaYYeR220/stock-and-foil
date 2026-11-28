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

<!-- BASELINE TABLE: generated by `npm run -w cli baseline`; do not edit by hand -->

*Pending the Wave 3 measurement run. The method is fixed here in advance so the numbers cannot be
chosen after the fact:*

**The book.** A synthetic portfolio of receivables drawn over a set of suppliers and buyers, with a
pre-registered number of planted fraud attempts of each of the three kinds, and a pre-registered
number of legitimate pledges that must **not** be refused.

**What each control is allowed to know.** The lien search sees debtor-level filings. Invoice
verification sees the buyer's answer on the sampled fraction. Debtor notification sees the payment
destination. The registry sees only what the ledger holds.

**Two numbers per control**, because a control that refuses everything is not a control:

- **Caught** — planted fraud attempts refused.
- **False alarms** — legitimate pledges wrongly flagged.

Reproduce with `npm run -w cli baseline`; the inputs, the planted frauds and the per-control
decisions are written to `results/baseline.json` and this table is rendered from that file.
