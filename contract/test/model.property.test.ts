// SPDX-License-Identifier: Apache-2.0
//
// Model-based property test: random command sequences over 3 invoices and 2 financiers are
// replayed against a reference model that predicts, for every call, either the new public state
// or the exact refusal code. Every command also re-checks the registry's three core invariants:
// at most one live encumbrance per invoice, SETTLED is terminal, and proceeds leave the registry
// exactly once and only to the modelled payee.
import fc, { type AsyncCommand } from 'fast-check';
import { expect, it } from 'vitest';
import {
  DAY,
  hex,
  pure,
  received,
  sent,
  sentTo,
  setupRegistry,
  userAddress,
  type CircuitResult,
  type Registry,
} from './harness.js';
import { PledgeStatus, type Invoice } from '../src/index.js';
import { randomBytes32 } from '../../sdk/src/crypto/scalar.js';
import { fromHex } from '../../sdk/src/bytes.js';

type Status = 'NONE' | 'OFFERED' | 'PLEDGED' | 'RELEASED' | 'SETTLED';
type Payee = 'A' | 'B' | 'seller';

const FINANCIERS = ['A', 'B'] as const;
const ADDRESS = { A: userAddress(0xa1), B: userAddress(0xb2), seller: userAddress(0x5e) };
/** Invoices are due far out; the offer command deliberately also generates expiries beyond that. */
const DUE_IN = 2_000n * DAY;

interface InvoiceModel {
  acked: boolean;
  status: Status;
  holder: 'A' | 'B' | null;
  expiry: bigint;
  payee: Payee | null;
  amount: bigint;
  claimed: boolean;
  everSettled: boolean;
  paidOut: bigint;
}

/** An open disclosure case: the records it covers, and which keyholders have approved it. */
interface CaseModel {
  slots: string[];
  approvals: [boolean, boolean, boolean];
}

interface Model {
  time: bigint;
  start: bigint;
  /** Certificates attempted so far; used to keep every lender nonce fresh. */
  certs: number;
  invoices: InvoiceModel[];
  /** Peer registries the operator has declared, by address byte. */
  peers: Set<number>;
  /** Record ids the ledger holds, in the order they were sealed. */
  records: string[];
  /** Open disclosure cases, by case reference byte. */
  cases: Map<number, CaseModel>;
  /** Sealed shares on the ledger; only case approvals write them in this model. */
  shares: number;
}

/** Learns the record ids a successful offer or certificate just sealed. */
function learnRecords(m: Model, s: Real): void {
  for (const [key] of s.r.ledger().records) {
    const id = hex(key);
    if (!m.records.includes(id)) m.records.push(id);
  }
}

interface Real {
  r: Registry;
  invoices: Invoice[];
  nullifiers: Uint8Array[];
}

const LEDGER_STATUS: Record<Status, PledgeStatus | null> = {
  NONE: null,
  OFFERED: PledgeStatus.OFFERED,
  PLEDGED: PledgeStatus.PLEDGED,
  RELEASED: PledgeStatus.RELEASED,
  SETTLED: PledgeStatus.SETTLED,
};

const other = (f: 'A' | 'B'): 'A' | 'B' => (f === 'A' ? 'B' : 'A');

const tagOf = (s: Real, f: 'A' | 'B', i: number): bigint =>
  (f === 'A' ? s.r.financierA : s.r.financierB).holderTag(s.nullifiers[i]!);

const payeeTagOf = (s: Real, payee: Payee, i: number): bigint =>
  payee === 'seller' ? pure.sellerPayeeTagOf(s.r.seller.id, s.nullifiers[i]!) : tagOf(s, payee, i);

/** Outcomes the run actually exercised, so a model that predicts nothing cannot pass silently. */
const seen = new Map<string, number>();

async function refusalOf(fn: () => Promise<CircuitResult>): Promise<{ code?: string; res?: CircuitResult }> {
  try {
    return { res: await fn() };
  } catch (e) {
    const text = `${(e as Error)?.message ?? e} ${(e as { cause?: Error })?.cause?.message ?? ''}`;
    const m = /failed assert: ([A-Z_]+)/.exec(text);
    if (!m) throw e;
    return { code: m[1] };
  }
}

