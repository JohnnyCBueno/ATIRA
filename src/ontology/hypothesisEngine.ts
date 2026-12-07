import { NormalizedEvidence } from '../triangulation/contracts';
import {
  EpisodeContextEnvelope,
  HypothesisFactor,
  OntologyFeedback,
  OntologyHypothesis,
  OntologyPrediction,
  RecurringEpisodeCluster,
  ReconstructedEpisode,
} from './contracts';
import { derivePolicyEnvelope } from './policy';
import { clamp, median, round, stableHash, unique } from './utils';

export const ONTOLOGY_ENGINE_VERSION = 'ontology-0.1.0';
export const ONTOLOGY_RULE_VERSION = 'recurring-response-1';

export interface HypothesisEngineOptions {
  minimumResponseSeparation: number;
  minimumObservedTargetOccurrences: number;
  establishedHistoryDays: number;
  tendencyHistoryDays: number;
  tendencySupportingOccurrences: number;
  minimumHealthCoveragePercent: number;
}

export const defaultHypothesisEngineOptions: HypothesisEngineOptions = {
  minimumResponseSeparation: 5,
  minimumObservedTargetOccurrences: 3,
  establishedHistoryDays: 28,
  tendencyHistoryDays: 90,
  tendencySupportingOccurrences: 8,
  minimumHealthCoveragePercent: 60,
};

interface ComparableOccurrence {
  episode: ReconstructedEpisode;
  envelope: EpisodeContextEnvelope;
  response: number;
  sufficientlyObserved: boolean;
}

export function buildCompetingHypotheses(
  clusters: RecurringEpisodeCluster[],
  episodes: ReconstructedEpisode[],
  envelopes: EpisodeContextEnvelope[],
  evidence: NormalizedEvidence[],
  generatedAt: string,
  previousHypotheses: OntologyHypothesis[] = [],
  feedback: OntologyFeedback[] = [],
  options: HypothesisEngineOptions = defaultHypothesisEngineOptions,
): OntologyHypothesis[] {
  const episodeById = new Map(episodes.map((item) => [item.id, item]));
  const envelopeByEpisode = new Map(envelopes.map((item) => [item.episodeId, item]));
  const evidenceById = new Map(evidence.map((item) => [item.id, item]));
  const hypotheses = clusters.flatMap((cluster) => {
    const occurrences = cluster.episodeIds.flatMap((id) => {
      const episode = episodeById.get(id);
      const envelope = envelopeByEpisode.get(id);
      const response = envelope?.physiology.responseDelta;
      if (!episode || !envelope || response == null) return [];
      return [{
        episode,
        envelope,
        response,
        sufficientlyObserved: sufficientlyObserved(envelope, options.minimumHealthCoveragePercent),
      } satisfies ComparableOccurrence];
    });
    const observed = occurrences.filter((item) => item.sufficientlyObserved);
    if (observed.length < options.minimumObservedTargetOccurrences) return [];
    const target = mostResponsiveVariant(cluster, observed);
    if (!target) return [];
    const targetOccurrences = observed.filter((item) => item.episode.variantKey === target.key);
    const comparatorOccurrences = observed.filter((item) => item.episode.variantKey !== target.key);
    if (targetOccurrences.length < options.minimumObservedTargetOccurrences || comparatorOccurrences.length < 2) return [];
    const targetMedian = median(targetOccurrences.map((item) => item.response))!;
    const comparatorMedian = median(comparatorOccurrences.map((item) => item.response))!;
    const separation = targetMedian - comparatorMedian;
    if (separation < options.minimumResponseSeparation) return [];

    const candidates = [
      linkedDemandHypothesis(cluster, target.key, target.label, targetOccurrences, comparatorOccurrences, separation, evidenceById, generatedAt, previousHypotheses, options),
      exertionHypothesis(cluster, target.key, target.label, targetOccurrences, comparatorOccurrences, separation, evidenceById, generatedAt, previousHypotheses, options),
      sleepHypothesis(cluster, target.key, target.label, targetOccurrences, comparatorOccurrences, evidenceById, generatedAt, previousHypotheses, options),
      coverageArtifactHypothesis(cluster, target.key, target.label, occurrences, evidenceById, generatedAt, previousHypotheses, options),
    ].filter((item): item is OntologyHypothesis => Boolean(item));

    const ranked = candidates.sort((left, right) => right.confidence - left.confidence);
    return ranked.map((item, index) => {
      const latestFeedback = [...feedback]
        .filter((record) => record.hypothesisId === item.id)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0];
      if (latestFeedback?.answer === 'no') {
        return { ...item, status: 'rejected' as const, confidence: 0 };
      }
      if (latestFeedback?.answer === 'yes') {
        return { ...item, status: 'supported' as const, confidence: Math.max(0.9, item.confidence) };
      }
      if (index === 0 && item.confidence >= 0.6) return { ...item, status: 'supported' as const };
      if (index > 0 && ranked[0].confidence - item.confidence >= 0.2) return { ...item, status: 'weakened' as const };
      return item;
    });
  });
  return hypotheses.sort((left, right) => right.confidence - left.confidence || left.id.localeCompare(right.id));
}

