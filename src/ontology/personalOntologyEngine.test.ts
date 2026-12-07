import { describe, expect, it } from 'vitest';
import { RawObservation } from '../data/contracts';
import { normalizeObservationEvidence } from '../triangulation/evidenceNormalizer';
import { SourceCoverageWindow } from '../triangulation/contracts';
import { buildPersonalOntology } from './personalOntologyEngine';
import { renderDecisionRecordMarkdown, serializeDecisionRecord } from './auditExport';

describe('personal ontology engine', () => {
  it('builds an inspectable established hypothesis from recurring cross-source differences', () => {
    const observations = recurringMeetingScenario({ weeks: 6, wednesdayWorkout: false });
    const result = run(observations, '2026-02-15T12:00:00.000Z');

    expect(result.clusters).toHaveLength(1);
    expect(result.clusters[0]).toMatchObject({ occurrenceCount: 18, historyDayCount: 40 });
    const leading = result.hypotheses[0];
    expect(leading).toMatchObject({
      kind: 'episode_linked_physiological_demand',
      scope: 'Wednesday',
      status: 'supported',
      maturity: 'established_pattern',
      supportingOccurrenceCount: 6,
    });
    expect(leading.assertion).toContain('larger physiological response');
    expect(leading.alternatives).toContain('Recent exercise or movement may explain the elevation.');
    expect(leading.predictions.at(-1)).toMatchObject({ status: 'pending', targetVariantKey: 'wednesday' });

    const decision = result.decisionRecords.find((item) => item.subjectId === leading.id)!;
    expect(decision.engineVersion).toBe('ontology-0.1.0');
    expect(decision.ruleVersion).toBe('recurring-response-1');
    expect(decision.evidence.length).toBeGreaterThan(0);
    expect(decision.reasoning.join(' ')).toContain('supporting');
    expect(decision.policy).toMatchObject({ residency: 'local_device_only', transferPolicy: 'provider_defined' });
    expect(decision.evidence.every((item) => item.localOnly)).toBe(true);
    expect(serializeDecisionRecord(decision)).toContain('ontology-0.1.0');
    expect(renderDecisionRecordMarkdown(decision)).toContain('## Why ATIRA thinks this');

    expect(result.graph.nodes.some((item) => item.kind === 'recurring_cluster')).toBe(true);
    expect(result.graph.nodes.some((item) => item.kind === 'hypothesis')).toBe(true);
    expect(result.graph.nodes.some((item) => item.kind === 'prediction')).toBe(true);
    expect(result.graph.edges.some((item) => item.kind === 'contradicts')).toBe(true);
  });

  it('selects preceding exertion when workouts explain the elevated response', () => {
    const result = run(recurringMeetingScenario({ weeks: 6, wednesdayWorkout: true }), '2026-02-15T12:00:00.000Z');

    expect(result.hypotheses[0]).toMatchObject({
      kind: 'preceding_exertion',
      scope: 'Wednesday',
      status: 'supported',
      maturity: 'established_pattern',
    });
    expect(result.hypotheses[0].assertion).toContain('activity immediately beforehand');
    expect(result.hypotheses[0].predictions.at(-1)).toMatchObject({ condition: 'recent_exertion', status: 'pending' });
    expect(result.hypotheses[0].predictions.at(-1)?.statement).toContain('follows recent exertion');
    const linked = result.hypotheses.find((item) => item.kind === 'episode_linked_physiological_demand')!;
    expect(linked.status).toBe('weakened');
    expect(linked.confidence).toBeLessThan(result.hypotheses[0].confidence);
  });

  it('evaluates a falsifiable prediction when the next comparable occurrence arrives', () => {
    const original = recurringMeetingScenario({ weeks: 6, wednesdayWorkout: false });
    const first = run(original, '2026-02-15T12:00:00.000Z');
    const nextWednesday = meetingDay(new Date('2026-02-18T10:00:00.000Z'), 18, false, original.length);
    const second = run([...original, ...nextWednesday], '2026-02-19T12:00:00.000Z', first.hypotheses);
    const leading = second.hypotheses.find((item) => item.kind === 'episode_linked_physiological_demand')!;

    expect(leading.predictions.some((item) => item.status === 'correct')).toBe(true);
    expect(leading.predictions.some((item) => item.status === 'pending')).toBe(true);
    expect(second.decisionRecords.find((item) => item.subjectId === leading.id)?.reasoning.join(' ')).toContain('prediction succeeded');
  });

  it('lets an explicit correction invalidate the interpretation without deleting evidence', () => {
    const observations = recurringMeetingScenario({ weeks: 6, wednesdayWorkout: false });
    const first = run(observations, '2026-02-15T12:00:00.000Z');
    const leading = first.hypotheses[0];
    const corrected = buildPersonalOntology({
      evidence: normalizeObservationEvidence(observations),
      coverageWindows: coverage(),
      generatedAt: '2026-02-16T12:00:00.000Z',
      previousHypotheses: first.hypotheses,
      feedback: [{ id: 'correction-1', hypothesisId: leading.id, answer: 'no', createdAt: '2026-02-16T11:00:00.000Z' }],
    });
    const rejected = corrected.hypotheses.find((item) => item.id === leading.id)!;

    expect(rejected).toMatchObject({ status: 'rejected', confidence: 0 });
    expect(rejected.evidenceIds.length).toBeGreaterThan(0);
    expect(corrected.decisionRecords.find((item) => item.subjectId === leading.id)?.correctionIds).toEqual(['correction-1']);
  });

  it('inherits a never-export boundary from restricted supporting evidence', () => {
    const observations = recurringMeetingScenario({ weeks: 6, wednesdayWorkout: false, restrictedPhoneSource: true });
    const result = run(observations, '2026-02-15T12:00:00.000Z');

    expect(result.hypotheses[0].policy).toMatchObject({
      residency: 'report_extension_only',
      transferPolicy: 'never_export',
    });
    const decision = result.decisionRecords.find((item) => item.subjectId === result.hypotheses[0].id)!;
    expect(decision.policy.transferPolicy).toBe('never_export');
    expect(decision.evidence.some((item) => item.source === 'phone' && item.localOnly)).toBe(true);
  });

  it('does not manufacture a hypothesis from recurring desktop sessions without physiological context', () => {
    const meetings = recurringMeetingScenario({ weeks: 2, wednesdayWorkout: false })
      .filter((item) => item.source === 'desktop');
    const result = buildPersonalOntology({
      evidence: normalizeObservationEvidence(meetings),
      coverageWindows: coverage().filter((item) => item.source === 'desktop'),
      generatedAt: '2026-01-20T12:00:00.000Z',
    });

    expect(result.clusters).toHaveLength(1);
    expect(result.hypotheses).toHaveLength(0);
    expect(result.blockedReasons.join(' ')).toContain('did not support a discriminating hypothesis');
  });
});

