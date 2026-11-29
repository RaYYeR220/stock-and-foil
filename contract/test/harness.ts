// SPDX-License-Identifier: Apache-2.0
//
// In-process simulator harness: deploys the compiled contract with compact-runtime,
// swaps private state per persona, controls block time and exposes ledger reads.
import * as RT from '@midnight-ntwrk/compact-runtime';
import { expect } from 'vitest';
import {
  Contract,
  ledger,
  pureCircuits,
  witnesses,
  type CallInputs,
  type Invoice,
  type Ledger,
  type Secp256k1Point,
  type Secp256k1Signature,
  type StockAndFoilPrivateState,
} from '../src/index.js';
import {
  FIELD_MODULUS,
  lagrangeAtZero,
  randomBytes32,
  randomField,
  randomScalar,
  splitSecret,
  type Share,
} from '../../sdk/src/crypto/scalar.js';

export const DAY = 86_400n;
/** 2026-09-21T00:00:00Z — default block time for tests. */
export const T0 = 1_790_035_200n;
const COIN_PK = '0'.repeat(64);

export type Point = { x: bigint; y: bigint };
export type Bytes = Uint8Array;
export type CircuitResult = RT.CircuitResults<StockAndFoilPrivateState, unknown>;

export const pure = pureCircuits;
export const modP = (x: bigint): bigint => ((x % FIELD_MODULUS) + FIELD_MODULUS) % FIELD_MODULUS;
export const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
/** Unshielded token color used by tests: the native token (all-zero raw type). */
export const NATIVE_COLOR = new Uint8Array(32);

/**
 * The refusal code `fn` produced, or `undefined` if it was allowed through.
 *
 * Circuit execution is asynchronous, so a refused call *rejects* rather than throwing into the
 * caller's frame: without the `await` the assert escapes as an unhandled rejection and the test
 * sees a call that quietly did nothing.
 */
export async function refusalOf(fn: () => unknown): Promise<string | undefined> {
  try {
    await fn();
  } catch (e) {
    const text = `${(e as Error)?.message ?? e} ${(e as { cause?: Error })?.cause?.message ?? ''}`;
    const m = /failed assert: ([A-Z_]+)/.exec(text);
    if (m) return m[1];
    throw e;
  }
  return undefined;
}

/** Asserts that `fn` is refused by a circuit assert carrying exactly `code`. */
export async function expectRefusal(fn: () => unknown, code: string): Promise<void> {
  expect(await refusalOf(fn)).toBe(code);
}

/** Deterministic stand-in for a wallet address; settlement only ever moves unshielded funds. */
export const userAddress = (fill: number): { bytes: Bytes } => ({ bytes: new Uint8Array(32).fill(fill) });

/** Deterministic stand-in for another registry's contract address. */
export const contractAddress = (fill: number): { bytes: Bytes } => ({ bytes: new Uint8Array(32).fill(fill) });

/** The zero marker an unused batch or pool slot carries. */
export const ZERO32 = new Uint8Array(32);

/** Fixed four-slot vectors are the contract's batching idiom; this is the padding for them. */
export const pad4 = <T>(values: readonly T[], fill: T): [T, T, T, T] =>
  [0, 1, 2, 3].map((i) => values[i] ?? fill) as [T, T, T, T];

type Token = { raw: string };
type Recipient = { address: string };

function effectsOf(res: CircuitResult): Record<string, Map<unknown, bigint>> {
  const query = res.context.callContext.currentQueryContext;
  return (query as unknown as { effects: Record<string, Map<unknown, bigint>> }).effects;
}

function sumEffects(res: CircuitResult, kind: string, color: Bytes, address?: Bytes): bigint {
  const want = hex(color);
  let total = 0n;
  for (const [key, value] of effectsOf(res)[kind] ?? new Map()) {
    const [token, to] = (Array.isArray(key) ? key : [key, undefined]) as [Token, Recipient | undefined];
    if (token.raw !== want) continue;
    if (address && to?.address !== hex(address)) continue;
    total += value;
  }
  return total;
}

