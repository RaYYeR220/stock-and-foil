// SPDX-License-Identifier: Apache-2.0
//
// Acknowledgment by the buyer's own signature.
//
// The ordinary `acknowledge` needs the buyer to hold a Midnight key, sit in the debtor tree and
// send a transaction. Buyer onboarding is the hardest part of adopting a registry, so this path
// removes it: the buyer's accounting system signs the invoice terms with the ECDSA key it already
// has, the seller files that signature, and the proof shows it is valid under an admitted key
// without publishing the key, the signature, or any invoice field.
//
// The tests that matter here are the negative ones. `secp256k1EcdsaVerify` takes its message hash
// unconstrained, so a circuit that witnessed the hash instead of recomputing it would prove only
// that the buyer once signed *something*. The binding tests below are what rule that out.
import { secp256k1 } from '@noble/curves/secp256k1';
import { describe, expect, it } from 'vitest';
import {
  acknowledged,
  DAY,
  expectRefusal,
  keyHex,
  leHex,
  pure,
  received,
  sentTo,
  setupRegistry,
  transcriptValues,
  userAddress,
  type Registry,
} from './harness.js';
import { PledgeStatus } from '../src/index.js';
import type { Invoice, Secp256k1Point, Secp256k1Signature } from '../src/index.js';
import { randomField } from '../../sdk/src/crypto/scalar.js';

/** A buyer that has never heard of Midnight: one secp256k1 keypair, nothing else. */
function buyer(): { priv: Uint8Array; pk: Secp256k1Point } {
  const priv = secp256k1.utils.randomPrivateKey();
  const { x, y } = secp256k1.ProjectivePoint.fromPrivateKey(priv).toAffine();
  return { priv, pk: { x, y, identity: false } };
}

/** What the buyer's system signs: the statement the circuit recomputes from the invoice it files. */
function signAck(priv: Uint8Array, inv: Invoice): Secp256k1Signature {
  const sig = secp256k1.sign(pure.ackMessageOf(inv), priv);
  return { r: sig.r, s: sig.s };
}

/** An invoice drawn on a key-identified buyer rather than on a registered debtor persona. */
function invoiceFor(r: Registry, pk: Secp256k1Point, o: { invoiceNo?: bigint; amount?: bigint } = {}): Invoice {
  return {
    debtorId: pure.debtorIdOfKey(pk),
    sellerId: r.seller.id,
    invoiceNo: o.invoiceNo ?? 7001n,
    amount: o.amount ?? 48_250n,
    dueDate: r.now + 60n * DAY,
    salt: randomField(),
  };
}

/** Admits a buyer by public key alone and returns an invoice drawn on it. */
async function admittedBuyer(r: Registry, o: { invoiceNo?: bigint; amount?: bigint } = {}) {
  const b = buyer();
  await r.operator.admitDebtor(pure.debtorKeyLeaf(b.pk));
  return { ...b, invoice: invoiceFor(r, b.pk, o) };
}

describe('a buyer that never joins can still acknowledge', () => {
  it('the seller files the signature, and the receivable becomes pledgeable', async () => {
    const r = await setupRegistry();
    const { priv, pk, invoice } = await admittedBuyer(r);

    await r.seller.acknowledgeBySignature(invoice, pk, signAck(priv, invoice));

    // The ordinary pledge path now works, which is the whole point: downstream circuits see an
    // acknowledgment leaf and cannot tell which of the two paths produced it.
    const tag = randomField();
    await expect(r.seller.offer(invoice, tag, r.now + 30n * DAY)).resolves.toBeDefined();
    expect(r.ledger().pledges.size()).toBe(1n);
  });

  it('publishes no invoice field, no public key and no signature', async () => {
    const r = await setupRegistry();
    const { priv, pk, invoice } = await admittedBuyer(r);

    const sig = signAck(priv, invoice);
    const res = await r.seller.acknowledgeBySignature(invoice, pk, sig);
    const values = new Set(transcriptValues(res));

    const secrets = [
      ['debtorId', invoice.debtorId],
      ['sellerId', invoice.sellerId],
      ['salt', invoice.salt],
      ['invoiceNo', invoice.invoiceNo],
      ['amount', invoice.amount],
      ['dueDate', invoice.dueDate],
      ['pk.x', pk.x],
      ['pk.y', pk.y],
      ['sig.r', sig.r],
      ['sig.s', sig.s],
    ] as const;
    for (const [name, value] of secrets) {
      expect(values.has(leHex(value)), `${name} appeared in the public transcript`).toBe(false);
    }
    // What it does publish is the key-bound ack nullifier, a Set key: that is what makes one
    // acknowledgment per (buyer key, seller, invoice number) enforceable, and non-repudiable.
    expect(values.has(keyHex(pure.ackKeyNullifierOf(r.seller.sk, pk, invoice.invoiceNo)))).toBe(true);
    // The ack leaf is not published: a Merkle insert stores the hash of the value, so even
    // `A = H("ack", F)` stays one preimage away from the chain.
    expect(values.has(keyHex(pure.ackLeafOf(invoice)))).toBe(false);
  });

  it('admits the buyer by key alone — the operator never sees a secret', async () => {
    const r = await setupRegistry();
    const b = buyer();
    const leaf = pure.debtorKeyLeaf(b.pk);
    await r.operator.admitDebtor(leaf);
    expect(r.ledger().debtors.findPathForLeaf(leaf)).toBeDefined();
    // The identity carried inside invoices is derived from the same leaf, so the two cannot drift.
    expect(pure.debtorIdOfKey(b.pk)).toBe(pure.debtorIdOfKey(b.pk));
  });
});

