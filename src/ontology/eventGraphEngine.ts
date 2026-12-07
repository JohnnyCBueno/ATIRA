import { NormalizedEvidence } from '../triangulation/contracts';
import {
  EpisodeContextEnvelope,
  OntologyGraphEdge,
  OntologyGraphNode,
  OntologyHypothesis,
  RecurringEpisodeCluster,
  ReconstructedEpisode,
  TemporalEventGraph,
} from './contracts';
import { derivePolicyEnvelope } from './policy';
import { overlapSeconds, stableHash, unique } from './utils';

export function buildTemporalEventGraph(
  evidence: NormalizedEvidence[],
  episodes: ReconstructedEpisode[],
  envelopes: EpisodeContextEnvelope[],
  clusters: RecurringEpisodeCluster[],
  hypotheses: OntologyHypothesis[],
  generatedAt: string,
): TemporalEventGraph {
  const evidenceById = new Map(evidence.map((item) => [item.id, item]));
  const nodes: OntologyGraphNode[] = [
    ...evidence.map(evidenceNode),
    ...episodes.map(episodeNode),
    ...envelopes.map(contextNode),
    ...clusters.map(clusterNode),
    ...hypotheses.map((item) => hypothesisNode(item, evidenceById)),
    ...hypotheses.flatMap((item) => item.predictions.map((prediction) => ({
      id: prediction.id,
      kind: 'prediction' as const,
      label: prediction.statement,
      sources: unique(item.evidenceIds.flatMap((id) => evidenceById.get(id)?.lineageSources ?? [])).sort(),
      deviceIds: unique(item.evidenceIds.flatMap((id) => evidenceById.get(id)?.deviceId ? [evidenceById.get(id)!.deviceId!] : [])).sort(),
      evidenceIds: item.evidenceIds,
      attributes: {
        status: prediction.status,
        expectedMetric: prediction.expectedMetric,
        threshold: prediction.threshold,
      },
      policy: item.policy,
    }))),
    ...hypotheses.filter((item) => item.maturity === 'personal_tendency').map((item) => ({
      id: `tendency:${item.id}`,
      kind: 'tendency' as const,
      label: item.assertion,
      sources: [],
      deviceIds: [],
      evidenceIds: item.evidenceIds,
      attributes: { confidence: item.confidence, scope: item.scope },
      policy: item.policy,
    })),
  ];
  const edges: OntologyGraphEdge[] = [];
  const episodeById = new Map(episodes.map((item) => [item.id, item]));

  for (const episode of episodes) {
    for (const evidenceId of episode.evidenceIds) {
      edges.push(edge(evidenceId, episode.id, 'supports', 1, 'This evidence was used to reconstruct the episode.'));
    }
    const envelope = envelopes.find((item) => item.episodeId === episode.id);
    if (envelope) {
      edges.push(edge(envelope.id, episode.id, 'provides_context_for', 1, 'This envelope describes the evidence before, during and after the episode.'));
    }
  }
  for (const cluster of clusters) {
    for (const episodeId of cluster.episodeIds) {
      edges.push(edge(episodeId, cluster.id, 'belongs_to_cluster', 1, 'The episode matched the recurring comparison key.'));
    }
  }
  for (const hypothesis of hypotheses) {
    edges.push(edge(hypothesis.clusterId, hypothesis.id, 'supports', hypothesis.confidence, 'The recurring cluster is the comparison population for this hypothesis.'));
    for (const factor of hypothesis.factors) {
      const kind = factor.direction === 'contradicts' ? 'contradicts' : 'supports';
      for (const evidenceId of factor.evidenceIds) {
        edges.push(edge(evidenceId, hypothesis.id, kind, factor.weight, factor.explanation));
      }
    }
    for (const prediction of hypothesis.predictions) {
      edges.push(edge(hypothesis.id, prediction.id, 'predicts', hypothesis.confidence, 'The hypothesis makes this falsifiable future prediction.'));
    }
    if (hypothesis.maturity === 'personal_tendency') {
      edges.push(edge(hypothesis.id, `tendency:${hypothesis.id}`, 'supports', hypothesis.confidence, 'Repeated predictive evidence promoted this scoped tendency.'));
    }
  }

  const sortedEpisodes = [...episodes].sort((left, right) => left.startedAt.localeCompare(right.startedAt));
  for (let leftIndex = 0; leftIndex < sortedEpisodes.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < sortedEpisodes.length; rightIndex += 1) {
      const left = sortedEpisodes[leftIndex];
      const right = sortedEpisodes[rightIndex];
      const gap = Date.parse(right.startedAt) - Date.parse(left.endedAt);
      if (gap > 24 * 60 * 60_000) break;
      const overlap = overlapSeconds(left.startedAt, left.endedAt, right.startedAt, right.endedAt);
      if (overlap > 0) edges.push(edge(left.id, right.id, 'overlaps', 1, `${Math.round(overlap)} seconds overlapped.`));
      else edges.push(edge(left.id, right.id, 'precedes', Math.max(0.1, 1 - Math.max(0, gap) / (24 * 60 * 60_000)), 'The earlier episode is retained as possible same-day context.'));
    }
  }

  for (const envelope of envelopes) {
    const episode = episodeById.get(envelope.episodeId);
    if (!episode) continue;
    for (const evidenceId of envelope.evidenceIds.filter((id) => !episode.evidenceIds.includes(id))) {
      edges.push(edge(evidenceId, envelope.id, 'provides_context_for', 0.7, 'This evidence fell within the episode context horizon.'));
    }
  }

  return {
    schemaVersion: 1,
    generatedAt,
    nodes: deduplicateNodes(nodes),
    edges: deduplicateEdges(edges),
  };
}

