import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { DesktopSessionizer } from './sessionizer.mjs';
import { loadOrCreateDesktopIdentity } from './device-identity.mjs';
import { HuaweiHealthConnector } from '../connectors/huawei-health/huawei-health.mjs';
import { HuaweiHealthSessionStore } from '../connectors/huawei-health/encrypted-session-store.mjs';
import { appendEncryptedObservation, atomicWriteObservationStore, loadEncryptedObservations, parseEncryptionKey, rewriteEncryptedObservations } from './encrypted-observation-store.mjs';
import { BrowserPairing } from './browser-pairing.mjs';
import { COLLECTOR_SECURITY_HEADERS, createAttemptRateLimiter, isAllowedHostHeader } from './collector-security.mjs';

const collectorDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.resolve(collectorDirectory, '..', '..');
const options = parseOptions(process.argv.slice(2));
const dataDirectory = options.dataDirectory
  ? path.resolve(options.dataDirectory)
  : path.join(projectDirectory, 'desktop', 'data');
const observationPath = path.join(dataDirectory, 'observations.ndjson');
const encryptedObservationPath = path.join(dataDirectory, 'observations.atira');
const browserPairingPath = path.join(dataDirectory, 'browser-pairing.atira');
const huaweiSessionPath = path.join(dataDirectory, 'huawei-health-session.atira');
const encryptionKey = parseEncryptionKey(process.env.ATIRA_COLLECTOR_ENCRYPTION_KEY);
const pidPath = path.join(dataDirectory, 'collector.pid');
const samplerPath = path.join(collectorDirectory, 'windows-sampler.ps1');
const allowedOrigins = new Set(['http://localhost:8081', 'http://127.0.0.1:8081', 'http://127.0.0.1:43124']);
const observations = [];
const startedAt = new Date().toISOString();
let worker = null;
let stopping = false;
let samplerRestartTimer = null;
let samplerRestartAttempts = 0;
let storageQueue = Promise.resolve();
let storageError = null;
let damagedRecordCount = 0;

await mkdir(dataDirectory, { recursive: true });
const huaweiSessionStore = encryptionKey ? new HuaweiHealthSessionStore({ filePath: huaweiSessionPath, encryptionKey }) : null;
const huaweiHealth = new HuaweiHealthConnector(process.env, { sessionStore: huaweiSessionStore });
await huaweiHealth.initialize();
const identity = await loadOrCreateDesktopIdentity(dataDirectory);
const browserPairing = new BrowserPairing({ filePath: browserPairingPath, encryptionKey });
await browserPairing.load();
const pairingRateLimiter = createAttemptRateLimiter({ maxAttempts: 5, windowMs: 5 * 60_000 });
const sessionizer = new DesktopSessionizer({ observationNamespace: identity.device.id, maximumGapSeconds: Math.max(30, options.intervalMilliseconds / 1000 * 3) });
await loadObservations();
await writeFile(pidPath, String(process.pid), 'utf8');