function linkedDemandHypothesis(
  cluster: RecurringEpisodeCluster,
  targetKey: string,
  targetLabel: string,
  target: ComparableOccurrence[],
  comparator: ComparableOccurrence[],
  separation: number,
  evidenceById: Map<string, NormalizedEvidence>,
  generatedAt: string,
  previous: OntologyHypothesis[],
  options: HypothesisEngineOptions,
): OntologyHypothesis {
  const comparatorMedian = median(comparator.map((item) => item.response))!;
  const supporting = target.filter((item) => item.response >= comparatorMedian + options.minimumResponseSeparation);
  const contradictory = target.filter((item) => item.response < comparatorMedian + 2);
  const exertion = target.filter(hasRecentExertion);
  const anticipatory = target.filter((item) => (item.envelope.physiology.anticipatoryDelta ?? 0) >= 5);
  const repeatability = supporting.length / target.length;
  const separationStrength = clamp(separation / 20);
  const exertionPenalty = exertion.length / target.length;
  const confidence = round(clamp(0.2 + separationStrength * 0.3 + repeatability * 0.3 + 0.2 - exertionPenalty * 0.35), 2);
  const factors: HypothesisFactor[] = [
    factor('variant-separation', `${targetLabel} differs from comparable occurrences`, 'supports', separationStrength,
      `The median heart-rate response was ${round(separation, 1)} bpm higher than the other variants.`, evidenceIds(target)),
    factor('repeatability', 'The response repeated', 'supports', repeatability,
      `${supporting.length} of ${target.length} sufficiently observed ${targetLabel} occurrences showed the larger response.`, evidenceIds(supporting)),
    factor('anticipation', 'The response sometimes began before the episode', anticipatory.length > 0 ? 'supports' : 'limits', anticipatory.length / target.length,
      `${anticipatory.length} observed occurrence${anticipatory.length === 1 ? '' : 's'} showed pre-episode elevation.`, evidenceIds(anticipatory)),
    factor('exertion-alternative', 'Recent exertion can explain some occurrences', exertion.length > 0 ? 'contradicts' : 'supports', exertionPenalty,
      exertion.length > 0
        ? `${exertion.length} occurrence${exertion.length === 1 ? '' : 's'} had recent workout or substantial movement evidence.`
        : 'No target occurrence had recent workout or substantial movement evidence.', evidenceIds(exertion.length > 0 ? exertion : target)),
  ];
  return hypothesis({
    kind: 'episode_linked_physiological_demand', cluster, targetKey, targetLabel, target: supporting, predictionOccurrences: target, contradictory,
    title: `${targetLabel} is the most physiologically demanding ${cluster.label.toLowerCase()}`,
    assertion: `${targetLabel} consistently produces a larger physiological response than the comparable occurrences in this recurring series.`,
    confidence, factors, generatedAt, previous, evidenceById, options,
    alternatives: ['Recent exercise or movement may explain the elevation.', 'Sleep, caffeine, heat or an unobserved condition may differ on this day.', 'Sparse sensor coverage may exaggerate the contrast.'],
  });
}