/** Runs a call and asserts the contract agreed with the model about success or refusal. */
async function expectOutcome(
  label: string,
  expected: string | null,
  fn: () => Promise<CircuitResult>,
): Promise<CircuitResult | undefined> {
  const kind = `${label.split('(')[0]}:${expected ?? 'OK'}`;
  seen.set(kind, (seen.get(kind) ?? 0) + 1);
  const { code, res } = await refusalOf(fn);
  expect(code ?? null, `${label}: expected ${expected ?? 'success'}`).toBe(expected);
  return res;
}

/** The registry's public state must match the model after every single command. */
function checkLedger(m: Model, s: Real): void {
  const L = s.r.ledger();
  m.invoices.forEach((inv, i) => {
    const n = s.nullifiers[i]!;
    const expected = LEDGER_STATUS[inv.status];
    if (expected === null) {
      expect(L.pledges.member(n)).toBe(false);
      return;
    }
    const p = L.pledges.lookup(n);
    expect(p.status).toBe(expected);
    expect(p.claimed).toBe(inv.claimed);
    expect(p.amount).toBe(inv.status === 'SETTLED' ? inv.amount : 0n);
    if (inv.holder) expect(p.holderTag).toBe(tagOf(s, inv.holder, i));
    if (inv.payee) expect(p.payeeTag).toBe(payeeTagOf(s, inv.payee, i));

    // Invariant 1: at most one live encumbrance per invoice — the map holds a single entry per
    // nullifier, and at most one of the two financiers can hold it.
    const live = p.status === PledgeStatus.PLEDGED || (p.status === PledgeStatus.OFFERED && m.time < p.expiry);
    const holders = FINANCIERS.filter((f) => p.holderTag === tagOf(s, f, i));
    expect(holders.length).toBeLessThanOrEqual(1);
    if (live) expect(holders).toHaveLength(1);

    // Invariant 2: SETTLED is terminal.
    if (inv.everSettled) expect(p.status).toBe(PledgeStatus.SETTLED);

    // Invariant 3: proceeds leave the registry at most once, and only after settlement.
    expect(inv.paidOut).toBeLessThanOrEqual(inv.amount);
    if (inv.paidOut > 0n) expect(p.status).toBe(PledgeStatus.SETTLED);
  });
}

/**
 * Commands carry a random invoice index and a `focus` flag. When focused, the index is remapped
 * onto an invoice that is actually in the state this command cares about — otherwise a random
 * 24-command sequence almost never reaches a pledged or settled invoice. Unfocused commands keep
 * the raw index, so refusals stay just as well covered. The remapping only reads the model, so
 * replay and shrinking stay deterministic.
 */
abstract class RegistryCommand implements AsyncCommand<Model, Real> {
  constructor(
    readonly raw: number,
    readonly focus: boolean,
  ) {}
  check(): boolean {
    return true;
  }
  /** Invoice states this command is interested in. */
  protected abstract wants(inv: InvoiceModel): boolean;
  protected target(m: Model): number {
    if (!this.focus) return this.raw;
    const candidates = m.invoices.flatMap((inv, k) => (this.wants(inv) ? [k] : []));
    return candidates.length === 0 ? this.raw : candidates[this.raw % candidates.length]!;
  }
  protected label(): string {
    return `${this.raw}${this.focus ? '*' : ''}`;
  }
  abstract run(m: Model, s: Real): Promise<void>;
  abstract toString(): string;
}

class Acknowledge extends RegistryCommand {
  protected wants(inv: InvoiceModel): boolean {
    return !inv.acked;
  }
  async run(m: Model, s: Real): Promise<void> {
    const i = this.target(m);
    const inv = m.invoices[i]!;
    const expected = inv.acked ? 'ALREADY_ACKNOWLEDGED' : null;
    await expectOutcome(this.toString(), expected, () => s.r.debtor.acknowledge(s.invoices[i]!));
    if (!expected) inv.acked = true;
    checkLedger(m, s);
  }
  toString(): string {
    return `Acknowledge(${this.label()})`;
  }
}

