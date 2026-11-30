// SPDX-License-Identifier: Apache-2.0
//
// Re-capture the cross-registry e2e fixture from the live preview indexer.
//
//   node web/e2e/fixtures/capture.mjs
//
// The federation tests stub the indexer so they do not fail because a public testnet is down.
// That stub is real captured state, which means it goes stale the moment the registries are
// redeployed — and on 2026-11-07 preview was relaunched as a new chain, so the Wave 2 capture
// became state for two addresses that no longer exist. Three tests then timed out waiting for an
// answer the fixture could not give, which looks like a product bug and is not one.
//
// The addresses come from the deployment records rather than being typed here, so a redeploy plus
// a re-run of this script is the whole update.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = join(HERE, '..', '..', '..');
const INDEXER = process.env.INDEXER_URL ?? 'https://indexer.preview.midnight.network/api/v4/graphql';

const deployment = (file) => {
  const raw = JSON.parse(readFileSync(join(REPO, 'cli', 'deployments', file), 'utf8'));
  return raw.contractAddress;
};

const post = async (query) => {
  const res = await fetch(INDEXER, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  if (!res.ok) throw new Error(`indexer ${res.status} ${res.statusText}`);
  const body = await res.json();
  if (body.errors) throw new Error(`indexer errors: ${JSON.stringify(body.errors).slice(0, 300)}`);
  return body.data;
};

const addresses = [deployment('preview.json'), deployment('preview-b.json')];

const { block } = await post('{ block { height timestamp } }');
console.log(`block ${block.height} at ${new Date(Number(block.timestamp)).toISOString()}`);

const states = {};
for (const address of addresses) {
  const data = await post(`{ contractAction(address: ${JSON.stringify(address)}) { state } }`);
  const state = data.contractAction?.state;
  if (!state) throw new Error(`the indexer holds no state for ${address} — is it deployed on this chain?`);
  states[address] = state;
  console.log(`${address.slice(0, 16)}…  ${state.length} hex chars`);
}

const out = {
  _:
    'Trimmed, real public state of the two preview registries, captured by web/e2e/fixtures/capture.mjs. ' +
    'Re-run that script after any redeploy: these are addresses on a specific chain, and preview has been ' +
    'relaunched before.',
  capturedAt: new Date().toISOString(),
  block: { height: block.height, timestamp: Number(block.timestamp) },
  states,
};
const path = join(HERE, 'preview-registries.json');
writeFileSync(path, `${JSON.stringify(out, null, 1)}\n`, 'utf8');
console.log('wrote', path);
