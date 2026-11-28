// SPDX-License-Identifier: Apache-2.0
//
// Adversarial suite: every refusal code the contract can emit, one scenario per code.
// A refusal happens while the transaction is being built, so a fraudulent transaction never
// reaches the chain — these tests are the product's fraud claims, written down.
import { describe, expect, it } from 'vitest';
import {
  acknowledged,
  contractAddress,
  DAY,
  Debtor,
  deployRegistry,
  expectRefusal,
  Financier,
  hex,
  offered,
  Operator,
  pure,
  Seller,
  setupRegistry,
  userAddress,
  type Registry,
} from './harness.js';
import { PledgeStatus, type Invoice } from '../src/index.js';
import { randomBytes32, randomScalar } from '../../sdk/src/crypto/scalar.js';

const CASE_REF = new Uint8Array(32).fill(0xc7);

describe('membership refusals', () => {
  it('NOT_OPERATOR: a non-operator cannot admit a debtor', async () => {
    const r = await deployRegistry();
    const impostor = new Operator(r, { role: 'operator', secretKey: randomBytes32() });
    await expectRefusal(() => impostor.admitDebtor(r.debtor.leaf), 'NOT_OPERATOR');
    expect(r.ledger().debtors.firstFree()).toBe(0n);
  });

  it('NOT_OPERATOR: a non-operator cannot admit a financier', async () => {
    const r = await deployRegistry();
    const impostor = new Operator(r, { role: 'operator', secretKey: r.financierA.sk });
    await expectRefusal(() => impostor.admitFinancier(r.financierA.leaf), 'NOT_OPERATOR');
  });
});

describe('federation refusals', () => {
  const PEER = contractAddress(0xf1);
  const LABEL = new Uint8Array(32).fill(0x4c);

  it('NOT_OPERATOR: a stranger cannot declare a peer registry', async () => {
    const r = await deployRegistry();
    const impostor = new Operator(r, { role: 'operator', secretKey: randomBytes32() });
    await expectRefusal(() => impostor.registerPeer(PEER, LABEL, randomBytes32()), 'NOT_OPERATOR');
    expect(r.ledger().peers.size()).toBe(0n);
  });

  it('DUPLICATE_PEER: the same peer registry cannot be declared twice, under any label', async () => {
    const r = await deployRegistry();
    await r.operator.registerPeer(PEER, LABEL, randomBytes32());
    await expectRefusal(() => r.operator.registerPeer(PEER, LABEL, randomBytes32()), 'DUPLICATE_PEER');
    // A different label does not make it a different peer: the address is the key.
    await expectRefusal(
      () => r.operator.registerPeer(PEER, new Uint8Array(32).fill(0x4d), randomBytes32()),
      'DUPLICATE_PEER',
    );
    // A different registry is a new declaration.
    await r.operator.registerPeer(contractAddress(0xf2), LABEL, randomBytes32());
    expect(r.ledger().peers.size()).toBe(2n);
  });
});

describe('acknowledgment refusals', () => {
  it('NOT_REGISTERED_DEBTOR: an unadmitted debtor cannot acknowledge', async () => {
    const r = await setupRegistry();
    const stranger = new Debtor(r, { role: 'debtor', secretKey: randomBytes32() });
    const inv = r.seller.issueInvoice({ debtor: stranger, invoiceNo: 1n, amount: 100n, dueDate: r.now + 30n * DAY });
    await expectRefusal(() => stranger.acknowledge(inv), 'NOT_REGISTERED_DEBTOR');
  });

  it('NOT_REGISTERED_DEBTOR: a financier leaf does not pass as a debtor', async () => {
    const r = await setupRegistry();
    const asDebtor = new Debtor(r, { role: 'debtor', secretKey: r.financierA.sk });
    const inv = r.seller.issueInvoice({ debtor: asDebtor, invoiceNo: 1n, amount: 100n, dueDate: r.now + 30n * DAY });
    const finPath = r.ledger().financiers.findPathForLeaf(r.financierA.leaf);
    await expectRefusal(
      () => asDebtor.acknowledge(inv, { paths: { [hex(asDebtor.leaf)]: finPath } }),
      'NOT_REGISTERED_DEBTOR',
    );
  });

  it('NOT_YOUR_INVOICE: a debtor cannot acknowledge an invoice naming another debtor', async () => {
    const r = await setupRegistry();
    const inv = r.seller.issueInvoice({ debtor: r.debtor2, invoiceNo: 1n, amount: 100n, dueDate: r.now + 30n * DAY });
    await expectRefusal(() => r.debtor.acknowledge(inv), 'NOT_YOUR_INVOICE');
  });

  it('ALREADY_ACKNOWLEDGED: the same invoice number cannot be acknowledged twice, even re-salted or re-priced', async () => {
    const r = await setupRegistry();
    const inv = r.seller.issueInvoice({ debtor: r.debtor, invoiceNo: 1n, amount: 100n, dueDate: r.now + 30n * DAY });
    await r.debtor.acknowledge(inv);
    await expectRefusal(() => r.debtor.acknowledge(inv), 'ALREADY_ACKNOWLEDGED');
    await expectRefusal(
      () => r.debtor.acknowledge({ ...inv, amount: 1_000n, salt: inv.salt + 1n }),
      'ALREADY_ACKNOWLEDGED',
    );
    expect(r.ledger().acks.firstFree()).toBe(1n);
  });
});

