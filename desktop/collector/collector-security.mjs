/**
 * Pure security guards for the local Windows companion HTTP server (127.0.0.1:43123).
 *
 * Defends against:
 *   1. DNS rebinding attacks (strict Host header allowlist)
 *   2. Pairing code brute-forcing (sliding-window failed-attempt limiter)
 *   3. MIME sniffing, framing, and referrer leakage (hardened response headers)
 */

export const COLLECTOR_SECURITY_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
});

/**
 * Only permit exact loopback Host headers matching the bound port.
 * Rejects DNS rebinding domains such as `evil.com:43123` or `127.0.0.1.evil.com:43123`.
 */
export function isAllowedHostHeader(hostHeader, port) {
  if (typeof hostHeader !== 'string') return false;
  const normalized = hostHeader.trim().toLowerCase();
  if (!normalized) return false;
  const p = String(port);
  return (
    normalized === `127.0.0.1:${p}`
    || normalized === `localhost:${p}`
    || normalized === `[::1]:${p}`
  );
}

/**
 * Sliding-window failed-attempt rate limiter for sensitive local endpoints
 * such as browser pairing code redemption.
 */
export function createAttemptRateLimiter({ maxAttempts = 5, windowMs = 5 * 60_000 } = {}) {
  const failures = [];
  const prune = (now) => {
    const cutoff = now - windowMs;
    while (failures.length > 0 && failures[0] < cutoff) failures.shift();
  };
  return {
    isBlocked(now = Date.now()) {
      prune(now);
      return failures.length >= maxAttempts;
    },
    recordFailure(now = Date.now()) {
      prune(now);
      failures.push(now);
      return failures.length;
    },
    reset() {
      failures.length = 0;
    },
    remaining(now = Date.now()) {
      prune(now);
      return Math.max(0, maxAttempts - failures.length);
    },
  };
}
