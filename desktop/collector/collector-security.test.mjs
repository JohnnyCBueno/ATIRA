import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COLLECTOR_SECURITY_HEADERS,
  createAttemptRateLimiter,
  isAllowedHostHeader,
} from './collector-security.mjs';

test('Host header allowlist blocks DNS rebinding and mismatched ports', () => {
  assert.equal(isAllowedHostHeader('127.0.0.1:43123', 43123), true);
  assert.equal(isAllowedHostHeader('localhost:43123', 43123), true);
  assert.equal(isAllowedHostHeader('LOCALHOST:43123', 43123), true);
  assert.equal(isAllowedHostHeader('[::1]:43123', 43123), true);

  for (const host of [
    '',
    null,
    undefined,
    'evil.com:43123',
    '127.0.0.1.evil.com:43123',
    'localhost.evil.com:43123',
    '127.0.0.1:8081',
    '127.0.0.1',
    'localhost',
  ]) {
    assert.equal(isAllowedHostHeader(host, 43123), false, `expected ${String(host)} to be rejected`);
  }
});

test('pairing attempt limiter throttles brute force and resets cleanly after window or success', () => {
  const limiter = createAttemptRateLimiter({ maxAttempts: 3, windowMs: 60_000 });
  const t0 = 1_700_000_000_000;
  assert.equal(limiter.isBlocked(t0), false);
  limiter.recordFailure(t0);
  limiter.recordFailure(t0 + 1000);
  assert.equal(limiter.isBlocked(t0 + 2000), false);
  limiter.recordFailure(t0 + 2000);
  assert.equal(limiter.isBlocked(t0 + 3000), true);
  assert.equal(limiter.remaining(t0 + 3000), 0);

  // Window expires cleanly
  assert.equal(limiter.isBlocked(t0 + 65_000), false);
  assert.equal(limiter.remaining(t0 + 65_000), 3);

  // Explicit reset on success clears prior failures
  limiter.recordFailure(t0 + 66_000);
  limiter.recordFailure(t0 + 67_000);
  limiter.recordFailure(t0 + 68_000);
  assert.equal(limiter.isBlocked(t0 + 68_500), true);
  limiter.reset();
  assert.equal(limiter.isBlocked(t0 + 68_600), false);
});

test('collector security headers prevent sniffing, framing, caching, and referrer leaks', () => {
  assert.equal(COLLECTOR_SECURITY_HEADERS['Cache-Control'], 'no-store');
  assert.equal(COLLECTOR_SECURITY_HEADERS['X-Content-Type-Options'], 'nosniff');
  assert.equal(COLLECTOR_SECURITY_HEADERS['X-Frame-Options'], 'DENY');
  assert.equal(COLLECTOR_SECURITY_HEADERS['Referrer-Policy'], 'no-referrer');
});
