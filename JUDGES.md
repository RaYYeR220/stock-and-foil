<!-- SPDX-License-Identifier: Apache-2.0 -->

# Review this in five minutes

Everything below is verifiable without installing anything. Commands are for the optional deeper checks.
If you would rather watch than click: [the Wave 3 walkthrough, three minutes](https://youtu.be/a0eLc4jQKAQ).

## 1. See it work (60 seconds, no wallet, no install)

**[stock-and-foil.vercel.app/app/replay](https://stock-and-foil.vercel.app/app/replay)** → press **Run the rest**.

Seventeen steps run against the **real compiled Compact circuits**, executed in your browser tab:
a buyer acknowledges a $2,300 invoice, the supplier pledges it, a financier takes it — and then the
three frauds that broke First Brands are refused in front of you:

| Step | What is attempted | What the contract answers |
|---|---|---|
| 05 | An invoice the buyer never acknowledged | `NOT_ACKNOWLEDGED` |
| 06 | The same invoice, inflated to $23,000 | `NOT_ACKNOWLEDGED` |
| 07 | The same receivable pledged to a second financier | `ALREADY_ENCUMBERED` — and that financier learns nothing else |

It ends with the buyer paying through the contract (the money is claimable by the pledge holder, not
the supplier), a borrowing-base certificate, and a disclosure that needs two of three keyholders and
then verifies itself against the ledger.

Refusal states are the contract's own assert messages, not UI copy.

## 2. See what the chain sees

**[/app/ledger](https://stock-and-foil.vercel.app/app/ledger)** — every public value the registry
writes: acknowledgment leaves, pledge markers and statuses, holder tags, sealed records,
certificates, disclosure requests. Nothing there can be turned back into an invoice, a party or a
position; the panel at the bottom lists exactly what cannot be derived.

**[/app/seller](https://stock-and-foil.vercel.app/app/seller)** and the other six workspaces show the
same registry from each party's side, with what that role can and cannot see.

## 3. The engineering

- `contract/src/stock-and-foil.compact` — 18 circuits; `contract/README.md` documents every refusal
  code, the sealing construction, the time-semantics limitation and prover key sizes.
- **A buyer never has to join.** `acknowledgeBySignature` verifies an ECDSA signature the buyer's
  own accounting system produced, *inside the circuit*, against a key the operator admitted — and
  recomputes the signed message from the invoice being filed, because `secp256k1EcdsaVerify` takes
  its message hash unconstrained and a witnessed hash would prove only that the buyer once signed
  something. The test that matters is the one where a genuine signature over a *different* invoice
  is refused.
- Authorization is always a proof of knowledge of a secret hashed into the ledger — never
  `ownPublicKey()`, which on Midnight is a witness and cannot authenticate anyone.
- Private state holds the invoices; the public ledger holds commitments, one-time markers and
  ciphertexts. `docs/PRIVACY-BOUNDARY.md` goes circuit by circuit through what enters the public
  transcript.
- `docs/THREAT-MODEL.md` states what each party is trusted for and what each attacker can and cannot
  do, with the tests that enforce it.

## 4. The tests

```bash
npm install
npm test          # contract + SDK suites; no Docker, no network
```

- `contract/test/refusals.test.ts` — one scenario per refusal code, plus lying-witness attacks.
- `contract/test/model.property.test.ts` — random lifecycles against a reference model (fast-check).
- `contract/test/disclosure.test.ts` — 2-of-3 decryption with single-share and wrong-key negative
  controls.
- `contract/test/signature.test.ts` — the buyer's-own-key path, and the seven refusals that make it
  worth anything: a valid signature over a different invoice, a signature by another key, a garbage
  signature, an unadmitted key, another buyer's invoice, a filer that is not the named seller, and
  a replay under a fresh salt.
- `sdk/test/network.devnet.test.ts` — deploys and transacts with **real proofs** on a local node
  (`DEVNET=1`).

## 5. The on-chain proof

[PROOF.md](./PROOF.md) lists the two deployed registries, every transaction with explorer links,
a transaction paid for by a sponsor from a wallet holding zero DUST, and the cross-registry
encumbrance check. To re-check any of it against the chain yourself:

```bash
npm run -w cli verify -- --network preview                            # registry A, 127 checks
npm run -w cli verify -- --network preview --instance b --deployment-only   # registry B
```

Neither needs a wallet, a mnemonic, a proof server or proving keys — only a network connection.
`verify` is monotonic: everything the evidence recorded must still be on chain and unchanged,
and a ledger map that shrank fails, but the chain having *more* than the snapshot saw is listed
as informational rather than failed, because a public ledger keeps moving after a photograph of
it. Today that surplus is two acknowledgments from the zero-DUST sponsorship runs, each named in
the output with the evidence file it came from — so 125 of the 127 pass and 2 are informational.
That split moves as the chain does; the 127 does not. `--exact` demands strict equality instead.

## 6. What we do not claim

[README.md → Honest limits](./README.md#honest-limits). Short version: a buyer colluding with a
supplier can still acknowledge an invoice that does not exist; settlement is in an unshielded token,
so amounts and addresses are public at payment time; two colluding keyholders could open a record
off-chain; this is a public test network, not mainnet, and the code is not audited.

**It is on mainnet.** Contract `ac1db048e1871ac6099421fb0f384d914f235c7001b1f86e2cff3b9dbbad10d4`, thirteen staged
transactions, blocks 3,679,859 to 3,679,896, deployed 30 November 2026. Check it without us:
`npm run -w cli verify -- --network mainnet --deployment-only` — it reads the contract through
the indexer and compares what it holds against the ceremony that sealed it. The three Wave 2
attempts that failed, and why, stay in [PROOF.md](./PROOF.md): the record of what did not work is
part of the evidence, not something to delete once it does. **This is a deployment, not an
audit** — nothing here has been audited, and no scenario has been run on mainnet.
