<!-- SPDX-License-Identifier: Apache-2.0 -->

# What the review said, and what we did

Each wave of this project has been reviewed and the notes have been specific. This file keeps them
honest: the note as it was written, what we changed, and where to look. Where we did not manage
something, it says so.

## Wave 2 review → Wave 3

### 1. "Add a team and ask to the deck"

**Done.** The deck now ends on who is building this and what we are actually asking for. The team
slide is one person and says so; the ask is a four-week pilot with one factor or specialty
receivables lender, on their synthetic or anonymised data, costing them nothing and about four
hours of one person's time. The pilot pack that describes it is in the repository, not just in the
slide.

→ deck slide 18 · `bizdev/pilot-pack.md`

### 2. "Show a real lender or factoring platform willing to test the product"

**Not landed, and here is exactly where it stands.** We have no signed design partner, and we will
not dress an intention up as one. What exists: a researched outreach list where every address was
read off the organisation's own site, three outreach emails and a LinkedIn note, and the four-week
pilot pack above. The honest status of each contact is logged.

This is the one thing in the project that engineering cannot produce. It needs a credit or risk
lead at a mid-market receivables lender to say yes.

→ `bizdev/targets.md` · `bizdev/outreach-email.md` · `bizdev/pilot-pack.md`

### 3. "Today lenders manage it with UCC and PPSA lien searches, invoice verification and debtor notification"

**This is the right objection, and it now has a measured answer rather than an argument.** We
wrote down what each of those three controls actually catches, ran them against the same book of
receivables as the registry, and published both numbers: what each control catches, and how often
it cries wolf.

The short version: a lien search is a **notice** filing indexed by debtor, and UCC §9-504 lets the
collateral be described as "all assets" — so it can tell you this supplier has financed something
before, which is true of almost every financed supplier, but it cannot tell you that invoice 4471
is already pledged. Invoice verification catches forged and inflated invoices when the buyer can be
reached and answers honestly, and catches double-pledging never. Debtor notification genuinely
protects the proceeds, and is commercially unavailable in confidential invoice discounting, which
is where the volume is.

And the row that goes the other way, stated plainly: **a UCC-1 or PPSA registration creates legal
priority; we create evidence.** A lender using this registry still files. We are not a replacement
for the lien registry.

→ `docs/BASELINE.md` · `npm run -w cli baseline`

### 4. The standing note from Wave 1, carried forward: deploy to mainnet

Wave 2 reported three attempts that were taken by the node and then invalidated, with nothing spent
and nothing landed, and said so rather than leaving it out. Since then the network moved: mainnet
hard-forked to ledger 9 on 6 November, and a fee bug that rejected a transaction paying with
exactly one DUST spend — which is what ours did — was fixed on 17 November.

→ `docs/MAINNET.md`

## Wave 1 review → Wave 2, kept here for the record

- *"The presentation would be even better if it made it clearer who stands to benefit."* → four
  named seats are now the second thing on the page and each has its own workspace in the app.
- *"It only works once many competing financiers join the same registry, a consortium sale that's
  hard for a startup."* → two independently operated registries, each declaring the other a peer on
  chain, and a lender's check that reads both. It runs in the reviewer's browser with no wallet.
- *"Please be sure to deploy your product to mainnet."* → attempted, did not land; written up in
  full rather than omitted.
