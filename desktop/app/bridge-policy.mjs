const readablePaths = new Set(['/health', '/observations', '/integrations/browser/status', '/integrations/huawei/status', '/integrations/huawei/connect', '/integrations/huawei/workouts']);

export const DESKTOP_CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.basemaps.cartocdn.com https://basemaps.cartocdn.com",
  "font-src 'self' data: https://*.basemaps.cartocdn.com https://tiles.basemaps.cartocdn.com",
  "connect-src 'self' http://127.0.0.1:43123 https://basemaps.cartocdn.com https://*.basemaps.cartocdn.com https://tiles.basemaps.cartocdn.com",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
].join('; ');

export function validateCollectorReadPath(input) {
  if (typeof input !== 'string' || !input.startsWith('/') || input.startsWith('//') || input.length > 512) throw new Error('Invalid collector request.');
  const url = new URL(input, 'http://127.0.0.1:43123');
  if (url.origin !== 'http://127.0.0.1:43123' || !readablePaths.has(url.pathname)) throw new Error('Collector endpoint is not available through this bridge.');
  return `${url.pathname}${url.search}`;
}

export function isTrustedRendererUrl(input, desktopUrl) {
  try { return new URL(input).origin === new URL(desktopUrl).origin; } catch { return false; }
}

/**
 * Only permit strict https:// URLs when opening external links from Electron.
 * Blocks plain http://, file://, javascript:, cmd:, and custom protocol handlers.
 */
export function isSafeExternalUrl(input) {
  if (typeof input !== 'string' || input.length > 2048) return false;
  try {
    const parsed = new URL(input);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function validateRepositorySnapshot(state) {
  if (!state || typeof state !== 'object' || !Number.isInteger(state.schemaVersion) || state.schemaVersion < 1) throw new Error('Invalid repository schema.');
  for (const field of ['days', 'observations', 'corrections', 'collectorStatuses', 'devices', 'collectors', 'activityRules', 'locationSegments']) {
    if (!Array.isArray(state[field])) throw new Error(`Invalid repository field: ${field}.`);
  }
  if (Buffer.byteLength(JSON.stringify(state), 'utf8') > 64 * 1024 * 1024) throw new Error('Repository snapshot exceeds the safe write size.');
}
