import { EvidenceSource } from '../domain/types';
import { NormalizedEvidence, SourceCoverageAssessment } from '../triangulation/contracts';

export type TemporalPrecision =
  | 'exact_transition'
  | 'bounded_interval'
  | 'approximate_cluster'
  | 'hourly_aggregate'
  | 'daily_aggregate'
  | 'unknown';

export type DataResidency =
  | 'local_device_only'
  | 'report_extension_only'
  | 'e2ee_user_vault'
  | 'provider_cloud'
  | 'explicit_user_export';

export type TransferPolicy =
  | 'never_export'
  | 'user_devices_e2ee'
  | 'explicit_user_export'
  | 'provider_defined';

export interface EvidencePolicy {
  residency: DataResidency;
  transferPolicy: TransferPolicy;
  temporalPrecision: TemporalPrecision;
}

export type OntologyNodeKind =
  | 'evidence'
  | 'episode'
  | 'context'
  | 'recurring_cluster'
  | 'hypothesis'
  | 'prediction'
  | 'tendency';

export type OntologyEdgeKind =
  | 'overlaps'
  | 'precedes'
  | 'follows'
  | 'uses_device'
  | 'belongs_to_cluster'
  | 'provides_context_for'
  | 'supports'
  | 'contradicts'
  | 'predicts'
  | 'revises';

export interface OntologyGraphNode {
  id: string;
  kind: OntologyNodeKind;
  label: string;
  startedAt?: string;
  endedAt?: string;
  sources: EvidenceSource[];
  deviceIds: string[];
  evidenceIds: string[];
  attributes: Record<string, string | number | boolean | null>;
  policy: EvidencePolicy;
}

export interface OntologyGraphEdge {
  id: string;
  fromId: string;
  toId: string;
  kind: OntologyEdgeKind;
  strength: number;
  explanation: string;
}

export interface TemporalEventGraph {
  schemaVersion: 1;
  generatedAt: string;
  nodes: OntologyGraphNode[];
  edges: OntologyGraphEdge[];
}

export type EpisodeKind =
  | 'digital_session'
  | 'meeting'
  | 'workout'
  | 'sleep'
  | 'movement'
  | 'place_visit'
  | 'other';

export interface ReconstructedEpisode {
  id: string;
  kind: EpisodeKind;
  label: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  source: EvidenceSource;
  sources: EvidenceSource[];
  deviceIds: string[];
  evidenceIds: string[];
  observationIds: string[];
  attributes: Record<string, string | number | boolean | null>;
  comparableKey: string;
  variantKey: string;
  policy: EvidencePolicy;
}

export interface RecurringEpisodeCluster {
  id: string;
  comparableKey: string;
  label: string;
  episodeIds: string[];
  occurrenceCount: number;
  firstOccurrenceAt: string;
  lastOccurrenceAt: string;
  historyDayCount: number;
  variants: Array<{
    key: string;
    label: string;
    episodeIds: string[];
    occurrenceCount: number;
  }>;
  policy: EvidencePolicy;
}

export interface PhysiologicalContext {
  sampleCountBefore: number;
  sampleCountDuring: number;
  sampleCountAfter: number;
  baselineHeartRate?: number;
  preEpisodeHeartRate?: number;
  duringHeartRate?: number;
  peakHeartRate?: number;
  afterHeartRate?: number;
  responseDelta?: number;
  anticipatoryDelta?: number;
  recoveryDelta?: number;
}

export interface MovementContext {
  secondsBefore: number;
  secondsDuring: number;
  secondsAfter: number;
  recentWorkout: boolean;
  minutesSinceWorkout?: number;
}

export interface SleepContext {
  hoursInPrevious24: number | null;
  evidenceIds: string[];
}

export interface InteractionContext {
  interactiveSeconds: number;
  passiveSeconds: number;
  activeSeconds: number;
}

export interface EpisodeContextEnvelope {
  id: string;
  episodeId: string;
  beforeStartedAt: string;
  afterEndedAt: string;
  evidenceIds: string[];
  sources: EvidenceSource[];
  coverage: SourceCoverageAssessment[];
  physiology: PhysiologicalContext;
  movement: MovementContext;
  sleep: SleepContext;
  interaction: InteractionContext;
  policy: EvidencePolicy;
}

