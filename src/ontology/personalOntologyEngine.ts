import { buildContextEnvelopes } from './contextEnvelopeEngine';
import { PersonalOntologyInput, PersonalOntologyResult } from './contracts';
import { buildDecisionRecords } from './decisionRecordEngine';
import { reconstructEpisodes } from './episodeEngine';
import { buildTemporalEventGraph } from './eventGraphEngine';
import { buildCompetingHypotheses, ONTOLOGY_ENGINE_VERSION } from './hypothesisEngine';
import { clusterRecurringEpisodes } from './recurringEpisodeEngine';

export function buildPersonalOntology(input: PersonalOntologyInput): PersonalOntologyResult {
  const episodes = reconstructEpisodes(input.evidence);
  const clusters = clusterRecurringEpisodes(episodes);
  const envelopes = buildContextEnvelopes(episodes, input.evidence, input.coverageWindows);
  const hypotheses = buildCompetingHypotheses(
    clusters,
    episodes,
    envelopes,
    input.evidence,
    input.generatedAt,
    input.previousHypotheses,
    input.feedback,
  );
  const decisionRecords = buildDecisionRecords(
    hypotheses,
    clusters,
    envelopes,
    input.evidence,
    input.feedback ?? [],
    input.generatedAt,
  );
  const graph = buildTemporalEventGraph(input.evidence, episodes, envelopes, clusters, hypotheses, input.generatedAt);
  const blockedReasons: string[] = [];
  if (episodes.length === 0) blockedReasons.push('No meaningful episodes were reconstructed from the supplied evidence.');
  if (clusters.length === 0) blockedReasons.push('No recurring episode cluster met the minimum occurrence and history gates.');
  if (clusters.length > 0 && hypotheses.length === 0) {
    blockedReasons.push('Recurring episodes exist, but comparable physiological evidence did not support a discriminating hypothesis.');
  }
  return {
    engineVersion: ONTOLOGY_ENGINE_VERSION,
    episodes,
    clusters,
    envelopes,
    hypotheses,
    decisionRecords,
    graph,
    blockedReasons,
  };
}