/** Unshielded value the circuit took into the contract, by token color. */
export const received = (res: CircuitResult, color: Bytes = NATIVE_COLOR): bigint =>
  sumEffects(res, 'unshieldedInputs', color);

/** Unshielded value the circuit paid out, by token color. */
export const sent = (res: CircuitResult, color: Bytes = NATIVE_COLOR): bigint =>
  sumEffects(res, 'unshieldedOutputs', color);

/** Unshielded value the circuit paid to one address (`claimedUnshieldedSpends`). */
export const sentTo = (res: CircuitResult, to: { bytes: Bytes }, color: Bytes = NATIVE_COLOR): bigint =>
  sumEffects(res, 'claimedUnshieldedSpends', color, to.bytes);

// ---------------------------------------------------------------------------------------------
// Public transcript
//
// Everything a call reveals on chain is its *transcript*: the ledger operations it performed,
// with the keys it addressed and the values it pushed and read, all in the clear. Circuit
// arguments and witnesses are not in it. These helpers read that back out of a simulator result
// so `docs/PRIVACY-BOUNDARY.md` can be asserted rather than asserted-to.

/**
 * Every value cell the transcript carries, as lower-case hex. Cells are little-endian with
 * trailing zero bytes trimmed, which is how a 32-byte key, a `Uint<64>` bound or a field element
 * appears on chain — so `transcriptValues(res)` is exactly the set of bit patterns a call
 * published, and "this private value is not in it" is a checkable claim.
 */
export function transcriptValues(res: CircuitResult): string[] {
  const out: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!node || typeof node !== 'object') return;
    const record = node as Record<string, unknown>;
    if (Array.isArray(record.value) && Array.isArray(record.alignment)) {
      for (const cell of record.value as Array<Record<string, number>>) {
        out.push(
          Object.values(cell ?? {})
            .map((b) => b.toString(16).padStart(2, '0'))
            .join(''),
        );
      }
      return;
    }
    Object.values(record).forEach(walk);
  };
  // The trace carries one proof-data entry per call the transaction made, in depth-first order;
  // a simulator call has no sub-calls, so this is the root circuit's own transcript.
  for (const call of res.context.callProofDataTrace) {
    walk((call as unknown as { publicTranscript: unknown[] }).publicTranscript ?? []);
  }
  return out;
}

/**
 * A 32-byte ledger key as the transcript would carry it: trailing zero bytes trimmed.
 *
 * The trimming is not cosmetic. One key in 256 ends in `0x00`, and comparing such a key against
 * `hex(bytes)` misses — which made every "this key *is* published" assertion flaky and every
 * "this value is *not* published" assertion pass for free whenever the value happened to end in a
 * zero byte. Compare transcript cells with this, never with `hex`.
 */
export const keyHex = (b: Uint8Array): string => hex(b).replace(/(?:00)+$/, '');

/** A number as the transcript would carry it: little-endian, trailing zero bytes trimmed. */
export function leHex(value: bigint): string {
  let rest = value;
  let out = '';
  while (rest > 0n) {
    out += Number(rest & 0xffn).toString(16).padStart(2, '0');
    rest >>= 8n;
  }
  return out;
}

export const MASK64 = (1n << 64n) - 1n;
export const unpack = (packed: bigint) => ({
  invoiceNo: packed >> 128n,
  amount: (packed >> 64n) & MASK64,
  dueDate: packed & MASK64,
});

/** Removes the ECDH masks of a sealed record given the shared point S (= sk·E). */
export function openRecord(record: { E: Point; ct: bigint[] }, S: Point): { invoice: Invoice; holderTag: bigint } {
  const f = record.ct.map((c, j) => modP(c - pure.maskOf(S, BigInt(j))));
  const u = unpack(f[2]!);
  return {
    invoice: { debtorId: f[0]!, sellerId: f[1]!, invoiceNo: u.invoiceNo, amount: u.amount, dueDate: u.dueDate, salt: f[3]! },
    holderTag: f[4]!,
  };
}

