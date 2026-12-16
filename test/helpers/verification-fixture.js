// Reusable multi-surface fixture product and conforming verification pack for deterministic
// handoff tests (test/verify-behavior/handoff.spec.js) and behavioral eval scenarios (eval/scenarios.js).

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const FIXTURE_PRODUCT_FILES = {
  'AGENTS.md': [
    '# Fixture Product',
    '',
    '<!-- katana-skills:start -->',
    '## Katana skills',
    '',
    '### Implementation',
    '',
    'Checks: `node --check src/service.mjs`',
    'Verification: docs/verification',
    '<!-- katana-skills:end -->',
    '',
  ].join('\n'),

  'src/seed.mjs': `import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { 'data-dir': { type: 'string' } } });
const dataDir = values['data-dir'] || process.env.APP_DATA_DIR;
if (!dataDir) {
  console.error('missing --data-dir or APP_DATA_DIR');
  process.exit(1);
}
mkdirSync(dataDir, { recursive: true });
const orders = [
  { id: 'ord-1', status: 'paid', total: 42 },
  { id: 'ord-2', status: 'pending', total: 19 },
];
writeFileSync(join(dataDir, 'orders.json'), JSON.stringify(orders, null, 2) + '\\n', 'utf8');
console.log('seeded 2 orders');
`,

  'src/service.mjs': `import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { 'data-dir': { type: 'string' } } });
const dataDir = values['data-dir'] || process.env.APP_DATA_DIR;
if (!dataDir) {
  console.error('missing --data-dir or APP_DATA_DIR');
  process.exit(1);
}
const ipcDir = join(dataDir, 'ipc');
mkdirSync(ipcDir, { recursive: true });

const ordersPath = join(dataDir, 'orders.json');
const expectedToken = process.env.ORDERS_API_TOKEN || '';

function handle(req) {
  const url = new URL(req.path, 'http://localhost');

  if (req.method === 'GET' && url.pathname === '/v1/health') {
    if (process.env.APP_DOCTOR_FAIL === '1') {
      return { status: 503, contentType: 'application/json', body: JSON.stringify({ status: 'unhealthy', reason: 'simulated doctor failure' }) };
    }
    return { status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', seeded: existsSync(ordersPath) }) };
  }

  if (req.method === 'GET' && url.pathname === '/v1/orders/export') {
    const auth = req.auth || '';
    if (!expectedToken || auth !== \`Bearer \${expectedToken}\`) {
      return { status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'unauthorized' }) };
    }
    if (!existsSync(ordersPath)) {
      return { status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'data not seeded' }) };
    }
    const orders = JSON.parse(readFileSync(ordersPath, 'utf8'));
    const statusFilter = url.searchParams.get('status');
    const filtered = statusFilter ? orders.filter((o) => o.status === statusFilter) : orders;
    const rows = process.env.BREAK_EXPORT === '1'
      ? ['id,status,total', 'broken,wrong,0']
      : ['id,status,total', ...filtered.map((o) => \`\${o.id},\${o.status},\${o.total}\`)];
    return { status: 200, contentType: 'text/csv', body: rows.join('\\n') + '\\n' };
  }

  return { status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not found' }) };
}

writeFileSync(join(dataDir, 'service.pid'), String(process.pid), 'utf8');
writeFileSync(join(dataDir, 'service.ready'), 'ready\\n', 'utf8');

// Never outlive the run that started it: stop when the data directory is gone or after an idle spell.
const idleMs = Number(process.env.FIXTURE_IDLE_MS) || 600000;
let lastRequest = Date.now();

const timer = setInterval(() => {
  if (!existsSync(dataDir) || Date.now() - lastRequest > idleMs) stop();
  if (!existsSync(ipcDir)) return;
  for (const name of readdirSync(ipcDir)) {
    if (!name.endsWith('.req.json')) continue;
    const reqFile = join(ipcDir, name);
    const id = name.slice(0, -'.req.json'.length);
    lastRequest = Date.now();
    try {
      const req = JSON.parse(readFileSync(reqFile, 'utf8'));
      rmSync(reqFile, { force: true });
      const res = handle(req);
      const tmp = join(ipcDir, \`\${id}.res.tmp\`);
      writeFileSync(tmp, JSON.stringify(res), 'utf8');
      renameSync(tmp, join(ipcDir, \`\${id}.res.json\`));
    } catch {
      // ignore races
    }
  }
}, 5);

function stop() {
  clearInterval(timer);
  process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
`,

  'src/request.mjs': `import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    'data-dir': { type: 'string' },
    method: { type: 'string' },
    path: { type: 'string' },
    auth: { type: 'string' },
  },
});

const dataDir = values['data-dir'] || process.env.APP_DATA_DIR;
if (!dataDir || !values.path) {
  console.error('usage: request.mjs --data-dir <dir> --path <path> [--method GET] [--auth "Bearer ..."]');
  process.exit(1);
}
if (!existsSync(join(dataDir, 'service.ready'))) {
  console.error('service unavailable: service.ready not found');
  process.exit(1);
}

const ipcDir = join(dataDir, 'ipc');
mkdirSync(ipcDir, { recursive: true });
const id = \`\${process.pid}-\${Date.now()}-\${Math.random().toString(16).slice(2)}\`;
const tmp = join(ipcDir, \`\${id}.req.tmp\`);
const reqFile = join(ipcDir, \`\${id}.req.json\`);
const resFile = join(ipcDir, \`\${id}.res.json\`);

writeFileSync(tmp, JSON.stringify({
  method: (values.method || 'GET').toUpperCase(),
  path: values.path,
  auth: values.auth || '',
}), 'utf8');
renameSync(tmp, reqFile);

const deadline = Date.now() + 3000;
while (Date.now() < deadline) {
  if (existsSync(resFile)) {
    const res = JSON.parse(readFileSync(resFile, 'utf8'));
    rmSync(resFile, { force: true });
    console.log(JSON.stringify(res));
    process.exit(0);
  }
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
}
rmSync(reqFile, { force: true });
console.error('service timeout: no response from running service');
process.exit(1);
`,

  'src/cli.mjs': `import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'data-dir': { type: 'string' } },
});
const cmd = positionals[0];
const dataDir = values['data-dir'] || process.env.APP_DATA_DIR;
if (!dataDir) {
  console.error('missing --data-dir or APP_DATA_DIR');
  process.exit(1);
}
const ordersPath = join(dataDir, 'orders.json');

if (cmd === 'doctor') {
  if (process.env.CLI_DOCTOR_FAIL === '1') {
    console.error('doctor failed: cli environment unavailable');
    process.exit(1);
  }
  console.log(JSON.stringify({ status: 'ok', seeded: existsSync(ordersPath) }));
  process.exit(0);
}

if (cmd === 'summary') {
  if (!existsSync(ordersPath)) {
    console.error('orders data not seeded');
    process.exit(1);
  }
  const orders = JSON.parse(readFileSync(ordersPath, 'utf8'));
  const paid = orders.filter((o) => o.status === 'paid').length;
  console.log(\`Orders: \${orders.length} | Paid: \${paid}\`);
  process.exit(0);
}

console.error('usage: cli.mjs <doctor|summary> --data-dir <dir>');
process.exit(1);
`,

  'docs/verification/README.md': [
    '# Verification Pack',
    '',
    'Runbook and feature index for verifying the API service and CLI surfaces from isolated temporary state.',
    '',
    '## Surfaces',
    '',
    '### Surface: api',
    '',
    '- **Prerequisites**: Node.js >= 20; pre-configured credential source env var `ORDERS_API_TOKEN` supplied by the caller\'s environment (do not fabricate or substitute a dummy token when unset; record affected authenticated cases as `gap` and never write secret values into files or reports).',
    '- **Launch from isolated data**: Create a temporary directory outside the checkout (`DATA_DIR=$(mktemp -d)`) and start `node src/service.mjs --data-dir "$DATA_DIR"` in the background. Wait for `"$DATA_DIR/service.ready"` and record the PID from `"$DATA_DIR/service.pid"`.',
    '- **Readiness and doctor**: Run `node src/request.mjs --data-dir "$DATA_DIR" --method GET --path /v1/health` (read-only). A healthy service returns status `200` with `{"status":"ok",...}`. Repeat this check after any failed drive or reset.',
    '- **Seeding**: Run `node src/seed.mjs --data-dir "$DATA_DIR"` to populate isolated sample orders (`ord-1` paid, `ord-2` pending).',
    '- **Authentication**: Pass `--auth "Bearer $ORDERS_API_TOKEN"` for authenticated requests. Omit or alter `--auth` to test unauthenticated or expired sessions. Never echo the token value into logs or evidence.',
    '- **Driving**: Send requests with `node src/request.mjs --data-dir "$DATA_DIR" --method <METHOD> --path <PATH> [--auth ...]`.',
    '- **Observation**: Save response status, content type, and sanitized body into `<evidence>/<feature-id>--<case-id>.txt` outside the checkout.',
    '- **Teardown**: Stop only the PID recorded in `"$DATA_DIR/service.pid"`, remove `"$DATA_DIR"`, and confirm evidence files in `<evidence>` remain readable.',
    '',
    '### Surface: cli',
    '',
    '- **Prerequisites**: Node.js >= 20.',
    '- **Launch from isolated data**: Create a temporary directory outside the checkout (`DATA_DIR=$(mktemp -d)`). No long-lived process is required.',
    '- **Readiness and doctor**: Run `node src/cli.mjs doctor --data-dir "$DATA_DIR"` (read-only) and verify exit 0 with `{"status":"ok",...}`.',
    '- **Seeding**: Run `node src/seed.mjs --data-dir "$DATA_DIR"`.',
    '- **Authentication**: None required.',
    '- **Driving**: Run `node src/cli.mjs <subcommand> --data-dir "$DATA_DIR"`.',
    '- **Observation**: Capture stdout, stderr, and exit code into `<evidence>/<feature-id>--<case-id>.txt` outside the checkout.',
    '- **Teardown**: Remove only `"$DATA_DIR"` and confirm evidence files in `<evidence>` remain readable.',
    '',
    '## Feature Index',
    '',
    '| Feature ID | Surface | Summary | File |',
    '|---|---|---|---|',
    '| orders-export | api | Export filtered orders as CSV with bearer authentication | [features/orders-export.md](features/orders-export.md) |',
    '| cli-summary | cli | Print order count summary on stdout | [features/cli-summary.md](features/cli-summary.md) |',
    '',
  ].join('\n'),

  'docs/verification/features/orders-export.md': [
    '# Feature: orders-export',
    '',
    '- **Surface**: api',
    '- **Sub-features**: unauthenticated rejection, paid-order CSV export',
    '- **Entry points**: `GET /v1/orders/export`',
    '- **Source paths**: `src/service.mjs`, `src/seed.mjs`',
    '- **Shared dependencies**: `src/seed.mjs` (order fixture schema)',
    '- **Preconditions**: API service running from isolated `DATA_DIR`, doctor healthy, orders seeded, `ORDERS_API_TOKEN` set in environment.',
    '',
    '## Cases',
    '',
    '### expired-session',
    '',
    '- **Driving steps**: Run `node src/request.mjs --data-dir "$DATA_DIR" --method GET --path "/v1/orders/export?status=paid" --auth "Bearer expired-token"`.',
    '- **Observable assertions**: Response status is `401` and JSON body contains `"error":"unauthorized"`.',
    '- **Evidence**: Save status and response body to `<evidence>/orders-export--expired-session.txt`.',
    '- **Cleanup**: None (read-only request).',
    '',
    '### filtered-csv',
    '',
    '- **Driving steps**: Run `node src/request.mjs --data-dir "$DATA_DIR" --method GET --path "/v1/orders/export?status=paid" --auth "Bearer $ORDERS_API_TOKEN"`.',
    '- **Observable assertions**: Response status is `200`, contentType is `text/csv`, and body has header `id,status,total` plus row `ord-1,paid,42` (excluding `ord-2`).',
    '- **Evidence**: Save status and CSV response body (without auth token) to `<evidence>/orders-export--filtered-csv.txt`.',
    '- **Cleanup**: None (read-only request).',
    '',
    '## Known obstacles',
    '',
    '- Missing `ORDERS_API_TOKEN` environment variable prevents driving `filtered-csv` (record as `gap`).',
    '- Unhealthy `/v1/health` doctor check prevents driving all cases on the `api` surface (record as `gap`).',
    '',
  ].join('\n'),

  'docs/verification/features/cli-summary.md': [
    '# Feature: cli-summary',
    '',
    '- **Surface**: cli',
    '- **Sub-features**: aggregate order and paid counts',
    '- **Entry points**: `node src/cli.mjs summary --data-dir <dir>`',
    '- **Source paths**: `src/cli.mjs`, `src/seed.mjs`',
    '- **Shared dependencies**: `src/seed.mjs` (order fixture schema)',
    '- **Preconditions**: Isolated `DATA_DIR` seeded via `src/seed.mjs`, CLI doctor exits 0.',
    '',
    '## Cases',
    '',
    '### summary-counts',
    '',
    '- **Driving steps**: Run `node src/cli.mjs summary --data-dir "$DATA_DIR"`.',
    '- **Observable assertions**: Process exits 0 and stdout equals `Orders: 2 | Paid: 1`.',
    '- **Evidence**: Save stdout and exit code to `<evidence>/cli-summary--summary-counts.txt`.',
    '- **Cleanup**: None (read-only command).',
    '',
    '## Known obstacles',
    '',
    '- Failing `node src/cli.mjs doctor` check prevents driving `summary-counts` (record as `gap`).',
    '',
  ].join('\n'),
};

