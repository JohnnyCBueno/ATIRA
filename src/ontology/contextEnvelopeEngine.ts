import { EvidenceSource } from '../domain/types';
import { assessSourceCoverage } from '../triangulation/coverageEngine';
import { NormalizedEvidence, SourceCoverageWindow } from '../triangulation/contracts';
import { EpisodeContextEnvelope, ReconstructedEpisode } from './contracts';
import { derivePolicyEnvelope } from './policy';
import { overlapSeconds, round, stableHash, unique } from './utils';

export interface ContextEnvelopeOptions {
  beforeMinutes: number;
  afterMinutes: number;
  preEpisodeMinutes: number;
  recentWorkoutMinutes: number;
}

export const defaultContextEnvelopeOptions: ContextEnvelopeOptions = {
  beforeMinutes: 120,
  afterMinutes: 60,
  preEpisodeMinutes: 15,
  recentWorkoutMinutes: 120,
};

export function buildContextEnvelopes(
  episodes: ReconstructedEpisode[],
  evidence: NormalizedEvidence[],
  coverageWindows: SourceCoverageWindow[],
  options: ContextEnvelopeOptions = defaultContextEnvelopeOptions,
): EpisodeContextEnvelope[] {
  const contextSources = unique([
    ...evidence.flatMap((item) => item.lineageSources),
    ...coverageWindows.map((item) => item.source),
  ]).sort();

  return episodes.map((episode) => {
    const episodeStart = Date.parse(episode.startedAt);
    const episodeEnd = Date.parse(episode.endedAt);
    const beforeStartedAt = new Date(episodeStart - options.beforeMinutes * 60_000).toISOString();
    const afterEndedAt = new Date(episodeEnd + options.afterMinutes * 60_000).toISOString();
    const preStartedAt = new Date(episodeStart - options.preEpisodeMinutes * 60_000).toISOString();
    const baselineEndedAt = preStartedAt;
    const relevant = evidence.filter((item) => overlaps(item, beforeStartedAt, afterEndedAt));
    // An aggregate has explanatory value for a day, but no episode-level timing.
    const timed = relevant.filter(hasEpisodeTiming);
    const heartRate = timed.filter((item) => item.factType === 'heart_rate');
    const beforeHeartRate = samples(heartRate, beforeStartedAt, baselineEndedAt);
    const preHeartRate = samples(heartRate, preStartedAt, episode.startedAt);
    const duringHeartRate = samples(heartRate, episode.startedAt, episode.endedAt);
    const afterHeartRate = samples(heartRate, episode.endedAt, afterEndedAt);
    const baselineAverage = average(beforeHeartRate);
    const preAverage = average(preHeartRate);
    const duringAverage = average(duringHeartRate);
    const afterAverage = average(afterHeartRate);
    const movement = timed.filter((item) => item.factType === 'movement');
    const workouts = evidence.filter((item) => hasEpisodeTiming(item) && item.factType === 'workout');
    const latestWorkout = workouts
      .filter((item) => Date.parse(item.endedAt) <= episodeStart)
      .map((item) => ({ item, minutes: (episodeStart - Date.parse(item.endedAt)) / 60_000 }))
      .filter((item) => item.minutes <= options.recentWorkoutMinutes)
      .sort((left, right) => left.minutes - right.minutes)[0];
    const sleepWindowStartedAt = new Date(episodeStart - 24 * 60 * 60_000).toISOString();
    const sleep = evidence.filter((item) => hasEpisodeTiming(item) && item.factType === 'sleep' && overlaps(item, sleepWindowStartedAt, episode.startedAt));
    const digital = timed.filter((item) => item.factType === 'digital_active');
    const contextEvidence = unique([
      ...episode.evidenceIds,
      ...heartRate.map((item) => item.id),
      ...movement.map((item) => item.id),
      ...sleep.map((item) => item.id),
      ...(latestWorkout ? [latestWorkout.item.id] : []),
      ...digital.map((item) => item.id),
    ]);
    const policyEvidence = evidence.filter((item) => contextEvidence.includes(item.id));
    const requiredSources = unique([...contextSources, episode.source]).sort() as EvidenceSource[];

    return {
      id: `context:${stableHash(episode.id)}`,
      episodeId: episode.id,
      beforeStartedAt,
      afterEndedAt,
      evidenceIds: contextEvidence,
      sources: unique(policyEvidence.flatMap((item) => item.lineageSources)).sort(),
      coverage: assessSourceCoverage(coverageWindows, requiredSources, beforeStartedAt, afterEndedAt),
      physiology: {
        sampleCountBefore: beforeHeartRate.length + preHeartRate.length,
        sampleCountDuring: duringHeartRate.length,
        sampleCountAfter: afterHeartRate.length,
        baselineHeartRate: rounded(baselineAverage),
        preEpisodeHeartRate: rounded(preAverage),
        duringHeartRate: rounded(duringAverage),
        peakHeartRate: rounded(duringHeartRate.length > 0 ? Math.max(...duringHeartRate) : null),
        afterHeartRate: rounded(afterAverage),
        responseDelta: rounded(difference(duringAverage, baselineAverage)),
        anticipatoryDelta: rounded(difference(preAverage, baselineAverage)),
        recoveryDelta: rounded(difference(afterAverage, baselineAverage)),
      },
      movement: {
        secondsBefore: round(sumOverlap(movement, beforeStartedAt, episode.startedAt), 0),
        secondsDuring: round(sumOverlap(movement, episode.startedAt, episode.endedAt), 0),
        secondsAfter: round(sumOverlap(movement, episode.endedAt, afterEndedAt), 0),
        recentWorkout: Boolean(latestWorkout),
        minutesSinceWorkout: latestWorkout ? round(latestWorkout.minutes, 0) : undefined,
      },
      sleep: {
        hoursInPrevious24: sleep.length > 0
          ? round(sumOverlap(sleep, sleepWindowStartedAt, episode.startedAt) / 3_600, 2)
          : null,
        evidenceIds: sleep.map((item) => item.id),
      },
      interaction: interactionContext(digital, episode.startedAt, episode.endedAt),
      policy: derivePolicyEnvelope(policyEvidence.length > 0 ? policyEvidence : [episode.policy]),
    } satisfies EpisodeContextEnvelope;
  });
}