/**
 * Removes the auditor-directed masks of a keyholder share, returning D_i = s_i·E.
 *
 * `slot` is the case slot the share belongs to: one case approval seals up to four shares under
 * a single shared point, so slot j is masked at indices 2j and 2j+1. A request share is slot 0.
 */
export function openShare(share: { E2: Point; ct: bigint[] }, auditorSk: bigint, slot = 0): Point {
  const S2 = pure.mulPoint(share.E2, auditorSk);
  const j = BigInt(slot) * 2n;
  return { x: modP(share.ct[0]! - pure.maskOf(S2, j)), y: modP(share.ct[1]! - pure.maskOf(S2, j + 1n)) };
}

/** Lagrange-combines decryption shares: Σ λ_i·D_i = sk·E. Indices are Shamir indices (1-based). */
export function combineShares(parts: Array<{ index: number; D: Point }>): Point {
  const lambdas = lagrangeAtZero(parts.map((p) => p.index));
  return parts.map((p, k) => pure.mulPoint(p.D, lambdas[k]!)).reduce((acc, P) => pure.addPoints(acc, P));
}

/**
 * Self-verifying disclosure: a correctly opened record recomputes the nullifier the ledger is
 * keyed by. Garbage plaintexts overflow Uint<64>, which the pure circuit rejects outright.
 */
export function recomputesNullifier(invoice: Invoice, n: Bytes): boolean {
  try {
    return hex(pure.nullifierOf(invoice)) === hex(n);
  } catch {
    return false;
  }
}

export interface DeployParams {
  operatorSk: Bytes;
  disclosurePk: Point;
  keyholderPks: [Point, Point, Point];
  auditorPk: Point;
  settlementColor: Bytes;
  now?: bigint;
}

export class Harness {
  readonly contract = new Contract(witnesses);
  readonly address = RT.dummyContractAddress();
  state: RT.ChargedState | RT.ContractState;
  now: bigint;
  last?: CircuitResult;

  private constructor(state: RT.ContractState, now: bigint) {
    this.state = state;
    this.now = now;
  }

  static async deploy(p: DeployParams): Promise<Harness> {
    const contract = new Contract(witnesses);
    const ps: StockAndFoilPrivateState = { role: 'operator', secretKey: p.operatorSk };
    const init = await contract.initialState(
      RT.createConstructorContext(ps, COIN_PK),
      pure.operatorIdOf(p.operatorSk),
      p.disclosurePk,
      p.keyholderPks,
      p.auditorPk,
      p.settlementColor,
    );
    return new Harness(init.currentContractState, p.now ?? T0);
  }

  setTime(unixSeconds: bigint): void {
    this.now = unixSeconds;
  }

  advance(seconds: bigint): void {
    this.now += seconds;
  }

  /** Runs an impure circuit as `persona`; state advances only when the circuit succeeds. */
  async call(
    persona: StockAndFoilPrivateState,
    circuit: string,
    args: unknown[],
    inputs?: CallInputs,
  ): Promise<CircuitResult> {
    const ps: StockAndFoilPrivateState = { ...persona, call: inputs };
    const ctx = RT.createCircuitContext({
      circuitId: circuit,
      contractAddress: this.address,
      coinPublicKeyOrZswapState: COIN_PK,
      contractState: this.state,
      privateState: ps,
      time: Number(this.now),
    });
    const fn = (this.contract.impureCircuits as Record<string, (...a: unknown[]) => Promise<CircuitResult>>)[circuit];
    if (!fn) throw new Error(`circuit ${circuit} is not exported by the contract`);
    const res = await fn(ctx, ...args);
    this.state = res.context.callContext.currentQueryContext.state;
    this.last = res;
    return res;
  }

  as(persona: StockAndFoilPrivateState) {
    return { call: (circuit: string, args: unknown[], inputs?: CallInputs) => this.call(persona, circuit, args, inputs) };
  }

  ledgerState(): Ledger {
    const s = this.state;
    return ledger(s instanceof RT.ContractState ? s.data : s);
  }

  pathFor(tree: 'acks' | 'debtors' | 'financiers', leaf: Bytes) {
    return this.ledgerState()[tree].findPathForLeaf(leaf);
  }
}