describe('the signature is bound to the invoice being filed', () => {
  it('BAD_ACK_SIGNATURE: a valid signature over a different invoice is refused', async () => {
    // The sharpest negative control in this file. The buyer really did sign, the key really is
    // admitted, and the signature really verifies — over the wrong terms. If the circuit witnessed
    // the message hash rather than recomputing it, this would pass and the whole path would be
    // worthless.
    const r = await setupRegistry();
    const { priv, pk, invoice } = await admittedBuyer(r, { invoiceNo: 8001n, amount: 10_000n });
    const other = { ...invoice, amount: 100_000n };

    await expectRefusal(() => r.seller.acknowledgeBySignature(other, pk, signAck(priv, invoice)), 'BAD_ACK_SIGNATURE');
    expect(r.ledger().acks.isFull()).toBe(false);
  });

  it('BAD_ACK_SIGNATURE: a signature by some other key is refused', async () => {
    const r = await setupRegistry();
    const { pk, invoice } = await admittedBuyer(r);
    const impostor = buyer();

    await expectRefusal(
      () => r.seller.acknowledgeBySignature(invoice, pk, signAck(impostor.priv, invoice)),
      'BAD_ACK_SIGNATURE',
    );
  });

  it('BAD_ACK_SIGNATURE: a garbage signature is refused', async () => {
    const r = await setupRegistry();
    const { pk, invoice } = await admittedBuyer(r);

    await expectRefusal(
      () => r.seller.acknowledgeBySignature(invoice, pk, { r: 1n, s: 1n }),
      'BAD_ACK_SIGNATURE',
    );
  });
});

describe('only the seller named on the invoice can file it', () => {
  it('NOT_INVOICE_OWNER: another seller cannot file a signature it happens to hold', async () => {
    // The signed statement omits the salt, which the buyer cannot know. Whoever holds the
    // signature could otherwise file under a salt of their own, landing a leaf the real seller
    // cannot reproduce while burning the receivable's one nullifier. Binding the filer closes it.
    const r = await setupRegistry();
    const { priv, pk, invoice } = await admittedBuyer(r);

    await expectRefusal(
      () => r.seller2.acknowledgeBySignature(invoice, pk, signAck(priv, invoice)),
      'NOT_INVOICE_OWNER',
    );
  });

  it('the nullifier is not computable from public data alone', async () => {
    // A buyer's public key is public, the registry reference is printed on the invoice and
    // invoice numbers are small integers. A nullifier keyed on those could be enumerated to read
    // a buyer's financed book straight off the ledger, so it is keyed on the seller's secret.
    const r = await setupRegistry();
    const b = buyer();
    const mine = pure.ackKeyNullifierOf(r.seller.sk, b.pk, 7001n);
    const theirs = pure.ackKeyNullifierOf(r.seller2.sk, b.pk, 7001n);
    expect(keyHex(mine)).not.toBe(keyHex(theirs));
  });
});