function exertionHypothesis(
  cluster: RecurringEpisodeCluster,
  targetKey: string,
  targetLabel: string,
  target: ComparableOccurrence[],
  comparator: ComparableOccurrence[],
  separation: number,
  evidenceById: Map<string, NormalizedEvidence>,
  generatedAt: string,
  previous: OntologyHypothesis[],
  options: HypothesisEngineOptions,
): OntologyHypothesis {
  const exertion = target.filter(hasRecentExertion);
  const noExertion = target.filter((item) => !hasRecentExertion(item));
  const preElevated = target.filter((item) => (item.envelope.physiology.anticipatoryDelta ?? 0) >= 5);
  const rate = exertion.length / target.length;
  const comparatorExertionRate = comparator.filter(hasRecentExertion).length / comparator.length;
  const specificity = clamp(rate - comparatorExertionRate);
  const confidence = round(clamp(0.15 + rate * 0.4 + specificity * 0.25 + (preElevated.length / target.length) * 0.2 - (noExertion.length / target.length) * 0.15), 2);
  return hypothesis({
    kind: 'preceding_exertion', cluster, targetKey, targetLabel, target: exertion, predictionOccurrences: target, contradictory: noExertion,
    title: `Recent exertion explains much of the ${targetLabel} response`,
    assertion: `The larger response around ${targetLabel} is more consistent with activity immediately beforehand than with the episode alone.`,
    confidence,
    factors: [
      factor('recent-exertion', 'Recent exertion was present', rate > 0 ? 'supports' : 'contradicts', rate,
        `${exertion.length} of ${target.length} target occurrences had a workout or substantial movement beforehand.`, evidenceIds(exertion)),
      factor('exertion-specificity', 'Exertion was more specific to the target variant', specificity > 0 ? 'supports' : 'limits', specificity,
        `Recent exertion occurred in ${Math.round(rate * 100)}% of target occurrences and ${Math.round(comparatorExertionRate * 100)}% of comparison occurrences.`, evidenceIds([...target, ...comparator])),
      factor('pre-elevation', 'Heart rate was already elevated before the episode', preElevated.length > 0 ? 'supports' : 'limits', preElevated.length / target.length,
        `${preElevated.length} target occurrence${preElevated.length === 1 ? '' : 's'} showed pre-episode elevation.`, evidenceIds(preElevated)),
      factor('unexplained-occurrences', 'Some responses occurred without exertion', noExertion.length > 0 ? 'contradicts' : 'supports', noExertion.length / target.length,
        `${noExertion.length} target occurrence${noExertion.length === 1 ? '' : 's'} lacked recent exertion evidence.`, evidenceIds(noExertion)),
    ],
    generatedAt, previous, evidenceById, options,
    alternatives: ['The recurring episode itself may be physiologically demanding.', 'Another unobserved pre-episode condition may coincide with movement.'],
  });
}