describe('offer refusals: the three First Brands frauds', () => {
  it('NOT_ACKNOWLEDGED (forged): an invoice the debtor never owed cannot be pledged', async () => {
    const r = await setupRegistry();
    const forged = r.seller.issueInvoice({ debtor: r.debtor, invoiceNo: 9999n, amount: 500_000n, dueDate: r.now + 90n * DAY });
    const tag = r.financierA.holderTag(pure.nullifierOf(forged));
    await expectRefusal(() => r.seller.offer(forged, tag, r.now + 7n * DAY), 'NOT_ACKNOWLEDGED');
    expect(r.ledger().pledges.size()).toBe(0n);
  });

  it('NOT_ACKNOWLEDGED (inflated): the acknowledged invoice cannot be re-priced upwards', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r, { amount: 230_000n });
    const inflated = { ...inv, amount: 2_300_000n };
    const tag = r.financierA.holderTag(pure.nullifierOf(inflated));
    await expectRefusal(() => r.seller.offer(inflated, tag, r.now + 7n * DAY), 'NOT_ACKNOWLEDGED');
  });

  it('ALREADY_ENCUMBERED (double pledge): a pledged invoice cannot be offered to a second financier', async () => {
    const r = await setupRegistry();
    const { inv, n } = await offered(r);
    await r.financierA.accept(n);
    await expectRefusal(() => r.seller.offer(inv, r.financierB.holderTag(n), r.now + 7n * DAY), 'ALREADY_ENCUMBERED');
    expect(r.ledger().pledges.lookup(n).holderTag).toBe(r.financierA.holderTag(n));
  });

  it('ALREADY_ENCUMBERED: a live offer blocks a second offer until it expires', async () => {
    const r = await setupRegistry();
    const { inv, n } = await offered(r);
    await expectRefusal(() => r.seller.offer(inv, r.financierB.holderTag(n), r.now + 7n * DAY), 'ALREADY_ENCUMBERED');
  });

  it('NOT_INVOICE_OWNER: a financier who learned the invoice during diligence cannot pledge it', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    const thief = new Seller(r, { role: 'seller', secretKey: r.financierB.sk });
    const tag = r.financierB.holderTag(pure.nullifierOf(inv));
    await expectRefusal(() => thief.offer(inv, tag, r.now + 7n * DAY), 'NOT_INVOICE_OWNER');
  });

  it('ALREADY_SETTLED: a settled invoice can never be pledged again', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    await r.debtor.pay(inv);
    const tag = r.financierA.holderTag(pure.nullifierOf(inv));
    await expectRefusal(() => r.seller.offer(inv, tag, r.now + 7n * DAY), 'ALREADY_SETTLED');
  });

  it('BAD_EXPIRY: an offer cannot expire in the past', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    const tag = r.financierA.holderTag(pure.nullifierOf(inv));
    await expectRefusal(() => r.seller.offer(inv, tag, r.now - DAY), 'BAD_EXPIRY');
  });

  it('INVOICE_OVERDUE: an offer cannot outlive the invoice it is secured on', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r, { due: 3n * DAY });
    const tag = r.financierA.holderTag(pure.nullifierOf(inv));
    await expectRefusal(() => r.seller.offer(inv, tag, r.now + 7n * DAY), 'INVOICE_OVERDUE');
  });

  it('INVOICE_OVERDUE: an invoice that is already due cannot be pledged at all', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r, { due: DAY });
    r.advance(2n * DAY);
    const tag = r.financierA.holderTag(pure.nullifierOf(inv));
    await expectRefusal(() => r.seller.offer(inv, tag, r.now + DAY), 'INVOICE_OVERDUE');
  });

  it('BAD_EPHEMERAL: a record cannot be sealed with a degenerate ephemeral key', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    const tag = r.financierA.holderTag(pure.nullifierOf(inv));
    await expectRefusal(() => r.seller.offer(inv, tag, r.now + 7n * DAY, { ephemeral: 0n }), 'BAD_EPHEMERAL');
  });
});

