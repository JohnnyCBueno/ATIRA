import assert from 'node:assert/strict';
import test from 'node:test';
import { DESKTOP_CONTENT_SECURITY_POLICY, isSafeExternalUrl, isTrustedRendererUrl, validateCollectorReadPath, validateRepositorySnapshot } from './bridge-policy.mjs';

test('collector bridge only permits named local read endpoints', () => {
  assert.equal(validateCollectorReadPath('/observations?limit=100'), '/observations?limit=100');
  for (const path of ['https://evil.invalid/', '//evil.invalid/health', '/control/delete', '/oauth/huawei/callback', '/unknown']) assert.throws(() => validateCollectorReadPath(path));
});
test('renderer trust is exact-origin, not prefix matching', () => {
  const desktop = 'http://127.0.0.1:43124';
  assert.equal(isTrustedRendererUrl(`${desktop}/`, desktop), true);
  for (const url of ['http://127.0.0.1:43124@evil.invalid/', 'http://127.0.0.1:43123/', 'https://evil.invalid/', 'about:blank']) assert.equal(isTrustedRendererUrl(url, desktop), false);
});
test('repository bridge rejects malformed snapshots', () => {
  const valid = { schemaVersion: 8, days: [], observations: [], corrections: [], collectorStatuses: [], devices: [], collectors: [], activityRules: [], locationSegments: [] };
  assert.doesNotThrow(() => validateRepositorySnapshot(valid));
  assert.throws(() => validateRepositorySnapshot(null));
  assert.throws(() => validateRepositorySnapshot({ ...valid, observations: 'not-an-array' }));
});
test('desktop static server CSP blocks external scripts and framing', () => {
  assert.match(DESKTOP_CONTENT_SECURITY_POLICY, /default-src 'self'/);
  assert.match(DESKTOP_CONTENT_SECURITY_POLICY, /script-src 'self'/);
  assert.match(DESKTOP_CONTENT_SECURITY_POLICY, /frame-ancestors 'none'/);
  assert.match(DESKTOP_CONTENT_SECURITY_POLICY, /object-src 'none'/);
});
test('external shell links only allow strict https URLs', () => {
  assert.equal(isSafeExternalUrl('https://docs.expo.dev/'), true);
  for (const bad of ['http://example.com', 'file:///C:/Windows/win.ini', 'javascript:alert(1)', 'cmd:///c calc', '']) {
    assert.equal(isSafeExternalUrl(bad), false);
  }
});
