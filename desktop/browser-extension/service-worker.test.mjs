import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

async function runtime(currentSession, options = {}) {
  const { idleState = 'active', tab = { url: 'https://example.com/', active: true, audible: false } } = options;
  const data = { currentSession, pendingSessions: [] };
  const noopEvent = { addListener() {} };
  const context = vm.createContext({ Date, URL, crypto: { randomUUID: () => 'test-install' }, navigator: { userAgent: 'Chrome/1' }, chrome: {
    runtime: { onInstalled: noopEvent, onStartup: noopEvent, onMessage: noopEvent },
    alarms: { create() {}, onAlarm: noopEvent }, idle: { setDetectionInterval() {}, onStateChanged: noopEvent, queryState: async () => idleState },
    tabs: { onActivated: noopEvent, onUpdated: noopEvent, query: async () => [tab] },
    windows: { onFocusChanged: noopEvent, getLastFocused: async () => ({ id: 1, focused: true }) },
    storage: { local: { get: async (keys) => Object.fromEntries(keys.map((key) => [key, data[key]])), set: async (value) => Object.assign(data, value), remove: async (keys) => keys.forEach((key) => delete data[key]) } },
  } });
  vm.runInContext(await readFile(new URL('./service-worker.js', import.meta.url), 'utf8'), context);
  return { data, refresh: () => vm.runInContext('refresh(true)', context) };
}

test('a suspended extension cannot charge an overnight gap to an open tab', async () => {
  const start = new Date(Date.now() - 12 * 3600_000).toISOString();
  const lastConfirmedAt = new Date(Date.parse(start) + 20_000).toISOString();
  const instance = await runtime({ domain: 'example.com', startedAt: start, lastConfirmedAt });
  await instance.refresh();
  assert.equal(instance.data.pendingSessions.length, 1);
  assert.equal(instance.data.pendingSessions[0].endedAt, lastConfirmedAt);
  assert.ok(Date.parse(instance.data.currentSession.startedAt) > Date.parse(lastConfirmedAt));
});

test('a legacy unconfirmed open tab is discarded rather than backfilled', async () => {
  const start = new Date(Date.now() - 12 * 3600_000).toISOString();
  const instance = await runtime({ domain: 'example.com', startedAt: start });
  await instance.refresh();
  assert.equal(instance.data.pendingSessions.length, 0);
});

test('an audible foreground tab stays attributed while idle without mouse/keyboard input', async () => {
  const instance = await runtime(null, {
    idleState: 'idle',
    tab: { url: 'https://www.youtube.com/watch?v=123', active: true, audible: true },
  });
  await instance.refresh();
  assert.equal(instance.data.currentSession?.domain, 'youtube.com');
  assert.equal(instance.data.currentSession?.audible, true);
});

test('a silent idle tab or locked screen stops attributing browser time', async () => {
  const silentIdle = await runtime(null, {
    idleState: 'idle',
    tab: { url: 'https://www.youtube.com/', active: true, audible: false },
  });
  await silentIdle.refresh();
  assert.equal(silentIdle.data.currentSession, null);

  const lockedAudible = await runtime(null, {
    idleState: 'locked',
    tab: { url: 'https://www.youtube.com/watch?v=123', active: true, audible: true },
  });
  await lockedAudible.refresh();
  assert.equal(lockedAudible.data.currentSession, null);
});