describe('lying witnesses', () => {
  it('NOT_ACKNOWLEDGED: a valid Merkle path for a different ack leaf does not authorise an offer', async () => {
    const r = await setupRegistry();
    const acked = await acknowledged(r, { invoiceNo: 1n });
    const forged = r.seller.issueInvoice({ debtor: r.debtor, invoiceNo: 2n, amount: 1n, dueDate: r.now + 30n * DAY });
    const stolen = r.ledger().acks.findPathForLeaf(pure.ackLeafOf(acked));
    const tag = r.financierA.holderTag(pure.nullifierOf(forged));
    await expectRefusal(
      () => r.seller.offer(forged, tag, r.now + 7n * DAY, { paths: { [hex(pure.ackLeafOf(forged))]: stolen } }),
      'NOT_ACKNOWLEDGED',
    );
  });

  it('NOT_ACKNOWLEDGED: relabelling a real path with the wanted leaf does not change its root', async () => {
    const r = await setupRegistry();
    const acked = await acknowledged(r, { invoiceNo: 1n });
    const forged = r.seller.issueInvoice({ debtor: r.debtor, invoiceNo: 2n, amount: 1n, dueDate: r.now + 30n * DAY });
    const leaf = pure.ackLeafOf(forged);
    const relabelled = { ...r.ledger().acks.findPathForLeaf(pure.ackLeafOf(acked))!, leaf };
    const tag = r.financierA.holderTag(pure.nullifierOf(forged));
    await expectRefusal(
      () => r.seller.offer(forged, tag, r.now + 7n * DAY, { paths: { [hex(leaf)]: relabelled } }),
      'NOT_ACKNOWLEDGED',
    );
  });

  it('NOT_REGISTERED_DEBTOR: a relabelled membership path does not admit a stranger', async () => {
    const r = await setupRegistry();
    const stranger = new Debtor(r, { role: 'debtor', secretKey: randomBytes32() });
    const inv = r.seller.issueInvoice({ debtor: stranger, invoiceNo: 1n, amount: 1n, dueDate: r.now + 30n * DAY });
    const relabelled = { ...r.ledger().debtors.findPathForLeaf(r.debtor.leaf)!, leaf: stranger.leaf };
    await expectRefusal(
      () => stranger.acknowledge(inv, { paths: { [hex(stranger.leaf)]: relabelled } }),
      'NOT_REGISTERED_DEBTOR',
    );
  });
});