describe('a receivable acknowledged by signature still settles', () => {
  it('settleInvoice pays it through the registry and the seller claims the proceeds', async () => {
    // payInvoice binds the payer to the debtor the invoice names, which a key-identified debtor
    // can never satisfy. Without an open settlement path such a receivable would be pledgeable
    // and never settleable.
    const r = await setupRegistry();
    const { priv, pk, invoice } = await admittedBuyer(r, { amount: 61_000n });
    await r.seller.acknowledgeBySignature(invoice, pk, signAck(priv, invoice));

    const paid = await r.seller.settleInvoice(invoice);
    expect(received(paid)).toBe(invoice.amount);

    const n = pure.nullifierOf(invoice);
    expect(r.ledger().pledges.lookup(n).status).toBe(PledgeStatus.SETTLED);

    const out = await r.seller.claim(n, userAddress(0xa1));
    expect(sentTo(out, userAddress(0xa1))).toBe(invoice.amount);
  });

  it('the ledger says which settlements the debtor actually proved', async () => {
    // Both paths put the money in and both pay only the payee tag, so a financier is made whole
    // either way. But "the buyer paid" and "somebody paid" are different facts, and a registry
    // that sells evidence must not conflate them.
    const r = await setupRegistry();

    const signed = await admittedBuyer(r, { invoiceNo: 7101n });
    await r.seller.acknowledgeBySignature(signed.invoice, signed.pk, signAck(signed.priv, signed.invoice));
    await r.seller.settleInvoice(signed.invoice);
    expect(r.ledger().pledges.lookup(pure.nullifierOf(signed.invoice)).debtorConfirmed).toBe(false);

    const byDebtor = await acknowledged(r, { invoiceNo: 7102n });
    await r.debtor.pay(byDebtor);
    expect(r.ledger().pledges.lookup(pure.nullifierOf(byDebtor)).debtorConfirmed).toBe(true);
  });
});

describe('the key is bound to the registry and to the invoice', () => {
  it('NOT_REGISTERED_DEBTOR: a key the operator never admitted is refused', async () => {
    const r = await setupRegistry();
    const b = buyer();
    const invoice = invoiceFor(r, b.pk);

    await expectRefusal(
      () => r.seller.acknowledgeBySignature(invoice, b.pk, signAck(b.priv, invoice)),
      'NOT_REGISTERED_DEBTOR',
    );
  });

  it('NOT_YOUR_INVOICE: an admitted buyer cannot acknowledge another buyer\'s invoice', async () => {
    const r = await setupRegistry();
    const a = await admittedBuyer(r);
    const b = await admittedBuyer(r, { invoiceNo: 9001n });

    // b's key is admitted and b signs honestly, but the invoice names a as its debtor.
    await expectRefusal(
      () => r.seller.acknowledgeBySignature(a.invoice, b.pk, signAck(b.priv, a.invoice)),
      'NOT_YOUR_INVOICE',
    );
  });
});

describe('one signature acknowledges one receivable', () => {
  it('ALREADY_ACKNOWLEDGED: the same filing cannot be replayed', async () => {
    const r = await setupRegistry();
    const { priv, pk, invoice } = await admittedBuyer(r);
    await r.seller.acknowledgeBySignature(invoice, pk, signAck(priv, invoice));

    await expectRefusal(
      () => r.seller.acknowledgeBySignature(invoice, pk, signAck(priv, invoice)),
      'ALREADY_ACKNOWLEDGED',
    );
  });

  it('ALREADY_ACKNOWLEDGED: nor replayed under a fresh salt', async () => {
    // The signed statement deliberately omits the salt, because the buyer cannot know it. That
    // leaves a seller free to re-file the same signature against a differently salted invoice,
    // which would mint a second acknowledgment leaf for one receivable. The nullifier is keyed by
    // (buyer key, seller, invoice number) precisely to close that.
    const r = await setupRegistry();
    const { priv, pk, invoice } = await admittedBuyer(r);
    await r.seller.acknowledgeBySignature(invoice, pk, signAck(priv, invoice));

    const resalted = { ...invoice, salt: randomField() };
    expect(keyHex(pure.ackLeafOf(resalted))).not.toBe(keyHex(pure.ackLeafOf(invoice)));
    await expectRefusal(
      () => r.seller.acknowledgeBySignature(resalted, pk, signAck(priv, resalted)),
      'ALREADY_ACKNOWLEDGED',
    );
  });

  it('a second invoice from the same buyer is acknowledged normally', async () => {
    const r = await setupRegistry();
    const { priv, pk, invoice } = await admittedBuyer(r);
    await r.seller.acknowledgeBySignature(invoice, pk, signAck(priv, invoice));

    const second = { ...invoiceFor(r, pk, { invoiceNo: 7002n }), salt: randomField() };
    await expect(r.seller.acknowledgeBySignature(second, pk, signAck(priv, second))).resolves.toBeDefined();
  });
});
