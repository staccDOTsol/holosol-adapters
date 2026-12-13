import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { CHAINS, EVM_CHAINS, FOLDERS, VARIABLES } from '../spec/endpoints.mjs';
import {
  buildPostmanCollection,
  buildPostmanEnvironment,
  buildBrunoFiles,
  buildInsomniaExport,
  buildHttpieCollection,
  buildHttpieCommandsScript,
} from '../scripts/generate.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const REQUIRED_14_CHAIN_SLUGS = [
  'solana',
  'base',
  'ethereum',
  'arbitrum',
  'optimism',
  'polygon',
  'avalanche',
  'bnb',
  'monad',
  'sei',
  'xlayer',
  'hyperevm',
  'elysium',
  'robinhood',
];

const REQUIRED_FTL_COMPOSER_PATHS = [
  '/api/composer/health',
  '/api/composer/idl/',
  '/requirements/',
  '/api/composer/recipes/',
  '/api/composer/learn/',
  '/api/composer/research',
  '/api/composer/intent',
  '/api/composer/yolo',
  '/api/composer/tx/build',
  '/api/composer/diagnose',
  '/api/composer/tx/batch',
  '/api/composer/send',
];

const REQUIRED_MCP_TOOLS = [
  'holosol_chains',
  'holosol_quote',
  'holosol_funnel',
  'holosol_rpc_call',
  'holosol_pricing',
  'holosol_fleet_stats',
  'holosol_claim_session',
];

const TOTAL_EXPECTED_REQUESTS = FOLDERS.reduce((sum, f) => sum + f.requests.length, 0);

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function readJson(relPath) {
  return JSON.parse(readFile(relPath));
}

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

function extractDoubleBraceVars(text) {
  const found = new Set();
  for (const match of text.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)) {
    found.add(match[1]);
  }
  return found;
}

function extractInsomniaVars(text) {
  const found = new Set();
  for (const match of text.matchAll(/\{\{\s*_\.([a-zA-Z0-9_]+)\s*\}\}/g)) {
    found.add(match[1]);
  }
  return found;
}

function parseBruDocument(source, filePath) {
  const lines = source.split(/\r?\n/);
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    const headerMatch = raw.match(/^([a-zA-Z0-9:_-]+)\s*\{\s*$/);
    assert.ok(headerMatch, `Invalid Bru block start in ${filePath}:${i + 1}: "${raw}"`);
    const blockName = headerMatch[1];
    i += 1;

    const bodyLines = [];
    let closed = false;
    while (i < lines.length) {
      if (lines[i] === '}') {
        closed = true;
        i += 1;
        break;
      }
      bodyLines.push(lines[i]);
      i += 1;
    }
    assert.ok(closed, `Unclosed Bru block "${blockName}" in ${filePath}`);
    blocks.push({ name: blockName, content: bodyLines.join('\n') });
  }

  return blocks;
}

