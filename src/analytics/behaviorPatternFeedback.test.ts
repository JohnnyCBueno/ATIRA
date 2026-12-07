import { describe, expect, it } from 'vitest';
import { mergePatternFeedback, partitionBehaviorPatterns, PatternRecord, reconcileBehaviorPatterns, reviewBehaviorPattern, withPatternFeedback } from './behaviorPatterns';

const correctionAt = new Date('2026-09-10T12:00:00');
function record(overrides: Partial<PatternRecord> = {}): PatternRecord {
  return { id: 'pattern:work-window:pc', family: 'work_window', deviceId: 'pc', engineVersion: 2,
    revision: 1, fingerprint: 'one', title: 'Your work gravitates to 08:00–10:00.', summary: 'A recorded rhythm.',
    maturity: 'emerging', sampleDays: 8, firstSeenAt: '2026-09-10T10:00:00', updatedAt: '2026-09-10T10:00:00',
    claimKey: 'pattern:work-window:pc:08:00–10:00', evidenceDays: ['2026-09-08', '2026-09-09'],
    observationIds: ['a', 'b'], reasoning: [], alternatives: [], ...overrides };
}
const changed = () => record({ revision: 2, claimKey: 'pattern:work-window:pc:17:00–19:00',
  title: 'Your work gravitates to 17:00–19:00.', updatedAt: '2026-09-18T12:00:00',
  evidenceDays: ['2026-09-08', '2026-09-09', '2026-09-11', '2026-09-14', '2026-09-18'] });

describe('hypothesis correction memory', () => {
  it('suppresses the same rejected claim even when more samples or revisions arrive', () => {
    const rejected = withPatternFeedback(record(), 'does_not_fit', correctionAt);
    const next = mergePatternFeedback({ ...changed(), claimKey: record().claimKey, revision: 40 }, rejected);
    expect(reviewBehaviorPattern(next).status).toBe('challenged');
    expect(partitionBehaviorPatterns([next]).visible).toEqual([]);
    expect(partitionBehaviorPatterns([next]).reviewed).toEqual([next]);
  });
  it('allows a changed interpretation only after three new days and a week of actual new evidence', () => {
    const rejected = withPatternFeedback(record(), 'does_not_fit', correctionAt);
    const next = mergePatternFeedback(changed(), rejected);
    expect(reviewBehaviorPattern(next)).toEqual({ status: 'reconsidered', newDays: 3 });
    expect(next.feedback).toEqual(rejected.feedback);
    expect(partitionBehaviorPatterns([next]).visible).toEqual([next]);
    expect(reviewBehaviorPattern({ ...next, updatedAt: '2026-09-16T12:00:00' }).status).toBe('challenged');
    expect(reviewBehaviorPattern({ ...next, evidenceDays: ['2026-09-11', '2026-09-14'] }).status).toBe('challenged');
  });
  it('does not treat repeated samples on one day or old backfills as independent new days', () => {
    const next = mergePatternFeedback({ ...changed(), evidenceDays: ['2026-09-09', '2026-09-10', '2026-09-11', '2026-09-11', '2026-09-11'] },
      withPatternFeedback(record(), 'does_not_fit', correctionAt));
    expect(reviewBehaviorPattern(next)).toEqual({ status: 'challenged', newDays: 1 });
  });
  it('never applies approval of an old claim to a changed interpretation', () => {
    const approved = withPatternFeedback(record(), 'fits', correctionAt);
    expect(reviewBehaviorPattern(approved).status).toBe('accepted');
    expect(reviewBehaviorPattern(mergePatternFeedback(changed(), approved)).status).toBe('new');
  });
  it('upgrades legacy feedback against its original claim, not the replacement', () => {
    const legacy = record({ claimKey: undefined, evidenceDays: undefined,
      feedback: { answer: 'does_not_fit', createdAt: correctionAt.toISOString(), revision: 1 } });
    const next = mergePatternFeedback(changed(), legacy);
    expect(next.feedback?.baseline?.claimKey).toBe(record().claimKey);
    expect(next.feedback?.revision).toBe(1);
    expect(reviewBehaviorPattern(next).status).toBe('reconsidered');
    expect(reviewBehaviorPattern({ ...changed(), feedback: legacy.feedback }).status).toBe('challenged');
  });
  it('keeps dormant review memory, restores its correction, and does not resurrect deleted evidence', () => {
    const rejected = withPatternFeedback(record(), 'does_not_fit', correctionAt);
    const retained = new Set(['a', 'b']);
    const dormant = reconcileBehaviorPatterns([], [rejected], retained);
    expect(dormant[0].dormant).toBe(true);
    expect(reviewBehaviorPattern(dormant[0]).status).toBe('dormant');
    expect(partitionBehaviorPatterns(dormant).visible).toEqual([]);
    const restored = reconcileBehaviorPatterns([record()], dormant, retained);
    expect(restored[0].feedback).toEqual(rejected.feedback);
    expect(restored[0].dormant).toBeUndefined();
    expect(reconcileBehaviorPatterns([record()], dormant, new Set())).toEqual([]);
    // An engine computation started before undoing a dormant correction cannot restore it.
    expect(reconcileBehaviorPatterns(dormant, [], retained)).toEqual([]);
  });
  it('preserves current feedback rather than accepting stale feedback from an engine refresh', () => {
    const rejected = withPatternFeedback(record(), 'does_not_fit', correctionAt);
    expect(mergePatternFeedback(rejected, record()).feedback).toBeUndefined();
    const newlyRejected = withPatternFeedback(changed(), 'does_not_fit', new Date('2026-09-18T13:00:00'));
    expect(reviewBehaviorPattern(newlyRejected).status).toBe('challenged');
    expect(withPatternFeedback(newlyRejected, null).feedback).toBeUndefined();
  });
});
