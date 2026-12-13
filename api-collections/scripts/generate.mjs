#!/usr/bin/env node
// Deterministic generator for Postman v2.1, Bruno, Insomnia v4, and HTTPie collections.
// Zero external dependencies (Node 20+ built-ins only).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLLECTION_META, VARIABLES, FOLDERS } from '../spec/endpoints.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function writeText(relPath, content) {
  const full = path.join(ROOT, relPath);
  ensureDir(path.dirname(full));
  fs.writeFileSync(full, content, 'utf8');
}

function writeJson(relPath, obj) {
  writeText(relPath, `${JSON.stringify(obj, null, 2)}\n`);
}

function splitUrl(rawUrl) {
  const [basePart, queryString] = rawUrl.split('?');
  const query = [];
  if (queryString) {
    for (const pair of queryString.split('&')) {
      const idx = pair.indexOf('=');
      if (idx === -1) {
        query.push({ key: pair, value: '' });
      } else {
        query.push({ key: pair.slice(0, idx), value: pair.slice(idx + 1) });
      }
    }
  }
  const slashIdx = basePart.indexOf('/');
  const hostToken = slashIdx === -1 ? basePart : basePart.slice(0, slashIdx);
  const pathPart = slashIdx === -1 ? '' : basePart.slice(slashIdx + 1);
  const pathSegments = pathPart ? pathPart.split('/') : [];
  return { raw: rawUrl, host: [hostToken], path: pathSegments, query };
}

function toInsomniaTpl(value) {
  if (typeof value === 'string') {
    return value.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, '{{ _.$1 }}');
  }
  if (Array.isArray(value)) {
    return value.map(toInsomniaTpl);
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = toInsomniaTpl(v);
    }
    return out;
  }
  return value;
}