const server = createServer((request, response) => {
  for (const [header, value] of Object.entries(COLLECTOR_SECURITY_HEADERS)) {
    response.setHeader(header, value);
  }
  if (!isAllowedHostHeader(request.headers.host, options.port)) {
    sendJson(response, 403, { error: 'Host header is not allowed.' });
    return;
  }
  const origin = request.headers.origin;
  const extensionOrigin = isExtensionOrigin(origin);
  if (origin && !allowedOrigins.has(origin) && !extensionOrigin) {
    sendJson(response, 403, { error: 'Origin is not allowed.' });
    return;
  }
  if (origin) {
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Vary', 'Origin');
  }
  const url = new URL(request.url ?? '/', `http://127.0.0.1:${options.port}`);
  if (request.method === 'OPTIONS') {
    response.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' });
    response.end();
    return;
  }
  if (request.method === 'POST' && url.pathname === '/control/stop') {
    if (!hasControlAuthorization(request)) {
      sendJson(response, 403, { error: 'Invalid collector control token.' });
      return;
    }
    sendJson(response, 202, { stopping: true });
    setImmediate(() => void stop(0));
    return;
  }
  if (request.method === 'POST' && url.pathname === '/control/delete') {
    if (!hasControlAuthorization(request)) {
      sendJson(response, 403, { error: 'Invalid collector control token.' });
      return;
    }
    void readRequestJson(request)
      .then(async ({ range }) => {
        if (!['7d', '30d', 'all'].includes(range)) throw new Error('Unsupported deletion range.');
        const cutoff = range === 'all' ? Number.POSITIVE_INFINITY : Date.now() - (range === '7d' ? 7 : 30) * 86_400_000;
        const deleted = await queueStorage(async () => {
          const retained = observations.filter((item) => range !== 'all' && Date.parse(item.startedAt) < cutoff);
          const count = observations.length - retained.length;
          await rewriteObservationStore(retained);
          observations.splice(0, observations.length, ...retained);
          // Drop the open checkpoint too: it may contain activity just deleted.
          sessionizer.flush();
          return count;
        });
        sendJson(response, 200, { deleted });
      })
      .catch((error) => sendJson(response, 400, { error: error instanceof Error ? error.message : String(error) }));
    return;
  }
  if (request.method === 'POST' && url.pathname === '/control/browser-pairing-code') {
    if (!hasControlAuthorization(request)) return sendJson(response, 403, { error: 'Invalid collector control token.' });
    sendJson(response, 200, browserPairing.createCode());
    return;
  }
  if (request.method === 'POST' && url.pathname === '/control/browser-unpair') {
    if (!hasControlAuthorization(request)) return sendJson(response, 403, { error: 'Invalid collector control token.' });
    void browserPairing.unpair().then(() => sendJson(response, 200, browserPairing.status()))
      .catch((error) => sendJson(response, 500, { error: error instanceof Error ? error.message : String(error) }));
    return;
  }
  if (request.method === 'POST' && url.pathname === '/control/huawei-disconnect') {
    if (!hasControlAuthorization(request)) return sendJson(response, 403, { error: 'Invalid collector control token.' });
    void huaweiHealth.disconnect().then((status) => sendJson(response, 200, status))
      .catch((error) => sendJson(response, 500, { error: error instanceof Error ? error.message : String(error) }));
    return;
  }
  if (request.method === 'POST' && url.pathname === '/integrations/browser/pair') {
    if (!extensionOrigin) return sendJson(response, 403, { error: 'Pairing is available only to a browser extension.' });
    if (pairingRateLimiter.isBlocked()) return sendJson(response, 429, { error: 'Too many pairing attempts. Wait a few minutes and generate a new code.' });
    void readRequestJson(request).then(async ({ code, extensionInstallId, browser }) => {
      const token = await browserPairing.pair(String(code ?? ''), String(extensionInstallId ?? ''), String(browser ?? 'other'));
      pairingRateLimiter.reset();
      sendJson(response, 200, { token, status: browserPairing.status() });
    }).catch((error) => {
      pairingRateLimiter.recordFailure();
      sendJson(response, 403, { error: error instanceof Error ? error.message : String(error) });
    });
    return;
  }
  if (request.method === 'POST' && url.pathname === '/integrations/browser/observations') {
    if (!extensionOrigin) return sendJson(response, 403, { error: 'Browser observations require an extension origin.' });
    const suppliedToken = request.headers.authorization?.replace(/^Bearer\s+/i, '');
    const pairedClient = browserPairing.clientForToken(suppliedToken);
    if (!pairedClient) return sendJson(response, 403, { error: 'The browser extension is not paired.' });
    void readRequestJson(request).then(async ({ sessions }) => {
      const items = Array.isArray(sessions) ? sessions.slice(0, 250) : [];
      let accepted = 0;
      let latest = null;
      for (const item of items) {
        const observation = browserObservation(item, pairedClient.browser, pairedClient.extensionInstallId);
        if (!observation) continue;
        await persistObservation(observation);
        accepted += 1;
        latest = observation.endedAt;
      }
      if (latest) await browserPairing.markObserved(latest, suppliedToken);
      sendJson(response, 200, { accepted });
    }).catch((error) => sendJson(response, 400, { error: error instanceof Error ? error.message : String(error) }));
    return;
  }
  if (request.method !== 'GET') {
    sendJson(response, 405, { error: 'This companion API is read-only.' });
    return;
  }

  const developmentRead = (!options.controlToken || options.allowDevBrowser) && ['http://localhost:8081', 'http://127.0.0.1:8081'].includes(origin);
  if (url.pathname !== '/oauth/huawei/callback' && !hasControlAuthorization(request) && !developmentRead) {
    if (url.pathname === '/health') return sendJson(response, 200, { running: true, authenticationRequired: true });
    return sendJson(response, 403, { error: 'Authenticated desktop access is required.' });
  }

  if (url.pathname === '/health') {
    sendJson(response, 200, {
      running: true,
      platform: 'windows',
      device: identity.device,
      collector: identity.collector,
      startedAt,
      samplingIntervalMs: options.intervalMilliseconds,
      idleThresholdSeconds: options.idleThresholdSeconds,
      completedObservationCount: observations.length,
      samplerRunning: Boolean(worker && !worker.killed),
      currentSession: sessionizer.snapshot(),
      privacy: {
        windowTitles: options.includeWindowTitles,
        screenshots: false,
        keystrokes: false,
        documentContents: false,
        urls: false,
      },
      storage: {
        scope: 'device-local',
        protection: encryptionKey ? 'windows-dpapi-keyed-aes-256-gcm' : 'development-plaintext',
        lastError: storageError,
        damagedRecordCount,
      },
    });
    return;
  }
  if (url.pathname === '/observations') {
    const requestedLimit = Number(url.searchParams.get('limit') ?? 1000);
    const limit = Math.max(1, Math.min(2000, Number.isFinite(requestedLimit) ? Math.floor(requestedLimit) : 1000));
    const requestedCursor = Number(url.searchParams.get('cursor') ?? 0);
    const cursor = Math.max(0, Number.isFinite(requestedCursor) ? Math.floor(requestedCursor) : 0);
    const after = Date.parse(url.searchParams.get('after') ?? '');
    const eligible = Number.isFinite(after)
      ? observations.filter((item) => Date.parse(item.capturedAt) > after)
      : observations;
    const page = eligible.slice(cursor, cursor + limit);
    const nextCursor = cursor + page.length < eligible.length ? cursor + page.length : null;
    sendJson(response, 200, { device: identity.device, collector: identity.collector, observations: page, nextCursor, total: eligible.length });
    return;
  }
  if (url.pathname === '/integrations/huawei/status') {
    sendJson(response, 200, huaweiHealth.status());
    return;
  }
  if (url.pathname === '/integrations/browser/status') {
    sendJson(response, 200, browserPairing.status());
    return;
  }
  if (url.pathname === '/integrations/huawei/connect') {
    try {
      sendJson(response, 200, { authorizationUrl: huaweiHealth.authorizationUrl() });
    } catch (error) {
      sendJson(response, 409, { error: error instanceof Error ? error.message : String(error) });
    }
    return;
  }
  if (url.pathname === '/integrations/huawei/workouts') {
    void huaweiHealth.workoutObservations(Number(url.searchParams.get('days') ?? 7))
      .then((items) => sendJson(response, 200, { observations: items }))
      .catch((error) => sendJson(response, 409, { error: error instanceof Error ? error.message : String(error) }));
    return;
  }
  if (url.pathname === '/oauth/huawei/callback') {
    void huaweiHealth.acceptAuthorizationCallback(url.searchParams)
      .then(() => sendHtml(response, 200, '<h1>HUAWEI Health connected</h1><p>You can close this window and return to ATIRA.</p>'))
      .catch((error) => sendHtml(response, 400, `<h1>Connection failed</h1><p>${escapeHtml(error instanceof Error ? error.message : String(error))}</p>`));
    return;
  }
  sendJson(response, 404, { error: 'Not found.' });
});