class Offer extends RegistryCommand {
  constructor(
    raw: number,
    focus: boolean,
    readonly f: 'A' | 'B',
    readonly days: bigint,
  ) {
    super(raw, focus);
  }
  protected wants(inv: InvoiceModel): boolean {
    return inv.acked && inv.status !== 'SETTLED';
  }
  async run(m: Model, s: Real): Promise<void> {
    const i = this.target(m);
    const inv = m.invoices[i]!;
    const expiry = m.time + this.days * DAY;
    const encumbered = inv.status === 'PLEDGED' || (inv.status === 'OFFERED' && m.time < inv.expiry);
    const expected = !inv.acked
      ? 'NOT_ACKNOWLEDGED'
      : expiry > m.start + DUE_IN
        ? 'INVOICE_OVERDUE'
        : inv.status === 'SETTLED'
          ? 'ALREADY_SETTLED'
          : encumbered
            ? 'ALREADY_ENCUMBERED'
            : null;
    const financier = this.f === 'A' ? s.r.financierA : s.r.financierB;
    await expectOutcome(this.toString(), expected, () =>
      s.r.seller.offer(s.invoices[i]!, financier.holderTag(s.nullifiers[i]!), expiry),
    );
    if (!expected) {
      inv.status = 'OFFERED';
      inv.holder = this.f;
      inv.expiry = expiry;
      learnRecords(m, s);
    }
    checkLedger(m, s);
  }
  toString(): string {
    return `Offer(${this.label()}, ${this.f}, +${this.days}d)`;
  }
}

class Accept extends RegistryCommand {
  constructor(
    raw: number,
    focus: boolean,
    readonly asAddressee: boolean,
  ) {
    super(raw, focus);
  }
  protected wants(inv: InvoiceModel): boolean {
    return inv.status === 'OFFERED';
  }
  async run(m: Model, s: Real): Promise<void> {
    const i = this.target(m);
    const inv = m.invoices[i]!;
    const f = this.asAddressee ? (inv.holder ?? 'A') : other(inv.holder ?? 'A');
    const expected =
      inv.status !== 'OFFERED'
        ? 'NO_SUCH_OFFER'
        : inv.holder !== f
          ? 'NOT_ADDRESSEE'
          : m.time >= inv.expiry
            ? 'OFFER_EXPIRED'
            : null;
    const financier = f === 'A' ? s.r.financierA : s.r.financierB;
    await expectOutcome(this.toString(), expected, () => financier.accept(s.nullifiers[i]!));
    if (!expected) inv.status = 'PLEDGED';
    checkLedger(m, s);
  }
  toString(): string {
    return `Accept(${this.label()}, ${this.asAddressee ? 'addressee' : 'outsider'})`;
  }
}

/**
 * The pool offer's partner: one lender takes several offers in one transaction. The batch is
 * authorised slot by slot with the ordinary asserts, so the model predicts the refusal of the
 * *first* slot that fails — and, because a refusal aborts the whole call, predicts that a
 * refused batch leaves every marker exactly where it was.
 */
class AcceptBatch extends RegistryCommand {
  constructor(
    raw: number,
    focus: boolean,
    readonly mask: number,
    readonly asAddressee: boolean,
  ) {
    super(raw, focus);
  }
  protected wants(inv: InvoiceModel): boolean {
    return inv.status === 'OFFERED';
  }
  async run(m: Model, s: Real): Promise<void> {
    // A focused batch is what a lender actually sends: the open offers among the chosen that are
    // addressed to one holder, lead picked by `raw` so the holder rotates. Unfocused batches keep
    // the raw mask, which is where the refusals come from.
    const chosen = [0, 1, 2].filter((k) => (this.mask >> k) & 1);
    const open = chosen.filter((k) => this.wants(m.invoices[k]!));
    const lead = open.length > 0 ? m.invoices[open[this.raw % open.length]!]!.holder : null;
    const slots = this.focus ? open.filter((k) => m.invoices[k]!.holder === lead) : chosen;
    const f = this.asAddressee ? (lead ?? 'A') : other(lead ?? 'A');

    let expected: string | null = null;
    if (slots.length === 0) {
      expected = 'EMPTY_BATCH';
    } else {
      for (const k of slots) {
        const inv = m.invoices[k]!;
        if (inv.status !== 'OFFERED') {
          expected = 'NO_SUCH_OFFER';
          break;
        }
        if (inv.holder !== f) {
          expected = 'NOT_ADDRESSEE';
          break;
        }
        if (m.time >= inv.expiry) {
          expected = 'OFFER_EXPIRED';
          break;
        }
      }
    }

    const financier = f === 'A' ? s.r.financierA : s.r.financierB;
    await expectOutcome(this.toString(), expected, () => financier.acceptBatch(slots.map((k) => s.nullifiers[k]!)));
    if (!expected) for (const k of slots) m.invoices[k]!.status = 'PLEDGED';
    checkLedger(m, s);
  }
  toString(): string {
    return `AcceptBatch(${this.mask.toString(2)}${this.focus ? '*' : ''}, ${this.asAddressee ? 'addressee' : 'outsider'})`;
  }
}

