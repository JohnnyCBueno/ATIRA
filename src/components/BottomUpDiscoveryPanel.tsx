import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { DiscoveryFeedbackEntry } from '../data/contracts';
import type { BottomUpDiscovery, BottomUpDiscoveryResult, DiscoveryMaturity, PullLearningPrompt } from '../ontology/bottomUpDiscoveryEngine';
import { colours, radius } from '../theme';

const maturityBadge: Record<DiscoveryMaturity, { label: string; bg: string; color: string }> = {
  early_signal: { label: 'EARLY SIGNAL · WATCHING', bg: colours.amberSoft, color: '#8A641E' },
  emerging: { label: 'EMERGING PATTERN', bg: colours.mossSoft, color: colours.moss },
  established: { label: 'ESTABLISHED HABIT', bg: colours.ink, color: colours.white },
};

interface BottomUpDiscoveryPanelProps {
  result: BottomUpDiscoveryResult;
  feedback?: Record<string, DiscoveryFeedbackEntry>;
  onSetPlaceLabel?: (placeId: string, label: string | null) => Promise<void> | void;
  onSetDiscoveryFeedback?: (discoveryId: string, answer: 'fits' | 'does_not_fit' | null) => Promise<void> | void;
}

export function BottomUpDiscoveryPanel({ result, feedback = {}, onSetPlaceLabel, onSetDiscoveryFeedback }: BottomUpDiscoveryPanelProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [promptsOpen, setPromptsOpen] = useState(false);
  const [answered, setAnswered] = useState<Record<string, string>>({});
  const [localFeedback, setLocalFeedback] = useState<Record<string, 'fits' | 'does_not_fit' | null>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  if (result.discoveries.length === 0 && result.learningPrompts.length === 0) return null;

  const handleDiscoveryFeedback = async (discoveryId: string, answer: 'fits' | 'does_not_fit' | null) => {
    setBusyId(discoveryId);
    setLocalFeedback((prev) => ({ ...prev, [discoveryId]: answer }));
    try {
      await onSetDiscoveryFeedback?.(discoveryId, answer);
    } finally {
      setBusyId(null);
    }
  };

  const handlePromptChip = async (prompt: PullLearningPrompt, label: string) => {
    setBusyId(prompt.id);
    setAnswered((prev) => ({ ...prev, [prompt.id]: label }));
    try {
      if (prompt.kind === 'name_place') {
        await onSetPlaceLabel?.(prompt.targetId, label);
      } else if (prompt.kind === 'verify_signal') {
        const mapped = label === 'Spot on' ? 'fits' : label === 'Off base' ? 'does_not_fit' : null;
        if (mapped) await onSetDiscoveryFeedback?.(prompt.targetId, mapped);
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <View style={styles.root}>
      {result.discoveries.length > 0 && (
        <View>
          <View style={styles.header}>
            <Text style={styles.sectionTitle}>Cross-domain discoveries</Text>
            <Text style={styles.sectionMeta}>{result.observedDomains.join(' · ')}</Text>
          </View>
          {result.discoveries.map((item) => {
            const selectedAnswer = item.id in localFeedback ? localFeedback[item.id] : (feedback[item.id]?.answer ?? null);
            return (
              <DiscoveryCard
                key={item.id}
                item={item}
                expanded={expandedId === item.id}
                selectedAnswer={selectedAnswer}
                busy={busyId === item.id}
                onToggle={() => setExpandedId(expandedId === item.id ? null : item.id)}
                onFeedback={(answer) => void handleDiscoveryFeedback(item.id, selectedAnswer === answer ? null : answer)}
              />
            );
          })}
        </View>
      )}

      {result.learningPrompts.length > 0 && (
        <View style={styles.pullBox}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: promptsOpen }}
            onPress={() => setPromptsOpen(!promptsOpen)}
            style={styles.pullToggle}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.pullKicker}>OPTIONAL · PULL-ONLY</Text>
              <Text style={styles.pullTitle}>Help ATIRA learn faster ({result.learningPrompts.length})</Text>
            </View>
            <Text style={styles.pullAction}>{promptsOpen ? 'Close' : 'Explore'}</Text>
          </Pressable>
          {promptsOpen && (
            <View style={styles.pullList}>
              <Text style={styles.pullNote}>Completely optional — ATIRA keeps learning hands-off if you skip these.</Text>
              {result.learningPrompts.map((prompt) => (
                <View key={prompt.id} style={styles.promptCard}>
                  <Text style={styles.promptQuestion}>{prompt.question}</Text>
                  <Text style={styles.promptContext}>{prompt.context}</Text>
                  {prompt.suggestedLabels && (
                    <View style={styles.chipRow}>
                      {prompt.suggestedLabels.map((label) => {
                        const selected = answered[prompt.id] === label;
                        return (
                          <Pressable
                            key={label}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            disabled={busyId === prompt.id}
                            onPress={() => void handlePromptChip(prompt, label)}
                            style={[styles.chip, selected && styles.chipSelected]}
                          >
                            <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
                  {answered[prompt.id] && <Text style={styles.savedNote}>Noted: {answered[prompt.id]}</Text>}
                </View>
              ))}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

function DiscoveryCard({
  item,
  expanded,
  selectedAnswer,
  busy,
  onToggle,
  onFeedback,
}: {
  item: BottomUpDiscovery;
  expanded: boolean;
  selectedAnswer: 'fits' | 'does_not_fit' | null;
  busy: boolean;
  onToggle: () => void;
  onFeedback: (answer: 'fits' | 'does_not_fit') => void;
}) {
  const badge = maturityBadge[item.maturity];
  const maxVal = item.comparison ? Math.max(...item.comparison.values, 1) : 1;
  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={[styles.badge, { backgroundColor: badge.bg }]}>
          <Text style={[styles.badgeText, { color: badge.color }]}>{badge.label}</Text>
        </View>
        <Text style={styles.domains}>{item.domains.map((d) => d.toUpperCase()).join(' × ')}</Text>
      </View>
      <Text style={styles.title}>{item.title}</Text>
      <Text style={styles.summary}>{item.summary}</Text>
      <Text style={styles.coaching}>{item.coachingNote}</Text>
      {item.comparison && (
        <View style={styles.comparison}>
          {item.comparison.labels.map((label, idx) => (
            <View key={label} style={styles.compRow}>
              <Text style={styles.compLabel}>{label}</Text>
              <View style={styles.compTrack}>
                <View style={[styles.compFill, { width: `${Math.max(4, Math.round((item.comparison!.values[idx] / maxVal) * 100))}%`, backgroundColor: idx === 0 ? colours.coral : colours.moss }]} />
              </View>
              <Text style={styles.compVal}>{item.comparison!.values[idx]}{item.comparison!.unit}</Text>
            </View>
          ))}
        </View>
      )}
      <View style={styles.actionRow}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={onToggle} style={styles.whyButton}>
          <Text style={styles.whyText}>{expanded ? 'Hide evidence' : 'Why this?'}</Text>
        </Pressable>
        <View style={styles.feedbackButtons}>
          {(['fits', 'does_not_fit'] as const).map((answer) => {
            const selected = selectedAnswer === answer;
            return (
              <Pressable
                key={answer}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                disabled={busy}
                onPress={() => onFeedback(answer)}
                style={[styles.feedbackButton, selected && styles.feedbackButtonSelected]}
              >
                <Text style={[styles.feedbackButtonText, selected && styles.feedbackButtonTextSelected]}>
                  {answer === 'fits' ? 'Spot on' : 'Off base'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {expanded && (
        <View style={styles.evidenceBox}>
          <Text style={styles.evidenceHeading}>Supporting evidence</Text>
          {item.evidence.map((line) => <Text key={line} style={styles.evidenceLine}>• {line}</Text>)}
          <Text style={[styles.evidenceHeading, { marginTop: 10 }]}>Other possibilities to watch</Text>
          {item.alternatives.map((line) => <Text key={line} style={styles.evidenceLine}>• {line}</Text>)}
          <Text style={styles.evidenceCount}>{item.observationIds.length} observations · bottom-up discovery</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { marginTop: 18 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 10 },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: colours.ink },
  sectionMeta: { fontSize: 10, fontWeight: '700', color: colours.moss, textTransform: 'uppercase' },
  card: { backgroundColor: colours.surface, borderRadius: radius.large, borderWidth: 1, borderColor: colours.line, padding: 18, marginBottom: 10 },
  topRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  badge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.pill },
  badgeText: { fontSize: 9, fontWeight: '800', letterSpacing: 0.7 },
  domains: { fontSize: 9, fontWeight: '700', letterSpacing: 0.9, color: colours.inkSoft },
  title: { fontSize: 17, lineHeight: 23, fontWeight: '700', color: colours.ink, marginTop: 10 },
  summary: { fontSize: 13, lineHeight: 20, color: colours.inkSoft, marginTop: 6 },
  coaching: { fontSize: 12, lineHeight: 18, color: colours.moss, fontWeight: '600', marginTop: 6 },
  comparison: { gap: 8, marginTop: 14 },
  compRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  compLabel: { width: 130, fontSize: 11, color: colours.inkSoft },
  compTrack: { flex: 1, height: 8, borderRadius: 6, backgroundColor: colours.surfaceMuted, overflow: 'hidden' },
  compFill: { height: 8, borderRadius: 6 },
  compVal: { minWidth: 64, textAlign: 'right', fontSize: 11, fontWeight: '700', color: colours.ink },
  actionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colours.line },
  whyButton: { minHeight: 38, justifyContent: 'center' },
  whyText: { fontSize: 11, fontWeight: '700', color: colours.moss },
  feedbackButtons: { flexDirection: 'row', gap: 8 },
  feedbackButton: { minHeight: 36, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: colours.line, alignItems: 'center', justifyContent: 'center' },
  feedbackButtonSelected: { backgroundColor: '#E2EEE5', borderColor: colours.moss },
  feedbackButtonText: { fontSize: 11, fontWeight: '700', color: colours.moss },
  feedbackButtonTextSelected: { color: colours.ink },
  evidenceBox: { backgroundColor: colours.surfaceMuted, borderRadius: radius.medium, padding: 12, marginTop: 6 },
  evidenceHeading: { fontSize: 11, fontWeight: '700', color: colours.ink },
  evidenceLine: { fontSize: 11, lineHeight: 17, color: colours.inkSoft, marginTop: 4 },
  evidenceCount: { fontSize: 9, fontWeight: '700', color: colours.moss, marginTop: 8 },
  pullBox: { marginTop: 10, backgroundColor: colours.mossSoft, borderRadius: radius.large, borderWidth: 1, borderColor: colours.line, padding: 14 },
  pullToggle: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 12 },
  pullKicker: { fontSize: 9, fontWeight: '800', letterSpacing: 0.9, color: colours.moss },
  pullTitle: { fontSize: 14, fontWeight: '700', color: colours.ink, marginTop: 2 },
  pullAction: { fontSize: 12, fontWeight: '700', color: colours.moss },
  pullList: { marginTop: 10, gap: 10 },
  pullNote: { fontSize: 11, color: colours.inkSoft },
  promptCard: { backgroundColor: colours.surface, borderRadius: radius.medium, borderWidth: 1, borderColor: colours.line, padding: 14 },
  promptQuestion: { fontSize: 13, fontWeight: '700', color: colours.ink },
  promptContext: { fontSize: 11, lineHeight: 17, color: colours.inkSoft, marginTop: 4 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.surfaceMuted },
  chipSelected: { backgroundColor: colours.ink, borderColor: colours.ink },
  chipText: { fontSize: 11, fontWeight: '600', color: colours.ink },
  chipTextSelected: { color: colours.white },
  savedNote: { fontSize: 11, fontWeight: '700', color: colours.moss, marginTop: 8 },
});