// ---------------------------------------------------------------------------------------------
// Personas

export abstract class Persona {
  constructor(
    readonly r: Registry,
    readonly ps: StockAndFoilPrivateState,
  ) {}
  get sk(): Bytes {
    return this.ps.secretKey;
  }
  protected call(circuit: string, args: unknown[], inputs?: CallInputs): Promise<CircuitResult> {
    return this.r.h.call(this.ps, circuit, args, inputs);
  }
}

export class Operator extends Persona {
  admitDebtor(leaf: Bytes) {
    return this.call('admitDebtor', [leaf]);
  }
  admitFinancier(leaf: Bytes) {
    return this.call('admitFinancier', [leaf]);
  }
  registerPeer(peer: { bytes: Bytes }, label: Bytes, labelSalt: Bytes) {
    return this.call('registerPeer', [peer, label, labelSalt]);
  }
}

export class Debtor extends Persona {
  get leaf(): Bytes {
    return pure.debtorLeaf(this.sk);
  }
  get id(): bigint {
    return pure.debtorIdOf(this.sk);
  }
  acknowledge(invoice: Invoice, inputs: CallInputs = {}) {
    return this.call('acknowledge', [], { invoice, ...inputs });
  }
  pay(invoice: Invoice, inputs: CallInputs = {}) {
    return this.call('payInvoice', [], { invoice, ...inputs });
  }
}

export class Seller extends Persona {
  get id(): bigint {
    return pure.sellerIdOf(this.sk);
  }
  issueInvoice(o: { debtor: Debtor; invoiceNo: bigint; amount: bigint; dueDate: bigint; salt?: bigint }): Invoice {
    return {
      debtorId: o.debtor.id,
      sellerId: this.id,
      invoiceNo: o.invoiceNo,
      amount: o.amount,
      dueDate: o.dueDate,
      salt: o.salt ?? randomField(),
    };
  }
  /**
   * Files the buyer's acknowledgment from a signature its own system produced. The seller does
   * this, not the buyer: the buyer is never on this chain at all.
   */
  acknowledgeBySignature(
    invoice: Invoice,
    debtorKey: Secp256k1Point,
    debtorSignature: Secp256k1Signature,
    inputs: CallInputs = {},
  ) {
    return this.call('acknowledgeBySignature', [], { invoice, debtorKey, debtorSignature, ...inputs });
  }
  /** Settles a receivable without proving who is paying � see the circuit's own note. */
  settleInvoice(invoice: Invoice, inputs: CallInputs = {}) {
    return this.call('settleInvoice', [], { invoice, ...inputs });
  }
  offer(invoice: Invoice, holderTag: bigint, expiry: bigint, inputs: CallInputs = {}) {
    return this.call('offer', [holderTag, expiry], { invoice, ephemeral: randomScalar(), ...inputs });
  }
  claim(n: Bytes, to: { bytes: Bytes }) {
    return this.call('claimAsSeller', [n, to]);
  }
  certify(
    slots: Array<{ invoice: Invoice; holderTag: bigint }>,
    o: { lenderRef: Bytes; lenderNonce: Bytes; floor: bigint; validUntil: bigint },
    inputs: CallInputs = {},
  ) {
    const zero: Invoice = { debtorId: 0n, sellerId: 0n, invoiceNo: 0n, amount: 0n, dueDate: 0n, salt: 0n };
    return this.call('certifyBorrowingBase', [o.lenderRef, o.lenderNonce, o.floor, o.validUntil], {
      invoices: pad4(slots.map((s) => s.invoice), zero),
      used: pad4(slots.map(() => true), false),
      holderTags: pad4(slots.map((s) => s.holderTag), 0n),
      ephemerals: [randomScalar(), randomScalar(), randomScalar(), randomScalar()],
      ...inputs,
    });
  }
}