describe('accept and release refusals', () => {
  it('NOT_LICENSED: an unadmitted financier cannot accept, even an offer addressed to it', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    const n = pure.nullifierOf(inv);
    const outsider = new Financier(r, { role: 'financier', secretKey: randomBytes32() });
    await r.seller.offer(inv, outsider.holderTag(n), r.now + 7n * DAY);
    await expectRefusal(() => outsider.accept(n), 'NOT_LICENSED');
  });

  it('NO_SUCH_OFFER: nothing to accept under an unknown nullifier', async () => {
    const r = await setupRegistry();
    await expectRefusal(() => r.financierA.accept(randomBytes32()), 'NO_SUCH_OFFER');
  });

  it('NO_SUCH_OFFER: an already accepted offer cannot be accepted again', async () => {
    const r = await setupRegistry();
    const { n } = await offered(r);
    await r.financierA.accept(n);
    await expectRefusal(() => r.financierA.accept(n), 'NO_SUCH_OFFER');
  });

  it('NOT_ADDRESSEE: a financier cannot accept an offer addressed to a competitor', async () => {
    const r = await setupRegistry();
    const { n } = await offered(r);
    await expectRefusal(() => r.financierB.accept(n), 'NOT_ADDRESSEE');
  });

  it('OFFER_EXPIRED: an offer cannot be accepted after its expiry', async () => {
    const r = await setupRegistry();
    const { n } = await offered(r);
    r.advance(8n * DAY);
    await expectRefusal(() => r.financierA.accept(n), 'OFFER_EXPIRED');
  });

  it('NOT_HOLDER: only the financier holding the pledge can release it', async () => {
    const r = await setupRegistry();
    const { n } = await offered(r);
    await r.financierA.accept(n);
    await expectRefusal(() => r.financierB.release(n), 'NOT_HOLDER');
  });

  it('NOT_PLEDGED: an offer that was never accepted cannot be released', async () => {
    const r = await setupRegistry();
    const { n } = await offered(r);
    await expectRefusal(() => r.financierA.release(n), 'NOT_PLEDGED');
    await expectRefusal(() => r.financierA.release(randomBytes32()), 'NOT_PLEDGED');
  });
});

describe('batch accept refusals', () => {
  /** Offers `count` acknowledged invoices to financier A and returns their markers. */
  async function offers(r: Registry, count: number, financier?: Financier): Promise<Uint8Array[]> {
    const to = financier ?? r.financierA;
    const markers: Uint8Array[] = [];
    for (const k of [...Array(count).keys()]) markers.push((await offered(r, to, { invoiceNo: BigInt(k + 1) })).n);
    return markers;
  }

  it('EMPTY_BATCH: a batch has to take up at least one offer', async () => {
    const r = await setupRegistry();
    await offers(r, 1);
    await expectRefusal(() => r.financierA.acceptBatch([]), 'EMPTY_BATCH');
    expect(r.ledger().pledges.size()).toBe(1n);
  });

  it('NOT_ADDRESSEE: one slot the caller does not hold refuses the whole batch', async () => {
    const r = await setupRegistry();
    const mine = await offers(r, 2);
    const theirs = (await offered(r, r.financierB, { invoiceNo: 3n })).n;
    await expectRefusal(() => r.financierA.acceptBatch([...mine, theirs]), 'NOT_ADDRESSEE');
    // Refusals happen while the transaction is built, so no slot of a refused batch is taken up.
    for (const n of [...mine, theirs]) {
      expect(r.ledger().pledges.lookup(n).status).toBe(PledgeStatus.OFFERED);
    }
    // The two it really holds still go through together.
    await r.financierA.acceptBatch(mine);
    for (const n of mine) expect(r.ledger().pledges.lookup(n).status).toBe(PledgeStatus.PLEDGED);
  });

  it('NOT_LICENSED: an unadmitted financier cannot batch-accept, even offers addressed to it', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    const n = pure.nullifierOf(inv);
    const outsider = new Financier(r, { role: 'financier', secretKey: randomBytes32() });
    await r.seller.offer(inv, outsider.holderTag(n), r.now + 7n * DAY);
    await expectRefusal(() => outsider.acceptBatch([n]), 'NOT_LICENSED');
  });

  it('NO_SUCH_OFFER: an unknown marker, and the same marker twice, both refuse the batch', async () => {
    const r = await setupRegistry();
    const mine = await offers(r, 2);
    await expectRefusal(() => r.financierA.acceptBatch([...mine, randomBytes32()]), 'NO_SUCH_OFFER');
    // A repeated slot is the second take-up of an offer the first slot already moved to PLEDGED.
    await expectRefusal(() => r.financierA.acceptBatch([mine[0]!, mine[0]!]), 'NO_SUCH_OFFER');
    for (const n of mine) expect(r.ledger().pledges.lookup(n).status).toBe(PledgeStatus.OFFERED);
  });

  it('OFFER_EXPIRED: one expired slot refuses the batch', async () => {
    const r = await setupRegistry();
    const first = (await offered(r, r.financierA, { invoiceNo: 1n })).n;
    r.advance(8n * DAY);
    const second = (await offered(r, r.financierA, { invoiceNo: 2n })).n;
    await expectRefusal(() => r.financierA.acceptBatch([first, second]), 'OFFER_EXPIRED');
    await r.financierA.acceptBatch([second]);
    expect(r.ledger().pledges.lookup(second).status).toBe(PledgeStatus.PLEDGED);
  });
});