function assertRequiredEndpointCoverage(entries, label) {
  const urls = entries.map((e) => e.url);
  const joinedUrls = urls.join('\n');
  const joinedBodies = entries.map((e) => e.bodyText ?? '').join('\n');
  const joinedHeaders = entries.map((e) => (e.headers ?? []).join(' ')).join('\n');

  // All 14 chains: Solana /rpc + 13 EVM /evm/<slug>
  assert.ok(urls.some((u) => u.endsWith('/rpc')), `${label}: missing Solana /rpc`);
  for (const chain of EVM_CHAINS) {
    assert.ok(
      urls.some((u) => u.endsWith(`/evm/${chain.slug}`)),
      `${label}: missing EVM chain /evm/${chain.slug}`
    );
  }

  // Zero-SDK /x402/claim + /s/:token + /s/:token/evm/:chain
  assert.ok(entries.some((e) => e.method === 'GET' && e.url.endsWith('/x402/claim')), `${label}: missing GET /x402/claim`);
  assert.ok(entries.some((e) => e.method === 'POST' && e.url.endsWith('/x402/claim')), `${label}: missing POST /x402/claim`);
  assert.ok(urls.some((u) => /\/s\/\{\{[^}]+\}\}$/.test(u)), `${label}: missing /s/:token`);
  assert.ok(urls.some((u) => /\/s\/\{\{[^}]+\}\}\/evm\/\{\{[^}]+\}\}$/.test(u)), `${label}: missing /s/:token/evm/:chain`);

  // x402 v2 headers
  assert.ok(joinedHeaders.includes('PAYMENT-SIGNATURE'), `${label}: missing PAYMENT-SIGNATURE header`);
  assert.ok(joinedHeaders.includes('X-Holosol-Force-402'), `${label}: missing X-Holosol-Force-402 header`);

  // MCP
  assert.ok(entries.some((e) => e.method === 'GET' && e.url.endsWith('/mcp')), `${label}: missing GET /mcp`);
  assert.ok(entries.some((e) => e.method === 'POST' && e.url.endsWith('/mcp')), `${label}: missing POST /mcp`);
  for (const toolName of REQUIRED_MCP_TOOLS) {
    assert.ok(joinedBodies.includes(toolName), `${label}: missing MCP tool ${toolName}`);
  }

  // /api/funnel
  assert.ok(entries.some((e) => e.method === 'GET' && e.url.endsWith('/api/funnel')), `${label}: missing GET /api/funnel`);

  // FTL /api/composer/*
  for (const p of REQUIRED_FTL_COMPOSER_PATHS) {
    assert.ok(joinedUrls.includes(p), `${label}: missing FTL composer path containing ${p}`);
  }
}

// ---------------------------------------------------------------------------
// 1. Canonical Spec & Deterministic Generation Tests
// ---------------------------------------------------------------------------
test('canonical spec covers all 14 Holosol chains with valid CAIP-2 and hex chainIds', () => {
  assert.equal(CHAINS.length, 14);
  assert.deepEqual(
    CHAINS.map((c) => c.slug),
    REQUIRED_14_CHAIN_SLUGS
  );

  const caip2Set = new Set();
  for (const chain of CHAINS) {
    assert.ok(!caip2Set.has(chain.caip2), `Duplicate CAIP-2: ${chain.caip2}`);
    caip2Set.add(chain.caip2);
    if (chain.family === 'evm') {
      assert.match(chain.chainIdHex, /^0x[0-9a-f]+$/);
      assert.equal(chain.path, `/evm/${chain.slug}`);
      assert.equal(chain.freeProbeMethod, 'eth_chainId');
    } else {
      assert.equal(chain.path, '/rpc');
      assert.equal(chain.freeProbeMethod, 'getVersion');
    }
  }
});

test('generated collections on disk match scripts/generate.mjs deterministically (zero drift)', () => {
  assert.equal(
    readFile('postman/holosol-superrpc.postman_collection.json'),
    `${JSON.stringify(buildPostmanCollection(), null, 2)}\n`
  );
  assert.equal(
    readFile('postman/holosol-production.postman_environment.json'),
    `${JSON.stringify(buildPostmanEnvironment(), null, 2)}\n`
  );
  assert.equal(
    readFile('insomnia/holosol-superrpc.insomnia.json'),
    `${JSON.stringify(buildInsomniaExport(), null, 2)}\n`
  );
  assert.equal(
    readFile('httpie/holosol-superrpc.httpie.json'),
    `${JSON.stringify(buildHttpieCollection(), null, 2)}\n`
  );
  assert.equal(
    readFile('httpie/commands.sh'),
    buildHttpieCommandsScript()
  );

  const expectedBruno = buildBrunoFiles();
  for (const [relPath, expectedContent] of expectedBruno.entries()) {
    assert.equal(readFile(relPath), expectedContent, `Bruno drift in ${relPath}`);
  }
});