function sleepHypothesis(
  cluster: RecurringEpisodeCluster,
  targetKey: string,
  targetLabel: string,
  target: ComparableOccurrence[],
  comparator: ComparableOccurrence[],
  evidenceById: Map<string, NormalizedEvidence>,
  generatedAt: string,
  previous: OntologyHypothesis[],
  options: HypothesisEngineOptions,
): OntologyHypothesis | null {
  const targetSleep = target.filter((item) => item.envelope.sleep.hoursInPrevious24 != null);
  const comparatorSleep = comparator.filter((item) => item.envelope.sleep.hoursInPrevious24 != null);
  if (targetSleep.length < 3 || comparatorSleep.length < 2) return null;
  const targetMedian = median(targetSleep.map((item) => item.envelope.sleep.hoursInPrevious24!))!;
  const comparatorMedian = median(comparatorSleep.map((item) => item.envelope.sleep.hoursInPrevious24!))!;
  const deficit = comparatorMedian - targetMedian;
  const supporting = targetSleep.filter((item) => item.envelope.sleep.hoursInPrevious24! <= comparatorMedian - 0.75);
  const contradictory = targetSleep.filter((item) => item.envelope.sleep.hoursInPrevious24! >= comparatorMedian);
  const confidence = round(clamp(0.15 + clamp(deficit / 2) * 0.45 + (supporting.length / targetSleep.length) * 0.3 - (contradictory.length / targetSleep.length) * 0.2), 2);
  return hypothesis({
    kind: 'sleep_context', cluster, targetKey, targetLabel, target: supporting, predictionOccurrences: targetSleep, contradictory,
    title: `Shorter sleep may contribute to the ${targetLabel} response`,
    assertion: `${targetLabel} tends to follow less sleep than the comparable occurrences, making sleep a plausible contributing context.`,
    confidence,
    factors: [
      factor('sleep-difference', 'Sleep differed before the target variant', deficit >= 0.75 ? 'supports' : 'limits', clamp(deficit / 2),
        `Median sleep was ${round(deficit, 1)} hours shorter before ${targetLabel}.`, evidenceIds([...targetSleep, ...comparatorSleep])),
      factor('sleep-repeatability', 'The shorter-sleep context repeated', supporting.length > 0 ? 'supports' : 'limits', supporting.length / targetSleep.length,
        `${supporting.length} of ${targetSleep.length} target occurrences followed materially shorter sleep.`, evidenceIds(supporting)),
      factor('normal-sleep-contradictions', 'Some target responses followed normal sleep', contradictory.length > 0 ? 'contradicts' : 'supports', contradictory.length / targetSleep.length,
        `${contradictory.length} target occurrence${contradictory.length === 1 ? '' : 's'} did not follow shorter sleep.`, evidenceIds(contradictory)),
    ],
    generatedAt, previous, evidenceById, options,
    alternatives: ['The recurring episode may be the more direct explanation.', 'Recent exertion or another unobserved condition may explain both sleep and response.'],
  });
}

function coverageArtifactHypothesis(
  cluster: RecurringEpisodeCluster,
  targetKey: string,
  targetLabel: string,
  occurrences: ComparableOccurrence[],
  evidenceById: Map<string, NormalizedEvidence>,
  generatedAt: string,
  previous: OntologyHypothesis[],
  options: HypothesisEngineOptions,
): OntologyHypothesis | null {
  const insufficient = occurrences.filter((item) => !item.sufficientlyObserved);
  const sufficient = occurrences.filter((item) => item.sufficientlyObserved);
  if (insufficient.length === 0) return null;
  const missingRate = insufficient.length / occurrences.length;
  const confidence = round(clamp(0.1 + missingRate * 0.65), 2);
  return hypothesis({
    kind: 'sensor_or_coverage_artifact', cluster, targetKey, targetLabel, target: insufficient, predictionOccurrences: occurrences, contradictory: sufficient,
    title: `Coverage may distort the apparent ${targetLabel} difference`,
    assertion: `The apparent contrast may be exaggerated because physiological coverage was incomplete around some comparable occurrences.`,
    confidence,
    factors: [factor('missing-coverage', 'Comparable occurrences lacked equivalent coverage', 'supports', missingRate,
      `${insufficient.length} of ${occurrences.length} occurrences were not sufficiently observed.`, evidenceIds(insufficient))],
    generatedAt, previous, evidenceById, options,
    alternatives: ['The observed contrast may still be real, but more equivalent coverage is needed.'],
  });
}

