import assert from 'node:assert/strict';
import test from 'node:test';
import { DesktopSessionizer } from './sessionizer.mjs';

const sample = (capturedAt, processName, state = 'active', idleSeconds = state === 'idle' ? 360 : 1) => ({
  capturedAt,
  state,
  processName,
  processId: processName === 'Code' ? 101 : 202,
  idleSeconds,
  windowTitle: null,
});

test('continuous samples become one foreground observation', () => {
  const sessionizer = new DesktopSessionizer();
  assert.equal(sessionizer.push(sample('2026-07-21T09:00:00.000Z', 'Code')), null);
  assert.equal(sessionizer.push(sample('2026-07-21T09:00:05.000Z', 'Code')), null);
  const observation = sessionizer.push(sample('2026-07-21T09:00:10.000Z', 'chrome'));
  assert.equal(observation.payload.application, 'Code');
  assert.equal(observation.payload.durationSeconds, 10);
  assert.equal(observation.payload.sampleCount, 2);
  assert.equal(observation.payload.windowTitleCaptured, false);
});

test('idle and locked time are separate privacy-safe sessions', () => {
  const sessionizer = new DesktopSessionizer();
  sessionizer.push(sample('2026-07-21T10:00:00.000Z', 'Code'));
  const active = sessionizer.push(sample('2026-07-21T10:00:05.000Z', null, 'idle'));
  const idle = sessionizer.push(sample('2026-07-21T10:00:10.000Z', null, 'locked'));
  assert.equal(active.payload.activityState, 'active');
  assert.equal(idle.payload.activityState, 'idle');
  assert.equal(idle.payload.application, null);
  assert.equal(active.payload.passiveSeconds, 5);
  assert.equal(idle.payload.awaySeconds, 5);
});

test('interaction quality is retained inside an application session without fragmenting the timeline', () => {
  const sessionizer = new DesktopSessionizer();
  sessionizer.push(sample('2026-07-21T10:00:00.000Z', 'EXCEL', 'active', 0));
  sessionizer.push(sample('2026-07-21T10:00:10.000Z', 'EXCEL', 'active', 10));
  sessionizer.push(sample('2026-07-21T10:00:20.000Z', 'EXCEL', 'active', 20));
  const active = sessionizer.push(sample('2026-07-21T10:00:30.000Z', null, 'idle', 300));
  assert.equal(active.payload.durationSeconds, 30);
  assert.equal(active.payload.interactiveSeconds, 10);
  assert.equal(active.payload.passiveSeconds, 20);
  assert.equal(active.payload.engagementState, 'passive');
});

test('flush closes the current session and clears it', () => {
  const sessionizer = new DesktopSessionizer();
  sessionizer.push(sample('2026-07-21T11:00:00.000Z', 'Code'));
  sessionizer.push(sample('2026-07-21T11:00:05.000Z', 'Code'));
  const observation = sessionizer.flush('2026-07-21T11:01:00.000Z');
  assert.equal(observation.payload.durationSeconds, 5);
  assert.equal(sessionizer.snapshot(), null);
});

test('observation ids are namespaced by device', () => {
  const first = new DesktopSessionizer({ observationNamespace: 'device-one' });
  const second = new DesktopSessionizer({ observationNamespace: 'device-two' });
  first.push(sample('2026-07-21T12:00:00.000Z', 'Code'));
  second.push(sample('2026-07-21T12:00:00.000Z', 'Code'));
  assert.notEqual(first.flush('2026-07-21T12:01:00.000Z').id, second.flush('2026-07-21T12:01:00.000Z').id);
});

test('long continuous sessions checkpoint without fabricating time or changing the application', () => {
  const sessionizer = new DesktopSessionizer();
  const completed = [];
  for (let second = 0; second <= 180; second += 5) {
    const observation = sessionizer.push(sample(new Date(Date.parse('2026-09-30T12:00:00Z') + second * 1000).toISOString(), 'EXCEL'));
    if (observation) completed.push(observation);
  }
  assert.equal(completed.length, 3);
  assert.equal(completed.reduce((total, item) => total + item.payload.durationSeconds, 0), 180);
  assert.equal(completed[0].endedAt, completed[1].startedAt);
});

test('unknown sensor reads never become interactive foreground or away time', () => {
  const sessionizer = new DesktopSessionizer();
  sessionizer.push(sample('2026-09-30T12:00:00Z', null, 'unknown'));
  const item = sessionizer.push(sample('2026-09-30T12:00:05Z', 'Code'));
  assert.equal(item.quality, 0);
  assert.equal(item.payload.unknownSeconds, 5);
  assert.equal(item.payload.interactiveSeconds + item.payload.awaySeconds, 0);
});