export type HypothesisKind =
  | 'episode_linked_physiological_demand'
  | 'preceding_exertion'
  | 'sleep_context'
  | 'sensor_or_coverage_artifact'
  | 'unexplained_context';

export type HypothesisStatus = 'active' | 'supported' | 'weakened' | 'replaced' | 'rejected';
export type OntologyMaturity = 'observation' | 'active_hypothesis' | 'established_pattern' | 'personal_tendency';

export interface HypothesisFactor {
  id: string;
  label: string;
  direction: 'supports' | 'contradicts' | 'limits';
  weight: number;
  explanation: string;
  evidenceIds: string[];
}

export interface OntologyPrediction {
  id: string;
  hypothesisId: string;
  createdAt: string;
  targetComparableKey: string;
  targetVariantKey?: string;
  afterEpisodeId?: string;
  statement: string;
  expectedMetric: 'heart_rate_response' | 'pre_episode_elevation' | 'recovery';
  comparator: 'greater_than_cluster_median' | 'greater_than_threshold' | 'less_than_threshold';
  threshold: number;
  condition: 'any' | 'recent_exertion' | 'short_sleep' | 'equivalent_coverage';
  status: 'pending' | 'correct' | 'incorrect' | 'inconclusive';
  evaluatedAt?: string;
  outcomeEpisodeId?: string;
  observedValue?: number;
}

export interface OntologyHypothesis {
  id: string;
  kind: HypothesisKind;
  clusterId: string;
  scope: string;
  title: string;
  assertion: string;
  status: HypothesisStatus;
  maturity: OntologyMaturity;
  confidence: number;
  supportingOccurrenceCount: number;
  contradictoryOccurrenceCount: number;
  sufficientlyObservedOccurrenceCount: number;
  factors: HypothesisFactor[];
  alternatives: string[];
  predictions: OntologyPrediction[];
  evidenceIds: string[];
  observationIds: string[];
  policy: EvidencePolicy;
}

export interface ConfidenceComponent {
  id: string;
  label: string;
  value: number;
  contribution: number;
  explanation: string;
}

export interface OntologyDecisionRecord {
  id: string;
  schemaVersion: 1;
  engineVersion: string;
  ruleVersion: string;
  createdAt: string;
  subjectType: 'episode' | 'cluster' | 'hypothesis' | 'tendency';
  subjectId: string;
  evaluatedInterval: { startedAt: string; endedAt: string };
  maturity: OntologyMaturity;
  status: HypothesisStatus;
  headline: string;
  explanation: string;
  confidence: number;
  confidenceComponents: ConfidenceComponent[];
  evidence: Array<{
    evidenceId: string;
    role: NormalizedEvidence['role'];
    source: NormalizedEvidence['source'];
    deviceId?: string;
    observationIds: string[];
    relation: 'support' | 'contradiction' | 'context';
    localOnly: boolean;
  }>;
  coverage: SourceCoverageAssessment[];
  reasoning: string[];
  alternatives: string[];
  predictions: OntologyPrediction[];
  correctionIds: string[];
  policy: EvidencePolicy;
}

export interface OntologyFeedback {
  id: string;
  hypothesisId: string;
  answer: 'yes' | 'no';
  createdAt: string;
  note?: string;
}

export interface PersonalOntologyInput {
  evidence: NormalizedEvidence[];
  coverageWindows: import('../triangulation/contracts').SourceCoverageWindow[];
  generatedAt: string;
  previousHypotheses?: OntologyHypothesis[];
  feedback?: OntologyFeedback[];
}

export interface PersonalOntologyResult {
  engineVersion: string;
  episodes: ReconstructedEpisode[];
  clusters: RecurringEpisodeCluster[];
  envelopes: EpisodeContextEnvelope[];
  hypotheses: OntologyHypothesis[];
  decisionRecords: OntologyDecisionRecord[];
  graph: TemporalEventGraph;
  blockedReasons: string[];
}
