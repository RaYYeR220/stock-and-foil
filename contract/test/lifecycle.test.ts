// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import {
  acknowledged,
  borrowingBase,
  contractAddress,
  DAY,
  deployRegistry,
  hex,
  MASK64,
  NATIVE_COLOR,
  openRecord,
  pure,
  received,
  sent,
  sentTo,
  setupRegistry,
  unpack,
  userAddress,
  ZERO32,
} from './harness.js';
import { PledgeStatus } from '../src/index.js';
import { FIELD_MODULUS, randomBytes32 } from '../../sdk/src/crypto/scalar.js';

const IDENTITY = { x: 0n, y: 1n };

describe('deployment and membership', () => {
  it('stores the sealed configuration at deploy', async () => {
    const r = await deployRegistry();
    const L = r.ledger();
    expect(hex(L.operatorId)).toBe(hex(pure.operatorIdOf(r.operator.sk)));
    expect(L.disclosurePk).toEqual(pure.pubKeyOf(r.disclosureSk));
    expect(L.keyholderPks).toEqual(r.keyholders.map((k) => pure.pubKeyOf(k.share.value)));
    expect(L.auditorPk).toEqual(pure.pubKeyOf(r.auditorSk));
    expect(hex(L.settlementColor)).toBe(hex(NATIVE_COLOR));
    expect(L.threshold).toBe(2n);
  });

  it('operator admits a debtor and a financier into their member trees', async () => {
    const r = await deployRegistry();
    await r.operator.admitDebtor(r.debtor.leaf);
    await r.operator.admitFinancier(r.financierA.leaf);
    const L = r.ledger();
    expect(L.debtors.findPathForLeaf(r.debtor.leaf)).toBeDefined();
    expect(L.financiers.findPathForLeaf(r.financierA.leaf)).toBeDefined();
    expect(L.debtors.firstFree()).toBe(1n);
    expect(L.financiers.firstFree()).toBe(1n);
    expect(L.financiers.findPathForLeaf(r.debtor.leaf)).toBeUndefined();
  });

  it('operator declares a peer registry, and the label stays committed', async () => {
    const r = await deployRegistry();
    const peer = contractAddress(0xf1);
    const label = new Uint8Array(32).fill(0x4c);
    const salt = randomBytes32();
    await r.operator.registerPeer(peer, label, salt);
    const stored = r.ledger().peers.lookup(peer.bytes);
    expect(hex(stored.address)).toBe(hex(peer.bytes));
    expect(hex(stored.labelCommit)).toBe(hex(pure.peerLabelCommitOf(label, salt)));
    // Hiding: the same label under a fresh salt commits to a different value.
    expect(hex(pure.peerLabelCommitOf(label, randomBytes32()))).not.toBe(hex(stored.labelCommit));
    expect(r.ledger().peers.size()).toBe(1n);
  });

  it('a peer declaration is not a verification: the contract checks nothing about the peer', async () => {
    const r = await deployRegistry();
    // Any 32 bytes are accepted, including an address no contract was ever deployed to. The
    // federation check itself is the SDK recomputing one marker against every peer it knows.
    await r.operator.registerPeer(contractAddress(0x00), new Uint8Array(32), randomBytes32());
    await r.operator.registerPeer(contractAddress(0xff), new Uint8Array(32).fill(0xff), randomBytes32());
    expect(r.ledger().peers.size()).toBe(2n);
  });

  it('derives identities under distinct domains', () => {
    const sk = randomBytes32();
    const bytesIds = [pure.debtorLeaf(sk), pure.financierLeaf(sk), pure.operatorIdOf(sk)].map(hex);
    expect(new Set(bytesIds).size).toBe(3);
    const fieldIds = [pure.debtorIdOf(sk), pure.sellerIdOf(sk)];
    expect(fieldIds[0]).not.toBe(fieldIds[1]);
    for (const id of fieldIds) expect(id < FIELD_MODULUS).toBe(true);
  });
});