describe('settlement refusals', () => {
  it('NOT_YOUR_INVOICE: a debtor cannot pay another debtor’s invoice', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    await expectRefusal(() => r.debtor2.pay(inv), 'NOT_YOUR_INVOICE');
  });

  it('NOT_ACKNOWLEDGED: a payment must name an invoice that was acknowledged', async () => {
    const r = await setupRegistry();
    const inv = r.seller.issueInvoice({ debtor: r.debtor, invoiceNo: 7n, amount: 10n, dueDate: r.now + 30n * DAY });
    await expectRefusal(() => r.debtor.pay(inv), 'NOT_ACKNOWLEDGED');
  });

  it('ALREADY_SETTLED: an invoice cannot be paid through the registry twice', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    await r.debtor.pay(inv);
    await expectRefusal(() => r.debtor.pay(inv), 'ALREADY_SETTLED');
  });

  it('NOT_SETTLED: proceeds cannot be claimed before the debtor pays', async () => {
    const r = await setupRegistry();
    const { n } = await offered(r);
    await r.financierA.accept(n);
    await expectRefusal(() => r.financierA.claim(n, userAddress(0xa1)), 'NOT_SETTLED');
    await expectRefusal(() => r.seller.claim(randomBytes32(), userAddress(0x5e)), 'NOT_SETTLED');
  });

  it('NOT_PAYEE: the seller cannot take proceeds that belong to the pledge holder', async () => {
    const r = await setupRegistry();
    const { inv, n } = await offered(r);
    await r.financierA.accept(n);
    await r.debtor.pay(inv);
    await expectRefusal(() => r.seller.claim(n, userAddress(0x5e)), 'NOT_PAYEE');
    await expectRefusal(() => r.financierB.claim(n, userAddress(0xb2)), 'NOT_PAYEE');
    expect(r.ledger().pledges.lookup(n).claimed).toBe(false);
  });

  it('NOT_PAYEE: a financier cannot take proceeds of an invoice nobody financed', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    const n = pure.nullifierOf(inv);
    await r.debtor.pay(inv);
    await expectRefusal(() => r.financierA.claim(n, userAddress(0xa1)), 'NOT_PAYEE');
  });

  it('ALREADY_CLAIMED: proceeds are paid out exactly once', async () => {
    const r = await setupRegistry();
    const { inv, n } = await offered(r);
    await r.financierA.accept(n);
    await r.debtor.pay(inv);
    await r.financierA.claim(n, userAddress(0xa1));
    await expectRefusal(() => r.financierA.claim(n, userAddress(0xa1)), 'ALREADY_CLAIMED');
  });
});