function evidenceNode(item: NormalizedEvidence): OntologyGraphNode {
  return {
    id: item.id,
    kind: 'evidence',
    label: `${item.factType} from ${item.source}`,
    startedAt: item.startedAt,
    endedAt: item.endedAt,
    sources: unique(item.lineageSources).sort(),
    deviceIds: item.deviceId ? [item.deviceId] : [],
    evidenceIds: [item.id],
    attributes: { role: item.role, quality: item.quality, factType: item.factType },
    policy: derivePolicyEnvelope([item]),
  };
}

function episodeNode(item: ReconstructedEpisode): OntologyGraphNode {
  return {
    id: item.id,
    kind: 'episode',
    label: item.label,
    startedAt: item.startedAt,
    endedAt: item.endedAt,
    sources: item.sources,
    deviceIds: item.deviceIds,
    evidenceIds: item.evidenceIds,
    attributes: { kind: item.kind, comparableKey: item.comparableKey, variantKey: item.variantKey },
    policy: item.policy,
  };
}

function contextNode(item: EpisodeContextEnvelope): OntologyGraphNode {
  return {
    id: item.id,
    kind: 'context',
    label: 'Episode context envelope',
    startedAt: item.beforeStartedAt,
    endedAt: item.afterEndedAt,
    sources: item.sources,
    deviceIds: [],
    evidenceIds: item.evidenceIds,
    attributes: {
      responseDelta: item.physiology.responseDelta ?? null,
      anticipatoryDelta: item.physiology.anticipatoryDelta ?? null,
      recentWorkout: item.movement.recentWorkout,
      sleepHours: item.sleep.hoursInPrevious24,
    },
    policy: item.policy,
  };
}

function clusterNode(item: RecurringEpisodeCluster): OntologyGraphNode {
  return {
    id: item.id,
    kind: 'recurring_cluster',
    label: item.label,
    startedAt: item.firstOccurrenceAt,
    endedAt: item.lastOccurrenceAt,
    sources: [],
    deviceIds: [],
    evidenceIds: [],
    attributes: { occurrenceCount: item.occurrenceCount, historyDayCount: item.historyDayCount, comparableKey: item.comparableKey },
    policy: item.policy,
  };
}

function hypothesisNode(item: OntologyHypothesis, evidenceById: Map<string, NormalizedEvidence>): OntologyGraphNode {
  return {
    id: item.id,
    kind: 'hypothesis',
    label: item.title,
    sources: unique(item.evidenceIds.flatMap((id) => evidenceById.get(id)?.lineageSources ?? [])).sort(),
    deviceIds: unique(item.evidenceIds.flatMap((id) => evidenceById.get(id)?.deviceId ? [evidenceById.get(id)!.deviceId!] : [])).sort(),
    evidenceIds: item.evidenceIds,
    attributes: { status: item.status, maturity: item.maturity, confidence: item.confidence, scope: item.scope },
    policy: item.policy,
  };
}

function edge(fromId: string, toId: string, kind: OntologyGraphEdge['kind'], strength: number, explanation: string): OntologyGraphEdge {
  return {
    id: `edge:${stableHash(`${fromId}|${toId}|${kind}`)}`,
    fromId,
    toId,
    kind,
    strength,
    explanation,
  };
}

function deduplicateNodes(nodes: OntologyGraphNode[]) {
  return [...new Map(nodes.map((item) => [item.id, item])).values()];
}

function deduplicateEdges(edges: OntologyGraphEdge[]) {
  return [...new Map(edges.map((item) => [item.id, item])).values()];
}