// ---------------------------------------------------------------------------
// 2. Postman v2.1 Schema & Coverage Validation
// ---------------------------------------------------------------------------
test('Postman v2.1 collection & environment pass strict schema, JSON body, script, and variable checks', () => {
  const col = readJson('postman/holosol-superrpc.postman_collection.json');
  const env = readJson('postman/holosol-production.postman_environment.json');

  assert.equal(col.info.schema, 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json');
  assert.match(col.info._postman_id, /^[0-9a-f-]{36}$/);
  assert.ok(col.info.name.length > 0);
  assert.ok(Array.isArray(col.variable) && col.variable.length === Object.keys(VARIABLES).length);

  assert.equal(env._postman_variable_scope, 'environment');
  assert.ok(Array.isArray(env.values) && env.values.length === Object.keys(VARIABLES).length);

  const declaredColVars = new Set(col.variable.map((v) => v.key));
  const declaredEnvVars = new Set(env.values.map((v) => v.key));
  assert.deepEqual(declaredColVars, declaredEnvVars);

  const flatRequests = [];
  const validMethods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

  function visitItems(items) {
    for (const item of items) {
      if (Array.isArray(item.item)) {
        assert.ok(typeof item.name === 'string' && item.name.length > 0);
        visitItems(item.item);
      } else {
        assert.ok(item.request, `Missing request object on "${item.name}"`);
        const req = item.request;
        assert.ok(validMethods.has(req.method), `Invalid HTTP method ${req.method} on "${item.name}"`);
        assert.ok(req.url && typeof req.url.raw === 'string' && req.url.raw.length > 0);
        assert.ok(Array.isArray(req.url.host) && req.url.host.length > 0);
        assert.ok(Array.isArray(req.url.path));
        assert.ok(Array.isArray(req.header));

        let bodyText = '';
        if (req.body) {
          assert.equal(req.body.mode, 'raw');
          assert.equal(req.body.options?.raw?.language, 'json');
          assert.doesNotThrow(
            () => JSON.parse(req.body.raw),
            `Invalid JSON in Postman body for "${item.name}"`
          );
          bodyText = req.body.raw;
        }

        if (Array.isArray(item.event)) {
          for (const ev of item.event) {
            assert.ok(['prerequest', 'test'].includes(ev.listen));
            const code = ev.script.exec.join('\n');
            assert.doesNotThrow(() => new Function('pm', code), `Invalid JS in Postman script for "${item.name}"`);
          }
        }

        // Check every {{var}} is declared
        const allText = [req.url.raw, bodyText, ...req.header.map((h) => h.value)].join('\n');
        for (const v of extractDoubleBraceVars(allText)) {
          assert.ok(declaredColVars.has(v), `Postman undeclared variable {{${v}}} in "${item.name}"`);
        }

        flatRequests.push({
          name: item.name,
          method: req.method,
          url: req.url.raw,
          bodyText,
          headers: req.header.map((h) => `${h.key}:${h.value}`),
        });
      }
    }
  }

  visitItems(col.item);
  assert.equal(flatRequests.length, TOTAL_EXPECTED_REQUESTS);
  assertRequiredEndpointCoverage(flatRequests, 'Postman v2.1');
});

// ---------------------------------------------------------------------------
// 3. Bruno Collection & .bru Grammar Validation
// ---------------------------------------------------------------------------
test('Bruno collection passes bruno.json, environment, Bru DSL parser, JSON body, and coverage checks', () => {
  const brunoMeta = readJson('bruno/bruno.json');
  assert.equal(brunoMeta.version, '1');
  assert.equal(brunoMeta.type, 'collection');
  assert.ok(brunoMeta.name.length > 0);

  // Parse environment vars
  const envBlocks = parseBruDocument(readFile('bruno/environments/production.bru'), 'bruno/environments/production.bru');
  const varsBlock = envBlocks.find((b) => b.name === 'vars');
  assert.ok(varsBlock, 'Bruno production.bru missing vars block');
  const declaredVars = new Set();
  for (const line of varsBlock.content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf(':');
    assert.ok(idx > 0, `Invalid env var line: ${trimmed}`);
    declaredVars.add(trimmed.slice(0, idx).trim());
  }
  for (const key of Object.keys(VARIABLES)) {
    assert.ok(declaredVars.has(key), `Bruno environment missing variable ${key}`);
  }

  // Validate collection.bru
  const colBlocks = parseBruDocument(readFile('bruno/collection.bru'), 'bruno/collection.bru');
  assert.ok(colBlocks.some((b) => b.name === 'meta'));

  const allowedBlockNames = new Set([
    'meta',
    'get',
    'post',
    'put',
    'patch',
    'delete',
    'headers',
    'params:query',
    'body:json',
    'vars:post-response',
    'docs',
  ]);

  const allBruFiles = walkFiles(path.join(ROOT, 'bruno'))
    .filter((f) => f.endsWith('.bru'))
    .map((f) => path.relative(ROOT, f));

  const requestFiles = allBruFiles.filter(
    (rel) =>
      rel !== 'bruno/collection.bru' &&
      !rel.startsWith('bruno/environments/') &&
      !rel.endsWith('/folder.bru')
  );

  const seqPerDir = new Map();
  const parsedRequests = [];

  for (const rel of requestFiles) {
    const src = readFile(rel);
    const blocks = parseBruDocument(src, rel);
    for (const b of blocks) {
      assert.ok(allowedBlockNames.has(b.name), `Unexpected Bru block "${b.name}" in ${rel}`);
    }

    const meta = blocks.find((b) => b.name === 'meta');
    assert.ok(meta, `Missing meta block in ${rel}`);
    const seqMatch = meta.content.match(/^\s*seq:\s*(\d+)\s*$/m);
    assert.ok(seqMatch, `Missing numeric seq in ${rel}`);
    const dir = path.dirname(rel);
    if (!seqPerDir.has(dir)) seqPerDir.set(dir, new Set());
    const seq = Number(seqMatch[1]);
    assert.ok(!seqPerDir.get(dir).has(seq), `Duplicate seq ${seq} in ${dir}`);
    seqPerDir.get(dir).add(seq);

    const methodBlock = blocks.find((b) => ['get', 'post', 'put', 'patch', 'delete'].includes(b.name));
    assert.ok(methodBlock, `Missing HTTP method block in ${rel}`);
    const urlMatch = methodBlock.content.match(/^\s*url:\s*(\S+)\s*$/m);
    assert.ok(urlMatch, `Missing url in ${rel}`);

    const bodyBlock = blocks.find((b) => b.name === 'body:json');
    let bodyText = '';
    if (bodyBlock) {
      bodyText = bodyBlock.content;
      assert.doesNotThrow(() => JSON.parse(bodyText), `Invalid JSON in body:json of ${rel}`);
    }

    const headersBlock = blocks.find((b) => b.name === 'headers');
    const headers = headersBlock ? headersBlock.content.split('\n').map((l) => l.trim()).filter(Boolean) : [];

    for (const v of extractDoubleBraceVars(src)) {
      assert.ok(declaredVars.has(v), `Bruno undeclared variable {{${v}}} in ${rel}`);
    }

    parsedRequests.push({
      method: methodBlock.name.toUpperCase(),
      url: urlMatch[1],
      bodyText,
      headers,
    });
  }

  assert.equal(parsedRequests.length, TOTAL_EXPECTED_REQUESTS);
  assertRequiredEndpointCoverage(parsedRequests, 'Bruno');
});

// ---------------------------------------------------------------------------
// 4. Insomnia v4 Export Schema & Referential Integrity Validation
// ---------------------------------------------------------------------------
test('Insomnia v4 export passes format, referential integrity, JSON body, variable, and coverage checks', () => {
  const exp = readJson('insomnia/holosol-superrpc.insomnia.json');
  assert.equal(exp._type, 'export');
  assert.equal(exp.__export_format, 4);
  assert.ok(!Number.isNaN(Date.parse(exp.__export_date)));
  assert.ok(typeof exp.__export_source === 'string' && exp.__export_source.length > 0);
  assert.ok(Array.isArray(exp.resources) && exp.resources.length > 0);

  const byId = new Map();
  for (const res of exp.resources) {
    assert.ok(typeof res._id === 'string' && res._id.length > 0);
    assert.ok(!byId.has(res._id), `Duplicate Insomnia _id: ${res._id}`);
    byId.set(res._id, res);
  }

  const workspaces = exp.resources.filter((r) => r._type === 'workspace');
  const envs = exp.resources.filter((r) => r._type === 'environment');
  const groups = exp.resources.filter((r) => r._type === 'request_group');
  const requests = exp.resources.filter((r) => r._type === 'request');

  assert.equal(workspaces.length, 1);
  assert.ok(envs.length >= 2);
  assert.equal(groups.length, FOLDERS.length);
  assert.equal(requests.length, TOTAL_EXPECTED_REQUESTS);

  const baseEnv = envs.find((e) => e.parentId === workspaces[0]._id);
  assert.ok(baseEnv, 'Missing Insomnia base environment');
  const envKeys = new Set(Object.keys(baseEnv.data));
  for (const key of Object.keys(VARIABLES)) {
    assert.ok(envKeys.has(key), `Insomnia environment missing key ${key}`);
  }

  for (const res of exp.resources) {
    if (res.parentId !== null) {
      assert.ok(byId.has(res.parentId), `Dangling parentId ${res.parentId} on ${res._id}`);
    }
  }

  const parsedRequests = [];
  for (const req of requests) {
    const parent = byId.get(req.parentId);
    assert.equal(parent._type, 'request_group', `Request ${req._id} parent must be request_group`);
    assert.ok(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method));
    assert.ok(typeof req.url === 'string' && req.url.length > 0);

    let bodyText = '';
    if (req.body && req.body.mimeType === 'application/json') {
      assert.doesNotThrow(() => JSON.parse(req.body.text), `Invalid JSON in Insomnia request ${req._id}`);
      bodyText = req.body.text;
    }

    const combined = [
      req.url,
      bodyText,
      ...(req.headers ?? []).map((h) => h.value),
      ...(req.parameters ?? []).map((p) => p.value),
    ].join('\n');

    for (const v of extractInsomniaVars(combined)) {
      assert.ok(envKeys.has(v), `Insomnia undeclared variable {{ _.${v} }} in ${req._id}`);
    }

    parsedRequests.push({
      method: req.method,
      url: req.url,
      bodyText,
      headers: (req.headers ?? []).map((h) => `${h.name}:${h.value}`),
    });
  }

  assertRequiredEndpointCoverage(parsedRequests, 'Insomnia v4');
});

