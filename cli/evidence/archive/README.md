# Superseded evidence

Nothing here is deleted and nothing here is edited. These are runs whose claims were true when
they were written and are no longer checkable, kept because an evidence trail that drops its own
history is not an evidence trail.

`web/src/lib/evidence.ts` globs `cli/evidence/*.json` eagerly and renders every scenario run it
finds, so a file left in the parent directory appears on `/proof` as a current result. The glob is
not recursive, which is why these live one level down.

## Why each one moved

| File | Why it is here |
|---|---|
| `preview-2026-09-15T18-03-58Z.json` | Wave 1 scenario run, 20 transactions, on the **pre-ledger-9 preview chain**. |
| `preview-2026-10-16T11-21-09Z.json` | Wave 2 scenario run, 24 transactions, same chain. |
| `federation-preview-2026-10-16T12-36-40Z.json` | Wave 2 cross-registry check, against the Wave 2 registry pair. |
| `preview-2026-11-29T03-59-09Z.json` | Wave 3, 28 transactions — **superseded by the 04-16-39Z run of 29**. |

The first three ran on a chain that **no longer exists**. Midnight relaunched preview as a new
chain on 2026-11-07 for the ledger 9 hard fork, which wiped every ledger-8 contract, balance and
transaction. The contract addresses and transaction ids in those three files are real records of
what happened and will never resolve again: the preview indexer answers `null` for the Wave 1 and
Wave 2 registry addresses. Leaving them on `/proof` would have pointed a reader at explorer links
that cannot load, beside results that can.

The fourth ran on the current chain and every transaction in it is still live. It is here only
because the run that replaced it is strictly more complete: the 28-transaction run left receivable
#3001 settled and unclaimed, which `npm run -w cli verify` correctly failed on (126 of 127). The
fix was to finish the lifecycle with a `claim-signed` step rather than to relax the check, and the
04-16-39Z run is that completed version.

## What is still live, one level up

- `preview-2026-11-29T04-16-39Z.json` — 29 transactions, 6 refusals, blocks 317,782–318,181.
  `npm run -w cli verify` reads all 127 of its claims back off the chain.
- `federation-preview-2026-11-29T04-34-27Z.json` — the two ledger-9 registries, each declaring the
  other a peer, and the honest finding: Harbour accepted a receivable already pledged in Stock &
  Foil, because no ledger can see another.

## Added 2026-11-30

| File | Why it is here |
|---|---|
| `sponsored-preview-2026-10-16T11-34-09Z.json` | Wave 2 zero-DUST sponsorship proof, on the chain that was wiped on 2026-11-07. |

It was replaced the same day by `sponsored-preview-2026-11-30T01-08-25Z.json`, a fresh run on
ledger 9: the acting wallet held **0 SPECK before and after** and transacted anyway, with the
sponsor paying **0.501339 DUST** for one `acknowledge` in block **330,396**.

That fee is also the measurement behind the sponsor's fee cap fix. Ledger 9 raised prices roughly
tenfold, so the Wave 2 default of 0.05 DUST per transaction refused *everything* with
`FEE_TOO_LARGE` — the cap worked exactly as designed, calibrated to the wrong chain.
