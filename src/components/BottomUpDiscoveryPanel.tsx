import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import type { DenominatorKind } from '../analytics/denominatorLensEngine';
import type { DiscoveryFeedbackEntry } from '../data/contracts';
import type { BottomUpDiscovery, BottomUpDiscoveryResult, DiscoveryMaturity, PullLearningPrompt } from '../ontology/bottomUpDiscoveryEngine';
import { radius, ThemePalette, useTheme } from '../theme';
import { GlassBevelCard } from './AtmosphereEngine';

interface BottomUpDiscoveryPanelProps {
  result: BottomUpDiscoveryResult;
  feedback?: Record<string, DiscoveryFeedbackEntry>;
  onSetPlaceLabel?: (placeId: string, label: string | null) => Promise<void> | void;
  onSetDiscoveryFeedback?: (discoveryId: string, answer: 'fits' | 'does_not_fit' | null) => Promise<void> | void;
  onInspectLens?: (lens: DenominatorKind) => void;
}

function lensForDiscovery(item: BottomUpDiscovery): DenominatorKind {
  const lower = item.title.toLowerCase();
  if (lower.includes('sleep') || lower.includes('bedtime')) return 'sleep';
  if (item.primitive === 'place_signature' || item.primitive === 'place_behavior') return 'location';
  if (item.primitive === 'app_physiology' || item.domains.includes('health')) return 'body';
  return 'digital';
}