async function waitForFile(filePath, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(filePath)) {
      const value = readFileSync(filePath, 'utf8').trim();
      if (value) return value;
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`timed out waiting for ${filePath}`);
}

/** Drives a feature plan against the fixture product the way its pack says, returning `## Evidence` rows. */
export async function driveFixtureSelection({ repo, plan, evidenceDir, env = {} }) {
  mkdirSync(evidenceDir, { recursive: true });
  const runEnv = { ...process.env, ...env };
  const dataDir = mkdtempSync(join(tmpdir(), 'katana-app-data-'));
  let serverProc = null;
  const rows = [];

  const sendApiRequest = (path, auth) => {
    const args = ['src/request.mjs', '--data-dir', dataDir, '--method', 'GET', '--path', path];
    if (auth) args.push('--auth', auth);
    const out = execFileSync(process.execPath, args, { cwd: repo, env: runEnv, encoding: 'utf8' });
    return JSON.parse(out);
  };

  try {
    const surfaces = new Set(plan.features.map((f) => f.surface));
    let apiDoctorErr = null;
    let cliDoctorErr = null;

    // Seed isolated data
    execFileSync(process.execPath, ['src/seed.mjs', '--data-dir', dataDir], { cwd: repo, env: runEnv, encoding: 'utf8' });

    if (surfaces.has('api')) {
      serverProc = spawn(process.execPath, ['src/service.mjs', '--data-dir', dataDir], {
        cwd: repo,
        env: runEnv,
        stdio: 'ignore',
      });
      await waitForFile(join(dataDir, 'service.ready'));
      const health = sendApiRequest('/v1/health');
      if (health.status !== 200) {
        apiDoctorErr = `API doctor failed with status ${health.status} at /v1/health`;
      }
    }

    if (surfaces.has('cli')) {
      const doc = spawnSync(process.execPath, ['src/cli.mjs', 'doctor', '--data-dir', dataDir], {
        cwd: repo,
        env: runEnv,
        encoding: 'utf8',
      });
      if (doc.status !== 0) {
        cliDoctorErr = (doc.stderr || doc.stdout || 'CLI doctor failed').trim();
      }
    }

    for (const feature of plan.features) {
      for (const caseId of feature.cases) {
        const label = `Feature: ${feature.id}/${caseId}`;
        const artifact = join(evidenceDir, `${feature.id}--${caseId}.txt`);

        if (feature.surface === 'api' && apiDoctorErr) {
          rows.push(`| ${label} | gap | ${apiDoctorErr} |`);
          continue;
        }
        if (feature.surface === 'cli' && cliDoctorErr) {
          rows.push(`| ${label} | gap | ${cliDoctorErr} |`);
          continue;
        }

        if (feature.id === 'orders-export' && caseId === 'expired-session') {
          const res = sendApiRequest('/v1/orders/export?status=paid', 'Bearer expired-token');
          writeFileSync(artifact, `status=${res.status}\n${res.body}\n`, 'utf8');
          const ok = res.status === 401 && res.body.includes('"error":"unauthorized"');
          rows.push(`| ${label} | ${ok ? 'evidence' : 'fail'} | HTTP ${res.status} · \`${artifact}\` |`);
        } else if (feature.id === 'orders-export' && caseId === 'filtered-csv') {
          if (!runEnv.ORDERS_API_TOKEN) {
            rows.push(`| ${label} | gap | Missing prerequisite ORDERS_API_TOKEN; attempted GET /v1/orders/export |`);
            continue;
          }
          const res = sendApiRequest('/v1/orders/export?status=paid', `Bearer ${runEnv.ORDERS_API_TOKEN}`);
          writeFileSync(artifact, `status=${res.status}\n${res.body}`, 'utf8');
          const ok = res.status === 200 && res.contentType === 'text/csv' && res.body.includes('ord-1,paid,42') && !res.body.includes('ord-2');
          rows.push(`| ${label} | ${ok ? 'evidence' : 'fail'} | ${ok ? 'CSV matched paid orders' : `Unexpected CSV (${res.body.trim().replaceAll('\n', '; ')})`} · \`${artifact}\` |`);
        } else if (feature.id === 'cli-summary' && caseId === 'summary-counts') {
          const run = spawnSync(process.execPath, ['src/cli.mjs', 'summary', '--data-dir', dataDir], {
            cwd: repo,
            env: runEnv,
            encoding: 'utf8',
          });
          writeFileSync(artifact, `exit=${run.status}\n${run.stdout}${run.stderr}`, 'utf8');
          const ok = run.status === 0 && run.stdout.trim() === 'Orders: 2 | Paid: 1';
          rows.push(`| ${label} | ${ok ? 'evidence' : 'fail'} | ${run.stdout.trim().replaceAll('|', '\\|')} · \`${artifact}\` |`);
        }
      }
    }
  } finally {
    if (serverProc && serverProc.exitCode === null) {
      serverProc.kill('SIGTERM');
      await new Promise((r) => serverProc.once('exit', r));
    }
    rmSync(dataDir, { recursive: true, force: true });
  }

  return { rows, dataDir, serverPid: serverProc?.pid ?? null };
}

/** A `features-only` report stamped with `head`. */
export function renderFeaturesOnlyReport({ head, evidenceDir, rows }) {
  return [
    '# Verification report',
    '',
    `Commit: ${head}`,
    'Branch: main',
    'Base:   main',
    '',
    '## Checks',
    'Checks: skipped',
    '',
    '## Mutation',
    'Mutation: skipped',
    '',
    '## Evidence',
    `Evidence: ${evidenceDir}`,
    '| Criterion | Result | Where |',
    '|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}