describe('acknowledgment', () => {
  it('registered debtor acknowledges an invoice: ack leaf and ack nullifier are published', async () => {
    const r = await setupRegistry();
    const inv = r.seller.issueInvoice({ debtor: r.debtor, invoiceNo: 1001n, amount: 230_000n, dueDate: r.now + 90n * DAY });
    await r.debtor.acknowledge(inv);
    const L = r.ledger();
    expect(L.acks.findPathForLeaf(pure.ackLeafOf(inv))).toBeDefined();
    expect(L.ackNullifiers.size()).toBe(1n);
    expect(L.ackNullifiers.member(pure.ackNullifierOf(r.debtor.sk, inv.sellerId, inv.invoiceNo))).toBe(true);
  });

  it('two debtors acknowledge different invoices of the same seller', async () => {
    const r = await setupRegistry();
    const a = r.seller.issueInvoice({ debtor: r.debtor, invoiceNo: 1n, amount: 10n, dueDate: r.now + 30n * DAY });
    const b = r.seller.issueInvoice({ debtor: r.debtor2, invoiceNo: 1n, amount: 10n, dueDate: r.now + 30n * DAY });
    await r.debtor.acknowledge(a);
    await r.debtor2.acknowledge(b);
    expect(r.ledger().acks.firstFree()).toBe(2n);
  });

  it('ack leaf and nullifier derive from the fingerprint under their own domains', async () => {
    const r = await setupRegistry();
    const inv = r.seller.issueInvoice({ debtor: r.debtor, invoiceNo: 9n, amount: 5n, dueDate: r.now + DAY });
    const f = pure.fingerprint(inv);
    expect(hex(pure.ackLeafFromFingerprint(f))).toBe(hex(pure.ackLeafOf(inv)));
    expect(hex(pure.nullifierFromFingerprint(f))).toBe(hex(pure.nullifierOf(inv)));
  });

  it('fingerprint, ack leaf and pledge nullifier are pairwise distinct', async () => {
    const r = await setupRegistry();
    const inv = r.seller.issueInvoice({ debtor: r.debtor, invoiceNo: 7n, amount: 1n, dueDate: r.now + DAY });
    const values = [pure.fingerprint(inv), pure.ackLeafOf(inv), pure.nullifierOf(inv)].map(hex);
    expect(new Set(values).size).toBe(3);
    const salted = { ...inv, salt: inv.salt + 1n };
    expect(hex(pure.nullifierOf(salted))).not.toBe(hex(pure.nullifierOf(inv)));
  });
});

describe('offer, accept, release', () => {
  it('debtor acknowledges, seller offers, financier accepts', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    const n = pure.nullifierOf(inv);
    const tag = r.financierA.holderTag(n);
    const expiry = r.now + 7n * DAY;
    await r.seller.offer(inv, tag, expiry);
    const offered = r.ledger().pledges.lookup(n);
    expect(offered.status).toBe(PledgeStatus.OFFERED);
    expect(offered.holderTag).toBe(tag);
    expect(offered.expiry).toBe(expiry);
    expect(offered.claimed).toBe(false);
    await r.financierA.accept(n);
    const pledged = r.ledger().pledges.lookup(n);
    expect(pledged.status).toBe(PledgeStatus.PLEDGED);
    expect(pledged.holderTag).toBe(tag);
    expect(hex(pledged.recordId)).toBe(hex(offered.recordId));
  });

  it('offer stores a versioned record that the disclosure key opens to the invoice and holder tag', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    const n = pure.nullifierOf(inv);
    const tag = r.financierA.holderTag(n);
    await r.seller.offer(inv, tag, r.now + 7n * DAY);
    const recordId = r.ledger().pledges.lookup(n).recordId;
    const rec = r.ledger().records.lookup(recordId);
    expect(rec.version).toBe(1n);
    expect(rec.ct).toHaveLength(5);
    expect(rec.E).not.toEqual(IDENTITY);
    expect(hex(pure.recordIdOf(n, rec.E))).toBe(hex(recordId));
    const opened = openRecord(rec, pure.mulPoint(rec.E, r.disclosureSk));
    expect(opened.invoice).toEqual(inv);
    expect(opened.holderTag).toBe(tag);
    expect(hex(pure.nullifierOf(opened.invoice))).toBe(hex(n));
    expect(rec.ct).not.toContain(inv.debtorId);
    expect(rec.ct).not.toContain(inv.sellerId);
  });

  it('packs invoiceNo, amount and dueDate into one field without loss at the Uint<64> maximum', () => {
    const packed = pure.packFields(MASK64, MASK64 - 1n, MASK64 - 2n);
    expect(unpack(packed)).toEqual({ invoiceNo: MASK64, amount: MASK64 - 1n, dueDate: MASK64 - 2n });
  });

  it('released invoice is re-offered to financier B, who accepts; both records stay on the ledger', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    const n = pure.nullifierOf(inv);
    await r.seller.offer(inv, r.financierA.holderTag(n), r.now + 7n * DAY);
    await r.financierA.accept(n);
    await r.financierA.release(n);
    expect(r.ledger().pledges.lookup(n).status).toBe(PledgeStatus.RELEASED);
    const tagB = r.financierB.holderTag(n);
    await r.seller.offer(inv, tagB, r.now + 7n * DAY);
    await r.financierB.accept(n);
    const p = r.ledger().pledges.lookup(n);
    expect(p.status).toBe(PledgeStatus.PLEDGED);
    expect(p.holderTag).toBe(tagB);
    expect(r.ledger().records.size()).toBe(2n);
  });

  it('an unaccepted offer becomes re-offerable once its expiry passes', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    const n = pure.nullifierOf(inv);
    await r.seller.offer(inv, r.financierA.holderTag(n), r.now + 7n * DAY);
    r.advance(7n * DAY);
    await r.seller.offer(inv, r.financierB.holderTag(n), r.now + 7n * DAY);
    await r.financierB.accept(n);
    expect(r.ledger().pledges.lookup(n).status).toBe(PledgeStatus.PLEDGED);
  });

  it('holder tags are per financier and per nullifier', async () => {
    const r = await setupRegistry();
    const n1 = randomBytes32();
    const n2 = randomBytes32();
    expect(r.financierA.holderTag(n1)).not.toBe(r.financierB.holderTag(n1));
    expect(r.financierA.holderTag(n1)).not.toBe(r.financierA.holderTag(n2));
  });
});