// ---------------------------------------------------------------------------
// 1. Postman v2.1 Collection + Production Environment
// ---------------------------------------------------------------------------
export function buildPostmanCollection() {
  return {
    info: {
      _postman_id: COLLECTION_META.postmanId,
      name: COLLECTION_META.name,
      description: COLLECTION_META.description,
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    variable: Object.entries(VARIABLES).map(([key, value]) => ({
      key,
      value,
      type: 'string',
    })),
    item: FOLDERS.map((folder) => ({
      name: folder.name,
      description: folder.description,
      item: folder.requests.map((req) => {
        const parsed = splitUrl(req.url);
        const urlObj = {
          raw: parsed.raw,
          host: parsed.host,
          path: parsed.path,
        };
        if (parsed.query.length > 0) {
          urlObj.query = parsed.query.map((q) => ({ key: q.key, value: q.value }));
        }

        const postmanReq = {
          method: req.method,
          header: (req.headers ?? []).map((h) => ({
            key: h.key,
            value: h.value,
            type: 'text',
            ...(h.disabled ? { disabled: true } : {}),
          })),
          url: urlObj,
          description: req.description,
        };

        if (req.body !== undefined) {
          postmanReq.body = {
            mode: 'raw',
            raw: JSON.stringify(req.body, null, 2),
            options: {
              raw: {
                language: 'json',
              },
            },
          };
        }

        const item = {
          name: req.name,
          request: postmanReq,
          response: [],
        };

        if (req.captureSessionToken) {
          item.event = [
            {
              listen: 'test',
              script: {
                type: 'text/javascript',
                exec: [
                  'if (pm.response.code === 200) {',
                  '  const data = pm.response.json();',
                  '  if (data && typeof data.token === "string" && data.token.length > 0) {',
                  '    pm.collectionVariables.set("sessionToken", data.token);',
                  '  }',
                  '}',
                ],
              },
            },
          ];
        }

        return item;
      }),
    })),
  };
}

export function buildPostmanEnvironment() {
  return {
    id: '7f402a14-1414-4c02-9b19-env000000019',
    name: 'Holosol SuperRPC Production',
    values: Object.entries(VARIABLES).map(([key, value]) => ({
      key,
      value,
      type: 'default',
      enabled: true,
    })),
    _postman_variable_scope: 'environment',
    _postman_exported_at: '2026-12-13T00:00:00.000Z',
    _postman_exported_using: 'Holosol API Collections Generator 2.0.0',
  };
}

// ---------------------------------------------------------------------------
// 2. Bruno Collection (.bru DSL + bruno.json + environment)
// ---------------------------------------------------------------------------
function indentLines(text, spaces = 2) {
  const pad = ' '.repeat(spaces);
  return text
    .split('\n')
    .map((line) => `${pad}${line}`)
    .join('\n');
}

function buildBrunoRequestFile(req, seq) {
  const methodBlock = req.method.toLowerCase();
  const parsed = splitUrl(req.url);
  const lines = [];

  lines.push('meta {');
  lines.push(`  name: ${req.name}`);
  lines.push('  type: http');
  lines.push(`  seq: ${seq}`);
  lines.push('}');
  lines.push('');

  lines.push(`${methodBlock} {`);
  lines.push(`  url: ${req.url}`);
  lines.push(`  body: ${req.body !== undefined ? 'json' : 'none'}`);
  lines.push('  auth: none');
  lines.push('}');

  if (parsed.query.length > 0) {
    lines.push('');
    lines.push('params:query {');
    for (const q of parsed.query) {
      lines.push(`  ${q.key}: ${q.value}`);
    }
    lines.push('}');
  }

  if (req.headers && req.headers.length > 0) {
    lines.push('');
    lines.push('headers {');
    for (const h of req.headers) {
      const prefix = h.disabled ? '~' : '';
      lines.push(`  ${prefix}${h.key}: ${h.value}`);
    }
    lines.push('}');
  }

  if (req.body !== undefined) {
    lines.push('');
    lines.push('body:json {');
    lines.push(indentLines(JSON.stringify(req.body, null, 2), 2));
    lines.push('}');
  }

  if (req.captureSessionToken) {
    lines.push('');
    lines.push('vars:post-response {');
    lines.push('  sessionToken: res.body.token');
    lines.push('}');
  }

  if (req.description) {
    lines.push('');
    lines.push('docs {');
    lines.push(indentLines(req.description, 2));
    lines.push('}');
  }

  return `${lines.join('\n')}\n`;
}

export function buildBrunoFiles() {
  const files = new Map();

  files.set(
    'bruno/bruno.json',
    `${JSON.stringify(
      {
        version: '1',
        name: COLLECTION_META.name,
        type: 'collection',
        ignore: ['node_modules', '.git'],
      },
      null,
      2
    )}\n`
  );

  files.set(
    'bruno/collection.bru',
    [
      'meta {',
      `  name: ${COLLECTION_META.name}`,
      '}',
      '',
      'docs {',
      indentLines(COLLECTION_META.description, 2),
      '}',
      '',
    ].join('\n')
  );

  const envLines = ['vars {'];
  for (const [k, v] of Object.entries(VARIABLES)) {
    envLines.push(`  ${k}: ${v}`);
  }
  envLines.push('}', '');
  files.set('bruno/environments/production.bru', envLines.join('\n'));

  FOLDERS.forEach((folder, folderIdx) => {
    files.set(
      `bruno/${folder.id}/folder.bru`,
      [
        'meta {',
        `  name: ${folder.name}`,
        `  seq: ${folderIdx + 1}`,
        '}',
        '',
        'docs {',
        indentLines(folder.description, 2),
        '}',
        '',
      ].join('\n')
    );

    folder.requests.forEach((req, reqIdx) => {
      const num = String(reqIdx + 1).padStart(2, '0');
      files.set(
        `bruno/${folder.id}/${num}-${req.id}.bru`,
        buildBrunoRequestFile(req, reqIdx + 1)
      );
    });
  });

  return files;
}

// ---------------------------------------------------------------------------
// 3. Insomnia v4 Export JSON
// ---------------------------------------------------------------------------
export function buildInsomniaExport() {
  const ts = 1797120000000;
  const workspaceId = 'wrk_holosol_superrpc';
  const baseEnvId = 'env_holosol_base';
  const prodEnvId = 'env_holosol_prod';

  const resources = [
    {
      _id: workspaceId,
      parentId: null,
      modified: ts,
      created: ts,
      name: COLLECTION_META.name,
      description: COLLECTION_META.description,
      scope: 'collection',
      _type: 'workspace',
    },
    {
      _id: baseEnvId,
      parentId: workspaceId,
      modified: ts,
      created: ts,
      name: 'Base Environment',
      data: { ...VARIABLES },
      dataPropertyOrder: { '&': Object.keys(VARIABLES) },
      color: null,
      isPrivate: false,
      metaSortKey: ts,
      _type: 'environment',
    },
    {
      _id: prodEnvId,
      parentId: baseEnvId,
      modified: ts,
      created: ts,
      name: 'Production (holosol.xyz + ftl.holosol.xyz)',
      data: { ...VARIABLES },
      dataPropertyOrder: { '&': Object.keys(VARIABLES) },
      color: '#14F195',
      isPrivate: false,
      metaSortKey: ts + 1,
      _type: 'environment',
    },
  ];

  FOLDERS.forEach((folder, folderIdx) => {
    const folderId = `fld_${folder.id.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    resources.push({
      _id: folderId,
      parentId: workspaceId,
      modified: ts,
      created: ts,
      name: folder.name,
      description: folder.description,
      environment: {},
      environmentPropertyOrder: null,
      metaSortKey: -100000 + folderIdx * 1000,
      _type: 'request_group',
    });

    folder.requests.forEach((req, reqIdx) => {
      const parsed = splitUrl(req.url);
      const baseOnlyUrl = toInsomniaTpl(req.url.split('?')[0]);
      const insomniaBody =
        req.body !== undefined
          ? {
              mimeType: 'application/json',
              text: JSON.stringify(toInsomniaTpl(req.body), null, 2),
            }
          : {};

      resources.push({
        _id: `req_${req.id.replace(/[^a-zA-Z0-9_]/g, '_')}`,
        parentId: folderId,
        modified: ts,
        created: ts,
        url: baseOnlyUrl,
        name: req.name,
        description: req.description,
        method: req.method,
        body: insomniaBody,
        parameters: parsed.query.map((q) => ({
          name: q.key,
          value: toInsomniaTpl(q.value),
          disabled: false,
        })),
        headers: (req.headers ?? []).map((h) => ({
          name: h.key,
          value: toInsomniaTpl(h.value),
          disabled: Boolean(h.disabled),
        })),
        authentication: {},
        metaSortKey: -100000 + folderIdx * 1000 + reqIdx + 1,
        isPrivate: false,
        settingStoreCookies: true,
        settingSendCookies: true,
        settingDisableRenderRequestBody: false,
        settingEncodeUrl: true,
        settingRebuildPath: true,
        settingFollowRedirects: 'global',
        _type: 'request',
      });
    });
  });

  return {
    _type: 'export',
    __export_format: 4,
    __export_date: '2026-12-13T00:00:00.000Z',
    __export_source: 'holosol.api-collections:v2.0.0',
    resources,
  };
}

// ---------------------------------------------------------------------------
// 4. HTTPie Desktop Collection JSON + HTTPie CLI Script
// ---------------------------------------------------------------------------
export function buildHttpieCollection() {
  const requests = [];

  for (const folder of FOLDERS) {
    for (const req of folder.requests) {
      const parsed = splitUrl(req.url);
      const baseOnlyUrl = req.url.split('?')[0];
      const httpieReq = {
        name: `[${folder.name}] ${req.name}`,
        url: baseOnlyUrl,
        method: req.method,
        headers: (req.headers ?? []).map((h) => ({
          name: h.key,
          value: h.value,
          enabled: !h.disabled,
        })),
        queryParams: parsed.query.map((q) => ({
          name: q.key,
          value: q.value,
          enabled: true,
        })),
        pathParams: [],
        auth: {
          type: 'inherited',
        },
        body:
          req.body !== undefined
            ? {
                type: 'text',
                text: {
                  value: JSON.stringify(req.body, null, 2),
                  format: 'application/json',
                },
              }
            : {
                type: 'none',
              },
      };
      requests.push(httpieReq);
    }
  }

  return {
    meta: {
      format: 'httpie',
      version: '1.0.0',
      contentType: 'collection',
      schema: 'https://schema.httpie.io/1.0.0.json',
    },
    entry: {
      name: COLLECTION_META.name,
      auth: {
        type: 'none',
      },
      icon: {
        name: 'bolt',
        color: 'green',
      },
      requests,
    },
  };
}

function toShellUrl(rawUrl) {
  return rawUrl
    .replaceAll('{{baseUrl}}', '${BASE_URL}')
    .replaceAll('{{ftlBaseUrl}}', '${FTL_BASE_URL}')
    .replaceAll('{{sessionToken}}', '${SESSION_TOKEN}')
    .replaceAll('{{evmChain}}', '${EVM_CHAIN}')
    .replaceAll('{{solanaProgramId}}', '${SOLANA_PROGRAM_ID}')
    .replaceAll('{{idlInstruction}}', '${IDL_INSTRUCTION}');
}

function toShellJson(body) {
  return JSON.stringify(body)
    .replaceAll('{{sessionToken}}', '${SESSION_TOKEN}')
    .replaceAll('{{evmChain}}', '${EVM_CHAIN}')
    .replaceAll('{{solanaTxSig}}', '${SOLANA_TX_SIG}')
    .replaceAll('{{evmTxHash}}', '${EVM_TX_HASH}')
    .replaceAll('{{solanaPayer}}', '${SOLANA_PAYER}')
    .replaceAll('{{solanaProgramId}}', '${SOLANA_PROGRAM_ID}')
    .replaceAll('{{lpZapProgramId}}', '${LP_ZAP_PROGRAM_ID}')
    .replaceAll('{{usdcMint}}', '${USDC_MINT}')
    .replaceAll('{{solMint}}', '${SOL_MINT}')
    .replaceAll('{{signedTxBase64}}', '${SIGNED_TX_BASE64}');
}

function toShellHeaderValue(val) {
  return val.replaceAll('{{paymentSignature}}', '${PAYMENT_SIGNATURE}');
}

export function buildHttpieCommandsScript() {
  const lines = [
    '#!/usr/bin/env bash',
    '# HTTPie CLI commands for Holosol SuperRPC (14 chains, x402 v2, Zero-SDK /x402/claim -> /s/:token, MCP, /api/funnel)',
    '# and FTL Atomic Composer (/api/composer/*).',
    '# Generated from spec/endpoints.mjs. Safe by default: run with --list or a specific function name.',
    'set -euo pipefail',
    '',
    'BASE_URL="${BASE_URL:-https://holosol.xyz}"',
    'FTL_BASE_URL="${FTL_BASE_URL:-https://ftl.holosol.xyz}"',
    'SESSION_TOKEN="${SESSION_TOKEN:-hs_replace_with_claimed_token}"',
    'PAYMENT_SIGNATURE="${PAYMENT_SIGNATURE:-replace_with_base64_x402_v2_payment_signature}"',
    'EVM_CHAIN="${EVM_CHAIN:-base}"',
    `SOLANA_TX_SIG="\${SOLANA_TX_SIG:-${VARIABLES.solanaTxSig}}"`,
    `EVM_TX_HASH="\${EVM_TX_HASH:-${VARIABLES.evmTxHash}}"`,
    `SOLANA_PAYER="\${SOLANA_PAYER:-${VARIABLES.solanaPayer}}"`,
    `SOLANA_PROGRAM_ID="\${SOLANA_PROGRAM_ID:-${VARIABLES.solanaProgramId}}"`,
    `IDL_INSTRUCTION="\${IDL_INSTRUCTION:-${VARIABLES.idlInstruction}}"`,
    `LP_ZAP_PROGRAM_ID="\${LP_ZAP_PROGRAM_ID:-${VARIABLES.lpZapProgramId}}"`,
    `USDC_MINT="\${USDC_MINT:-${VARIABLES.usdcMint}}"`,
    `SOL_MINT="\${SOL_MINT:-${VARIABLES.solMint}}"`,
    `SIGNED_TX_BASE64="\${SIGNED_TX_BASE64:-${VARIABLES.signedTxBase64}}"`,
    '',
  ];

  const fnNames = [];

  for (const folder of FOLDERS) {
    lines.push(`# ============================================================================`);
    lines.push(`# ${folder.name}`);
    lines.push(`# ============================================================================`);
    lines.push('');

    for (const req of folder.requests) {
      const fnName = `cmd_${req.id.replace(/[^a-zA-Z0-9_]/g, '_')}`;
      fnNames.push(fnName);
      const url = toShellUrl(req.url);
      const activeHeaders = (req.headers ?? []).filter((h) => !h.disabled);
      const headerArgs = activeHeaders
        .map((h) => `"${h.key}:${toShellHeaderValue(h.value)}"`)
        .join(' ');

      lines.push(`${fnName}() {`);
      lines.push(`  # ${req.name}`);
      if (req.body !== undefined) {
        const jsonPayload = toShellJson(req.body).replaceAll('"', '\\"');
        lines.push(`  printf '%s' "${jsonPayload}" | http ${req.method} "${url}" ${headerArgs}`.trimEnd());
      } else {
        lines.push(`  http ${req.method} "${url}" ${headerArgs}`.trimEnd());
      }
      lines.push('}');
      lines.push('');
    }
  }

  lines.push('list_commands() {');
  lines.push('  cat <<\'EOF\'');
  for (const fn of fnNames) {
    lines.push(fn);
  }
  lines.push('EOF');
  lines.push('}');
  lines.push('');
  lines.push('if [[ "${BASH_SOURCE[0]}" == "${0}" ]]; then');
  lines.push('  case "${1:-help}" in');
  lines.push('    --list|list) list_commands ;;');
  lines.push('    cmd_*) "$@" ;;');
  lines.push('    *)');
  lines.push('      echo "Usage: $0 [--list | <cmd_name>]"');
  lines.push('      echo "Example: $0 cmd_telemetry_funnel"');
  lines.push('      echo "Example: $0 cmd_evm_base_chainid"');
  lines.push('      echo "Example: $0 cmd_ftl_composer_health"');
  lines.push('      ;;');
  lines.push('  esac');
  lines.push('fi');
  lines.push('');

  return lines.join('\n');
}

export function generateAll() {
  writeJson('postman/holosol-superrpc.postman_collection.json', buildPostmanCollection());
  writeJson('postman/holosol-production.postman_environment.json', buildPostmanEnvironment());

  // Clean stale bruno request files before writing
  const brunoDir = path.join(ROOT, 'bruno');
  if (fs.existsSync(brunoDir)) {
    fs.rmSync(brunoDir, { recursive: true, force: true });
  }
  const brunoFiles = buildBrunoFiles();
  for (const [relPath, content] of brunoFiles.entries()) {
    writeText(relPath, content);
  }

  writeJson('insomnia/holosol-superrpc.insomnia.json', buildInsomniaExport());
  writeJson('httpie/holosol-superrpc.httpie.json', buildHttpieCollection());
  writeText('httpie/commands.sh', buildHttpieCommandsScript());
  fs.chmodSync(path.join(ROOT, 'httpie/commands.sh'), 0o755);

  const totalRequests = FOLDERS.reduce((sum, f) => sum + f.requests.length, 0);
  return {
    folders: FOLDERS.length,
    requests: totalRequests,
    brunoFiles: brunoFiles.size,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const stats = generateAll();
  console.log(
    `Generated Postman v2.1, Bruno (${stats.brunoFiles} files), Insomnia v4, and HTTPie collections (${stats.folders} folders, ${stats.requests} requests each).`
  );
}