export function BottomUpDiscoveryPanel({
  result,
  feedback = {},
  onSetPlaceLabel,
  onSetDiscoveryFeedback,
  onInspectLens,
}: BottomUpDiscoveryPanelProps) {
  const { palette } = useTheme();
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
    <View style={{ marginTop: 12, gap: 12 }}>
      {result.discoveries.length > 0 && (
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: palette.ink }}>Cross-domain discoveries</Text>
            <Text style={{ fontSize: 10, fontWeight: '700', color: palette.moss, textTransform: 'uppercase', letterSpacing: 0.8 }}>
              {result.observedDomains.join(' · ')}
            </Text>
          </View>
          {result.discoveries.map((item) => {
            const selectedAnswer = item.id in localFeedback ? localFeedback[item.id] : (feedback[item.id]?.answer ?? null);
            return (
              <DiscoveryCard
                key={item.id}
                item={item}
                palette={palette}
                expanded={expandedId === item.id}
                selectedAnswer={selectedAnswer}
                busy={busyId === item.id}
                onToggle={() => setExpandedId(expandedId === item.id ? null : item.id)}
                onFeedback={(answer) => void handleDiscoveryFeedback(item.id, selectedAnswer === answer ? null : answer)}
                onInspectLens={onInspectLens ? () => onInspectLens(lensForDiscovery(item)) : undefined}
              />
            );
          })}
        </View>
      )}

      {result.learningPrompts.length > 0 && (
        <View style={{ backgroundColor: palette.mossSoft, borderRadius: radius.large, borderWidth: 1, borderColor: palette.line, padding: 15 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: promptsOpen }}
            onPress={() => setPromptsOpen(!promptsOpen)}
            style={{ flexDirection: 'row', alignItems: 'center', minHeight: 40, gap: 12 }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 9, fontWeight: '800', letterSpacing: 1, color: palette.moss }}>OPTIONAL · PULL-ONLY</Text>
              <Text style={{ fontSize: 14, fontWeight: '700', color: palette.ink, marginTop: 2 }}>
                Help ATIRA learn faster ({result.learningPrompts.length})
              </Text>
            </View>
            <Text style={{ fontSize: 12, fontWeight: '700', color: palette.moss }}>{promptsOpen ? 'Close' : 'Explore'}</Text>
          </Pressable>
          {promptsOpen && (
            <View style={{ marginTop: 12, gap: 10 }}>
              <Text style={{ fontSize: 12, color: palette.inkSoft }}>
                Completely optional — ATIRA keeps learning hands-off if you skip these.
              </Text>
              {result.learningPrompts.map((prompt) => (
                <View key={prompt.id} style={{ backgroundColor: palette.surface, borderRadius: radius.medium, borderWidth: 1, borderColor: palette.line, padding: 14 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: palette.ink }}>{prompt.question}</Text>
                  <Text style={{ fontSize: 12, color: palette.inkSoft, marginTop: 4 }}>{prompt.context}</Text>
                  {prompt.suggestedLabels && (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                      {prompt.suggestedLabels.map((label) => {
                        const selected = answered[prompt.id] === label;
                        return (
                          <Pressable
                            key={label}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            disabled={busyId === prompt.id}
                            onPress={() => void handlePromptChip(prompt, label)}
                            style={{
                              paddingHorizontal: 12,
                              paddingVertical: 8,
                              borderRadius: radius.pill,
                              borderWidth: 1,
                              borderColor: selected ? palette.ink : palette.line,
                              backgroundColor: selected ? palette.ink : palette.surfaceMuted,
                            }}
                          >
                            <Text style={{ fontSize: 11, fontWeight: '700', color: selected ? palette.canvas : palette.ink }}>{label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
                  {answered[prompt.id] && <Text style={{ fontSize: 11, fontWeight: '700', color: palette.moss, marginTop: 8 }}>Noted: {answered[prompt.id]}</Text>}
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
  palette,
  expanded,
  selectedAnswer,
  busy,
  onToggle,
  onFeedback,
  onInspectLens,
}: {
  item: BottomUpDiscovery;
  palette: ThemePalette;
  expanded: boolean;
  selectedAnswer: 'fits' | 'does_not_fit' | null;
  busy: boolean;
  onToggle: () => void;
  onFeedback: (answer: 'fits' | 'does_not_fit') => void;
  onInspectLens?: () => void;
}) {
  const badgeMeta: Record<DiscoveryMaturity, { label: string; bg: string; color: string }> = {
    early_signal: { label: 'EARLY SIGNAL · WATCHING', bg: palette.amberSoft, color: palette.amber },
    emerging: { label: 'EMERGING PATTERN', bg: palette.mossSoft, color: palette.moss },
    established: { label: 'ESTABLISHED HABIT', bg: palette.ink, color: palette.canvas },
  };
  const badge = badgeMeta[item.maturity];
  const maxVal = item.comparison ? Math.max(...item.comparison.values.map(Math.abs), 1) : 1;

  const lens = lensForDiscovery(item);
  const accentGlow = lens === 'sleep' ? palette.indigo : lens === 'body' ? palette.coral : lens === 'location' ? palette.moss : palette.blue;

  return (
    <GlassBevelCard accentGlow={accentGlow} padding={18}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ backgroundColor: badge.bg, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill }}>
          <Text style={{ fontSize: 9, fontWeight: '800', letterSpacing: 0.7, color: badge.color }}>{badge.label}</Text>
        </View>
        <Text style={{ fontSize: 10, fontWeight: '700', letterSpacing: 0.9, color: palette.inkSoft }}>
          {item.domains.map((d) => d.toUpperCase()).join(' × ')}
          {item.correlation !== undefined ? `  ·  ρ ${item.correlation >= 0 ? '+' : ''}${item.correlation.toFixed(2)}` : ''}
        </Text>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 18, lineHeight: 24, fontWeight: '700', color: palette.ink }}>{item.title}</Text>
          <Text style={{ fontSize: 13, lineHeight: 20, color: palette.inkSoft, marginTop: 5 }}>{item.summary}</Text>
          <Text style={{ fontSize: 12, lineHeight: 18, color: palette.moss, fontWeight: '600', marginTop: 5 }}>{item.coachingNote}</Text>
        </View>
        <DiscoveryGlyph item={item} palette={palette} />
      </View>

      {item.comparison && (
        <View style={{ gap: 8, marginTop: 14 }}>
          {item.comparison.labels.map((label, idx) => {
            const rawVal = Math.abs(item.comparison!.values[idx]);
            const pct = rawVal <= 0 ? 0 : Math.max(4, Math.round((rawVal / maxVal) * 100));
            const primaryBarColour =
              lens === 'body' ? palette.coral : lens === 'sleep' ? palette.indigo : lens === 'digital' ? palette.blue : palette.moss;
            return (
              <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text style={{ width: 130, fontSize: 11, color: palette.inkSoft }}>{label}</Text>
                <View style={{ flex: 1, height: 8, borderRadius: 6, backgroundColor: palette.recessedWell, overflow: 'hidden' }}>
                  {pct > 0 && (
                    <View
                      style={{
                        height: 8,
                        borderRadius: 6,
                        width: `${pct}%`,
                        backgroundColor: idx === 0 ? primaryBarColour : palette.inkMuted,
                        opacity: idx === 0 ? 1 : 0.55,
                      }}
                    />
                  )}
                </View>
                <Text style={{ minWidth: 64, textAlign: 'right', fontSize: 11, fontWeight: '700', color: palette.ink, fontVariant: ['tabular-nums'] }}>
                  {item.comparison!.values[idx]}{item.comparison!.unit}
                </Text>
              </View>
            );
          })}
        </View>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: palette.line }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={onToggle} style={{ minHeight: 34, justifyContent: 'center' }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: palette.moss }}>{expanded ? 'Hide evidence' : 'Why this?'}</Text>
          </Pressable>
          {onInspectLens && (
            <Pressable accessibilityRole="button" onPress={onInspectLens} style={{ minHeight: 34, justifyContent: 'center' }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.indigo }}>Inspect in Lens →</Text>
            </Pressable>
          )}
        </View>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(['fits', 'does_not_fit'] as const).map((answer) => {
            const selected = selectedAnswer === answer;
            return (
              <Pressable
                key={answer}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                disabled={busy}
                onPress={() => onFeedback(answer)}
                style={{
                  minHeight: 34,
                  paddingHorizontal: 12,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: selected ? palette.moss : palette.line,
                  backgroundColor: selected ? palette.mossSoft : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: selected ? palette.moss : palette.inkSoft }}>
                  {answer === 'fits' ? 'Spot on' : 'Off base'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {expanded && (
        <View style={{ backgroundColor: palette.surfaceElevated, borderRadius: radius.medium, borderWidth: 1, borderColor: palette.line, padding: 12, marginTop: 10 }}>
          <Text style={{ fontSize: 11, fontWeight: '700', color: palette.ink }}>Supporting evidence</Text>
          {item.evidence.map((line) => <Text key={line} style={{ fontSize: 11, lineHeight: 17, color: palette.inkSoft, marginTop: 4 }}>• {line}</Text>)}
          <Text style={{ fontSize: 11, fontWeight: '700', color: palette.ink, marginTop: 10 }}>Other possibilities to watch</Text>
          {item.alternatives.map((line) => <Text key={line} style={{ fontSize: 11, lineHeight: 17, color: palette.inkSoft, marginTop: 4 }}>• {line}</Text>)}
          <Text style={{ fontSize: 10, fontWeight: '700', color: palette.moss, marginTop: 8 }}>{item.observationIds.length} observations · bottom-up discovery</Text>
        </View>
      )}
    </GlassBevelCard>
  );
}

/** Bespoke mini SVG visual matched to the discovery's mathematical signature. */
function DiscoveryGlyph({ item, palette }: { item: BottomUpDiscovery; palette: ThemePalette }) {
  const size = 64;
  if (item.primitive === 'place_signature') {
    return (
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Defs>
          <RadialGradient id="dgCoral" cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={palette.coralGlow} stopOpacity="0.65" />
            <Stop offset="100%" stopColor={palette.coralGlow} stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect x="2" y="2" width="60" height="60" rx="16" fill={palette.mapBgStart} />
        <Circle cx="32" cy="32" r="22" fill="url(#dgCoral)" />
        <Circle cx="32" cy="32" r="6" fill={palette.coralGlow} />
      </Svg>
    );
  }
  if (item.primitive === 'app_physiology') {
    return (
      <Svg width={size} height={size} viewBox="0 0 64 64">
        <Rect x="2" y="2" width="60" height="60" rx="16" fill={palette.surfaceElevated} />
        <Path d="M 10 42 L 20 42 L 26 22 L 34 46 L 40 28 L 46 38 L 54 38" stroke={palette.coralGlow} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
    );
  }
  // Universal correlation trend curve
  const positive = (item.correlation ?? 1) >= 0;
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Defs>
        <LinearGradient id="dgTrend" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor={palette.indigoGlow} />
          <Stop offset="100%" stopColor={palette.mossGlow} />
        </LinearGradient>
      </Defs>
      <Rect x="2" y="2" width="60" height="60" rx="16" fill={palette.sleepBgStart} />
      <Path
        d={positive ? 'M 12 46 Q 28 38, 52 16' : 'M 12 18 Q 28 30, 52 46'}
        stroke="url(#dgTrend)"
        strokeWidth="3"
        strokeLinecap="round"
        fill="none"
      />
      <Circle cx="16" cy={positive ? 44 : 20} r="3" fill={palette.indigoGlow} />
      <Circle cx="32" cy="32" r="3" fill={palette.blue} />
      <Circle cx="49" cy={positive ? 18 : 44} r="3.5" fill={palette.mossGlow} />
    </Svg>
  );
}