class Release extends RegistryCommand {
  constructor(
    raw: number,
    focus: boolean,
    readonly asHolder: boolean,
  ) {
    super(raw, focus);
  }
  protected wants(inv: InvoiceModel): boolean {
    return inv.status === 'PLEDGED';
  }
  async run(m: Model, s: Real): Promise<void> {
    const i = this.target(m);
    const inv = m.invoices[i]!;
    const f = this.asHolder ? (inv.holder ?? 'A') : other(inv.holder ?? 'A');
    const expected = inv.status !== 'PLEDGED' ? 'NOT_PLEDGED' : inv.holder !== f ? 'NOT_HOLDER' : null;
    const financier = f === 'A' ? s.r.financierA : s.r.financierB;
    await expectOutcome(this.toString(), expected, () => financier.release(s.nullifiers[i]!));
    if (!expected) inv.status = 'RELEASED';
    checkLedger(m, s);
  }
  toString(): string {
    return `Release(${this.label()}, ${this.asHolder ? 'holder' : 'outsider'})`;
  }
}

class Pay extends RegistryCommand {
  protected wants(inv: InvoiceModel): boolean {
    return inv.acked && inv.status !== 'SETTLED';
  }
  async run(m: Model, s: Real): Promise<void> {
    const i = this.target(m);
    const inv = m.invoices[i]!;
    const expected = !inv.acked ? 'NOT_ACKNOWLEDGED' : inv.status === 'SETTLED' ? 'ALREADY_SETTLED' : null;
    const res = await expectOutcome(this.toString(), expected, () => s.r.debtor.pay(s.invoices[i]!));
    if (!expected) {
      expect(received(res!)).toBe(inv.amount);
      inv.payee = inv.status === 'PLEDGED' ? inv.holder! : 'seller';
      inv.status = 'SETTLED';
      inv.everSettled = true;
    }
    checkLedger(m, s);
  }
  toString(): string {
    return `Pay(${this.label()})`;
  }
}

class Claim extends RegistryCommand {
  constructor(
    raw: number,
    focus: boolean,
    readonly pick: Payee | 'payee',
  ) {
    super(raw, focus);
  }
  protected wants(inv: InvoiceModel): boolean {
    return inv.status === 'SETTLED';
  }
  async run(m: Model, s: Real): Promise<void> {
    const i = this.target(m);
    const inv = m.invoices[i]!;
    const who: Payee = this.pick === 'payee' ? (inv.payee ?? 'seller') : this.pick;
    const expected =
      inv.status !== 'SETTLED'
        ? 'NOT_SETTLED'
        : inv.payee !== who
          ? 'NOT_PAYEE'
          : inv.claimed
            ? 'ALREADY_CLAIMED'
            : null;
    const to = ADDRESS[who];
    const n = s.nullifiers[i]!;
    const call = () =>
      who === 'seller' ? s.r.seller.claim(n, to) : (who === 'A' ? s.r.financierA : s.r.financierB).claim(n, to);
    const res = await expectOutcome(this.toString(), expected, call);
    if (!expected) {
      expect(sent(res!)).toBe(inv.amount);
      expect(sentTo(res!, to)).toBe(inv.amount);
      inv.claimed = true;
      inv.paidOut += inv.amount;
    }
    checkLedger(m, s);
  }
  toString(): string {
    return `Claim(${this.label()}, ${this.pick})`;
  }
}

/**
 * The borrowing-base certificate is a pool offer: it locks every chosen invoice to one lender in
 * a single call, so the model has to predict the refusal of the *first* slot that fails.
 */
