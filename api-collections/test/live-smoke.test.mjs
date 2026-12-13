import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VARIABLES, EVM_CHAINS } from '../spec/endpoints.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const LIVE = process.env.LIVE === '1';

function interpolate(str) {
  return str.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, k) => VARIABLES[k] ?? '');
}

function loadPostmanRequests() {
  const col = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'postman/holosol-superrpc.postman_collection.json'), 'utf8')
  );
  const out = [];
  for (const folder of col.item) {
    for (const item of folder.item) {
      out.push(item);
    }
  }
  return out;
}

async function execPostmanItem(item) {
  const url = interpolate(item.request.url.raw);
  const headers = {};
  for (const h of item.request.header) {
    if (h.disabled) continue;
    headers[h.key] = interpolate(h.value);
  }
  const init = { method: item.request.method, headers };
  if (item.request.body?.raw) {
    init.body = interpolate(item.request.body.raw);
  }
  const res = await fetch(url, init);
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, url };
}

test('live non-destructive smoke test of collection free probes against holosol.xyz & ftl.holosol.xyz', { skip: !LIVE }, async () => {
  const items = loadPostmanRequests();
  const byName = new Map(items.map((i) => [i.name, i]));

  // 1. /api/funnel
  const funnel = await execPostmanItem(byName.get('Get Conversion Funnel (/api/funnel)'));
  assert.equal(funnel.status, 200);
  const funnelJson = JSON.parse(funnel.text);
  assert.ok(funnelJson.funnel && funnelJson.pmfRatesPerHr);

  // 2. Solana free probe
  const solVer = await execPostmanItem(byName.get('Solana Free Probe (getVersion)'));
  assert.equal(solVer.status, 200);
  const solVerJson = JSON.parse(solVer.text);
  assert.ok(solVerJson.result?.['solana-core']);

  // 3. Solana x402 v2 challenge (Force 402)
  const challenge = await execPostmanItem(byName.get('Solana x402 v2 Challenge (Force 402)'));
  assert.equal(challenge.status, 402);
  assert.ok(challenge.headers.get('payment-required'), 'Missing PAYMENT-REQUIRED header on 402');

  // 4. All 13 EVM chains free eth_chainId probes
  for (const chain of EVM_CHAINS) {
    const item = byName.get(`${chain.name} (${chain.slug} / ${chain.chainIdHex}) eth_chainId`);
    assert.ok(item, `Missing item for ${chain.slug}`);
    const res = await execPostmanItem(item);
    assert.equal(res.status, 200, `${chain.slug} eth_chainId HTTP ${res.status}`);
    const json = JSON.parse(res.text);
    assert.equal(
      String(json.result).toLowerCase(),
      chain.chainIdHex.toLowerCase(),
      `${chain.slug} chainId mismatch`
    );
  }

  // 5. MCP tools/list
  const mcpList = await execPostmanItem(byName.get('MCP tools/list'));
  assert.equal(mcpList.status, 200);
  const mcpJson = JSON.parse(mcpList.text);
  assert.ok(Array.isArray(mcpJson.result?.tools) && mcpJson.result.tools.length >= 7);

  // 6. FTL Composer health + atomic batch simulate (memo wrapped via lp-zap v4)
  const ftlHealth = await execPostmanItem(byName.get('FTL Composer Health (GET /api/composer/health)'));
  assert.equal(ftlHealth.status, 200);
  const ftlHealthJson = JSON.parse(ftlHealth.text);
  assert.equal(ftlHealthJson.ok, true);
  assert.equal(ftlHealthJson.programId, 'ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ');

  const ftlBatch = await execPostmanItem(byName.get('FTL Atomic Batch Compose via lp-zap v4 (POST /api/composer/tx/batch)'));
  assert.equal(ftlBatch.status, 200, `FTL tx/batch HTTP ${ftlBatch.status}: ${ftlBatch.text}`);
  const ftlBatchJson = JSON.parse(ftlBatch.text);
  assert.equal(ftlBatchJson.composed, true);
  assert.equal(ftlBatchJson.simulation?.ok, true);
});