describe('borrowing-base certificate refusals', () => {
  const LENDER_REF = new Uint8Array(32).fill(0x1d);
  const NONCE = new Uint8Array(32).fill(0x2e);

  /** Acknowledges `amounts.length` invoices and returns them with their holder tags for lender A. */
  async function pool(r: Registry, amounts: bigint[]): Promise<Array<{ invoice: Invoice; holderTag: bigint }>> {
    const slots: Array<{ invoice: Invoice; holderTag: bigint }> = [];
    for (const [k, amount] of amounts.entries()) {
      const invoice = await acknowledged(r, { invoiceNo: BigInt(k + 1), amount });
      slots.push({ invoice, holderTag: r.financierA.holderTag(pure.nullifierOf(invoice)) });
    }
    return slots;
  }

  const certifyWith = (
    r: Registry,
    slots: Awaited<ReturnType<typeof pool>>,
    o: { floor?: bigint; validUntil?: bigint; lenderRef?: Uint8Array; lenderNonce?: Uint8Array } = {},
  ) =>
    r.seller.certify(slots, {
      lenderRef: o.lenderRef ?? LENDER_REF,
      lenderNonce: o.lenderNonce ?? NONCE,
      floor: o.floor ?? 0n,
      validUntil: o.validUntil ?? r.now + 30n * DAY,
    });

  it('EMPTY_POOL: a certificate must lock at least one invoice', async () => {
    const r = await setupRegistry();
    await expectRefusal(() => certifyWith(r, []), 'EMPTY_POOL');
    expect(r.ledger().certificates.size()).toBe(0n);
  });

  it('BELOW_FLOOR: the pool must be worth at least the floor it claims', async () => {
    const r = await setupRegistry();
    const slots = await pool(r, [100_000n, 200_000n]);
    await expectRefusal(() => certifyWith(r, slots, { floor: 500_000n }), 'BELOW_FLOOR');
    expect(r.ledger().pledges.size()).toBe(0n);
  });

  it('DUPLICATE_INVOICE: the same invoice cannot fill two slots', async () => {
    const r = await setupRegistry();
    const slots = await pool(r, [100_000n]);
    await expectRefusal(() => certifyWith(r, [slots[0]!, slots[0]!], { floor: 200_000n }), 'DUPLICATE_INVOICE');
  });

  it('ALREADY_ENCUMBERED: a pool cannot include an invoice already pledged elsewhere', async () => {
    const r = await setupRegistry();
    const slots = await pool(r, [100_000n, 200_000n]);
    const taken = pure.nullifierOf(slots[1]!.invoice);
    await r.seller.offer(slots[1]!.invoice, r.financierB.holderTag(taken), r.now + 7n * DAY);
    await r.financierB.accept(taken);
    await expectRefusal(() => certifyWith(r, slots, { floor: 300_000n }), 'ALREADY_ENCUMBERED');
    expect(r.ledger().pledges.size()).toBe(1n);
  });

  it('ALREADY_SETTLED: a settled invoice cannot back a new borrowing base', async () => {
    const r = await setupRegistry();
    const slots = await pool(r, [100_000n]);
    await r.debtor.pay(slots[0]!.invoice);
    await expectRefusal(() => certifyWith(r, slots), 'ALREADY_SETTLED');
  });

  it('DUPLICATE_CERTIFICATE: one lender reference and nonce may only be used once', async () => {
    const r = await setupRegistry();
    const slots = await pool(r, [100_000n, 200_000n, 300_000n]);
    await certifyWith(r, slots.slice(0, 2), { floor: 300_000n });
    await expectRefusal(() => certifyWith(r, slots.slice(2), { floor: 0n }), 'DUPLICATE_CERTIFICATE');
    // The same lender with a fresh nonce is a new certificate.
    await certifyWith(r, slots.slice(2), { floor: 0n, lenderNonce: new Uint8Array(32).fill(0x2f) });
    expect(r.ledger().certificates.size()).toBe(2n);
  });

  it('BAD_EXPIRY: a certificate cannot already be expired', async () => {
    const r = await setupRegistry();
    const slots = await pool(r, [100_000n]);
    await expectRefusal(() => certifyWith(r, slots, { validUntil: r.now - DAY }), 'BAD_EXPIRY');
  });

  it('INVOICE_OVERDUE: a certificate cannot outlive the invoices backing it', async () => {
    const r = await setupRegistry();
    const slots = [
      { invoice: await acknowledged(r, { invoiceNo: 1n, amount: 100_000n, due: 10n * DAY }), holderTag: 0n },
    ];
    slots[0]!.holderTag = r.financierA.holderTag(pure.nullifierOf(slots[0]!.invoice));
    await expectRefusal(() => certifyWith(r, slots, { validUntil: r.now + 30n * DAY }), 'INVOICE_OVERDUE');
  });

  it('NOT_ACKNOWLEDGED: an invoice the debtor never acknowledged cannot back a certificate', async () => {
    const r = await setupRegistry();
    const forged = r.seller.issueInvoice({ debtor: r.debtor, invoiceNo: 9n, amount: 900_000n, dueDate: r.now + 90n * DAY });
    const slots = [{ invoice: forged, holderTag: r.financierA.holderTag(pure.nullifierOf(forged)) }];
    await expectRefusal(() => certifyWith(r, slots), 'NOT_ACKNOWLEDGED');
  });

  it('NOT_INVOICE_OWNER: another seller cannot certify against these invoices', async () => {
    const r = await setupRegistry();
    const slots = await pool(r, [100_000n]);
    await expectRefusal(
      () => r.seller2.certify(slots, { lenderRef: LENDER_REF, lenderNonce: NONCE, floor: 0n, validUntil: r.now + 30n * DAY }),
      'NOT_INVOICE_OWNER',
    );
  });
});