function hypothesis(input: {
  kind: OntologyHypothesis['kind'];
  cluster: RecurringEpisodeCluster;
  targetKey: string;
  targetLabel: string;
  target: ComparableOccurrence[];
  predictionOccurrences: ComparableOccurrence[];
  contradictory: ComparableOccurrence[];
  title: string;
  assertion: string;
  confidence: number;
  factors: HypothesisFactor[];
  alternatives: string[];
  generatedAt: string;
  previous: OntologyHypothesis[];
  evidenceById: Map<string, NormalizedEvidence>;
  options: HypothesisEngineOptions;
}): OntologyHypothesis {
  const id = `hypothesis:${stableHash(`${input.cluster.id}|${input.kind}|${input.targetKey}`)}`;
  const prior = input.previous.find((item) => item.id === id);
  const predictions = updatePredictions(prior?.predictions ?? [], input.kind, input.cluster, input.targetKey, input.predictionOccurrences, input.generatedAt, id);
  const correctPredictions = predictions.filter((item) => item.status === 'correct').length;
  const completedPredictions = predictions.filter((item) => ['correct', 'incorrect'].includes(item.status)).length;
  const predictionAccuracy = completedPredictions > 0 ? correctPredictions / completedPredictions : 0;
  const supportingOccurrenceCount = input.target.length;
  const maturity = input.cluster.historyDayCount >= input.options.tendencyHistoryDays
      && supportingOccurrenceCount >= input.options.tendencySupportingOccurrences
      && completedPredictions >= 3
      && predictionAccuracy >= 0.7
    ? 'personal_tendency'
    : input.cluster.historyDayCount >= input.options.establishedHistoryDays
      && supportingOccurrenceCount >= 3
      && input.confidence >= 0.6
      ? 'established_pattern'
      : 'active_hypothesis';
  const ids = unique(input.factors.flatMap((item) => item.evidenceIds));
  const evidence = ids.map((evidenceId) => input.evidenceById.get(evidenceId)).filter((item): item is NormalizedEvidence => Boolean(item));
  return {
    id,
    kind: input.kind,
    clusterId: input.cluster.id,
    scope: input.targetLabel,
    title: input.title,
    assertion: input.assertion,
    status: 'active',
    maturity,
    confidence: input.confidence,
    supportingOccurrenceCount,
    contradictoryOccurrenceCount: input.contradictory.length,
    sufficientlyObservedOccurrenceCount: input.target.length + input.contradictory.length,
    factors: input.factors,
    alternatives: input.alternatives,
    predictions,
    evidenceIds: ids,
    observationIds: unique(evidence.flatMap((item) => item.observationIds)),
    policy: derivePolicyEnvelope(evidence.length > 0 ? evidence : [input.cluster.policy]),
  };
}

function updatePredictions(
  previous: OntologyPrediction[],
  kind: OntologyHypothesis['kind'],
  cluster: RecurringEpisodeCluster,
  targetKey: string,
  occurrences: ComparableOccurrence[],
  generatedAt: string,
  hypothesisId: string,
) {
  const updated = previous.map((prediction) => {
    if (prediction.status !== 'pending') return prediction;
    const outcome = occurrences
      .filter((item) => item.episode.startedAt > prediction.createdAt && matchesPredictionCondition(item, prediction.condition))
      .sort((left, right) => left.episode.startedAt.localeCompare(right.episode.startedAt))[0];
    if (!outcome) return prediction;
    const observedValue = prediction.expectedMetric === 'pre_episode_elevation'
      ? outcome.envelope.physiology.anticipatoryDelta
      : prediction.expectedMetric === 'recovery'
        ? outcome.envelope.physiology.recoveryDelta
        : outcome.envelope.physiology.responseDelta;
    if (observedValue == null || !outcome.sufficientlyObserved) {
      return { ...prediction, status: 'inconclusive' as const, evaluatedAt: generatedAt, outcomeEpisodeId: outcome.episode.id };
    }
    const correct = prediction.comparator === 'less_than_threshold'
      ? observedValue < prediction.threshold
      : observedValue > prediction.threshold;
    return {
      ...prediction,
      status: correct ? 'correct' as const : 'incorrect' as const,
      evaluatedAt: generatedAt,
      outcomeEpisodeId: outcome.episode.id,
      observedValue: round(observedValue, 1),
    };
  });
  const pending = updated.some((item) => item.status === 'pending');
  if (!pending && kind !== 'sensor_or_coverage_artifact') {
    const threshold = median(occurrences.map((item) => item.response)) ?? 5;
    const condition = predictionCondition(kind);
    updated.push({
      id: `prediction:${stableHash(`${hypothesisId}|${generatedAt}`)}`,
      hypothesisId,
      createdAt: generatedAt,
      targetComparableKey: cluster.comparableKey,
      targetVariantKey: targetKey,
      statement: predictionStatement(kind, targetKey),
      expectedMetric: 'heart_rate_response',
      comparator: 'greater_than_threshold',
      threshold: round(Math.max(5, threshold * 0.75), 1),
      condition,
      status: 'pending',
    });
  }
  return updated;
}

