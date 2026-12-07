import { NormalizedEvidence, SourceCoverageAssessment } from '../triangulation/contracts';
import {
  EpisodeContextEnvelope,
  OntologyDecisionRecord,
  OntologyFeedback,
  OntologyHypothesis,
  RecurringEpisodeCluster,
} from './contracts';
import { isLocalOnly } from './policy';
import { round, stableHash, unique } from './utils';
import { ONTOLOGY_ENGINE_VERSION, ONTOLOGY_RULE_VERSION } from './hypothesisEngine';

export function buildDecisionRecords(
  hypotheses: OntologyHypothesis[],
  clusters: RecurringEpisodeCluster[],
  envelopes: EpisodeContextEnvelope[],
  evidence: NormalizedEvidence[],
  feedback: OntologyFeedback[],
  createdAt: string,
): OntologyDecisionRecord[] {
  const clusterById = new Map(clusters.map((item) => [item.id, item]));
  const evidenceById = new Map(evidence.map((item) => [item.id, item]));
  const envelopeByEpisode = new Map(envelopes.map((item) => [item.episodeId, item]));

  return hypotheses.map((hypothesis) => {
    const cluster = clusterById.get(hypothesis.clusterId);
    if (!cluster) throw new Error(`Missing recurring cluster ${hypothesis.clusterId}.`);
    const factorDirection = new Map<string, 'support' | 'contradiction' | 'context'>();
    for (const factor of hypothesis.factors) {
      const relation = factor.direction === 'supports'
        ? 'support'
        : factor.direction === 'contradicts'
          ? 'contradiction'
          : 'context';
      for (const evidenceId of factor.evidenceIds) {
        const existing = factorDirection.get(evidenceId);
        if (!existing || relation === 'contradiction') factorDirection.set(evidenceId, relation);
      }
    }
    const recordEvidence = hypothesis.evidenceIds.flatMap((evidenceId) => {
      const item = evidenceById.get(evidenceId);
      if (!item) return [];
      return [{
        evidenceId,
        role: item.role,
        source: item.source,
        deviceId: item.deviceId,
        observationIds: item.observationIds,
        relation: factorDirection.get(evidenceId) ?? 'context',
        localOnly: isLocalOnly({
          residency: item.residency,
          transferPolicy: item.transferPolicy,
          temporalPrecision: item.temporalPrecision,
        }),
      } satisfies OntologyDecisionRecord['evidence'][number]];
    });
    const coverage = mergeCoverage(cluster.episodeIds.flatMap((id) => envelopeByEpisode.get(id)?.coverage ?? []));
    const corrections = feedback.filter((item) => item.hypothesisId === hypothesis.id).map((item) => item.id);
    const supportingFactors = hypothesis.factors.filter((item) => item.direction === 'supports');
    const contradictoryFactors = hypothesis.factors.filter((item) => item.direction === 'contradicts');
    const reasoning = [
      ...supportingFactors.map((item) => item.explanation),
      ...contradictoryFactors.map((item) => `Contradiction: ${item.explanation}`),
      `${hypothesis.supportingOccurrenceCount} supporting and ${hypothesis.contradictoryOccurrenceCount} contradictory occurrences were retained.`,
      `${cluster.historyDayCount} days separated the first and latest occurrence in this recurring cluster.`,
      hypothesis.predictions.some((item) => item.status === 'correct')
        ? `${hypothesis.predictions.filter((item) => item.status === 'correct').length} later prediction${hypothesis.predictions.filter((item) => item.status === 'correct').length === 1 ? '' : 's'} succeeded.`
        : 'The hypothesis has not yet accumulated a successful later prediction.',
    ];

    return {
      id: `decision:${stableHash(`${hypothesis.id}|${createdAt}`)}`,
      schemaVersion: 1,
      engineVersion: ONTOLOGY_ENGINE_VERSION,
      ruleVersion: ONTOLOGY_RULE_VERSION,
      createdAt,
      subjectType: hypothesis.maturity === 'personal_tendency' ? 'tendency' : 'hypothesis',
      subjectId: hypothesis.id,
      evaluatedInterval: { startedAt: cluster.firstOccurrenceAt, endedAt: cluster.lastOccurrenceAt },
      maturity: hypothesis.maturity,
      status: hypothesis.status,
      headline: hypothesis.title,
      explanation: hypothesis.assertion,
      confidence: hypothesis.confidence,
      confidenceComponents: hypothesis.factors.map((item) => ({
        id: item.id,
        label: item.label,
        value: item.weight,
        contribution: round(item.direction === 'supports' ? item.weight : item.direction === 'contradicts' ? -item.weight : 0, 2),
        explanation: item.explanation,
      })),
      evidence: recordEvidence,
      coverage,
      reasoning,
      alternatives: hypothesis.alternatives,
      predictions: hypothesis.predictions,
      correctionIds: corrections,
      policy: hypothesis.policy,
    } satisfies OntologyDecisionRecord;
  });
}

function mergeCoverage(items: SourceCoverageAssessment[]) {
  const grouped = new Map<SourceCoverageAssessment['source'], SourceCoverageAssessment[]>();
  for (const item of items) {
    const current = grouped.get(item.source) ?? [];
    current.push(item);
    grouped.set(item.source, current);
  }
  return [...grouped.entries()].map(([source, sourceItems]) => ({
    source,
    startedAt: sourceItems.map((item) => item.startedAt).sort()[0],
    endedAt: sourceItems.map((item) => item.endedAt).sort().at(-1)!,
    state: weakestState(sourceItems),
    coveragePercent: round(sourceItems.reduce((total, item) => total + item.coveragePercent, 0) / sourceItems.length, 1),
    observedSeconds: sourceItems.reduce((total, item) => total + item.observedSeconds, 0),
    expectedSeconds: sourceItems.reduce((total, item) => total + item.expectedSeconds, 0),
    reasons: unique(sourceItems.flatMap((item) => item.reasons)),
  } satisfies SourceCoverageAssessment)).sort((left, right) => left.source.localeCompare(right.source));
}

function weakestState(items: SourceCoverageAssessment[]) {
  const ranking: Record<SourceCoverageAssessment['state'], number> = {
    sufficient: 0,
    partial: 1,
    unknown: 2,
    missing: 3,
    paused: 4,
    unavailable: 5,
  };
  return items.reduce((state, item) => ranking[item.state] > ranking[state] ? item.state : state, 'sufficient' as SourceCoverageAssessment['state']);
}
