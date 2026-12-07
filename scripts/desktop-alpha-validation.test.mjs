import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectIntervals } from './desktop-alpha-validation.mjs';

const item = (id, state, start, end, application = null) => ({ id, kind: 'desktop_foreground',
  startedAt: new Date(start).toISOString(), endedAt: new Date(end).toISOString(),
  payload: { activityState: state, application, sampleContinuity: 'verified' } });

test('idle time is never counted as active and gaps remain missing', () => {
  const profile = inspectIntervals([item('a', 'active', 0, 60_000, 'Excel'), item('b', 'idle', 120_000, 180_000)], 0, 180_000);
  assert.equal(profile.stateSeconds.active, 60);
  assert.equal(profile.stateSeconds.idle, 60);
  assert.equal(profile.missingSeconds, 60);
  assert.equal(profile.issues.length, 0);
});
test('duplicate, overlapping, future and oversized activity records are flagged', () => {
  const profile = inspectIntervals([item('a', 'active', 0, 100_000, 'Explorer'), item('a', 'active', 0, 60_000, 'Explorer'),
    item('b', 'active', 500_000, 600_000, 'Excel')], 0, 180_000);
  for (const type of ['duplicate_id', 'overlapping_desktop_intervals', 'invalid_interval', 'oversized_active_checkpoint']) {
    assert.ok(profile.issues.some((issue) => issue.type === type));
  }
});
test('inactive intervals with an app attached are flagged', () => {
  assert.ok(inspectIntervals([item('a', 'locked', 0, 60_000, 'Explorer')], 0, 60_000)
    .issues.some((issue) => issue.type === 'inactive_has_application'));
});
