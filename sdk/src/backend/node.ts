// SPDX-License-Identifier: Apache-2.0
//
// Node-only helpers: a headless wallet, filesystem ZK artifacts and LevelDB-backed private state.
// Nothing else in the SDK imports this module, so a browser bundle never pulls in `fs` or `ws`.
// Import it as `@stockandfoil/sdk/node`.
//
// The wallet-sdk facade types its configuration and its wallet parts loosely, so the calls that
// cross into it are the one place in the SDK that uses `any`; everything this module hands back
// is fully typed.
//
// One shape to hold on to while reading: the wallet and midnight-js both pass transactions as
// opaque handles now, and they are *different* handles — midnight-js's `LedgerTransaction` and
// the wallet's `WalletTransaction`. Neither can read the other's, and neither has to: both write
// the same ledger bytes, so `handOver`/`takeBack` below convert through `serialize()` and the
// stage the transaction is at.
import { levelPrivateStateProvider } from '@midnightntwrk/midnight-js-level-private-state-provider';
import { NodeZkConfigProvider } from '@midnightntwrk/midnight-js-node-zk-config-provider';
import * as ledgerApi from '@midnightntwrk/midnight-js-protocol/v9';
import type { FinalizedTransaction } from '@midnightntwrk/midnight-js-protocol/v9';
import { LedgerTransaction } from '@midnightntwrk/midnight-js-types';
import type {
  FinalizedTx,
  PrivateStateId,
  PrivateStateProvider,
  UnboundTx,
  ZKConfigProvider,
} from '@midnightntwrk/midnight-js-types';
import { ttlOneHour } from '@midnightntwrk/midnight-js-utils';
import {
  createKeystore,
  isInsufficientDustForFeeError,
  DustAddress,
  DustWallet,
  InMemoryTransactionHistoryStorage,
  mergeWalletEntries,
  PublicKey,
  ShieldedWallet,
  UnshieldedWallet,
  WalletEntrySchema,
  WalletFacade,
  WalletSeeds,
} from '@midnightntwrk/wallet-sdk';
import type { StockAndFoilPrivateState } from '@stockandfoil/contract';
import * as Rx from 'rxjs';
import { WebSocket } from 'ws';
import { userAddress, type UserAddress } from '../bytes.js';
import { submitViaRpc } from './rpc-submit.js';
import { redactEndpoint } from './endpoints.js';
import {
  resolveEndpoints,
  type ChainNetwork,
  type Environment,
  type NetworkEndpoints,
} from './endpoints.js';
import { SPECK_PER_DUST } from './indexer.js';
import { SUPPORTED_ERAS, type WalletAdapter } from './providers.js';

/** The wallet SDK talks to the node over a WebSocket the Node runtime does not provide. */
export function installWebSocket(): void {
  const global = globalThis as { WebSocket?: unknown };
  global.WebSocket ??= WebSocket;
}

/** Proving keys and ZKIR read from `<directory>/keys` and `<directory>/zkir`. */
export const nodeZkConfigProvider = (directory: string): ZKConfigProvider<string> =>
  new NodeZkConfigProvider<string>(directory);

export interface LevelPrivateStateOptions {
  /** Directory of the LevelDB store. Keep it out of version control. */
  path: string;
  storeName?: string;
  /** Encrypts the store at rest; the level provider enforces a minimum strength. */
  password: string;
  /** Scopes the store to one wallet, as the coin public key of the fee payer. */
  accountId: string;
}

/** Private state that survives between CLI invocations, one entry per persona id. */
export const levelPrivateState = (
  options: LevelPrivateStateOptions,
): PrivateStateProvider<PrivateStateId, StockAndFoilPrivateState> =>
  levelPrivateStateProvider<PrivateStateId, StockAndFoilPrivateState>({
    midnightDbName: options.path,
    privateStateStoreName: options.storeName ?? 'stock-and-foil',
    privateStoragePasswordProvider: () => options.password,
    accountId: options.accountId,
  });

