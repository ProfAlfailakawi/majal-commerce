import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { isSafeAssetName } from '../scripts/carry-over-retired-assets.mjs';

const SCRIPT = join(process.cwd(), 'scripts', 'carry-over-retired-assets.mjs');

function listen(handler: Parameters<typeof createServer>[1]): Promise<{ server: Server; origin: string }> {
  return new Promise(resolve => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, origin: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}` });
    });
  });
}

// The script fetches from a server in this process, so it runs in a child (async, never spawnSync).
function runScript(origin: string, dist: string, extraEnv: Record<string, string> = {}) {
  return new Promise<{ status: number | null; ms: number }>(resolve => {
    const started = Date.now();
    const child = spawn(process.execPath, [SCRIPT, dist], { env: { ...process.env, SITE_ORIGIN: origin, ...extraEnv }, stdio: 'ignore' });
    child.on('close', status => resolve({ status, ms: Date.now() - started }));
  });
}

function freshDist() {
  const dist = mkdtempSync(join(tmpdir(), 'carry-over-'));
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'assets', 'index-NEW12345.js'), 'new');
  return dist;
}

test('asset names from the live history must be plain file names', () => {
  for (const ok of ['index-MHPdATBV.js', 'CreatorPortal-Yso3_1gl.js', 'font~x.woff2']) assert.equal(isSafeAssetName(ok), true, ok);
  for (const bad of ['../server.cjs', '..', 'a/../../b.js', 'sub/x.js', '.env', 'x\\y.js', '', 'a b.js', 42, null]) {
    assert.equal(isSafeAssetName(bad), false, String(bad));
  }
  assert.equal(spawnSync(process.execPath, ['--check', SCRIPT]).status, 0);
});

test('hostile history keys are never fetched or written outside dist/assets', async () => {
  const requested: string[] = [];
  const { server, origin } = await listen((req, res) => {
    requested.push(req.url || '');
    if (req.url === '/') return res.end('<script src="/assets/index-OLD12345.js"></script>');
    if (req.url === '/asset-history.json') {
      return res.end(JSON.stringify({ '../../escape.js': new Date().toISOString(), '..%2Fescape.js': new Date().toISOString(), 'old-KEEP1234.css': new Date().toISOString() }));
    }
    if (req.url === '/assets/index-OLD12345.js' || req.url === '/assets/old-KEEP1234.css') return res.end('old');
    res.statusCode = 404; res.end();
  });
  const dist = freshDist();
  try {
    const run = await runScript(origin, dist);
    assert.equal(run.status, 0);
    assert.deepEqual(readdirSync(join(dist, 'assets')).sort(), ['index-NEW12345.js', 'index-OLD12345.js', 'old-KEEP1234.css']);
    assert.equal(existsSync(join(dist, '..', 'escape.js')), false);
    assert.ok(!requested.some(u => u.includes('escape')), `fetched ${requested.join(', ')}`);
    const history = JSON.parse(readFileSync(join(dist, 'asset-history.json'), 'utf8'));
    assert.deepEqual(Object.keys(history).sort(), ['index-OLD12345.js', 'old-KEEP1234.css']);
  } finally {
    server.closeAllConnections(); server.close(); rmSync(dist, { recursive: true, force: true });
  }
});

test('a hanging site cannot hold the build: the deadline stops the walk and the script exits 0', async () => {
  const { server, origin } = await listen((req, res) => {
    if (req.url === '/') return res.end('<script src="/assets/a-HANG1234.js"></script><script src="/assets/b-HANG1234.js"></script>');
    if (req.url === '/asset-history.json') return res.end('{}');
    // Never answers an asset request.
  });
  const dist = freshDist();
  try {
    const run = await runScript(origin, dist, { CARRY_OVER_DEADLINE_MS: '1500' });
    assert.equal(run.status, 0);
    assert.ok(run.ms < 8_000, `took ${run.ms} ms`);
    assert.deepEqual(readdirSync(join(dist, 'assets')), ['index-NEW12345.js'], 'the new build is left as it was');
  } finally {
    server.closeAllConnections(); server.close(); rmSync(dist, { recursive: true, force: true });
  }
});