describe('disclosure refusals', () => {
  it('NOT_AUDITOR: only the holder of the auditor key can open a request', async () => {
    const r = await setupRegistry();
    const { n } = await offered(r);
    const recordId = r.ledger().pledges.lookup(n).recordId;
    const impostor = { ...r.auditor.ps, scalar: randomScalar() };
    await expectRefusal(() => r.h.call(impostor, 'requestDisclosure', [recordId, CASE_REF]), 'NOT_AUDITOR');
  });

  it('NO_SUCH_RECORD: a request needs a record that exists', async () => {
    const r = await setupRegistry();
    await expectRefusal(() => r.auditor.request(randomBytes32(), CASE_REF), 'NO_SUCH_RECORD');
  });

  it('DUPLICATE_REQUEST: the same record and case reference cannot be requested twice', async () => {
    const r = await setupRegistry();
    const { n } = await offered(r);
    const recordId = r.ledger().pledges.lookup(n).recordId;
    await r.auditor.request(recordId, CASE_REF);
    await expectRefusal(() => r.auditor.request(recordId, CASE_REF), 'DUPLICATE_REQUEST');
    await r.auditor.request(recordId, new Uint8Array(32).fill(0xc8));
    expect(r.ledger().requests.size()).toBe(2n);
  });

  it('NO_SUCH_REQUEST: a keyholder cannot approve a request that was never opened', async () => {
    const r = await setupRegistry();
    await expectRefusal(() => r.keyholders[0].approve(randomBytes32()), 'NO_SUCH_REQUEST');
  });

  it('NOT_KEYHOLDER: a stranger cannot approve, and a keyholder cannot approve in another slot', async () => {
    const r = await setupRegistry();
    const { n } = await offered(r);
    const recordId = r.ledger().pledges.lookup(n).recordId;
    await r.auditor.request(recordId, CASE_REF);
    const requestId = pure.requestIdOf(recordId, CASE_REF);
    const stranger = { ...r.keyholders[0].ps, scalar: randomScalar() };
    await expectRefusal(() => r.h.call(stranger, 'approveDisclosure', [requestId, 0n]), 'NOT_KEYHOLDER');
    await expectRefusal(() => r.h.call(r.keyholders[0].ps, 'approveDisclosure', [requestId, 1n]), 'NOT_KEYHOLDER');
    await expectRefusal(() => r.h.call(r.keyholders[0].ps, 'approveDisclosure', [requestId, 3n]), 'NOT_KEYHOLDER');
    expect(r.ledger().shares.size()).toBe(0n);
  });

  it('BAD_EPHEMERAL: a share cannot be sealed to the auditor with a degenerate ephemeral key', async () => {
    const r = await setupRegistry();
    const { n } = await offered(r);
    const recordId = r.ledger().pledges.lookup(n).recordId;
    await r.auditor.request(recordId, CASE_REF);
    const requestId = pure.requestIdOf(recordId, CASE_REF);
    await expectRefusal(() => r.keyholders[0].approve(requestId, { ephemeral: 0n }), 'BAD_EPHEMERAL');
  });

  it('ALREADY_APPROVED: a keyholder cannot approve the same request twice', async () => {
    const r = await setupRegistry();
    const { n } = await offered(r);
    const recordId = r.ledger().pledges.lookup(n).recordId;
    await r.auditor.request(recordId, CASE_REF);
    const requestId = pure.requestIdOf(recordId, CASE_REF);
    await r.keyholders[1].approve(requestId);
    await expectRefusal(() => r.keyholders[1].approve(requestId), 'ALREADY_APPROVED');
    expect(r.ledger().shares.size()).toBe(1n);
  });
});