server.on('error', async (error) => {
  console.error(`[ATIRA desktop] ${error.message}`);
  await stop(1);
});

server.listen(options.port, '127.0.0.1', () => {
  console.log(`[ATIRA desktop] Local companion ready at http://127.0.0.1:${options.port}`);
  console.log(`[ATIRA desktop] Window titles: ${options.includeWindowTitles ? 'enabled by explicit opt-in' : 'off'}`);
  console.log('[ATIRA desktop] Press Ctrl+C to stop and close the current session.');
  if (!options.serveOnly) startSampler();
});

process.on('SIGINT', () => void stop(0));
process.on('SIGTERM', () => void stop(0));

function startSampler() {
  if (stopping || worker) return;
  if (samplerRestartTimer) {
    clearTimeout(samplerRestartTimer);
    samplerRestartTimer = null;
  }
  const samplerArguments = [
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', samplerPath,
    '-IntervalMilliseconds', String(options.intervalMilliseconds),
    '-IdleThresholdSeconds', String(options.idleThresholdSeconds),
  ];
  if (options.includeWindowTitles) samplerArguments.push('-IncludeWindowTitles');
  if (options.maxSamples > 0) samplerArguments.push('-MaxSamples', String(options.maxSamples));
  worker = spawn('powershell.exe', samplerArguments, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const launchedAt = Date.now();
  const lines = createInterface({ input: worker.stdout });
  lines.on('line', (line) => {
    try {
      const completed = sessionizer.push(JSON.parse(line));
      if (completed) void persistObservation(completed).catch(reportStorageFailure);
    } catch (error) {
      console.error(`[ATIRA desktop] Ignored an invalid sampler message: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
  worker.stderr.on('data', (data) => console.error(`[ATIRA desktop sampler] ${String(data).trim()}`));
  worker.on('exit', (code) => {
    worker = null;
    if (!stopping) {
      const completed = sessionizer.flush();
      void (async () => {
        if (completed) await persistObservation(completed);
        console.log(`[ATIRA desktop] Sampler stopped${code == null ? '' : ` with code ${code}`}.`);
        if (options.maxSamples > 0) await stop(code ?? 0);
        else {
          samplerRestartAttempts = Date.now() - launchedAt > 60_000 ? 0 : samplerRestartAttempts + 1;
          const delay = Math.min(30_000, 1_000 * (2 ** Math.min(samplerRestartAttempts, 5)));
          samplerRestartTimer = setTimeout(() => {
            samplerRestartTimer = null;
            startSampler();
          }, delay);
        }
      })().catch(reportStorageFailure);
    }
  });
}

async function persistObservation(observation) {
  observation = attachIdentity(observation);
  if (observation.endedAt <= observation.startedAt) return;
  return queueStorage(async () => {
    if (observations.some((item) => item.id === observation.id)) return;
    if (encryptionKey) await appendEncryptedObservation(encryptedObservationPath, observation, encryptionKey);
    else await appendFile(observationPath, `${JSON.stringify(observation)}\n`, 'utf8');
    // Expose only committed records to the importer.
    observations.push(observation);
  });
}

function queueStorage(operation) {
  const pending = storageQueue.then(operation);
  storageQueue = pending.then(() => { storageError = null; }, reportStorageFailure);
  return pending;
}

function reportStorageFailure(error) {
  storageError = error instanceof Error ? error.message : String(error);
  console.error(`[ATIRA desktop] Storage failure: ${storageError}`);
}

async function loadObservations() {
  let importedLegacy = false;
  if (encryptionKey) {
    try {
      const encrypted = await loadEncryptedObservations(encryptedObservationPath, encryptionKey, () => { damagedRecordCount += 1; });
      for (const observation of encrypted) if (isStoredDesktopObservation(observation)) observations.push(attachIdentity(observation));
    } catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error;
    }
  }
  try {
    const contents = await readFile(observationPath, 'utf8');
    importedLegacy = true;
    for (const line of contents.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const observation = JSON.parse(line);
        if (isStoredDesktopObservation(observation) && !observations.some((item) => item.id === observation.id)) observations.push(attachIdentity(observation));
      } catch {
        // A damaged line is isolated; later valid observations remain readable.
      }
    }
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error;
  }
  if (encryptionKey && importedLegacy) {
    if (damagedRecordCount > 0) throw new Error('Encrypted journal contains damaged records. Preserve it for recovery before importing legacy data.');
    await rewriteEncryptedObservations(encryptedObservationPath, observations, encryptionKey);
    await rm(observationPath, { force: true });
  }
}

async function rewriteObservationStore(records = observations) {
  if (encryptionKey) await rewriteEncryptedObservations(encryptedObservationPath, records, encryptionKey);
  else await atomicWriteObservationStore(observationPath, records.map((item) => JSON.stringify(item)).join('\n') + (records.length ? '\n' : ''));
}

function attachIdentity(observation) {
  return {
    ...observation,
    deviceId: identity.device.id,
    collectorId: identity.collector.id,
  };
}

function browserObservation(item, browser, extensionInstallId) {
  const domain = typeof item?.domain === 'string' ? item.domain.trim().toLowerCase().replace(/^www\./, '') : '';
  const started = Date.parse(item?.startedAt);
  const ended = Date.parse(item?.endedAt);
  if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,62})\.)+[a-z]{2,63}$/.test(domain)) return null;
  if (!Number.isFinite(started) || !Number.isFinite(ended) || ended <= started || ended - started > 90_000 || ended > Date.now() + 60_000) return null;
  return attachIdentity({
    id: `browser-${createHash('sha256').update(`${extensionInstallId}|${browser}|${domain}|${started}|${ended}`).digest('hex').slice(0, 24)}`,
    source: 'desktop',
    kind: 'browser_foreground',
    startedAt: new Date(started).toISOString(),
    endedAt: new Date(ended).toISOString(),
    capturedAt: new Date().toISOString(),
    quality: 0.94,
    payload: {
      application: browserApplication(browser),
      browser,
      domain,
      activityState: 'active',
      audible: Boolean(item?.audible),
      privacyLevel: 'domain_only',
    },
  });
}

function isStoredDesktopObservation(observation) {
  return observation?.source === 'desktop' && ['desktop_foreground', 'browser_foreground'].includes(observation?.kind);
}

function isExtensionOrigin(origin) {
  return typeof origin === 'string' && /^(?:chrome-extension|moz-extension|safari-web-extension):\/\/[a-z0-9-]{16,64}$/i.test(origin);
}

function browserApplication(browser) {
  return { chrome: 'chrome', edge: 'msedge', brave: 'brave', opera: 'opera', firefox: 'firefox', safari: 'safari' }[browser] ?? 'browser';
}

function hasControlAuthorization(request) {
  if (!options.controlToken) return false;
  const suppliedToken = request.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!suppliedToken) return false;
  const expected = Buffer.from(options.controlToken, 'utf8');
  const supplied = Buffer.from(suppliedToken, 'utf8');
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

async function stop(exitCode) {
  if (stopping) return;
  stopping = true;
  if (samplerRestartTimer) clearTimeout(samplerRestartTimer);
  if (worker && !worker.killed) worker.kill();
  const completed = sessionizer.flush();
  if (completed) await persistObservation(completed);
  await storageQueue;
  await new Promise((resolve) => server.close(resolve));
  await rm(pidPath, { force: true });
  process.exit(exitCode);
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

function sendHtml(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>ATIRA</title></head><body style="font-family:system-ui;padding:40px;max-width:620px">${body}</body></html>`);
}

async function readRequestJson(request) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 1024 * 1024) throw new Error('Request body is too large.');
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks).toString('utf8');
  return body ? JSON.parse(body) : {};
}

function escapeHtml(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}

function parseOptions(argumentsList) {
  const optionValue = (name, fallback) => {
    const index = argumentsList.indexOf(name);
    return index >= 0 && argumentsList[index + 1] ? Number(argumentsList[index + 1]) : fallback;
  };
  return {
    port: optionValue('--port', 43123),
    intervalMilliseconds: Math.max(500, optionValue('--interval', 5000)),
    idleThresholdSeconds: Math.max(30, optionValue('--idle-threshold', 300)),
    maxSamples: Math.max(0, optionValue('--max-samples', 0)),
    includeWindowTitles: argumentsList.includes('--include-window-titles'),
    serveOnly: argumentsList.includes('--serve-only'),
    allowDevBrowser: argumentsList.includes('--allow-dev-browser'),
    dataDirectory: stringOptionValue(argumentsList, '--data-dir'),
    controlToken: stringOptionValue(argumentsList, '--control-token'),
  };
}

function stringOptionValue(argumentsList, name) {
  const index = argumentsList.indexOf(name);
  return index >= 0 && argumentsList[index + 1] ? argumentsList[index + 1] : null;
}