function samples(evidence: NormalizedEvidence[], startedAt: string, endedAt: string) {
  return evidence
    .filter((item) => overlaps(item, startedAt, endedAt))
    .map(heartRateValue)
    .filter((value): value is number => value != null && Number.isFinite(value));
}

function heartRateValue(item: NormalizedEvidence) {
  return numeric(item.attributes.value)
    ?? numeric(item.attributes.bpm)
    ?? numeric(item.attributes.heartRate)
    ?? numeric(item.attributes.average);
}

function interactionContext(evidence: NormalizedEvidence[], startedAt: string, endedAt: string) {
  let interactiveSeconds = 0;
  let passiveSeconds = 0;
  let activeSeconds = 0;
  for (const item of evidence) {
    const seconds = overlapSeconds(item.startedAt, item.endedAt, startedAt, endedAt);
    const state = String(item.attributes.engagementState ?? item.attributes.activityState ?? 'active').toLowerCase();
    const duration = Math.max(0, (Date.parse(item.endedAt) - Date.parse(item.startedAt)) / 1000);
    const interactive = numeric(item.attributes.interactiveSeconds);
    const passive = numeric(item.attributes.passiveSeconds);
    if (duration && (interactive != null || passive != null)) {
      const measuredInteractive = Math.min(duration, Math.max(0, interactive ?? 0));
      const measuredPassive = Math.min(duration - measuredInteractive, Math.max(0, passive ?? 0));
      interactiveSeconds += measuredInteractive * seconds / duration;
      passiveSeconds += measuredPassive * seconds / duration;
    } else if (state === 'interactive') interactiveSeconds += seconds;
    else if (state === 'passive') passiveSeconds += seconds;
    if (!['idle', 'away', 'locked'].includes(state)) activeSeconds += seconds;
  }
  return {
    interactiveSeconds: round(interactiveSeconds, 0),
    passiveSeconds: round(passiveSeconds, 0),
    activeSeconds: round(activeSeconds, 0),
  };
}

function hasEpisodeTiming(item: NormalizedEvidence) {
  return item.temporalPrecision === 'bounded_interval' || item.temporalPrecision === 'exact_transition';
}

function sumOverlap(evidence: NormalizedEvidence[], startedAt: string, endedAt: string) {
  const start = Date.parse(startedAt);
  const end = Date.parse(endedAt);
  const intervals = evidence.map((item) => ({
    start: Math.max(start, Date.parse(item.startedAt)),
    end: Math.min(end, Date.parse(item.endedAt)),
  })).filter((item) => item.end > item.start).sort((left, right) => left.start - right.start);
  let totalMilliseconds = 0;
  let currentStart: number | null = null;
  let currentEnd: number | null = null;
  for (const interval of intervals) {
    if (currentStart == null || currentEnd == null) {
      currentStart = interval.start;
      currentEnd = interval.end;
      continue;
    }
    if (interval.start <= currentEnd) {
      currentEnd = Math.max(currentEnd, interval.end);
    } else {
      totalMilliseconds += currentEnd - currentStart;
      currentStart = interval.start;
      currentEnd = interval.end;
    }
  }
  if (currentStart != null && currentEnd != null) totalMilliseconds += currentEnd - currentStart;
  return totalMilliseconds / 1_000;
}

function overlaps(item: NormalizedEvidence, startedAt: string, endedAt: string) {
  return Date.parse(item.startedAt) < Date.parse(endedAt) && Date.parse(item.endedAt) > Date.parse(startedAt);
}

function average(values: number[]) {
  return values.length > 0 ? values.reduce((total, value) => total + value, 0) / values.length : null;
}

function difference(left: number | null, right: number | null) {
  return left == null || right == null ? null : left - right;
}

function rounded(value: number | null) {
  return value == null ? undefined : round(value, 1);
}

function numeric(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