class Certify extends RegistryCommand {
  constructor(
    raw: number,
    focus: boolean,
    readonly mask: number,
    readonly f: 'A' | 'B',
    readonly days: bigint,
    readonly greedy: boolean,
  ) {
    super(raw, focus);
  }
  protected wants(inv: InvoiceModel): boolean {
    return inv.acked && inv.status !== 'SETTLED';
  }
  private free(inv: InvoiceModel, time: bigint): boolean {
    return !(inv.status === 'PLEDGED' || (inv.status === 'OFFERED' && time < inv.expiry));
  }
  async run(m: Model, s: Real): Promise<void> {
    const chosen = [0, 1, 2].filter((k) => (this.mask >> k) & 1);
    const slots = this.focus
      ? chosen.filter((k) => this.wants(m.invoices[k]!) && this.free(m.invoices[k]!, m.time))
      : chosen;
    const validUntil = m.time + this.days * DAY;
    const total = slots.reduce((sum, k) => sum + m.invoices[k]!.amount, 0n);
    const floor = this.greedy ? total + 1n : total;

    let expected: string | null = null;
    if (slots.length === 0) {
      expected = 'EMPTY_POOL';
    } else {
      for (const k of slots) {
        const inv = m.invoices[k]!;
        if (!inv.acked) {
          expected = 'NOT_ACKNOWLEDGED';
          break;
        }
        if (validUntil > m.start + DUE_IN) {
          expected = 'INVOICE_OVERDUE';
          break;
        }
      }
      if (!expected && this.greedy) expected = 'BELOW_FLOOR';
      if (!expected) {
        for (const k of slots) {
          const inv = m.invoices[k]!;
          if (inv.status === 'SETTLED') {
            expected = 'ALREADY_SETTLED';
            break;
          }
          if (!this.free(inv, m.time)) {
            expected = 'ALREADY_ENCUMBERED';
            break;
          }
        }
      }
    }

    const financier = this.f === 'A' ? s.r.financierA : s.r.financierB;
    const lenderNonce = new Uint8Array(32);
    lenderNonce[0] = m.certs & 0xff;
    m.certs += 1;
    await expectOutcome(this.toString(), expected, () =>
      s.r.seller.certify(
        slots.map((k) => ({ invoice: s.invoices[k]!, holderTag: financier.holderTag(s.nullifiers[k]!) })),
        { lenderRef: new Uint8Array(32).fill(0x1d), lenderNonce, floor, validUntil },
      ),
    );
    if (!expected) {
      for (const k of slots) {
        const inv = m.invoices[k]!;
        inv.status = 'OFFERED';
        inv.holder = this.f;
        inv.expiry = validUntil;
      }
      learnRecords(m, s);
    }
    checkLedger(m, s);
  }
  toString(): string {
    return `Certify(${this.mask.toString(2)}${this.focus ? '*' : ''}, ${this.f}, +${this.days}d${this.greedy ? ', greedy' : ''})`;
  }
}

/**
 * Federation is operator state and touches no receivable, but it shares the ledger with one, so
 * the model carries it: a peer address may be declared exactly once, whatever label it is given.
 */
class RegisterPeer extends RegistryCommand {
  constructor(readonly peer: number) {
    super(0, false);
  }
  protected wants(): boolean {
    return false;
  }
  async run(m: Model, s: Real): Promise<void> {
    const expected = m.peers.has(this.peer) ? 'DUPLICATE_PEER' : null;
    const address = { bytes: new Uint8Array(32).fill(this.peer) };
    await expectOutcome(this.toString(), expected, () =>
      s.r.operator.registerPeer(address, new Uint8Array(32).fill(this.peer ^ 0xff), randomBytes32()),
    );
    if (!expected) m.peers.add(this.peer);
    expect(s.r.ledger().peers.size()).toBe(BigInt(m.peers.size));
    checkLedger(m, s);
  }
  toString(): string {
    return `RegisterPeer(${this.peer})`;
  }
}

/**
 * Case-scoped disclosure. The auditor opens a case over up to four records that exist, and a
 * keyholder approves the whole case once — the fix for having to sign per record. Slot 3 of the
 * generated case is sometimes a record id nobody sealed, which is the `NO_SUCH_RECORD` path.
 */