// ---------------------------------------------------------------------------
// 5. HTTPie Desktop JSON & CLI Script Validation
// ---------------------------------------------------------------------------
test('HTTPie Desktop collection JSON passes schema, JSON body, variable, and coverage checks', () => {
  const col = readJson('httpie/holosol-superrpc.httpie.json');
  assert.equal(col.meta.format, 'httpie');
  assert.equal(col.meta.version, '1.0.0');
  assert.equal(col.meta.contentType, 'collection');
  assert.ok(col.entry && typeof col.entry.name === 'string');
  assert.ok(Array.isArray(col.entry.requests));
  assert.equal(col.entry.requests.length, TOTAL_EXPECTED_REQUESTS);

  const declaredVars = new Set(Object.keys(VARIABLES));
  const parsedRequests = [];

  for (const req of col.entry.requests) {
    assert.ok(typeof req.name === 'string' && req.name.length > 0);
    assert.ok(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method));
    assert.ok(typeof req.url === 'string' && req.url.length > 0);
    assert.ok(Array.isArray(req.headers));
    assert.ok(Array.isArray(req.queryParams));

    let bodyText = '';
    if (req.body.type === 'text') {
      assert.equal(req.body.text.format, 'application/json');
      assert.doesNotThrow(() => JSON.parse(req.body.text.value), `Invalid JSON in HTTPie request "${req.name}"`);
      bodyText = req.body.text.value;
    } else {
      assert.equal(req.body.type, 'none');
    }

    const combined = [
      req.url,
      bodyText,
      ...req.headers.map((h) => h.value),
      ...req.queryParams.map((q) => q.value),
    ].join('\n');

    for (const v of extractDoubleBraceVars(combined)) {
      assert.ok(declaredVars.has(v), `HTTPie undeclared variable {{${v}}} in "${req.name}"`);
    }

    parsedRequests.push({
      method: req.method,
      url: req.url,
      bodyText,
      headers: req.headers.map((h) => `${h.name}:${h.value}`),
    });
  }

  assertRequiredEndpointCoverage(parsedRequests, 'HTTPie JSON');
});