export class Financier extends Persona {
  get leaf(): Bytes {
    return pure.financierLeaf(this.sk);
  }
  holderTag(n: Bytes): bigint {
    return pure.holderTagOf(this.sk, n);
  }
  accept(n: Bytes) {
    return this.call('accept', [n]);
  }
  /** Takes up to four offers in one call; the fixed four slots are padded here. */
  acceptBatch(ns: Bytes[]) {
    return this.call('acceptBatch', [pad4(ns, ZERO32), pad4(ns.map(() => true), false)]);
  }
  /** The raw four-slot form, for tests that need a used flag the padding would not produce. */
  acceptBatchRaw(ns: [Bytes, Bytes, Bytes, Bytes], used: [boolean, boolean, boolean, boolean]) {
    return this.call('acceptBatch', [ns, used]);
  }
  release(n: Bytes) {
    return this.call('release', [n]);
  }
  claim(n: Bytes, to: { bytes: Bytes }) {
    return this.call('claimAsHolder', [n, to]);
  }
}

export class Auditor extends Persona {
  request(recordId: Bytes, caseRef: Bytes) {
    return this.call('requestDisclosure', [recordId, caseRef]);
  }
  /** Opens a case over up to four records; the fixed four slots are padded here. */
  openCase(caseRef: Bytes, recordIds: Bytes[]) {
    return this.call('openCase', [caseRef, pad4(recordIds, ZERO32), pad4(recordIds.map(() => true), false)]);
  }
  /** The raw four-slot form, for tests that need a used flag the padding would not produce. */
  openCaseRaw(caseRef: Bytes, recordIds: [Bytes, Bytes, Bytes, Bytes], used: [boolean, boolean, boolean, boolean]) {
    return this.call('openCase', [caseRef, recordIds, used]);
  }
}

export class Keyholder extends Persona {
  constructor(
    r: Registry,
    ps: StockAndFoilPrivateState,
    readonly index: 0 | 1 | 2,
    readonly share: Share,
  ) {
    super(r, ps);
  }
  approve(requestId: Bytes, inputs: CallInputs = {}) {
    return this.call('approveDisclosure', [requestId, BigInt(this.index)], { ephemeral: randomScalar(), ...inputs });
  }
  /** One approval for the whole case: a sealed share per record the case covers. */
  approveCase(caseRef: Bytes, inputs: CallInputs = {}) {
    return this.call('approveCase', [caseRef, BigInt(this.index)], { ephemeral: randomScalar(), ...inputs });
  }
}

// ---------------------------------------------------------------------------------------------
// Registry fixture

export interface Registry {
  h: Harness;
  pure: typeof pureCircuits;
  disclosureSk: bigint;
  auditorSk: bigint;
  operator: Operator;
  debtor: Debtor;
  debtor2: Debtor;
  seller: Seller;
  seller2: Seller;
  financierA: Financier;
  financierB: Financier;
  auditor: Auditor;
  keyholders: [Keyholder, Keyholder, Keyholder];
  ledger(): Ledger;
  readonly now: bigint;
  advance(seconds: bigint): void;
  setTime(unixSeconds: bigint): void;
}

/** Deploys a fresh registry with generated keys; nobody is admitted yet. */
export async function deployRegistry(o: { now?: bigint; settlementColor?: Bytes } = {}): Promise<Registry> {
  const operatorSk = randomBytes32();
  const disclosureSk = randomScalar();
  const shares = splitSecret(disclosureSk, 2, 3);
  const auditorSk = randomScalar();
  const h = await Harness.deploy({
    operatorSk,
    disclosurePk: pure.pubKeyOf(disclosureSk),
    keyholderPks: [pure.pubKeyOf(shares[0]!.value), pure.pubKeyOf(shares[1]!.value), pure.pubKeyOf(shares[2]!.value)],
    auditorPk: pure.pubKeyOf(auditorSk),
    settlementColor: o.settlementColor ?? NATIVE_COLOR,
    now: o.now,
  });
  const r = { h, pure, disclosureSk, auditorSk } as Registry;
  r.operator = new Operator(r, { role: 'operator', secretKey: operatorSk });
  r.debtor = new Debtor(r, { role: 'debtor', secretKey: randomBytes32() });
  r.debtor2 = new Debtor(r, { role: 'debtor', secretKey: randomBytes32() });
  r.seller = new Seller(r, { role: 'seller', secretKey: randomBytes32() });
  r.seller2 = new Seller(r, { role: 'seller', secretKey: randomBytes32() });
  r.financierA = new Financier(r, { role: 'financier', secretKey: randomBytes32() });
  r.financierB = new Financier(r, { role: 'financier', secretKey: randomBytes32() });
  r.auditor = new Auditor(r, { role: 'auditor', secretKey: randomBytes32(), scalar: auditorSk });
  r.keyholders = [0, 1, 2].map(
    (i) => new Keyholder(r, { role: 'keyholder', secretKey: randomBytes32(), scalar: shares[i]!.value }, i as 0 | 1 | 2, shares[i]!),
  ) as [Keyholder, Keyholder, Keyholder];
  r.ledger = () => h.ledgerState();
  Object.defineProperty(r, 'now', { get: () => h.now });
  r.advance = (s) => h.advance(s);
  r.setTime = (t) => h.setTime(t);
  return r;
}

