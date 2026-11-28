// SPDX-License-Identifier: Apache-2.0
//
// What each circuit puts on the public ledger, value by value.
//
// A Midnight call reveals its *transcript*: the ledger operations it performed, with the keys it
// addressed and the values it pushed and read, in the clear. Circuit arguments and witnesses are
// not in it, so the question "what does this call leak" is answerable exactly:
// `transcriptValues(res)` is the set of bit patterns the call published.
//
// `docs/PRIVACY-BOUNDARY.md` is the prose version of this file. If an expectation here changes,
// that document is wrong until it is updated.
import { describe, expect, it } from 'vitest';
import {
  acknowledged,
  contractAddress,
  DAY,
  keyHex,
  leHex,
  offered,
  pure,
  setupRegistry,
  transcriptValues,
  userAddress,
  type CircuitResult,
  ZERO32,
} from './harness.js';
import { type Invoice } from '../src/index.js';
import { randomBytes32 } from '../../sdk/src/crypto/scalar.js';

const LENDER_REF = new Uint8Array(32).fill(0x1d);
const CASE_REF = new Uint8Array(32).fill(0xc7);
const CASE_A = new Uint8Array(32).fill(0xa5);

const published = (res: CircuitResult): Set<string> => new Set(transcriptValues(res));

/** Every private field of an invoice, in the encoding the transcript would use. */
const privateFields = (inv: { debtorId: bigint; sellerId: bigint; invoiceNo: bigint; amount: bigint; dueDate: bigint; salt: bigint }) =>
  [
    ['salt', inv.salt],
    ['sellerId', inv.sellerId],
    ['debtorId', inv.debtorId],
    ['invoiceNo', inv.invoiceNo],
    ['amount', inv.amount],
    ['dueDate', inv.dueDate],
  ] as const;

function expectNoInvoiceFields(res: CircuitResult, inv: Parameters<typeof privateFields>[0]): void {
  const values = published(res);
  for (const [name, value] of privateFields(inv)) {
    expect(values.has(leHex(value)), `${name} appeared in the public transcript`).toBe(false);
  }
}

describe('registerPeer', () => {
  it('publishes the peer address and the label commitment, never the label or its salt', async () => {
    const r = await setupRegistry();
    const peer = contractAddress(0xf1);
    const label = new Uint8Array(32).fill(0x4c);
    const salt = randomBytes32();
    const res = await r.operator.registerPeer(peer, label, salt);
    const values = published(res);
    // The address has to be public: it is what a lender needs in order to query the peer.
    expect(values.has(keyHex(peer.bytes))).toBe(true);
    expect(values.has(keyHex(pure.peerLabelCommitOf(label, salt)))).toBe(true);
    // The operator's own name for the peer, and the salt that hides it, stay off the chain.
    expect(values.has(keyHex(label))).toBe(false);
    expect(values.has(keyHex(salt))).toBe(false);
    expect(values.has(keyHex(r.operator.sk))).toBe(false);
  });
});

describe('acknowledge', () => {
  it('publishes the members root, the ack nullifier and the ack leaf — and no invoice field', async () => {
    const r = await setupRegistry();
    const inv = r.seller.issueInvoice({
      debtor: r.debtor,
      invoiceNo: 8_123_456_789n,
      amount: 777_777_777n,
      dueDate: r.now + 90n * DAY,
    });
    const res = await r.debtor.acknowledge(inv);
    const values = published(res);
    // The ack nullifier is a Set key, so it is published verbatim: that is what makes one
    // acknowledgment per (debtor, seller, invoice number) enforceable, and non-repudiable.
    expect(values.has(keyHex(pure.ackNullifierOf(r.debtor.sk, inv.sellerId, inv.invoiceNo)))).toBe(true);
    // The ack leaf is not: a Merkle insert stores the hash of the value, so even `A = H("ack", F)`
    // stays one preimage away from the chain.
    expect(values.has(keyHex(pure.ackLeafOf(inv)))).toBe(false);
    expectNoInvoiceFields(res, inv);
    // The debtor stays inside the anonymity set: membership is proved against a root.
    expect(values.has(keyHex(r.debtor.leaf))).toBe(false);
    expect(values.has(keyHex(r.debtor.sk))).toBe(false);
  });
});

describe('offer', () => {
  it('publishes the marker, the expiry, the holder tag and the sealed record — nothing else', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r, { invoiceNo: 8_123_456_789n, amount: 777_777_777n });
    const n = pure.nullifierOf(inv);
    const tag = r.financierA.holderTag(n);
    const expiry = r.now + 7n * DAY;
    const res = await r.seller.offer(inv, tag, expiry);
    const values = published(res);

    expect(values.has(keyHex(n))).toBe(true);
    expect(values.has(leHex(expiry))).toBe(true);
    expect(values.has(leHex(tag))).toBe(true);
    expect(values.has(keyHex(r.ledger().pledges.lookup(n).recordId))).toBe(true);
    // The ack leaf itself is NOT published: the proof is against a root, not a leaf.
    expect(values.has(keyHex(pure.ackLeafOf(inv)))).toBe(false);
    expectNoInvoiceFields(res, inv);
  });

  it('publishes the sealed ciphertext, which is the invoice under a one-time pad', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    const n = pure.nullifierOf(inv);
    const res = await r.seller.offer(inv, r.financierA.holderTag(n), r.now + 7n * DAY);
    const record = r.ledger().records.lookup(r.ledger().pledges.lookup(n).recordId);
    const values = published(res);
    for (const c of record.ct) expect(values.has(leHex(c))).toBe(true);
    expect(values.has(leHex(record.E.x))).toBe(true);
    // Masked, so no ciphertext slot equals its plaintext.
    expect(record.ct).not.toContain(inv.sellerId);
    expect(record.ct).not.toContain(inv.salt);
  });
});

