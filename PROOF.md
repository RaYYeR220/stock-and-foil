<!-- SPDX-License-Identifier: Apache-2.0 -->

# Proof

Everything below was produced by the CLI in this repository, against a live network, with real
zero-knowledge proofs. Each artifact says which network it belongs to, because they are not worth
the same: **preview** is a public Midnight testnet anyone can query without asking us for
anything, while **undeployed** is a devnet running on one laptop, which shows the code runs but
proves nothing to a stranger.

| Network | What it is | Status |
|---|---|---|
| `preview` | public Midnight testnet | **two** registries deployed; full scenario and a zero-DUST sponsored transaction on the first, a cross-registry check across both, verified |
| `undeployed` | local devnet (node, indexer, proof server in Docker) | deployed, full scenario, verified |
| `preprod` | public Midnight testnet | **not deployed** - see [Preprod](#preprod-not-deployed) |
| `mainnet` | Midnight mainnet | **not deployed** — three attempts in Wave 2, nothing spent, nothing on chain; and in Wave 3 a wallet sync that did not finish. See [Mainnet](#mainnet-attempted-not-deployed) |

Compact toolchain `0.36.1` (language `0.28`), compact-runtime `0.21.0`, midnight-js `5.0.3`,
ledger-v9 `1.0.2`, proof server `9.0.2` — **ledger 9**, which mainnet hard-forked to on
6 November 2026 and preview was relaunched on the day after, taking every ledger-8 contract with
it. Nothing here has been audited by anyone but us.

## Preview: the deployed registry

<!-- BEGIN GENERATED preview -->

| | |
|---|---|
| Contract address | [`6c42fa7d268dd9012eeec62d262689fd6a624d1cb7b7cd7f5357cdb1c84ef418`](https://preview.midnightexplorer.com/contracts/6c42fa7d268dd9012eeec62d262689fd6a624d1cb7b7cd7f5357cdb1c84ef418) |
| Deployed at | 2026-11-29 02:52:14 UTC |
| Deployment record | [`cli/deployments/preview.json`](./cli/deployments/preview.json) |
| Evidence | [`cli/evidence/preview-2026-11-29T04-16-39Z.json`](./cli/evidence/preview-2026-11-29T04-16-39Z.json) |
| Scenario window | 2026-11-29 03:35:56 UTC - 2026-11-29 04:16:39 UTC, blocks 317782 - 318181 |
| Compact toolchain | 0.36.1 |
| Disclosure threshold | 2 of 3 keyholders |

### Reading the links

midnight-js reports a transaction *identifier* (the value a contract call is keyed by);
Midnight Explorer indexes by the transaction *hash* and answers a lookup by identifier with a
404. The evidence file carries both for every transaction, and the links below use the hash.
The templates are recorded in the deployment file under `explorer`:

```
tx           https://preview.midnightexplorer.com/transactions/{txHash}
contract     https://preview.midnightexplorer.com/contracts/{address}
block        https://preview.midnightexplorer.com/blocks/{height}
subscanBlock https://midnight-preview.subscan.io/block/{height}
```

Subscan gets a block template only. `/block/<height>` resolves, but `/extrinsic/<ledger tx
hash>` renders the same empty page for a real hash as for thirty-two zero bytes: a Midnight
*ledger* transaction hash is not the Substrate extrinsic hash Subscan keys on, so there is no
honest per-transaction Subscan link for this chain.

### Deployment: 10 transactions

A Midnight block caps the bytes one transaction may write, and this contract's verifier keys
do not fit under it, so the deployment is staged: the deploy transaction carries the
constructor and the first six keys, and 9 `VerifierKeyInsert` maintenance transactions
carry the rest. They are signed by the deployer's maintenance authority, whose key lives in
the private-state store under `cli/.secrets/` and never leaves this machine.

| # | Stage | Transaction | Block | Time (UTC) |
|---|---|---|---|---|
| 1 | `deploy` - constructor + first verifier keys | [`b53518df001f...`](https://preview.midnightexplorer.com/transactions/b53518df001ff93ae9179866d4e0ebd38aa2d8a51de7c90ce01a6369d3a990c3) | 317309 | 2026-11-29 02:48:54 UTC |
| 2 | `VerifierKeyInsert` - `certifyBorrowingBase` | [`f81082b6632e...`](https://preview.midnightexplorer.com/transactions/f81082b6632e459b1d13cdd5805adb98f44901d67ee41bbdd8dbf054f8a1d27b) | 317313 | 2026-11-29 02:49:18 UTC |
| 3 | `VerifierKeyInsert` - `payInvoice` | [`9f563bcb4aaf...`](https://preview.midnightexplorer.com/transactions/9f563bcb4aaf7bf9ad30d8e60c7503ffcafe2cdb7c31f43d27b7302145a788ee) | 317316 | 2026-11-29 02:49:36 UTC |
| 4 | `VerifierKeyInsert` - `settleInvoice` | [`80a12abc5008...`](https://preview.midnightexplorer.com/transactions/80a12abc50085d8f049ebdc89e9533169fd82a343b6f5eb83232f3792e550234) | 317320 | 2026-11-29 02:50:00 UTC |
| 5 | `VerifierKeyInsert` - `claimAsHolder` | [`9265f63237ed...`](https://preview.midnightexplorer.com/transactions/9265f63237ed7129bbeaf569b61f03ccf6b044f181922d3075a7224e9f9f1e11) | 317324 | 2026-11-29 02:50:24 UTC |
| 6 | `VerifierKeyInsert` - `claimAsSeller` | [`bd19d0c8a828...`](https://preview.midnightexplorer.com/transactions/bd19d0c8a828de59eea0201f4ec67139e4ccd7685d24beed7ddcf8fca33cdcfd) | 317327 | 2026-11-29 02:50:42 UTC |
| 7 | `VerifierKeyInsert` - `requestDisclosure` | [`916ba6ba3485...`](https://preview.midnightexplorer.com/transactions/916ba6ba3485909d48f2ca7a9a172a563b6508ca06147d3d928fc3e79e2d2508) | 317330 | 2026-11-29 02:51:00 UTC |
| 8 | `VerifierKeyInsert` - `approveDisclosure` | [`5b0153539010...`](https://preview.midnightexplorer.com/transactions/5b0153539010b0805b78dd2f505d6c70c799734474e9295293bc8810408e73da) | 317333 | 2026-11-29 02:51:18 UTC |
| 9 | `VerifierKeyInsert` - `openCase` | [`22a240b3b841...`](https://preview.midnightexplorer.com/transactions/22a240b3b8419bdd4226f376ba845e25ea71801cd911bec8b2993cd3f62295a3) | 317336 | 2026-11-29 02:51:36 UTC |
| 10 | `VerifierKeyInsert` - `approveCase` | [`7de54eacbe09...`](https://preview.midnightexplorer.com/transactions/7de54eacbe09112f854aa2ac199dd114e1d8958f44f0fd488c7b98694bc06e10) | 317340 | 2026-11-29 02:52:00 UTC |

### The scenario: 29 transactions

The First Brands replay, end to end. 39 steps: 29 transactions,
6 refusals that submitted nothing, and 4 checks a party runs off chain
against public state. One funded wallet paid every fee; the personas are private-state
identities, not wallets, each proving knowledge of a secret whose hash is on the ledger.

"Proof + submit" is wall-clock from the CLI calling the circuit to the transaction being
accepted, including proving on a local proof server.

| # | Step | Circuit | Persona | Transaction | Block | Time (UTC) | Proof + submit |
|---|---|---|---|---|---|---|---|
| 1 | Operator admits the debtor after off-chain KYB | `admitDebtor` | operator | [`bac3c4a7b022...`](https://preview.midnightexplorer.com/transactions/bac3c4a7b022b7b8efddc4ab148dac17f1cabaaa6155e92a4bd9f710e2b3aca1) | 317782 | 03:36:18Z | 36.2s |
| 2 | Operator admits financier A | `admitFinancier` | operator | [`f0ffbe836352...`](https://preview.midnightexplorer.com/transactions/f0ffbe8363521379b8308b446a77a637cc46c96ea1ecb98f3256f03cb1b86e1d) | 317786 | 03:36:42Z | 22.5s |
| 3 | Operator admits financier B | `admitFinancier` | operator | [`780c4421894e...`](https://preview.midnightexplorer.com/transactions/780c4421894e77cce9ec3d2c9543162034a4e8a17f44d53c4ef0ced139601a5f) | 317789 | 03:37:00Z | 18.7s |
| 4 | Debtor acknowledges invoice #1001 for $2,300.00 | `acknowledge` | debtor | [`7264d21df267...`](https://preview.midnightexplorer.com/transactions/7264d21df2676526948a7978add01360f34ebbabc0467786a61426740551131a) | 317798 | 03:37:54Z | 53.5s |
| 5 | Operator admits a buyer by public key alone, which is all it will ever have | `admitDebtor` | operator | [`445f6bfec9ff...`](https://preview.midnightexplorer.com/transactions/445f6bfec9ff6a1cd4a46f9aa72d55d1d48c17bdd95a634f54b5c5574480303d) | 317802 | 03:38:18Z | 24.9s |
| 6 | A buyer that never joined acknowledges #3001 for $610.00 | `acknowledgeBySignature` | seller | [`3e8c79002d65...`](https://preview.midnightexplorer.com/transactions/3e8c79002d65e3f972b857609b6c80c13e0e9790b7d4380e3f4dd16efeb7d34a) | 317850 | 03:43:06Z | 286.4s |
| 7 | #3001 settles through the registry, with no debtor to prove it | `settleInvoice` | seller | [`e704ce4208ae...`](https://preview.midnightexplorer.com/transactions/e704ce4208aebb434fdb4991ccadc46c3deba7e5d8088ad5f6627478eae66f00) | 317856 | 03:43:42Z | 36.0s |
| 8 | Nobody financed #3001, so the seller takes its proceeds | `claimAsSeller` | seller | [`4ad8b54dc107...`](https://preview.midnightexplorer.com/transactions/4ad8b54dc1073ccc5bee66e909133ffa4e564fa2f3a3542b2b41fead100606de) | 318181 | 04:16:24Z | 37.1s |
| 9 | Seller offers #1001 to financier A | `offer` | seller | [`1ade64880986...`](https://preview.midnightexplorer.com/transactions/1ade648809868de961807adfaced9c7a40d225a37e6acd414d85481d6c645608) | 317864 | 03:44:30Z | 48.1s |
| 10 | Financier A accepts: the receivable is pledged | `accept` | financierA | [`ea3d7d2ea467...`](https://preview.midnightexplorer.com/transactions/ea3d7d2ea4677ddf417f05506301f10852e0b376322bc14d8a0212e08c94543e) | 317871 | 03:45:12Z | 62.1s |
| 11 | Financier A releases the pledge | `release` | financierA | [`099ccf8c3339...`](https://preview.midnightexplorer.com/transactions/099ccf8c333947ca1b997ffd1cfc9a968503ee93795fb70d7b42e27a14c65349) | 317879 | 03:46:00Z | 27.8s |
| 12 | Seller re-offers #1001, now legitimately, to financier B | `offer` | seller | [`b7c9cd3d6d35...`](https://preview.midnightexplorer.com/transactions/b7c9cd3d6d350761909f55d6427340b87d169ee0d28efcef585fb0f177ece35c) | 317888 | 03:46:54Z | 52.5s |
| 13 | Financier B accepts and funds the receivable | `accept` | financierB | [`bc8640d38402...`](https://preview.midnightexplorer.com/transactions/bc8640d3840271e309b1f945335a821b76a9eafc6064de579f04fdb90679c972) | 317893 | 03:47:24Z | 30.5s |
| 14 | Debtor pays $2,300.00 into the registry | `payInvoice` | debtor | [`d328185cdfd1...`](https://preview.midnightexplorer.com/transactions/d328185cdfd173ca5a1e10b955e29c2d4db9ef2369ada02ffafa85e136ef6353) | 317902 | 03:48:18Z | 55.6s |
| 15 | Financier B claims the proceeds; the seller cannot divert them | `claimAsHolder` | financierB | [`d4530ac68a21...`](https://preview.midnightexplorer.com/transactions/d4530ac68a219fdf84c231876b8ee181f800a7607644558a4c07c5aa3070a230) | 317907 | 03:48:48Z | 28.0s |
| 16 | Debtor acknowledges invoice #2001 for $1,000.00 | `acknowledge` | debtor | [`42b635a4bc40...`](https://preview.midnightexplorer.com/transactions/42b635a4bc409f212ebb97969eb8b6d46f87b32d9eaab41efdf1efb185febcc5) | 317917 | 03:49:48Z | 60.3s |
| 17 | Debtor acknowledges invoice #2002 for $2,000.00 | `acknowledge` | debtor | [`8526359a9383...`](https://preview.midnightexplorer.com/transactions/8526359a9383ae636e0117348b26ad8932e4f4f78da461a0a78924deab187a80) | 317924 | 03:50:30Z | 41.6s |
| 18 | Debtor acknowledges invoice #2003 for $3,000.00 | `acknowledge` | debtor | [`e9f7fe22adb2...`](https://preview.midnightexplorer.com/transactions/e9f7fe22adb2a82fd3c241a3ff9103383e1ede7dd86663156120fdd07c020e32) | 317931 | 03:51:12Z | 41.4s |
| 19 | Debtor acknowledges invoice #2004 for $4,000.00 | `acknowledge` | debtor | [`30b9a94e45e6...`](https://preview.midnightexplorer.com/transactions/30b9a94e45e6e35f01a7386f201d8a4ef81a97f2f970dc7b7915eb4931971ab2) | 317936 | 03:51:42Z | 30.7s |
| 20 | Borrowing base: 4 invoices locked to one lender over a $8,000.00 floor | `certifyBorrowingBase` | seller | [`13a4e5abdb95...`](https://preview.midnightexplorer.com/transactions/13a4e5abdb95a6b400f011ff9de4a3c411e1701487455d27b852ffc70a7196ea) | 317966 | 03:54:42Z | 178.7s |
| 21 | The lender checks the certificate really locks its pool to it, and only to it | `checkCertificate (off chain)` | financierA | none | - | 03:54:55Z | 0.3s |
| 22 | The pool lender takes up the first certified invoice | `accept` | financierA | [`2346fd6d439e...`](https://preview.midnightexplorer.com/transactions/2346fd6d439eb2a7ba1cc8ea2a2fe84a627d931b9d30260991b843fa3b65efbf) | 317970 | 03:55:06Z | 25.8s |
| 23 | The pool lender takes the remaining three certified invoices in one atomic batch | `acceptBatch` | financierA | [`9069ef908fdb...`](https://preview.midnightexplorer.com/transactions/9069ef908fdbac25bb968ab5651a014f2167e4879a2bfa705e5d88e12413277a) | 317976 | 03:55:42Z | 35.0s |
| 24 | Auditor requests disclosure of invoice #1001's sealed record | `requestDisclosure` | auditor | [`8e91b62ee463...`](https://preview.midnightexplorer.com/transactions/8e91b62ee4633db6683b3e6c0a7e65cc0ec0da3a7f62f73f278a3d937831d807) | 317980 | 03:56:06Z | 22.8s |
| 25 | Keyholder 1 approves the disclosure on the ledger | `approveDisclosure` | keyholder1 | [`bad7a4173fb0...`](https://preview.midnightexplorer.com/transactions/bad7a4173fb08d26cfbdacb744fb58b0bd19a1d3a1fa4f3bcb72369ba7e569d4) | 317985 | 03:56:36Z | 30.6s |
| 26 | Keyholder 3 approves: the 2-of-3 threshold is met | `approveDisclosure` | keyholder3 | [`8e912d8af52e...`](https://preview.midnightexplorer.com/transactions/8e912d8af52ec5852952b1d2df0f0ad0ed01f21d9e47dbf70452832c0b122e9b) | 317989 | 03:57:00Z | 24.8s |
| 27 | Auditor opens the record and it proves itself against the ledger | `verifyDisclosure (off chain)` | auditor | none | - | 03:57:15Z | 0.4s |
| 28 | Auditor opens an insolvency case over four receivables at once | `openCase` | auditor | [`2e042dfe13c4...`](https://preview.midnightexplorer.com/transactions/2e042dfe13c474630bdd14f7eacf6f810a9fa2831a40efad153e275fb9c4d998) | 317993 | 03:57:24Z | 23.1s |
| 29 | Keyholder 1 approves the whole case in one signature | `approveCase` | keyholder1 | [`b863a7f823f6...`](https://preview.midnightexplorer.com/transactions/b863a7f823f6017a29fe0a3748e5310347b0f601b7bf175cfe6558a7f7d78607) | 317999 | 03:58:00Z | 36.0s |
| 30 | Keyholder 3 approves: two of three, for all four records the case names | `approveCase` | keyholder3 | [`c26f5bb6de2c...`](https://preview.midnightexplorer.com/transactions/c26f5bb6de2c0b7742257fb75c1013c5f15ec7d0beaddf421ee84037bf4b61b3) | 318004 | 03:58:30Z | 28.6s |
| 31 | Auditor opens every record of the case, and each one proves itself | `openWholeCase (off chain)` | auditor | none | - | 03:58:44Z | 0.5s |
| 32 | Operator declares 6b6b80197f... as a peer registry | `registerPeer` | operator | [`7cf01dc3ce0c...`](https://preview.midnightexplorer.com/transactions/7cf01dc3ce0cd095e15a872de774e67c87e4a567ed623654b6b42fd3f8d94169) | 318008 | 03:58:54Z | 23.4s |
| 33 | A lender asks every registry it knows of whether the receivable is already pledged | `checkEncumbranceAcross (off chain)` | financierA | none | - | 03:59:07Z | 0.3s |

Final public state after the run: 2 debtors, 2 financiers, 6 acks, 6 ackNullifiers, 6 pledges, 6 records, 1 certificates, 1 requests, 10 shares, 1 peers, 1 cases. 2 pledge(s) `SETTLED` with `claimed = true`, amount(s) 61000, 230000. The whole run cost **10775973766296019 SPECK** (10.775973 DUST), read back from the indexer per transaction rather than asserted.

### Refusals: what was attempted, and what reached the chain

Each of these ran the real circuit against the real ledger state. The contract asserts while
the transaction is being *built*, so there is nothing to submit, nothing to mine and nothing
to revert. **None of these 6 has a transaction id, on any explorer, because none exists.**
`verify` re-checks that claim against the chain.

| Refusal code | What was attempted | Circuit | Transaction submitted |
|---|---|---|---|
| `BAD_ACK_SIGNATURE` | Fraud 0, a real signature over the wrong invoice: #3001 re-priced tenfold | `acknowledgeBySignature` | none |
| `NOT_ACKNOWLEDGED` | Fraud 1, forged: an invoice the debtor never owed | `offer` | none |
| `NOT_ACKNOWLEDGED` | Fraud 2, inflated: #1001 re-priced tenfold to $23,000.00 | `offer` | none |
| `ALREADY_ENCUMBERED` | Fraud 3, double pledge: #1001 offered to financier B while A holds it | `offer` | none |
| `NOT_PAYEE` | Fraud 4, diversion: the seller tries to take proceeds that are pledged to financier B | `claimAsSeller` | none |
| `BELOW_FLOOR` | Borrowing base overstated: $10,000.00 of collateral claimed as $15,000.00 | `certifyBorrowingBase` | none |

### The checks a party runs for itself, off chain

Neither of these submits anything. They read public state and reach a conclusion the reader
can reach the same way.

- **The lender checks the certificate really locks its pool to it, and only to it** (`checkCertificate (off chain)`, financierA): certificate 25f615482d56d5b8ed floor $8,000.00, 4 slots, all live and addressed to the lender that asked for it; the same certificate checked by another financier reports ok=false (0 of 4 slots addressed to it)

- **Auditor opens the record and it proves itself against the ledger** (`verifyDisclosure (off chain)`, auditor): shares 1 + 3 recombined; invoice #1001 $2,300.00 recomputes nullifier 65fc2720be42c196ce9498badfa2958b88cba919a39aefcfb04c6e3189542937

- **Auditor opens every record of the case, and each one proves itself** (`openWholeCase (off chain)`, auditor): 4 records opened from one pair of approvals; invoices #1001, #2001, #2002, #2003, each recomputing its own on-ledger marker

- **A lender asks every registry it knows of whether the receivable is already pledged** (`checkEncumbranceAcross (off chain)`, financierA): marker 65fc2720be42c196ce... is SETTLED in this registry and 6b6b80197f...: FREE. Answer complete: every registry answered

### The disclosure, opened and self-proving

| | |
|---|---|
| Request id | `158bcfacb128fc6006dc07f1c4cf06ee2d02ffdd5b8ef33badf78b1d20359461` |
| Record id | `d001393040e03e008c92801d690f29460baef41964f4c2e003a9f2458b60d588` |
| Case reference | `3c1a58084a5cc2ce6553e5492983c80cd7c26692072e12fb557ea3a97ab273b5` |
| Approvals on the ledger | `[true,false,true]` |
| Shamir indices recombined | 1 + 3 |
| Opened invoice | #1001, 230000 minor units, due 1803699342 |
| Fingerprint | `e8c241ba94036981dc0c147939e627504f330e89353e01753e3a2a2677d337fe` |
| Acknowledgment leaf | `deae99b9fd0a058f9e51cad26802c15bbf85acc30bdae5e7b1a1c70a03d1bcb1` |
| Nullifier recomputed from the plaintext | `65fc2720be42c196ce9498badfa2958b88cba919a39aefcfb04c6e3189542937` |
| Nullifier the pledge is keyed by on chain | `65fc2720be42c196ce9498badfa2958b88cba919a39aefcfb04c6e3189542937` |

The two nullifiers are equal, which is the point: the auditor did not receive an invoice and
take somebody's word for it - the plaintext it recovered rehashes to the exact public marker
the registry has been tracking since the offer.

### A party holding zero DUST transacted anyway

Every Midnight transaction pays its fee in DUST; DUST is generated only by registered NIGHT,
is non-transferable, and a contract cannot hold it. A debtor confirming an invoice their
employer owes is a finance clerk, not a crypto user, and will not be made to acquire NIGHT
first. The official sponsorship pattern removes that step without weakening anything: the
contract authenticates by secret knowledge, so the sponsor's money buys a block slot and
nothing else.

| | |
|---|---|
| Acting wallet | `mn_addr_preview1h757pw885u2sytzdjpmnwjpta2g7tad0qhqjz7sg5khlrhlsfacsy42wwl` |
| Its DUST before | **0 SPECK** |
| Its DUST after | **0 SPECK** |
| Its NIGHT | 0 STAR, 0 UTXO(s) registered for DUST generation |
| Run at | 2026-11-30 01:08:25 UTC |
| Evidence | [`cli/evidence/sponsored-preview-2026-11-30T01-08-25Z.json`](./cli/evidence/sponsored-preview-2026-11-30T01-08-25Z.json) |

| Circuit | Transaction | Block | Fee paid by the sponsor |
|---|---|---|---|
| `acknowledge` | [`2792e29d13c1...`](https://preview.midnightexplorer.com/transactions/2792e29d13c19930b819f95ef0043f442a63bb3da71c620ce7d5eae598f71525) | 330396 | 404479771428572 SPECK |

Total paid by the sponsor: **404479771428572 SPECK** (0.404479 DUST).

The acting wallet was created from a seed of its own, never funded and never registered for
DUST generation. Its balance was read from the chain *before* the run and the command aborts
unless it is exactly zero — the claim is not that it ought to be empty but that it was, at the
moment it transacted. It proved, balanced only the shielded and unshielded sides, signed and
bound the transaction; the sponsor balanced the DUST and submitted. Its balance was read again
afterwards and is still zero, because it never paid.

<!-- END GENERATED preview -->

## Two registries, and the question a lender puts to both

<!-- BEGIN GENERATED preview-federation -->

The standing objection to an encumbrance registry is that it only works once every competing
financier has joined the same one — a consortium sale a startup cannot make. This is the
answer, run on a public testnet with two genuinely separate deployments rather than argued.

A pledge marker is `H("pledge", fingerprint)` and the fingerprint is a function of the
invoice and its parties alone: no registry identity, no operator key, no deployment salt. So
the same receivable has the same marker in every Stock & Foil registry, and one lender can
put the encumbrance question to all of them without any of them federating, sharing state or
agreeing to anything.

| Role | Registry | Contract | Operator id |
|---|---|---|---|
| A | Stock & Foil (`preview`) | [`6c42fa7d268dd9012eeec62d262689fd6a624d1cb7b7cd7f5357cdb1c84ef418`](https://preview.midnightexplorer.com/contracts/6c42fa7d268dd9012eeec62d262689fd6a624d1cb7b7cd7f5357cdb1c84ef418) | `074c53b1a7c84ea3...` |
| B | Harbour (`preview-b`) | [`6b6b80197fae97705885899bef7a13b5bd90641a1b9a1428b2e2cfa8c02d9c0b`](https://preview.midnightexplorer.com/contracts/6b6b80197fae97705885899bef7a13b5bd90641a1b9a1428b2e2cfa8c02d9c0b) | `b5b15e025c665787...` |

Two separate ceremonies, two operators, two sets of keyholders, two deployments. Neither can
read the other's private state, and neither was told anything about the other's book.

### The marker is the same in both

| | |
|---|---|
| Invoice | #2001 |
| Marker on A's ledger | `43e125bfb1c6fa6135222d0d97b6517d6d5de13b0bd8ca6fab2e4c5920dd45fb` |
| Marker on B's ledger | `43e125bfb1c6fa6135222d0d97b6517d6d5de13b0bd8ca6fab2e4c5920dd45fb` |
| Identical | **yes** |

These are the keys the two ledgers actually store the entry under, read back from each
contract, not one hash computed twice in one process. Two independently deployed contracts,
each having run the circuit inside its own proof, arrived at the same 32 bytes from the same
invoice and the same parties. That is the whole mechanism; everything below follows from it.

### What happened

| # | Step | Registry | Circuit | Transaction | Block |
|---|---|---|---|---|---|
| 1 | Stock & Foil declares Harbour a peer | A (Stock & Foil) | `registerPeer` | refused `DUPLICATE_PEER`, none submitted | - |
| 2 | Harbour declares Stock & Foil a peer | B (Harbour) | `registerPeer` | [`93377192b2a8...`](https://preview.midnightexplorer.com/transactions/93377192b2a8070aa7a98e0e86edb16ba5dd48d161b7f8f7a9b26825d3ad78da) | 318331 |
| 3 | Harbour admits the same debtor after its own KYB | B (Harbour) | `admitDebtor` | [`099375744735...`](https://preview.midnightexplorer.com/transactions/09937574473541d0c070caeea12feae0f920a56ee3784ad728443980f4220dec) | 318336 |
| 4 | Harbour admits a lender that banks only with it | B (Harbour) | `admitFinancier` | [`827235627154...`](https://preview.midnightexplorer.com/transactions/827235627154fdbd6fb7ba2461d31bce4edbd30dd12af94458ddd7750c93dad6) | 318341 |
| 5 | The Harbour lender is offered the receivable and asks every registry it knows | B (Harbour) | `checkEncumbranceAcross (off chain)` | none (off chain) | - |
| 6 | The debtor acknowledges invoice #2001 in Harbour too | B (Harbour) | `acknowledge` | [`d7826723099a...`](https://preview.midnightexplorer.com/transactions/d7826723099a67f2a4642169b8f4f5744ec3e41b37b6f55f4f0cd8281a229b61) | 318351 |
| 7 | The seller offers the already-pledged receivable in Harbour | B (Harbour) | `offer` | [`5b5e565aa9e9...`](https://preview.midnightexplorer.com/transactions/5b5e565aa9e9172e5302d94f2494173be4713898f68e30901d5dd0f675eaf3ea) | 318359 |
| 8 | A second offer of the same receivable inside Harbour is refused | B (Harbour) | `offer` | refused `ALREADY_ENCUMBERED`, none submitted | - |
| 9 | The same question once Harbour has taken the offer too | B (Harbour) | `checkEncumbranceAcross (off chain)` | none (off chain) | - |
| 10 | The same check on a receivable nobody has pledged | B (Harbour) | `checkEncumbranceAcross (off chain)` | none (off chain) | - |

- **Stock & Foil declares Harbour a peer** — already declared by an earlier run

- **Harbour declares Stock & Foil a peer** — declared on both sides, so a lender that finds either registry finds the other

- **Harbour admits the same debtor after its own KYB** — the same real-world debtor, admitted independently by a second operator

- **The Harbour lender is offered the receivable and asks every registry it knows** — here (Harbour) FREE — its own book has never seen this receivable; 6c42fa7d26...: ENCUMBERED. encumberedAnywhere=true, complete=true. Only the peer could answer, and the lender declines on one bit: encumbered. Not the holder, not the amount, not since when.

- **The debtor acknowledges invoice #2001 in Harbour too** — same invoice, same parties, same salt — so the same fingerprint and the same marker

- **The seller offers the already-pledged receivable in Harbour** — ACCEPTED, and that is the finding: Harbour's ledger has never heard of the pledge in Stock & Foil, so its contract cannot refuse this. Nothing inside a single registry can. What catches it is the next step.

- **A second offer of the same receivable inside Harbour is refused** — This receivable is already pledged to a financier.

- **The same question once Harbour has taken the offer too** — here (Harbour) ENCUMBERED; 6c42fa7d26...: ENCUMBERED. Both books now show it, which is the state a second lender would walk into — and exactly the double pledge the check above would have prevented.

- **The same check on a receivable nobody has pledged** — marker a1e8607652bb9a6be4... is FREE in both registries, encumberedAnywhere=false. The check says no when the answer is no.

### The answers a lender gets

**Invoice #2001, pledged in Stock & Foil — asked before Harbour had seen it** — marker `43e125bfb1c6fa6135222d0d97b6517d6d5de13b0bd8ca6fab2e4c5920dd45fb`

| Registry | Answer | |
|---|---|---|
| **B** Harbour (`6b6b80197fae9770...`) | FREE | the lender's own registry |
| **A** Stock & Foil (`6c42fa7d268dd901...`) | ENCUMBERED | a declared peer |

Verdict: **ENCUMBERED somewhere**, answer complete (every registry answered).

**Invoice #2001, asked again once Harbour had taken it too** — marker `43e125bfb1c6fa6135222d0d97b6517d6d5de13b0bd8ca6fab2e4c5920dd45fb`

| Registry | Answer | |
|---|---|---|
| **B** Harbour (`6b6b80197fae9770...`) | ENCUMBERED | the lender's own registry |
| **A** Stock & Foil (`6c42fa7d268dd901...`) | ENCUMBERED | a declared peer |

Verdict: **ENCUMBERED somewhere**, answer complete (every registry answered).

**Invoice #772001, pledged nowhere** — marker `a1e8607652bb9a6be43ceede530430a53d8922faade8ecac0787317e98a4fe42`

| Registry | Answer | |
|---|---|---|
| **B** Harbour (`6b6b80197fae9770...`) | FREE | the lender's own registry |
| **A** Stock & Foil (`6c42fa7d268dd901...`) | FREE | a declared peer |

Verdict: **FREE everywhere asked**, answer complete (every registry answered).

Evidence: [`cli/evidence/federation-preview-2026-11-29T04-34-27Z.json`](./cli/evidence/federation-preview-2026-11-29T04-34-27Z.json).

<!-- END GENERATED preview-federation -->

## Registry B: the second, independent deployment

Harbour exists to be a peer, not a second demonstration, so it has no scenario run of its own:
the only things it has done are the eleven transactions that deployed it and the cross-registry
steps above. Its deployment record is
[`cli/deployments/preview-b.json`](./cli/deployments/preview-b.json), with all ten
transaction hashes.

| | |
|---|---|
| Contract address | [`6b6b80197fae97705885899bef7a13b5bd90641a1b9a1428b2e2cfa8c02d9c0b`](https://preview.midnightexplorer.com/contracts/6b6b80197fae97705885899bef7a13b5bd90641a1b9a1428b2e2cfa8c02d9c0b) |
| Deployed at | 2026-11-29 03:19:20 UTC |
| Deploy transaction | [`1067d97fe1a9...`](https://preview.midnightexplorer.com/transactions/1067d97fe1a9fea09bbbe83a71175e6d3613ab101a3fdca9b846cfb5a94a64fc) |
| Verifier-key transactions | 9 |
| Ceremony | its own, in `cli/.secrets/preview-b-keys.json` — a different operator, a different disclosure key and a different three keyholders from Registry A |

It runs the same eighteen-circuit build from the same compiled artifacts. That is the point: a
rival consortium running the same software, not a second copy of our book.

## Local devnet: the same run, with the deployment repeated

**This is the September run, against the twelve-circuit build.** It is kept because it is
reproducible by anyone with Docker and no faucet, and because the deployment artifacts are
machine-specific and therefore gitignored. The devnet has been reset since, so the transactions
below are no longer in its indexer — unlike everything above, this section cannot be re-checked
against a chain today. Re-run it with `--network undeployed` to produce a current one.

| | |
|---|---|
| Contract address | `63bf83ac4aeb1773bf922f3025baf51f982022605614f8d0369384b032f8f776` |
| Scenario | 27 steps, 20 transactions, 5 refusals, blocks 5354 - 5464 |
| Window | 2026-09-15 17:19:17 UTC - 17:30:51 UTC |
| Final counts | identical to preview: 1 / 2 / 5 / 5 / 5 / 6 / 1 / 1 / 2 |
| `verify` | 90 checks passed, against the September twelve-circuit build |
| Integration suite | `sdk/test/network.devnet.test.ts`, 4 tests, 276.6 s, real proofs against the local node |

A devnet has no public explorer, so the deployment file records no `explorer` templates and the
evidence carries identifiers and block heights only.

## Preprod: not deployed

The preprod wallet `mn_addr_preprod1le8jjcyr9ws7vtrtypvxsdhea8h5ec6c26qgjwgar42a2d8qsqqqk5tyg4`
holds **0 tNIGHT and 0 DUST**. In Wave 1 the preprod faucet was behind a captcha loop and never
paid out; it works again now, but two other things changed underneath it, and both are worth
stating because a reader checking our Wave-1 config against the network today would find it
broken:

- **Midnight retired its own preprod endpoints on 2026-10-09 22:00 UTC.**
  `indexer.preprod.midnight.network` answers `410 ENDPOINT_DECOMMISSIONED`. Preprod is now served
  by Blockfrost at `midnight-preprod.blockfrost.io/api/v0` and
  `rpc.midnight-preprod.blockfrost.io`, with a per-network project token that is mandatory. The
  repository's network table was rewritten for this; `preview` is unaffected and still tokenless.
- **Saved wallet sync state did not survive the cutover.** A wallet resuming state captured
  against the old indexer must resync from genesis, which on preprod is about 78 minutes of
  streaming roughly 1.4M global DUST ledger events.

The commands are unchanged: `ceremony`, `deploy`, `scenario` and `verify` all take
`--network preprod`, and read the token from `BLOCKFROST_PROJECT_ID_PREPROD` or
`--blockfrost-token`.

## Mainnet: attempted, not deployed

**Wave 3 status first, because the chain moved underneath this section.** Mainnet hard-forked from
ledger 8 to ledger 9 on 6 November 2026, so the three attempts described below were made against a
chain that no longer runs the code they were built for. Two things changed that matter here: the
toolchain split is gone, and a fee bug that rejected a transaction paying with *exactly one DUST
spend* — which is what ours did — was fixed on 17 November
([ledger#838](https://github.com/midnightntwrk/midnight-ledger/issues/838)). That is consistent
with what we measured and is **not proof of it**: we never captured a rejection reason, because
the channel that would have carried one is the channel Blockfrost refuses.

We did not get to retry inside this wave. Syncing a mainnet wallet through Blockfrost did not
finish in either attempt — once the shielded half completed in about forty minutes and the DUST
half stopped at 6% of 2.79M blocks; the second run was at 1% after thirty-two minutes. Both runs
shared a machine with the preview deployment and a proof server, so that is **not** a measurement
of Blockfrost; it is the reason the window closed. Everything below stands as the Wave 2 record.

Mainnet contract deployment has been permissionless since 2026-09-28; the request process was
retired by [MIP PR #375](https://github.com/midnightntwrk/midnight-improvement-proposals/pull/375),
merged 2026-10-09. The docs site still says otherwise and has an unmerged fix open, so the MIP is
the authority, not the guide. The Wave 1 reviewer told the field to deploy there, so we tried.

**Three attempts, on 2026-10-17. Nothing reached the chain and nothing was spent.** Fees on
mainnet are paid in DUST, DUST is generated from cNIGHT held on Cardano, and we have no route to
Cardano — so the attempts went through the [1AM](https://1am.xyz/developers) wallet, whose
ProofStation proves and balances a transaction out of its own funded pool ("zero dust, zero NIGHT
for fees"), driven by the local operator console in
[`tools/mainnet-console`](./tools/mainnet-console/README.md). Each attempt reached the first of
the eleven staged deployment transactions, was proved and balanced correctly, and was submitted.

| # | Submitted by | What came back | On chain |
|---|---|---|---|
| 1 | 1AM's own `submitTransaction` | resolved, then the wallet's history said **"timed out"** | no |
| 2 | our own Blockfrost RPC ([`b68c0bb`](https://github.com/RaYYeR220/stock-and-foil/commit/b68c0bb)) | node accepted it, then **`Invalid`** about thirteen 6-second blocks later, with no reason carried on that channel | no |
| 3 | the same, with both channels recorded and the bytes priced by the node first ([`6d27166`](https://github.com/RaYYeR220/stock-and-foil/commit/6d27166)) | `Ready@0s` → `Broadcast@0s` → **`Invalid@75s`** | no |

The three transactions, as the console named them before the bytes left:

| # | Transaction identifier | Ledger hash |
|---|---|---|
| 1 | `0010e3294b01acbccf36137054d0d0152b52f0aa8087cddf3e35cf4bb3a425072c` | `aac8257919f07f1db0cdec6962cc86481b93507e280ade3615a17bdef5ec064e` |
| 2 | `00990fe1596df4abf0acbf9f7fd0dde2a900a1785e9d54a7216fb0445d03dc60da` | `0adf8a6736d6446b2fb8e883daa00606df042547c653191022ea16d461ad0914` |
| 3 | — | `90dd1869605cf4583b661c3638f9c7bac5d72791535ac30715568bab17490f9b` (17,513 B) |

Each was checked by identifier and by hash against mainnet at block 3,051,810 on 2026-10-17 and
is absent from all of them.

Attempt 1 is why the courier changed: 1AM's `getConfiguration()` reports
`indexer.mainnet.midnight.network`, which Midnight decommissioned on 2026-09-30 and which answers
`410`. The wallet can put bytes on the wire and then has no way to learn what became of them, and
"timed out" is what that looks like from inside it. Submission moved to our own Blockfrost RPC —
same bytes, same DUST, same binding, only the courier changes — to get the node's verdict.

The console prints both names before the bytes leave — the identifier the indexer keys a contract
call by, and the ledger hash an explorer indexes — and writes them into its run state under
`cli/.secrets/`, which is gitignored and stays on the operator's machine. What is checkable is
the absence, and the query is the same one for any of them:

```bash
curl -s "https://midnight-mainnet.blockfrost.io/api/v0?project_id=$BLOCKFROST_PROJECT_ID_MAINNET" \
  -H 'Content-Type: application/json' \
  -d '{"query":"{ transactions(offset: {identifier: \"<identifier>\"}) { raw } }"}'
# => {"data":{"transactions":[]}}
```

and the same answer by hash on [midnightexplorer.com](https://midnightexplorer.com). No contract
was created, no DUST left the signer, and the balance it started with is the balance it has.

### What the shape excludes, and how

| Excluded | Method |
|---|---|
| **Fees** | The node's own `midnightRuntimeApi.getTransactionCost` prices all eleven transactions at **0.002008 DUST** (the 17.5 kB deploy at 0.000717, each key insert at 0.000129) against the **1.000000 DUST** the signer held — about 500x margin — and is asked again for the exact bytes immediately before each submit. An earlier internal estimate of 15.7 DUST was simply wrong: it priced against `LedgerParameters.initialParameters()`, the ledger's baseline set, which mainnet does not run, and it was off by roughly 7,800x in the expensive direction. |
| **Block limits** | `normalizeFullness` under mainnet's **live** parameters accepts both the 17.5 kB deploy transaction and a verifier-key insert. |
| **Everything static** — encoding, binding, segment structure, how the bytes reach `author_submitExtrinsic` | A deliberately malformed payload is refused **synchronously** by the node: `1010: Invalid Transaction: Custom error: 1`. Ours passes that gate and reaches `Broadcast`. |

A transaction that is valid on arrival and invalid later is invalid *because the state it depends
on changed.* The only such state here is the DUST input and its spend proof, and both are chosen
and computed by the sponsoring service, from a pool that is concurrently paying for other
people's transactions. A spend whose UTXO is consumed by another sponsored transaction, or whose
proof is tied to a generation state that moves, is accepted on arrival and invalid at the next
revalidation. That is the observed behaviour, it was the same all three times, and it is on the
far side of the boundary: we supply the transaction, 1AM supplies the DUST. Their service does
the hard part correctly — what it hands back deserializes as signed, proven and bound. It is the
observation path that is dead, and their pool's concurrency that we collide with.

We could not get the node to name a code. Both channels that would are closed on the public
endpoint: `system_dryRun` answers `-32601: RPC call is unsafe to be called externally`, and
`TaggedTransactionQueue_validate_transaction` through `state_call` traps the runtime
(`wasm unreachable`) rather than returning a `TransactionValidityError` — for a deliberately
broken payload and a structurally valid one alike. A node run with `--rpc-methods unsafe` would
settle it in one call.

The console now keeps the balanced transaction at `cli/.secrets/mainnet-failed-tx-<timestamp>.hex`
whenever a submit fails (gitignored, like everything in that directory). It is re-submittable
without re-proving, so whoever takes this up with the wallet's authors has a reproduction rather
than a description.

Three bugs of our own were found and fixed on the way, and they are part of this record: a
key-decoding mismatch against `@midnight-ntwrk/wallet-sdk-address-format`, whose two shielded key
classes carry only `static codec` while the address classes also carry the Bech32m symbol; an
unbound `fetch` handed to `FetchZkConfigProvider`, which a browser rejects as an illegal
invocation while Node accepts it; and a coin-public-key encoding that midnight-js converts when it
builds a deploy or a call and passes through unconverted when it builds a verifier-key
maintenance transaction — which is ten of our eleven, so it would have failed at transaction 2 of
11, after the first had landed. The first of those also existed in the shipped Network-mode code
of the web app and is fixed there too ([`f54b608`](https://github.com/RaYYeR220/stock-and-foil/commit/f54b608)).

The route that does not depend on anyone else's pool is still open and still slow: register
cNIGHT on Cardano against the DUST address
`mn_dust1wdp945q3qkfsnwlgdvucltpu5w8wqf75yk7whtxdex0ffd2exrlr7j4vkp3`, wait about twelve hours
for it to finalize and reach a Midnight node, then about a week for DUST to accrue. Nothing in
this repository is waiting on code for that:

- `--network mainnet` on `ceremony`, `deploy`, `scenario` and `verify`, with Blockfrost
  endpoints and explorer links for midnightexplorer.com and midnight.subscan.io.
- `npm run -w cli balance -- --network mainnet --watch 60`, which never waits for DUST, to watch
  a registration land.
- `npm run -w cli estimate -- --network mainnet`, which prices a full deploy plus scenario
  **before anything is spent**, by reading a previous run's transactions back from the indexer as
  raw ledger bytes and re-pricing those exact bytes. Nothing is built, proven or submitted;
  `--offline` does not even open a wallet.
- A guard: every command that can submit refuses `--network mainnet` without `--yes-mainnet`.

The runbook, with the exact commands, the failure modes and the full account of where the
browser-wallet route stops, is [`docs/MAINNET.md`](./docs/MAINNET.md) (§3b).

## Tests

| Suite | Files | Tests | Notes |
|---|---|---|---|
| `contract/test/*` | 8 | **154** | lifecycle, one scenario per refusal code, fast-check model test, 2-of-3 disclosure with negative controls, deploy-time ceremony validation, public-transcript assertions, documented-limit reproductions |
| `sdk/test/*` (default) | 10 | **162** | scalar field and secret sharing, key material, record codec, the whole scenario through the role clients on the simulator, certificate audit checks, sandbox snapshot codec, the network table and its Blockfrost tokens, the indexer client, the sponsorship client, the wallet-connector adapter against a fake 1AM wallet |
| `sponsor/test/*` | 5 | **87** | the allowlist and the rate limit, the service end to end against a fake wallet, the budget under twenty parallel requests, the rate-limit bucket against a spoofed `X-Forwarded-For`, what the service is allowed to log, and the HTTP surface over a real socket |
| **Total, `npm test`** | **23** | **403** | no Docker, no node, no proof server |
| `sdk/test/network.devnet.test.ts` | 1 | 4 | opt-in (`DEVNET=1`): staged deploy and a real lifecycle with real proofs against a local node; 276.6 s |

## Reproduce

Everything below needs Node >= 22. The scenario additionally needs a proof server
(`docker run -p 6300:6300 midnightntwrk/proof-server:9.0.2 --verbose`) and a funded wallet. The proof
server runs locally on every network, including mainnet, because it sees witness data in the
clear.

```bash
npm install
npm test                               # 403 tests, no Docker needed
npm run -w contract compile            # rebuild circuits and proving keys (needs Docker)
```

Against the public preview network, with a funded 24-word mnemonic in `MIDNIGHT_MNEMONIC` (or in
a file passed as `--mnemonic-file`; neither the phrase nor its path is in this repository):

```bash
npm run -w cli ceremony -- --network preview   # 2-of-3 disclosure key ceremony -> cli/.secrets/
npm run -w cli deploy   -- --network preview   # 11 transactions -> cli/deployments/preview.json
npm run -w cli scenario -- --network preview   # 33 steps        -> cli/evidence/preview-<stamp>.json
npm run -w cli verify   -- --network preview
npm run -w cli proof    -- --network preview   # rewrites the generated blocks of this file
```

The wallet syncs from genesis on each invocation, which took about 16 minutes against preview
on 2026-10-16 at ~1 320 000 blocks and 268 000 wallet-relevant events; all three commands print
a sync percentage while they wait, `deploy` and `scenario` print progress per transaction, and
`scenario` is resumable (`--from <step>`), so a dropped connection costs one step rather than
the whole run.

For the local devnet instead, start the node, indexer and proof server and use
`--network undeployed`.

## Re-verify what is written here

`verify` needs no wallet, no mnemonic, no proof server and no proving keys. It reads the deployed
contract's state through the public indexer, re-derives the same projection the SDK uses, and
checks it against the evidence file - then re-checks the evidence's own claims against the chain.
It exits non-zero on any contradiction.

**What "matches" means, and why it is not equality.** An evidence file is a photograph of a
public ledger at one moment, and the ledger then keeps going: the sponsorship demo adds an
acknowledgment, a second registry declares this one a peer. None of that makes the photograph
false. So the question is monotonic: *is everything this evidence recorded still on chain and
unchanged, and has nothing it recorded gone backwards?* Every marker, status, claimed flag,
certificate, approval and the disclosure equality is still compared exactly, and any of them
changing or disappearing is a loud failure; a map that has **shrunk** is a failure. What is not
a failure is the chain holding *more* than the evidence saw. That surplus is listed separately,
and where another evidence file in this repository explains it, by name.

`--exact` restores strict equality for regression runs against a devnet nothing else touches.
Today there is nothing for it to report: the cross-registry run that followed the scenario touched
the *other* registry, so this one holds exactly what its evidence recorded and nothing more.

```bash
npm run verify:onchain                         # same as: npm run -w cli verify -- --network preview
```

Its output today, with the absolute paths shortened to fit the page:

```
=== verifying preview ===
  contract  6c42fa7d268dd9012eeec62d262689fd6a624d1cb7b7cd7f5357cdb1c84ef418
  evidence  cli\evidence\preview-2026-11-29T04-16-39Z.json
  indexer   https://indexer.preview.midnight.network/api/v4/graphql
  recorded  39 steps, 29 transactions, 6 refusals
  mode      monotonic — everything recorded must still hold; later activity is reported, not failed

=== checks ===
  ok   contractAddress                            6c42fa7d268dd9012eee…
  ok   network                                    preview
  ok   config.disclosurePk                        {"x":"441435896397844008357257254867554890095275441429972044662086256151
  ok   config.auditorPk                           {"x":"277068088089086966086736061960929499229458085188641913587657345791
  ok   config.keyholderPks                        [{"x":"42623438127586390195464165060172020428489844063993153396323954713
  ok   config.settlementColor                     00000000000000000000…
  ok   config.operatorId                          074c53b1a7c84ea3de85…
  ok   config.threshold                           2
  ok   counts.debtors                             2
  ok   counts.financiers                          2
  ok   counts.pledges                             6
  ok   counts.records                             6
  ok   counts.certificates                        1
  ok   counts.requests                            1
  ok   counts.shares                              10
  ok   counts.peers                               1
  ok   counts.cases                               1
  ok   claim: refused steps submitted nothing     6 refusals, none carrying a transaction id
  ok   claim: settled proceeds were claimed exactly once 2 settled pledge(s) from this run, amounts 61000, 230000
  ok   claim: a borrowing-base certificate locks its pool floor 800000, 4 slot(s), valid until 1798515342
  ok   claim: disclosure carried at least the threshold of approvals approvals [true,false,true]
  ok   claim: the opened record recomputed the on-ledger nullifier 65fc2720be42c196ce9498badfa2958b88cba919a39aefcfb04c6e3189542937 == 65fc2720be42c196ce9498badfa2958b88cba919a39aefcfb04c6e3189542937

=== newer than this evidence (not failures) ===
  +    counts.acks                                6 recorded, 8 on chain (+2 newer than this evidence) — cli/evidence/sponsored-preview-2026-11-30T01-08-25Z.json (acknowledge)
  +    counts.ackNullifiers                       6 recorded, 8 on chain (+2 newer than this evidence) — cli/evidence/sponsored-preview-2026-11-30T01-08-25Z.json (acknowledge)

  125 checks passed, 2 informational; everything the evidence records is still on chain and unchanged.
```

The two informational lines are the point of the monotonic rule, not a failure of it. Both say
the chain now holds MORE than this evidence recorded: two acknowledgments that arrived after the
scenario, from the zero-DUST sponsorship proof of 2026-11-30, which is itself recorded in this
repository and named on the line. A snapshot taken at one block cannot forbid the next one. What
the rule does forbid is anything the scenario wrote down having changed, and nothing has.

### Registry B

Harbour has no scenario of its own, so there is no snapshot to compare against. What can
still be checked is that the contract exists and holds the configuration its own ceremony
sealed into it at deploy time:

```bash
npm run -w cli verify -- --network preview --instance b --deployment-only
```

```
=== verifying preview-b (deployment only) ===
  contract  6b6b80197fae97705885899bef7a13b5bd90641a1b9a1428b2e2cfa8c02d9c0b
  indexer   https://indexer.preview.midnight.network/api/v4/graphql
  mode      deployment-only — this registry has no scenario evidence, so what is checked
            is that the contract exists and holds the configuration its ceremony sealed

=== checks ===
  ok   config.disclosurePk                        {"x":"370942517254458575659453193525904800728765624148632276187349448799
  ok   config.auditorPk                           {"x":"358449248802071441446966421400021188133664871845608718864840420009
  ok   config.keyholderPks                        [{"x":"50701050671105279726907568593799950082042000224470160362030818883
  ok   config.settlementColor                     00000000000000000000…
  ok   claim: the threshold is 2 of 3             2 of 3

=== also on chain (informational) ===
  +    ledger counts                              {"debtors":2,"financiers":2,"acks":2,"ackNullifiers":2,"pledges":2,"records":2,"certificates":0,"requests":0,"shares":0,"peers":1,"cases":0}
  +    peer[74fe0bf9…0fad]                        declared by this registry

  5 checks passed, 2 informational; the contract holds the configuration its ceremony sealed.
```

## What this does not prove

- The registry is **unaudited**. The threat model in [`docs/THREAT-MODEL.md`](./docs/THREAT-MODEL.md)
  and the leaks in [`docs/PRIVACY-BOUNDARY.md`](./docs/PRIVACY-BOUNDARY.md) are ours, not a third
  party's.
- Settlement is **unshielded**: the $2,300.00 in step 10 and the claim address in step 11 are
  public on the ledger, as any explorer shows. Only the invoice behind the marker is private.
- A debtor and a seller who collude can still acknowledge an invoice that does not exist. The
  registry makes that acknowledgment non-repudiable; it does not prevent it.
- The borrowing-base certificate run uses all four slots. A partly filled pool passes the
  simulator but the proof server rejects the zeroed curve point an unused slot leaves in the public
  transcript ("Point should be part of the subgroup"), so a real network cannot prove one today.
- A local devnet result proves the code runs on this machine and nothing more. Only the preview
  artifacts are independently checkable.