function predictionCondition(kind: OntologyHypothesis['kind']): OntologyPrediction['condition'] {
  if (kind === 'preceding_exertion') return 'recent_exertion';
  if (kind === 'sleep_context') return 'short_sleep';
  return 'any';
}

function predictionStatement(kind: OntologyHypothesis['kind'], targetKey: string) {
  const label = titleCase(targetKey);
  if (kind === 'preceding_exertion') {
    return `The next sufficiently observed ${label} occurrence that follows recent exertion will show an elevated heart-rate response.`;
  }
  if (kind === 'sleep_context') {
    return `The next sufficiently observed ${label} occurrence that follows shorter sleep will show an elevated heart-rate response.`;
  }
  return `The next sufficiently observed ${label} occurrence will again show an elevated heart-rate response.`;
}

function matchesPredictionCondition(item: ComparableOccurrence, condition: OntologyPrediction['condition']) {
  if (condition === 'recent_exertion') return hasRecentExertion(item);
  if (condition === 'short_sleep') {
    return item.envelope.sleep.hoursInPrevious24 != null && item.envelope.sleep.hoursInPrevious24 < 7;
  }
  if (condition === 'equivalent_coverage') return item.sufficientlyObserved;
  return true;
}

function mostResponsiveVariant(cluster: RecurringEpisodeCluster, occurrences: ComparableOccurrence[]) {
  const summaries = cluster.variants.map((variant) => {
    const values = occurrences.filter((item) => item.episode.variantKey === variant.key).map((item) => item.response);
    return { ...variant, median: median(values), observedCount: values.length };
  }).filter((item) => item.median != null && item.observedCount > 0);
  return summaries.sort((left, right) => right.median! - left.median!)[0];
}

function sufficientlyObserved(envelope: EpisodeContextEnvelope, minimumCoveragePercent: number) {
  const healthCoverage = envelope.coverage.find((item) => item.source === 'health');
  return envelope.physiology.sampleCountBefore > 0
    && envelope.physiology.sampleCountDuring > 0
    && (!healthCoverage || healthCoverage.coveragePercent >= minimumCoveragePercent);
}

function hasRecentExertion(item: ComparableOccurrence) {
  return item.envelope.movement.recentWorkout || item.envelope.movement.secondsBefore >= 600;
}

function evidenceIds(items: ComparableOccurrence[]) {
  return unique(items.flatMap((item) => item.envelope.evidenceIds));
}

function factor(
  id: string,
  label: string,
  direction: HypothesisFactor['direction'],
  weight: number,
  explanation: string,
  ids: string[],
): HypothesisFactor {
  return { id, label, direction, weight: round(clamp(weight), 2), explanation, evidenceIds: unique(ids) };
}

function titleCase(value: string) {
  return value.replace(/[-_]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