describe('accept, release and settle', () => {
  it('accept publishes only the marker it took up', async () => {
    const r = await setupRegistry();
    const { inv, n } = await offered(r);
    const res = await r.financierA.accept(n);
    expect(published(res).has(keyHex(n))).toBe(true);
    expectNoInvoiceFields(res, inv);
    // Membership is proved against a root: the financier's own leaf never appears.
    expect(published(res).has(keyHex(r.financierA.leaf))).toBe(false);
  });

  it('acceptBatch publishes only the markers it took up, and nothing of an unused slot', async () => {
    const r = await setupRegistry();
    const taken = await offered(r, r.financierA, { invoiceNo: 7_777_111_222n, amount: 321_321_321n });
    const parked = await offered(r, r.financierA, { invoiceNo: 7_777_333_444n, amount: 456_456_456n });
    const res = await r.financierA.acceptBatchRaw([taken.n, parked.n, ZERO32, ZERO32], [true, false, false, false]);
    const values = published(res);
    expect(values.has(keyHex(taken.n))).toBe(true);
    // An unused slot performs no ledger operation, so its marker is not in the transcript even
    // though it was handed to the circuit as an argument.
    expect(values.has(keyHex(parked.n))).toBe(false);
    expectNoInvoiceFields(res, taken.inv);
    // Membership is proved once per batch, against a root: the financier's leaf never appears.
    expect(values.has(keyHex(r.financierA.leaf))).toBe(false);
  });

  it('payInvoice publishes the amount, because settlement is unshielded', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r, { amount: 777_777_777n });
    const res = await r.debtor.pay(inv);
    const values = published(res);
    expect(values.has(leHex(inv.amount))).toBe(true);
    expect(values.has(keyHex(pure.nullifierOf(inv)))).toBe(true);
    // Every other invoice field stays private, including the due date and the number.
    for (const [name, value] of privateFields(inv)) {
      if (name === 'amount') continue;
      expect(values.has(leHex(value)), `${name} appeared in the public transcript`).toBe(false);
    }
  });

  it('a claim publishes the payout address and the amount against a public marker', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r, { amount: 4_242_424n });
    const n = pure.nullifierOf(inv);
    await r.debtor.pay(inv);
    const to = userAddress(0x5e);
    const res = await r.seller.claim(n, to);
    const values = published(res);
    expect(values.has(keyHex(n))).toBe(true);
    expect(values.has(leHex(inv.amount))).toBe(true);
    expect(values.has(keyHex(to.bytes))).toBe(true);
  });
});

describe('certifyBorrowingBase', () => {
  it('publishes the floor, the locked markers and the borrower commitment — not the line items', async () => {
    const r = await setupRegistry();
    // Distinctive values, so that finding one in the transcript means something.
    const invoices: Invoice[] = [];
    for (const [k, no] of [7_001_002_003n, 7_004_005_006n].entries()) {
      invoices.push(await acknowledged(r, { invoiceNo: no, amount: 123_456_789n * BigInt(k + 1) }));
    }
    const nonce = randomBytes32();
    const floor = 370_370_367n;
    const validUntil = r.now + 30n * DAY;
    const res = await r.seller.certify(
      invoices.map((invoice) => ({ invoice, holderTag: r.financierA.holderTag(pure.nullifierOf(invoice)) })),
      { lenderRef: LENDER_REF, lenderNonce: nonce, floor, validUntil },
    );
    const values = published(res);

    expect(values.has(leHex(floor))).toBe(true);
    expect(values.has(leHex(validUntil))).toBe(true);
    expect(values.has(keyHex(LENDER_REF))).toBe(true);
    expect(values.has(keyHex(pure.certIdOf(LENDER_REF, nonce)))).toBe(true);
    expect(values.has(keyHex(pure.borrowerCommitOf(r.seller.id, nonce)))).toBe(true);
    for (const inv of invoices) expect(values.has(keyHex(pure.nullifierOf(inv)))).toBe(true);

    // The nonce itself is a circuit argument, so only its hashes reach the chain — which is why
    // it has to be unguessable (see docs/PRIVACY-BOUNDARY.md).
    expect(values.has(keyHex(nonce))).toBe(false);
    for (const inv of invoices) expectNoInvoiceFields(res, inv);
  });

  it('an unused slot leaves no trace at all, even when a real invoice is parked in it', async () => {
    const r = await setupRegistry();
    const used = await acknowledged(r, { invoiceNo: 7_111_222_333n, amount: 100_000n });
    const parked = await acknowledged(r, { invoiceNo: 7_444_555_666n, amount: 987_654_321n });
    const nonce = randomBytes32();
    const res = await r.seller.certify([{ invoice: used, holderTag: r.financierA.holderTag(pure.nullifierOf(used)) }], {
      lenderRef: LENDER_REF,
      lenderNonce: nonce,
      floor: 0n,
      validUntil: r.now + 30n * DAY,
    });
    const values = published(res);
    expect(values.has(keyHex(pure.nullifierOf(used)))).toBe(true);
    expect(values.has(keyHex(pure.nullifierOf(parked)))).toBe(false);
    expectNoInvoiceFields(res, parked);
    // What is public is the pool *size*: the certificate carries `count`, and one marker per slot.
    expect(r.ledger().certificates.lookup(pure.certIdOf(LENDER_REF, nonce)).count).toBe(1n);
  });
});