function run(
  observations: RawObservation[],
  generatedAt: string,
  previousHypotheses: Parameters<typeof buildPersonalOntology>[0]['previousHypotheses'] = [],
) {
  return buildPersonalOntology({
    evidence: normalizeObservationEvidence(observations),
    coverageWindows: coverage(),
    generatedAt,
    previousHypotheses,
  });
}

function recurringMeetingScenario(options: {
  weeks: number;
  wednesdayWorkout: boolean;
  restrictedPhoneSource?: boolean;
}) {
  const observations: RawObservation[] = [];
  let sequence = 0;
  const firstMonday = new Date('2026-01-05T10:00:00.000Z');
  for (let week = 0; week < options.weeks; week += 1) {
    for (const dayOffset of [0, 2, 4]) {
      const date = new Date(firstMonday.getTime() + (week * 7 + dayOffset) * 86_400_000);
      const isWednesday = dayOffset === 2;
      observations.push(...meetingDay(
        date,
        isWednesday ? 18 : 4,
        isWednesday && options.wednesdayWorkout,
        sequence,
        options.restrictedPhoneSource,
      ));
      sequence += 20;
    }
  }
  return observations;
}

function meetingDay(
  start: Date,
  responseDelta: number,
  workout: boolean,
  sequence: number,
  restrictedPhoneSource = false,
): RawObservation[] {
  const source: RawObservation['source'] = restrictedPhoneSource ? 'phone' : 'desktop';
  const policy: RawObservation['payload'] = restrictedPhoneSource
    ? { dataResidency: 'report_extension_only', transferPolicy: 'never_export', temporalPrecision: 'hourly_aggregate' }
    : {};
  const end = new Date(start.getTime() + 60 * 60_000);
  const baseline = 70;
  const observations: RawObservation[] = [
    observation(`meeting-${sequence}`, source, restrictedPhoneSource ? 'app_foreground' : 'desktop_foreground', start, end, {
      application: 'Microsoft Teams',
      activityState: 'interactive',
      isMeeting: true,
      recurringKey: 'teams-weekly-series',
      variantKey: weekday(start),
      ...policy,
    }),
    heartRate(`hr-baseline-a-${sequence}`, shift(start, -90), baseline),
    heartRate(`hr-baseline-b-${sequence}`, shift(start, -30), baseline + 1),
    heartRate(`hr-pre-${sequence}`, shift(start, -10), baseline + (responseDelta >= 10 ? 7 : 1)),
    heartRate(`hr-during-a-${sequence}`, shift(start, 15), baseline + responseDelta),
    heartRate(`hr-during-b-${sequence}`, shift(start, 45), baseline + responseDelta + 2),
    heartRate(`hr-after-${sequence}`, shift(start, 75), baseline + Math.max(1, responseDelta / 3)),
  ];
  if (workout) {
    observations.push(
      observation(`workout-${sequence}`, 'health', 'health_sample', shift(start, -55), shift(start, -20), { metric: 'workout' }),
      observation(`movement-${sequence}`, 'motion', 'motion_activity', shift(start, -50), shift(start, -15), { activity: 'running' }),
    );
  }
  return observations;
}

function heartRate(id: string, time: Date, value: number) {
  return observation(id, 'health', 'health_sample', time, new Date(time.getTime() + 1_000), { metric: 'heart_rate', value });
}

function observation(
  id: string,
  source: RawObservation['source'],
  kind: RawObservation['kind'],
  startedAt: Date,
  endedAt: Date,
  payload: RawObservation['payload'],
): RawObservation {
  return {
    id,
    source,
    kind,
    deviceId: `${source}-device`,
    collectorId: `${source}-collector`,
    startedAt: startedAt.toISOString(),
    endedAt: endedAt.toISOString(),
    capturedAt: endedAt.toISOString(),
    quality: 0.95,
    payload,
  };
}

function coverage(): SourceCoverageWindow[] {
  return (['desktop', 'phone', 'health', 'motion'] as const).map((source) => ({
    id: `coverage-${source}`,
    source,
    startedAt: '2026-01-01T00:00:00.000Z',
    endedAt: '2026-05-01T00:00:00.000Z',
    state: 'observed',
    quality: 1,
  }));
}

function shift(date: Date, minutes: number) {
  return new Date(date.getTime() + minutes * 60_000);
}

function weekday(value: Date) {
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(value).toLowerCase();
}
