import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('production API keeps history private and browser retries idempotent', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'atira-api-test-'));
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const token = 'test-only-owner-token';
  const worker = spawn(process.execPath, ['desktop/collector/collector.mjs', '--serve-only', '--port', String(port), '--data-dir', directory, '--control-token', token], {
    env: { ...process.env, ATIRA_COLLECTOR_ENCRYPTION_KEY: 'ab'.repeat(32) }, windowsHide: true, stdio: 'ignore',
  });
  const base = `http://127.0.0.1:${port}`;
  const owner = { Authorization: `Bearer ${token}` };
  try {
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      try { ready = (await fetch(`${base}/health`)).ok; } catch { /* wait for bind */ }
      if (ready) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(ready, true);
    assert.deepEqual(await (await fetch(`${base}/health`)).json(), { running: true, authenticationRequired: true });
    for (const pathname of ['/observations', '/integrations/huawei/status', '/integrations/huawei/connect']) {
      assert.equal((await fetch(`${base}${pathname}`)).status, 403);
      assert.equal((await fetch(`${base}${pathname}`, { headers: { Origin: 'http://localhost:8081' } })).status, 403);
      assert.equal((await fetch(`${base}${pathname}`, { headers: { Origin: 'chrome-extension://' + 'a'.repeat(32) } })).status, 403);
    }
    const code = await (await fetch(`${base}/control/browser-pairing-code`, { method: 'POST', headers: owner })).json();
    const extensionOrigin = 'chrome-extension://' + 'a'.repeat(32);
    const pair = await (await fetch(`${base}/integrations/browser/pair`, { method: 'POST', headers: { Origin: extensionOrigin, 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code.code, extensionInstallId: 'test-install', browser: 'chrome' }) })).json();
    assert.equal(typeof pair.token, 'string');
    const endedAt = new Date(Date.now() - 1000).toISOString();
    const startedAt = new Date(Date.parse(endedAt) - 60_000).toISOString();
    const upload = () => fetch(`${base}/integrations/browser/observations`, { method: 'POST', headers: { Origin: extensionOrigin, Authorization: `Bearer ${pair.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ sessions: [{ domain: 'docs.google.com', startedAt, endedAt }] }) });
    assert.equal((await upload()).status, 200);
    assert.equal((await upload()).status, 200);
    const history = await (await fetch(`${base}/observations`, { headers: owner })).json();
    assert.equal(history.observations.length, 1);
    assert.equal(history.observations[0].payload.domain, 'docs.google.com');
    assert.equal((await fetch(`${base}/observations`, { headers: { Authorization: `Bearer ${pair.token}`, Origin: extensionOrigin } })).status, 403);
    assert.equal((await fetch(`${base}/control/delete`, { method: 'POST', headers: { ...owner, 'Content-Type': 'application/json' }, body: JSON.stringify({ range: 'all' }) })).status, 200);
    assert.equal((await (await fetch(`${base}/observations`, { headers: owner })).json()).observations.length, 0);
  } finally {
    try { await fetch(`${base}/control/stop`, { method: 'POST', headers: owner }); } catch { /* test process may have exited */ }
    if (worker.exitCode == null) await Promise.race([new Promise((resolve) => worker.once('exit', resolve)), new Promise((resolve) => setTimeout(resolve, 2000))]);
    if (worker.exitCode == null) worker.kill();
    // This path was created solely for this test, never the user's collector.
    await rm(directory, { recursive: true, force: true });
  }
});