test('HTTPie CLI script passes bash -n syntax check, lists all 64 commands, and has full coverage', () => {
  const scriptPath = path.join(ROOT, 'httpie/commands.sh');
  const scriptText = readFile('httpie/commands.sh');

  // Syntax check
  execFileSync('bash', ['-n', scriptPath], { stdio: 'pipe' });

  // --list executes safely without network calls
  const listed = execFileSync('bash', [scriptPath, '--list'], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter(Boolean);
  assert.equal(listed.length, TOTAL_EXPECTED_REQUESTS);

  // Zero unexpanded mustache placeholders
  assert.ok(!/\{\{[a-zA-Z0-9_]+\}\}/.test(scriptText), 'Unexpanded {{var}} placeholder in httpie/commands.sh');

  // Coverage assertions
  for (const chain of EVM_CHAINS) {
    assert.ok(scriptText.includes(`/evm/${chain.slug}`), `httpie/commands.sh missing /evm/${chain.slug}`);
  }
  assert.ok(scriptText.includes('/rpc'));
  assert.ok(scriptText.includes('/x402/claim'));
  assert.ok(scriptText.includes('/s/${SESSION_TOKEN}'));
  assert.ok(scriptText.includes('/s/${SESSION_TOKEN}/evm/${EVM_CHAIN}'));
  assert.ok(scriptText.includes('/mcp'));
  assert.ok(scriptText.includes('/api/funnel'));
  for (const p of REQUIRED_FTL_COMPOSER_PATHS) {
    assert.ok(scriptText.includes(p), `httpie/commands.sh missing ${p}`);
  }
});

// ---------------------------------------------------------------------------
// 6. Zero-Secret & Zero-Raw-IP Hygiene Audit
// ---------------------------------------------------------------------------
test('zero secrets, private keys, Helius keys, fleet tokens, or raw server IPs anywhere in api-collections/', () => {
  const forbiddenPatterns = [
    { name: 'PEM private key', re: /BEGIN [A-Z ]*PRIVATE KEY/ },
    { name: 'Helius api-key query', re: /helius-rpc\.com\/\?api-key=[0-9a-f-]{16,}/i },
    { name: 'Bearer secret token', re: /Bearer\s+[A-Za-z0-9._-]{24,}/ },
    { name: 'Raw fleet IPv4', re: /\b(?:84\.32\.151\.122|185\.8\.107\.229)\b/ },
    { name: 'Real private hex key', re: /\b0x[0-9a-fA-F]{64}\b/ },
  ];

  for (const fullPath of walkFiles(ROOT)) {
    const rel = path.relative(ROOT, fullPath);
    if (rel === 'test/validate.test.mjs') continue; // skip regex definitions themselves
    const content = fs.readFileSync(fullPath, 'utf8');
    for (const rule of forbiddenPatterns) {
      if (rule.name === 'Real private hex key') {
        // Allow only the explicit all-zero placeholder EVM txHash (0x0000...0000)
        const matches = content.match(/\b0x[0-9a-fA-F]{64}\b/g) ?? [];
        const nonZero = matches.filter((m) => !/^0x0{64}$/.test(m));
        assert.equal(nonZero.length, 0, `Unexpected 32-byte hex value in ${rel}: ${nonZero.join(', ')}`);
      } else {
        assert.ok(!rule.re.test(content), `Forbidden pattern (${rule.name}) matched in ${rel}`);
      }
    }
  }
});
