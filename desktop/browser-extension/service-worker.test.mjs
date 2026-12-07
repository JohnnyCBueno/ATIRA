import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

async function runtime(currentSession) {
  const data = { currentSession, pendingSessions: [] };
  const noopEvent = { addListener() {} };
  const context = vm.createContext({ Date, URL, crypto: { randomUUID: () => 'test-install' }, navigator: { userAgent: 'Chrome/1' }, chrome: {
    runtime: { onInstalled: noopEvent, onStartup: noopEvent, onMessage: noopEvent },
    alarms: { create() {}, onAlarm: noopEvent }, idle: { setDetectionInterval() {}, onStateChanged: noopEvent, queryState: async () => 'active' },
    tabs: { onActivated: noopEvent, onUpdated: noopEvent, query: async () => [{ url: 'https://example.com/', active: true }] },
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