describe('case-scoped disclosure refusals', () => {
  const CASE_A = new Uint8Array(32).fill(0xa5);

  /** Offers one invoice and returns the id of the record it sealed. */
  async function recordId(r: Registry, invoiceNo = 1n): Promise<Uint8Array> {
    const { n } = await offered(r, r.financierA, { invoiceNo });
    return r.ledger().pledges.lookup(n).recordId;
  }

  it('NOT_AUDITOR: only the holder of the auditor key can open a case', async () => {
    const r = await setupRegistry();
    const id = await recordId(r);
    const impostor = { ...r.auditor.ps, scalar: randomScalar() };
    await expectRefusal(
      () => r.h.call(impostor, 'openCase', [CASE_A, [id, id, id, id], [true, false, false, false]]),
      'NOT_AUDITOR',
    );
    expect(r.ledger().cases.size()).toBe(0n);
  });

  it('EMPTY_CASE: a case has to cover at least one record', async () => {
    const r = await setupRegistry();
    await recordId(r);
    await expectRefusal(() => r.auditor.openCase(CASE_A, []), 'EMPTY_CASE');
    expect(r.ledger().cases.size()).toBe(0n);
  });

  it('DUPLICATE_CASE: one case reference opens one case, whatever it covers', async () => {
    const r = await setupRegistry();
    const first = await recordId(r, 1n);
    const second = await recordId(r, 2n);
    await r.auditor.openCase(CASE_A, [first]);
    await expectRefusal(() => r.auditor.openCase(CASE_A, [second]), 'DUPLICATE_CASE');
    await r.auditor.openCase(new Uint8Array(32).fill(0xa6), [second]);
    expect(r.ledger().cases.size()).toBe(2n);
  });

  it('NO_SUCH_RECORD: every used slot of a case must name a record that exists', async () => {
    const r = await setupRegistry();
    const id = await recordId(r);
    await expectRefusal(() => r.auditor.openCase(CASE_A, [id, randomBytes32()]), 'NO_SUCH_RECORD');
    expect(r.ledger().cases.size()).toBe(0n);
    // An unused slot is not checked at all, so a stray value parked in one is harmless.
    await r.auditor.openCaseRaw(
      CASE_A,
      [id, randomBytes32(), randomBytes32(), randomBytes32()],
      [true, false, false, false],
    );
    expect(r.ledger().cases.lookup(CASE_A).count).toBe(1n);
  });

  it('NO_SUCH_CASE: a keyholder cannot approve a case that was never opened', async () => {
    const r = await setupRegistry();
    await expectRefusal(() => r.keyholders[0].approveCase(CASE_A), 'NO_SUCH_CASE');
  });

  it('NOT_KEYHOLDER: a stranger cannot approve a case, and nor can a keyholder in another slot', async () => {
    const r = await setupRegistry();
    await r.auditor.openCase(CASE_A, [await recordId(r)]);
    const stranger = { ...r.keyholders[0].ps, scalar: randomScalar() };
    await expectRefusal(() => r.h.call(stranger, 'approveCase', [CASE_A, 0n]), 'NOT_KEYHOLDER');
    await expectRefusal(() => r.h.call(r.keyholders[0].ps, 'approveCase', [CASE_A, 2n]), 'NOT_KEYHOLDER');
    await expectRefusal(() => r.h.call(r.keyholders[0].ps, 'approveCase', [CASE_A, 3n]), 'NOT_KEYHOLDER');
    expect(r.ledger().shares.size()).toBe(0n);
  });

  it('ALREADY_APPROVED: a keyholder approves a case once, and that one approval covers it', async () => {
    const r = await setupRegistry();
    await r.auditor.openCase(CASE_A, [await recordId(r, 1n), await recordId(r, 2n)]);
    await r.keyholders[1].approveCase(CASE_A);
    await expectRefusal(() => r.keyholders[1].approveCase(CASE_A), 'ALREADY_APPROVED');
    expect(r.ledger().shares.size()).toBe(2n);
  });

  it('BAD_EPHEMERAL: a case approval cannot seal its shares with a degenerate ephemeral key', async () => {
    const r = await setupRegistry();
    await r.auditor.openCase(CASE_A, [await recordId(r)]);
    await expectRefusal(() => r.keyholders[0].approveCase(CASE_A, { ephemeral: 0n }), 'BAD_EPHEMERAL');
    expect(r.ledger().shares.size()).toBe(0n);
  });
});