describe('disclosure', () => {
  it('a request publishes the record id and the case reference, and nothing about the invoice', async () => {
    const r = await setupRegistry();
    const { inv, n } = await offered(r);
    const recordId = r.ledger().pledges.lookup(n).recordId;
    const res = await r.auditor.request(recordId, CASE_REF);
    const values = published(res);
    expect(values.has(keyHex(recordId))).toBe(true);
    expect(values.has(keyHex(CASE_REF))).toBe(true);
    expect(values.has(keyHex(pure.requestIdOf(recordId, CASE_REF)))).toBe(true);
    expectNoInvoiceFields(res, inv);
  });

  it('a case publishes its reference, its size and the records it covers — nothing of the invoices', async () => {
    const r = await setupRegistry();
    const first = await offered(r, r.financierA, { invoiceNo: 6_111_222_333n, amount: 111_222_333n });
    const second = await offered(r, r.financierA, { invoiceNo: 6_444_555_666n, amount: 444_555_666n });
    const parked = await offered(r, r.financierA, { invoiceNo: 6_777_888_999n, amount: 777_888_999n });
    const L = r.ledger();
    const ids = [first, second, parked].map((o) => L.pledges.lookup(o.n).recordId);
    const res = await r.auditor.openCaseRaw(CASE_A, [ids[0]!, ids[1]!, ids[2]!, ZERO32], [true, true, false, false]);
    const values = published(res);

    expect(values.has(keyHex(CASE_A))).toBe(true);
    expect(values.has(keyHex(ids[0]!))).toBe(true);
    expect(values.has(keyHex(ids[1]!))).toBe(true);
    // The third record is in an unused slot: the circuit reads nothing and writes nothing for it.
    expect(values.has(keyHex(ids[2]!))).toBe(false);
    // The case is public: its size is what a keyholder is being asked to consent to.
    expect(r.ledger().cases.lookup(CASE_A).count).toBe(2n);
    for (const o of [first, second, parked]) expectNoInvoiceFields(res, o.inv);
  });

  it('a case approval publishes one sealed share per record, never the share or any D', async () => {
    const r = await setupRegistry();
    const first = await offered(r, r.financierA, { invoiceNo: 1n });
    const second = await offered(r, r.financierA, { invoiceNo: 2n });
    const L = r.ledger();
    const ids = [first, second].map((o) => L.pledges.lookup(o.n).recordId);
    await r.auditor.openCase(CASE_A, ids);
    const res = await r.keyholders[2].approveCase(CASE_A);
    const values = published(res);

    expect(values.has(keyHex(pure.caseShareKeyOf(CASE_A, 2n, 0n)))).toBe(true);
    expect(values.has(keyHex(pure.caseShareKeyOf(CASE_A, 2n, 1n)))).toBe(true);
    expect(values.has(leHex(r.keyholders[2].share.value))).toBe(false);
    for (const recordId of ids) {
      const D = pure.mulPoint(r.ledger().records.lookup(recordId).E, r.keyholders[2].share.value);
      expect(values.has(leHex(D.x))).toBe(false);
      expect(values.has(leHex(D.y))).toBe(false);
    }
  });

  it('an approval publishes the keyholder slot and a sealed share, never the share itself', async () => {
    const r = await setupRegistry();
    const { n } = await offered(r);
    const recordId = r.ledger().pledges.lookup(n).recordId;
    await r.auditor.request(recordId, CASE_REF);
    const requestId = pure.requestIdOf(recordId, CASE_REF);
    const res = await r.keyholders[1].approve(requestId);
    const values = published(res);
    expect(values.has(keyHex(pure.shareKeyOf(requestId, 1n)))).toBe(true);
    // The Shamir share and the point D = s·E it proves are never in the clear.
    expect(values.has(leHex(r.keyholders[1].share.value))).toBe(false);
    const D = pure.mulPoint(r.ledger().records.lookup(recordId).E, r.keyholders[1].share.value);
    expect(values.has(leHex(D.x))).toBe(false);
    expect(values.has(leHex(D.y))).toBe(false);
  });
});