describe('settlement', () => {
  it('debtor pays a pledged invoice and the holder claims the proceeds, not the seller', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    const n = pure.nullifierOf(inv);
    const tag = r.financierA.holderTag(n);
    await r.seller.offer(inv, tag, r.now + 7n * DAY);
    await r.financierA.accept(n);

    const paid = await r.debtor.pay(inv);
    expect(received(paid)).toBe(inv.amount);
    const settled = r.ledger().pledges.lookup(n);
    expect(settled.status).toBe(PledgeStatus.SETTLED);
    expect(settled.payeeTag).toBe(tag);
    expect(settled.amount).toBe(inv.amount);
    expect(settled.claimed).toBe(false);

    const to = userAddress(0xa1);
    const claim = await r.financierA.claim(n, to);
    expect(sent(claim)).toBe(inv.amount);
    expect(sentTo(claim, to)).toBe(inv.amount);
    expect(sentTo(claim, userAddress(0x5e))).toBe(0n);
    expect(r.ledger().pledges.lookup(n).claimed).toBe(true);
  });

  it('debtor pays an invoice nobody financed and the seller claims it', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    const n = pure.nullifierOf(inv);
    await r.debtor.pay(inv);
    const settled = r.ledger().pledges.lookup(n);
    expect(settled.status).toBe(PledgeStatus.SETTLED);
    expect(settled.payeeTag).toBe(pure.sellerPayeeTagOf(r.seller.id, n));
    expect(settled.holderTag).toBe(0n);
    const claim = await r.seller.claim(n, userAddress(0x5e));
    expect(sent(claim)).toBe(inv.amount);
    expect(r.ledger().pledges.lookup(n).claimed).toBe(true);
  });

  it('a released pledge settles to the seller, not to the former holder', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    const n = pure.nullifierOf(inv);
    await r.seller.offer(inv, r.financierA.holderTag(n), r.now + 7n * DAY);
    await r.financierA.accept(n);
    await r.financierA.release(n);
    await r.debtor.pay(inv);
    expect(r.ledger().pledges.lookup(n).payeeTag).toBe(pure.sellerPayeeTagOf(r.seller.id, n));
    await r.seller.claim(n, userAddress(0x5e));
    expect(r.ledger().pledges.lookup(n).claimed).toBe(true);
  });

  it('an expired offer settles to the seller', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r);
    const n = pure.nullifierOf(inv);
    await r.seller.offer(inv, r.financierA.holderTag(n), r.now + 7n * DAY);
    r.advance(8n * DAY);
    await r.debtor.pay(inv);
    const settled = r.ledger().pledges.lookup(n);
    expect(settled.status).toBe(PledgeStatus.SETTLED);
    expect(settled.payeeTag).toBe(pure.sellerPayeeTagOf(r.seller.id, n));
  });

  it('payee tags of the seller and of a financier never collide', async () => {
    const r = await setupRegistry();
    const n = randomBytes32();
    expect(pure.sellerPayeeTagOf(r.seller.id, n)).not.toBe(r.financierA.holderTag(n));
  });
});