class OpenCase extends RegistryCommand {
  constructor(
    readonly ref: number,
    readonly mask: number,
    readonly stray: boolean,
  ) {
    super(0, false);
  }
  protected wants(): boolean {
    return false;
  }
  async run(m: Model, s: Real): Promise<void> {
    const known = [0, 1, 2].filter((k) => (this.mask >> k) & 1).flatMap((k) => (m.records[k] ? [m.records[k]!] : []));
    const unknown = new Uint8Array(32).fill(0xee);
    const slots = this.stray ? [...known, hex(unknown)] : known;
    const caseRef = new Uint8Array(32).fill(this.ref);

    const expected = m.cases.has(this.ref)
      ? 'DUPLICATE_CASE'
      : slots.length === 0
        ? 'EMPTY_CASE'
        : slots.some((id) => !m.records.includes(id))
          ? 'NO_SUCH_RECORD'
          : null;
    await expectOutcome(this.toString(), expected, () =>
      s.r.auditor.openCase(caseRef, slots.map((id) => fromHex(id))),
    );
    if (!expected) m.cases.set(this.ref, { slots, approvals: [false, false, false] });
    expect(s.r.ledger().cases.size()).toBe(BigInt(m.cases.size));
    checkLedger(m, s);
  }
  toString(): string {
    return `OpenCase(${this.ref}, ${this.mask.toString(2)}${this.stray ? ', stray' : ''})`;
  }
}

class ApproveCase extends RegistryCommand {
  constructor(
    readonly ref: number,
    readonly who: 0 | 1 | 2,
  ) {
    super(0, false);
  }
  protected wants(): boolean {
    return false;
  }
  async run(m: Model, s: Real): Promise<void> {
    const open = m.cases.get(this.ref);
    const expected = !open ? 'NO_SUCH_CASE' : open.approvals[this.who] ? 'ALREADY_APPROVED' : null;
    await expectOutcome(this.toString(), expected, () =>
      s.r.keyholders[this.who].approveCase(new Uint8Array(32).fill(this.ref)),
    );
    if (!expected && open) {
      open.approvals[this.who] = true;
      // One approval seals one share per record the case covers — that is the whole point.
      m.shares += open.slots.length;
    }
    expect(s.r.ledger().shares.size()).toBe(BigInt(m.shares));
    checkLedger(m, s);
  }
  toString(): string {
    return `ApproveCase(${this.ref}, keyholder ${this.who})`;
  }
}

class AdvanceTime extends RegistryCommand {
  constructor(readonly days: bigint) {
    super(0, false);
  }
  protected wants(): boolean {
    return false;
  }
  async run(m: Model, s: Real): Promise<void> {
    m.time += this.days * DAY;
    s.r.setTime(m.time);
    checkLedger(m, s);
  }
  toString(): string {
    return `AdvanceTime(+${this.days}d)`;
  }
}

const index = fc.integer({ min: 0, max: 2 });
const focus = fc.boolean();
const financier = fc.constantFrom('A' as const, 'B' as const);
const days = fc.bigInt({ min: 1n, max: 60n });
/** Mostly sane offer horizons, sometimes one that outlives the invoice. */
const offerDays = fc.oneof(
  { arbitrary: days, weight: 4 },
  { arbitrary: fc.bigInt({ min: 2_001n, max: 4_000n }), weight: 1 },
);

const commands: Array<fc.Arbitrary<fc.AsyncCommand<Model, Real>>> = [
  fc.tuple(index, focus).map(([i, k]) => new Acknowledge(i, k)),
  fc.tuple(index, focus, financier, offerDays).map(([i, k, f, d]) => new Offer(i, k, f, d)),
  fc.tuple(index, focus, fc.boolean()).map(([i, k, b]) => new Accept(i, k, b)),
  fc
    .tuple(index, focus, fc.integer({ min: 0, max: 7 }), fc.boolean())
    .map(([i, k, mask, b]) => new AcceptBatch(i, k, mask, b)),
  fc.tuple(index, focus, fc.boolean()).map(([i, k, b]) => new Release(i, k, b)),
  fc.tuple(index, focus).map(([i, k]) => new Pay(i, k)),
  fc
    .tuple(index, focus, fc.constantFrom('payee' as const, 'A' as const, 'B' as const, 'seller' as const))
    .map(([i, k, w]) => new Claim(i, k, w)),
  fc
    .tuple(index, focus, fc.integer({ min: 0, max: 7 }), financier, offerDays, fc.boolean())
    .map(([i, k, mask, f, d, greedy]) => new Certify(i, k, mask, f, d, greedy)),
  fc.integer({ min: 1, max: 3 }).map((p) => new RegisterPeer(p)),
  fc
    .tuple(
      fc.integer({ min: 1, max: 2 }),
      fc.integer({ min: 1, max: 7 }),
      // A case over a record nobody sealed is the NO_SUCH_RECORD path, but it should not be the
      // usual shape of a case, or approvals would almost never be reached.
      fc.oneof({ arbitrary: fc.constant(false), weight: 3 }, { arbitrary: fc.constant(true), weight: 1 }),
    )
    .map(([ref, mask, stray]) => new OpenCase(ref, mask, stray)),
  fc
    .tuple(fc.integer({ min: 1, max: 2 }), fc.constantFrom(0 as const, 1 as const, 2 as const))
    .map(([ref, who]) => new ApproveCase(ref, who)),
  days.map((d) => new AdvanceTime(d)),
];