/** Seller issues an invoice to `debtor` (default: r.debtor) and the debtor acknowledges it. */
export async function acknowledged(
  r: Registry,
  o: { debtor?: Debtor; seller?: Seller; invoiceNo?: bigint; amount?: bigint; due?: bigint } = {},
): Promise<Invoice> {
  const seller = o.seller ?? r.seller;
  const debtor = o.debtor ?? r.debtor;
  const inv = seller.issueInvoice({
    debtor,
    invoiceNo: o.invoiceNo ?? 1001n,
    amount: o.amount ?? 230_000n,
    dueDate: r.now + (o.due ?? 90n * DAY),
  });
  await debtor.acknowledge(inv);
  return inv;
}

/** Acknowledged invoice offered to `financier` (default: A) with a 7-day expiry. */
export async function offered(r: Registry, financier?: Financier, o: Parameters<typeof acknowledged>[1] = {}) {
  const inv = await acknowledged(r, o);
  const n = pure.nullifierOf(inv);
  await (o?.seller ?? r.seller).offer(inv, (financier ?? r.financierA).holderTag(n), r.now + 7n * DAY);
  return { inv, n };
}

export interface Pool {
  invoices: Invoice[];
  nullifiers: Bytes[];
  lenderRef: Bytes;
  lenderNonce: Bytes;
  floor: bigint;
  validUntil: bigint;
}

/** Acknowledges three invoices and locks them to one lender as a single borrowing-base pool. */
export async function borrowingBase(
  r: Registry,
  o: { financier?: Financier; floor?: bigint; validUntil?: bigint; amounts?: bigint[] } = {},
): Promise<Pool> {
  const financier = o.financier ?? r.financierA;
  const amounts = o.amounts ?? [100_000n, 200_000n, 300_000n];
  const invoices: Invoice[] = [];
  for (const [k, amount] of amounts.entries()) {
    invoices.push(await acknowledged(r, { invoiceNo: BigInt(k + 1), amount }));
  }
  const nullifiers = invoices.map((inv) => pure.nullifierOf(inv));
  const pool: Pool = {
    invoices,
    nullifiers,
    lenderRef: new Uint8Array(32).fill(0x1d),
    lenderNonce: new Uint8Array(32).fill(0x2e),
    floor: o.floor ?? 500_000n,
    validUntil: o.validUntil ?? r.now + 30n * DAY,
  };
  await r.seller.certify(
    invoices.map((invoice, k) => ({ invoice, holderTag: financier.holderTag(nullifiers[k]!) })),
    pool,
  );
  return pool;
}

/** Deploys a registry and admits debtor, debtor2, financier A and financier B. */
export async function setupRegistry(o: { now?: bigint; settlementColor?: Bytes } = {}): Promise<Registry> {
  const r = await deployRegistry(o);
  await r.operator.admitDebtor(r.debtor.leaf);
  await r.operator.admitDebtor(r.debtor2.leaf);
  await r.operator.admitFinancier(r.financierA.leaf);
  await r.operator.admitFinancier(r.financierB.leaf);
  return r;
}