export interface HeadlessWalletOptions {
  /** 64-byte hex seed of the account that pays the fees. */
  seedHex: string;
  network: ChainNetwork;
  endpoints?: Partial<NetworkEndpoints>;
  /** Blockfrost project token; required on `preprod` and `mainnet`. */
  blockfrostToken?: string;
  /** Environment the token is read from when it was not passed; usually `process.env`. */
  env?: Environment;
  /** How long to wait for the wallet to sync. */
  syncTimeoutMs?: number;
  /**
   * Whether this wallet pays its own DUST fees. Default `true`.
   *
   * `false` balances only `['shielded','unshielded']`, which is the user half of the
   * sponsorship pattern: the transaction is funded, signed and bound but still owes its fee.
   * Such a wallet is not required to hold any DUST, so `requireDust` defaults to `false` too.
   */
  payDustFees?: boolean;
  /**
   * Whether to wait for the wallet to actually hold a DUST coin before returning. Defaults to
   * `payDustFees`. Set it `false` to inspect a wallet that is still waiting for DUST to
   * generate — `balance` does exactly that, which is the whole point of the command.
   */
  requireDust?: boolean;
  /** Skip waiting for a complete sync. Balances are then whatever has been applied so far. */
  requireSync?: boolean;
  /**
   * Called while the wallet syncs, at most once every `syncProgressEveryMs`.
   *
   * A cold sync against a public network is fifteen minutes of a process that prints nothing,
   * which is indistinguishable from a hang — and on the networks that matter it is the single
   * longest thing anyone running this will wait for. Reporting it is not decoration.
   */
  onSyncProgress?: (progress: SyncProgress) => void;
  /** How often to report progress. Default 30 s. */
  syncProgressEveryMs?: number;
}

/** How far each of the three wallets has applied the chain. */
export interface SyncProgress {
  shielded: { applied: number; target: number };
  unshielded: { applied: number; target: number };
  dust: { applied: number; target: number };
  /** The least complete of the three, 0..100, which is what a human wants to see. */
  percent: number;
  elapsedMs: number;
}

/** What a wallet holds, in the units the chain uses and in human ones. */
export interface WalletBalances {
  network: ChainNetwork;
  /** NIGHT in its atomic unit (STAR, 10^6 per NIGHT). */
  nightStar: bigint;
  night: string;
  /** Spendable DUST in SPECK (10^15 per DUST) at the time of reading. */
  dustSpeck: bigint;
  dust: string;
  dustCoins: number;
  /** NIGHT UTXOs already registered for DUST generation, and those not yet registered. */
  nightUtxosRegistered: number;
  nightUtxosUnregistered: number;
  synced: boolean;
  readAt: string;
}

/** What a DUST registration pass did. */
export interface DustRegistration {
  registered: number;
  alreadyRegistered: number;
  txId?: string;
}

export interface HeadlessWallet {
  adapter: WalletAdapter;
  /** Bech32m unshielded address of the fee payer. */
  address: string;
  /** Bech32m DUST address — what a cNIGHT registration points at. */
  dustAddress: string;
  /** Unshielded address bytes, which is what a claim circuit pays to. */
  payTo: UserAddress;
  /** A snapshot of NIGHT and DUST right now. */
  balances(): Promise<WalletBalances>;
  /**
   * Registers every unregistered NIGHT UTXO this wallet holds for DUST generation, waiting out
   * the fee the first registration owes itself. A no-op when there is nothing to register.
   */
  registerForDust(log?: (line: string) => void): Promise<DustRegistration>;
  /**
   * The DUST this transaction alone would cost, in SPECK. Accurate only for proven transactions,
   * which is what the cost estimate feeds it.
   */
  calculateFee(tx: FinalizedTransaction): Promise<bigint>;
  /** The DUST cost including the balancing transaction the fee itself needs. */
  estimateFee(tx: FinalizedTransaction): Promise<bigint>;
  /**
   * Sponsor side of DUST sponsorship: take somebody else's bound, fee-less transaction, balance
   * only `['dust']` against this wallet, sign and finalize it. The result is submittable and
   * still carries the user's own binding, so nothing about the call can have changed.
   */
  addDustFees(tx: FinalizedTransaction): Promise<FinalizedTransaction>;
  /** Submits a finalized transaction and returns its identifier. */
  submit(tx: FinalizedTransaction): Promise<string>;
  close(): Promise<void>;
}