/** Every outcome the model can predict must actually occur, or the suite proves nothing. */
const REQUIRED_COVERAGE = [
  'Acknowledge:OK',
  'Acknowledge:ALREADY_ACKNOWLEDGED',
  'Offer:OK',
  'Offer:NOT_ACKNOWLEDGED',
  'Offer:ALREADY_ENCUMBERED',
  'Offer:ALREADY_SETTLED',
  'Offer:INVOICE_OVERDUE',
  'Accept:OK',
  'Accept:NO_SUCH_OFFER',
  'Accept:NOT_ADDRESSEE',
  'Accept:OFFER_EXPIRED',
  'AcceptBatch:OK',
  'AcceptBatch:EMPTY_BATCH',
  'AcceptBatch:NO_SUCH_OFFER',
  'AcceptBatch:NOT_ADDRESSEE',
  'AcceptBatch:OFFER_EXPIRED',
  'Release:OK',
  'Release:NOT_PLEDGED',
  'Release:NOT_HOLDER',
  'Pay:OK',
  'Pay:ALREADY_SETTLED',
  'Pay:NOT_ACKNOWLEDGED',
  'Claim:OK',
  'Claim:NOT_SETTLED',
  'Claim:NOT_PAYEE',
  'Claim:ALREADY_CLAIMED',
  'Certify:OK',
  'Certify:EMPTY_POOL',
  'Certify:BELOW_FLOOR',
  'Certify:NOT_ACKNOWLEDGED',
  'Certify:INVOICE_OVERDUE',
  'Certify:ALREADY_ENCUMBERED',
  'Certify:ALREADY_SETTLED',
  'RegisterPeer:OK',
  'RegisterPeer:DUPLICATE_PEER',
  'OpenCase:OK',
  'OpenCase:EMPTY_CASE',
  'OpenCase:DUPLICATE_CASE',
  'OpenCase:NO_SUCH_RECORD',
  'ApproveCase:OK',
  'ApproveCase:NO_SUCH_CASE',
  'ApproveCase:ALREADY_APPROVED',
];

it('random lifecycles agree with the reference model and keep the registry invariants', { timeout: 600_000 }, async () => {
  await fc.assert(
    fc.asyncProperty(fc.commands(commands, { maxCommands: 48, size: 'max' }), async (cmds) => {
      await fc.asyncModelRun(async () => {
        const r = await setupRegistry();
        const invoices = [1n, 2n, 3n].map((no, k) =>
          r.seller.issueInvoice({
            debtor: r.debtor,
            invoiceNo: no,
            amount: 100_000n * BigInt(k + 1),
            dueDate: r.now + DUE_IN,
          }),
        );
        const model: Model = {
          time: r.now,
          start: r.now,
          certs: 0,
          peers: new Set<number>(),
          records: [],
          cases: new Map<number, CaseModel>(),
          shares: 0,
          invoices: invoices.map((inv) => ({
            acked: false,
            status: 'NONE',
            holder: null,
            expiry: 0n,
            payee: null,
            amount: inv.amount,
            claimed: false,
            everSettled: false,
            paidOut: 0n,
          })),
        };
        return { model, real: { r, invoices, nullifiers: invoices.map((inv) => pure.nullifierOf(inv)) } };
      }, cmds);
    }),
    // Fixed seed: the coverage assertions below have to hold on every run, not on most runs. The
    // thin outcomes are the ones that need an offer to expire while it is still open, so adding a
    // command re-shuffles the stream and the seed has to be re-picked with it.
    { numRuns: 200, seed: 0x5f5e9a, endOnFailure: true },
  );

  const missing = REQUIRED_COVERAGE.filter((outcome) => (seen.get(outcome) ?? 0) === 0);
  const table = [...seen.entries()].sort().map(([k, v]) => `${k}=${v}`).join(' ');
  expect(missing, `command outcomes never exercised (saw: ${table})`).toEqual([]);
});