describe('borrowing-base certificates', () => {
  it('locks a pool of three invoices to one lender and publishes the certificate', async () => {
    const r = await setupRegistry();
    const pool = await borrowingBase(r);
    const cert = r.ledger().certificates.lookup(pure.certIdOf(pool.lenderRef, pool.lenderNonce));
    expect(cert.count).toBe(3n);
    expect(cert.floor).toBe(pool.floor);
    expect(cert.validUntil).toBe(pool.validUntil);
    expect(hex(cert.lenderRef)).toBe(hex(pool.lenderRef));
    expect(hex(cert.borrowerCommit)).toBe(hex(pure.borrowerCommitOf(r.seller.id, pool.lenderNonce)));
    expect(cert.nullifiers.map(hex)).toEqual([...pool.nullifiers.map(hex), hex(new Uint8Array(32))]);

    for (const n of pool.nullifiers) {
      const p = r.ledger().pledges.lookup(n);
      expect(p.status).toBe(PledgeStatus.OFFERED);
      expect(p.expiry).toBe(pool.validUntil);
      expect(p.holderTag).toBe(r.financierA.holderTag(n));
    }
    expect(r.ledger().records.size()).toBe(3n);
  });

  it('every slot of the pool opens under the disclosure key', async () => {
    const r = await setupRegistry();
    const pool = await borrowingBase(r);
    pool.invoices.forEach((inv, k) => {
      const rec = r.ledger().records.lookup(r.ledger().pledges.lookup(pool.nullifiers[k]!).recordId);
      const opened = openRecord(rec, pure.mulPoint(rec.E, r.disclosureSk));
      expect(opened.invoice).toEqual(inv);
      expect(opened.holderTag).toBe(r.financierA.holderTag(pool.nullifiers[k]!));
    });
  });

  it('the lender takes up every locked slot with the ordinary accept', async () => {
    const r = await setupRegistry();
    const pool = await borrowingBase(r);
    for (const n of pool.nullifiers) await r.financierA.accept(n);
    for (const n of pool.nullifiers) expect(r.ledger().pledges.lookup(n).status).toBe(PledgeStatus.PLEDGED);
  });

  it('the lender takes up the whole pool in a single batch', async () => {
    const r = await setupRegistry();
    const pool = await borrowingBase(r);
    await r.financierA.acceptBatch(pool.nullifiers);
    for (const n of pool.nullifiers) expect(r.ledger().pledges.lookup(n).status).toBe(PledgeStatus.PLEDGED);
    // Holder tags are untouched by the take-up, so the lender can still prove them later.
    for (const n of pool.nullifiers) expect(r.ledger().pledges.lookup(n).holderTag).toBe(r.financierA.holderTag(n));
  });

  it('a batch of one is the ordinary accept, and a partly used batch leaves the rest alone', async () => {
    const r = await setupRegistry();
    const pool = await borrowingBase(r);
    await r.financierA.acceptBatch([pool.nullifiers[1]!]);
    expect(r.ledger().pledges.lookup(pool.nullifiers[1]!).status).toBe(PledgeStatus.PLEDGED);
    expect(r.ledger().pledges.lookup(pool.nullifiers[0]!).status).toBe(PledgeStatus.OFFERED);
    expect(r.ledger().pledges.lookup(pool.nullifiers[2]!).status).toBe(PledgeStatus.OFFERED);
    // An unused slot is inert even when a real marker is parked in it.
    await r.financierA.acceptBatchRaw(
      [pool.nullifiers[0]!, pool.nullifiers[2]!, ZERO32, ZERO32],
      [true, false, false, false],
    );
    expect(r.ledger().pledges.lookup(pool.nullifiers[0]!).status).toBe(PledgeStatus.PLEDGED);
    expect(r.ledger().pledges.lookup(pool.nullifiers[2]!).status).toBe(PledgeStatus.OFFERED);
  });

  it('slots the lender never took up are re-offerable once the certificate expires', async () => {
    const r = await setupRegistry();
    const pool = await borrowingBase(r);
    r.advance(31n * DAY);
    const n = pool.nullifiers[0]!;
    await r.seller.offer(pool.invoices[0]!, r.financierB.holderTag(n), r.now + 7n * DAY);
    await r.financierB.accept(n);
    expect(r.ledger().pledges.lookup(n).status).toBe(PledgeStatus.PLEDGED);
    expect(r.ledger().pledges.lookup(n).holderTag).toBe(r.financierB.holderTag(n));
  });

  it('a one-slot pool leaves the other three slots empty', async () => {
    const r = await setupRegistry();
    const inv = await acknowledged(r, { invoiceNo: 1n, amount: 100_000n });
    const n = pure.nullifierOf(inv);
    const lenderRef = new Uint8Array(32).fill(0x1d);
    const lenderNonce = new Uint8Array(32).fill(0x2e);
    await r.seller.certify([{ invoice: inv, holderTag: r.financierA.holderTag(n) }], {
      lenderRef,
      lenderNonce,
      floor: 100_000n,
      validUntil: r.now + 30n * DAY,
    });
    const cert = r.ledger().certificates.lookup(pure.certIdOf(lenderRef, lenderNonce));
    expect(cert.count).toBe(1n);
    expect(cert.nullifiers.map(hex)).toEqual([hex(n), ...Array(3).fill(hex(new Uint8Array(32)))]);
    expect(r.ledger().pledges.size()).toBe(1n);
  });
});