/** `1234567` STAR rendered as `1.234567`. */
const formatUnits = (value: bigint, decimals: number): string => {
  const base = 10n ** BigInt(decimals);
  const whole = value / base;
  const fraction = (value % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  return fraction === '' ? `${whole}` : `${whole}.${fraction}`;
};

/** Every message in an error's cause chain, because the SDK's own wrappers carry none. */
function describeError(cause: unknown): string {
  const seen: string[] = [];
  let e: any = cause;
  for (let i = 0; i < 6 && e; i++) {
    const m = typeof e === 'string' ? e : (e.message ?? e._tag ?? e.name);
    if (m && !seen.includes(m)) seen.push(String(m));
    e = e.cause ?? e.error ?? undefined;
  }
  const text = seen.length > 0 ? seen.join(' <- ') : String(cause);
  // The SDK quotes the endpoint it failed on, and the project token lives in its query string.
  return redactEndpoint(text);
}

/** A finalized transaction as the hex an extrinsic carries. */
function hexOf(tx: { serialize: () => Uint8Array }): string {
  return `0x${Buffer.from(tx.serialize()).toString('hex')}`;
}

/**
 * Starts a wallet-sdk 2.0.1 facade and exposes it as a `WalletAdapter`.
 *
 * `balanceTx` signs the recipe between balancing and finalizing. That step is not optional here:
 * `payInvoice` calls `receiveUnshielded`, and a transaction with unshielded inputs is rejected
 * unless the recipe carries the payer's signature.
 */
export async function createHeadlessWallet(options: HeadlessWalletOptions): Promise<HeadlessWallet> {
  installWebSocket();
  const endpoints = resolveEndpoints(options.network, {
    blockfrostToken: options.blockfrostToken,
    env: options.env,
    overrides: options.endpoints,
  });
  const payDustFees = options.payDustFees ?? true;
  const requireDust = options.requireDust ?? payDustFees;
  const requireSync = options.requireSync ?? true;

  // One master seed walks down to the three per-wallet seeds, and seeds are what the facade is
  // started from: a seed is the only key material that survives a protocol boundary, because
  // each ledger version derives its own keys from it. The key objects below are this process's
  // own, for the two public keys midnight-js asks the adapter for.
  const seeds = WalletSeeds.fromMasterSeed(Buffer.from(options.seedHex, 'hex'));
  const shieldedSecretKeys = ledgerApi.ZswapSecretKeys.fromSeed(seeds.shielded);
  const dustSecretKey = ledgerApi.DustSecretKey.fromSeed(seeds.dust);
  // `schnorr` is the scheme `WalletSeeds` derives the unshielded seed for by default, and the
  // only one that works on both sides of the boundary.
  const keystore = createKeystore({ kind: 'schnorr', secret: seeds.unshielded }, options.network);

  const wallet = await WalletFacade.init({
    configuration: {
      networkId: options.network,
      indexerClientConnection: {
        indexerHttpUrl: endpoints.indexerHttpUrl,
        indexerWsUrl: endpoints.indexerWsUrl,
      },
      provingServerUrl: new URL(endpoints.proofServerUrl),
      relayURL: new URL(endpoints.nodeUrl),
      txHistoryStorage: new InMemoryTransactionHistoryStorage(WalletEntrySchema, mergeWalletEntries),
      costParameters: { additionalFeeOverhead: 1_000n, feeBlocksMargin: 5 },
    },
    // Each factory returns a *started* wallet, not the wallet class: the shielded and dust
    // wallets are started from their own seed, and the unshielded one from the public half of
    // the keystore, because it only ever needs to recognise its own outputs.
    shielded: (cfg: any) => ShieldedWallet(cfg).startWithSeed(seeds.shielded),
    unshielded: (cfg: any) => UnshieldedWallet(cfg).startWithPublicKey(PublicKey.fromKeyStore(keystore)),
    // `dustParameters` is left out, so the wallet uses ledger 9's initial generation rates.
    // Using the ledger's *baseline* set to price a transaction is a trap — mainnet's live cost
    // model is thousands of times cheaper, which is why `estimate` asks the chain instead (see
    // cli/src/nodecost.ts). The DUST half is not that trap. Checked against mainnet's live
    // parameters on 2026-10-17, via `midnightRuntimeApi.getLedgerParameters`, the dust block is
    // **byte-identical** to the baseline:
    //
    //   nightDustRatio 5000000000 - 5 DUST per NIGHT, as docs/MAINNET.md states
    //   generationDecayRate 8267
    //   dustGracePeriodSeconds 10800 - three hours
    //   timeToCapSeconds 604815 - about a week, as the same doc states
    //
    // What differs between live and baseline is the transaction cost model, not the DUST
    // subsystem. So generation, decay and cap are reasoned about correctly here, and nothing we
    // claim about DUST balances depends on the difference. Re-check with the same runtime call
    // if a network ever changes its dust parameters.
    dust: (cfg: any) => DustWallet(cfg).startWithSeed(seeds.dust),
  } as any);
  await wallet.start(seeds);

  const isSynced = (s: any): boolean => s.isSynced === true;

  const startedAt = Date.now();
  const readProgress = (s: any): SyncProgress => {
    const part = (p: any, targetField: string): { applied: number; target: number } => ({
      applied: Number(p?.appliedIndex ?? 0),
      target: Number(p?.[targetField] ?? p?.highestIndex ?? 0),
    });
    const shielded = part(s.shielded?.progress, 'highestRelevantWalletIndex');
    const unshielded = part(s.unshielded?.progress, 'highestIndex');
    const dust = part(s.dust?.progress, 'highestRelevantWalletIndex');
    const ratio = (v: { applied: number; target: number }): number =>
      v.target > 0 ? Math.min(1, v.applied / v.target) : 0;
    return {
      shielded,
      unshielded,
      dust,
      percent: Math.floor(100 * Math.min(ratio(shielded), ratio(dust))),
      elapsedMs: Date.now() - startedAt,
    };
  };

  if (requireSync) {
    // Progress is reported from the same stream the wait reads, so it cannot claim progress the
    // wait is not seeing.
    const report = options.onSyncProgress;
    const everyMs = options.syncProgressEveryMs ?? 30_000;
    let lastReportAt = 0;
    await Rx.firstValueFrom(
      wallet.state().pipe(
        Rx.tap((s: any) => {
          if (report === undefined) return;
          const now = Date.now();
          if (now - lastReportAt < everyMs) return;
          lastReportAt = now;
          report(readProgress(s));
        }),
        Rx.filter((s: any) => isSynced(s) && (!requireDust || s.dust.availableCoins.length > 0)),
        Rx.timeout(options.syncTimeoutMs ?? 600_000),
      ),
    );
  }

  const currentState = (): Promise<any> =>
    Rx.firstValueFrom(wallet.state().pipe(Rx.timeout(options.syncTimeoutMs ?? 600_000)));

  /** A transaction the SDK holds, as a handle the wallet will accept at the same stage. */
  const handOver = (tx: { serialize(): Uint8Array }, stage: 'Unbound' | 'Finalized'): any =>
    wallet.adoptTransaction(tx.serialize(), stage);

  /** The inverse: what the wallet produced, as the era-tagged handle midnight-js passes around. */
  const takeBack = (tx: { serialize(): Uint8Array }): FinalizedTx =>
    LedgerTransaction.fromBytes(SUPPORTED_ERAS[0], 'Finalized', tx.serialize());

  /** And as the ledger object the sponsor service and the cost estimate read. */
  const asLedgerTx = (tx: { serialize(): Uint8Array }): FinalizedTransaction =>
    ledgerApi.Transaction.deserialize<ledgerApi.SignatureEnabled, ledgerApi.Proof, ledgerApi.Binding>(
      'signature',
      'proof',
      'binding',
      tx.serialize(),
    );

  const adapter: WalletAdapter = {
    supportedEras: SUPPORTED_ERAS,
    paysDustFees: payDustFees,
    getCoinPublicKey: () => shieldedSecretKeys.coinPublicKey,
    getEncryptionPublicKey: () => shieldedSecretKeys.encryptionPublicKey,
    async balanceTx(tx: UnboundTx, ttl: Date = ttlOneHour()): Promise<FinalizedTx> {
      // `tokenKindsToBalance` is the whole of DUST sponsorship. Leaving DUST out produces a
      // transaction that is complete and bound but unpaid — exactly what a sponsor completes.
      const recipe = await wallet.balanceUnboundTransaction(handOver(tx, 'Unbound'), {
        ttl,
        tokenKindsToBalance: payDustFees ? 'all' : ['shielded', 'unshielded'],
      });
      const signed = await wallet.signRecipe(recipe, (data: Uint8Array) => keystore.signDataAsync(data));
      return takeBack(await wallet.finalizeRecipe(signed));
    },
    async submitTx(tx: FinalizedTx) {
      try {
        return await wallet.submitTransaction(handOver(tx, 'Finalized'));
      } catch (cause) {
        // On a shared public RPC the wallet's submission path is not necessarily available:
        // Blockfrost refuses the subscribing calls it watches the extrinsic with, and the SDK
        // surfaces that as a bare `SubmissionError` with nothing in it. The bytes themselves are
        // fine, so submit them as an ordinary extrinsic and read the node's own status stream.
        const detail = describeError(cause);
        process.stderr.write(`      wallet submission failed (${detail}); submitting over the node RPC instead
`);
        const result = await submitViaRpc(hexOf(tx), endpoints.nodeUrl, (line) => process.stderr.write(`${line}
`));
        process.stderr.write(`      in block ${result.block ?? '?'} as ${result.extrinsicHash}
`);
        // The handle carries bytes, not a transaction, so the identifier is read off the decoded
        // one — falling back to what the node itself called the extrinsic.
        const decoded = asLedgerTx(tx);
        return decoded.identifiers()[0] ?? String(decoded.transactionHash() ?? result.extrinsicHash);
      }
    },
    async userAddress() {
      return payTo;
    },
    close: () => wallet.stop(),
  };

  const raw = keystore.getAddress() as unknown;
  const payTo = userAddress(typeof raw === 'string' ? raw : new Uint8Array((raw as { bytes: Uint8Array }).bytes));

  return {
    adapter,
    address: keystore.getBech32Address().asString(),
    dustAddress: DustAddress.encodePublicKey(options.network, dustSecretKey.publicKey),
    payTo,
    async balances(): Promise<WalletBalances> {
      const s = await currentState();
      const now = new Date();
      const nightStar: bigint = s.unshielded.balances[ledgerApi.unshieldedToken().raw] ?? 0n;
      let dustSpeck = 0n;
      // `balance(now)` projects generation forward and throws while the dust tree is still
      // catching up. A wallet with no DUST yet is the normal case for this call, not an error.
      try {
        dustSpeck = s.dust.balance(now) as bigint;
      } catch {
        dustSpeck = 0n;
      }
      const coins: Array<{ meta: { registeredForDustGeneration: boolean } }> = s.unshielded.availableCoins ?? [];
      const unregistered = coins.filter((c) => !c.meta.registeredForDustGeneration).length;
      return {
        network: options.network,
        nightStar,
        night: formatUnits(nightStar, 6),
        dustSpeck,
        dust: formatUnits(dustSpeck, 15),
        dustCoins: s.dust.availableCoins?.length ?? 0,
        nightUtxosRegistered: coins.length - unregistered,
        nightUtxosUnregistered: unregistered,
        synced: isSynced(s),
        readAt: now.toISOString(),
      };
    },
    /**
     * Registers this wallet's NIGHT for DUST generation.
     *
     * On a test network NIGHT is native, so there is no Cardano registration to inherit and a
     * freshly funded wallet generates nothing until it asks. A first registration pays its own fee
     * out of the DUST its NIGHT has already generated, which is zero at the moment the NIGHT
     * lands — so the wallet is told how long that will take and waits exactly that long rather
     * than polling blindly.
     */
    async registerForDust(log: (line: string) => void = () => {}): Promise<DustRegistration> {
      const state = await currentState();
      const coins = (state.unshielded.availableCoins ?? []) as Array<{ meta: { registeredForDustGeneration: boolean } }>;
      const unregistered = coins.filter((c) => !c.meta.registeredForDustGeneration);
      if (unregistered.length === 0) return { registered: 0, alreadyRegistered: coins.length };

      const sign = (data: Uint8Array) => keystore.signDataAsync(data);
      const register = () =>
        wallet.registerNightUtxosForDustGeneration(unregistered as never, keystore.getPublicKey(), sign as never);

      log(`      registering ${unregistered.length} NIGHT UTXO(s) for DUST generation`);
      const recipe = await register().catch(async (cause: unknown) => {
        if (!isInsufficientDustForFeeError(cause) || cause.estimate._tag !== 'Reachable') throw cause;
        const waitMs = Number(cause.estimate.seconds) * 1000 + 60_000;
        log(`      not enough generated DUST for the fee yet; waiting ${Math.ceil(waitMs / 1000)}s for it`);
        await wallet.waitForGeneratedDust(unregistered as never, cause.fee, { timeoutMs: waitMs });
        return register();
      });
      const finalized = await wallet.finalizeRecipe(recipe);
      const id = await wallet.submitTransaction(finalized);
      log(`      registered in ${String(id)}`);
      return { registered: unregistered.length, alreadyRegistered: coins.length - unregistered.length, txId: String(id) };
    },
    calculateFee: (tx) => wallet.calculateTransactionFee(handOver(tx, 'Finalized')),
    estimateFee: (tx) => wallet.estimateTransactionFee(handOver(tx, 'Finalized')),
    async addDustFees(tx: FinalizedTransaction): Promise<FinalizedTransaction> {
      const recipe = await wallet.balanceFinalizedTransaction(handOver(tx, 'Finalized'), {
        ttl: ttlOneHour(),
        tokenKindsToBalance: ['dust'],
      });
      const signed = await wallet.signRecipe(recipe, (data: Uint8Array) => keystore.signDataAsync(data));
      return asLedgerTx(await wallet.finalizeRecipe(signed));
    },
    submit: (tx) => wallet.submitTransaction(handOver(tx, 'Finalized')),
    close: () => wallet.stop(),
  };
}

export { SPECK_PER_DUST };
