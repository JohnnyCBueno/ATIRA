import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import type { LifeChapter, LifeDayFusion } from '../reconstruction/lifeChaptersEngine';
import { colours, createAppStyles, radius, useTheme } from '../theme';

interface Props {
  fusion: LifeDayFusion;
  onSetPlaceLabel?: (placeId: string, label: string | null) => Promise<void> | void;
  onOpenSources?: () => void;
}

const QUICK_PLACE_NAMES = ['Home', 'Work', 'Gym', 'Cafe'];

const chapterStyle: Record<LifeChapter['kind'], { dot: string; bg: string; label: string }> = {
  sleep: { dot: colours.indigo, bg: colours.indigoSoft, label: 'SLEEP' },
  stay: { dot: colours.moss, bg: colours.mossSoft, label: 'PLACE' },
  journey: { dot: colours.coral, bg: colours.coralSoft, label: 'MOVE' },
  workout: { dot: colours.coral, bg: colours.coralSoft, label: 'BODY' },
  digital_block: { dot: colours.ink, bg: colours.surfaceMuted, label: 'FOCUS' },
};

export function LifeDayView({ fusion, onSetPlaceLabel, onOpenSources }: Props) {
  const { palette } = useTheme();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [namingPlaceId, setNamingPlaceId] = useState<string | null>(null);
  const [customLabel, setCustomLabel] = useState('');

  const { summary, chapters, tracks } = fusion;
  const totalDigitalMinutes = summary.digitalByDevice.reduce((acc, d) => acc + d.totalMinutes, 0);
  const weightedHandsOn = summary.digitalByDevice.filter((d) => d.handsOnShare !== undefined);
  const avgHandsOn = weightedHandsOn.length > 0
    ? Math.round(weightedHandsOn.reduce((acc, d) => acc + d.handsOnShare! * d.totalMinutes, 0) / Math.max(1, weightedHandsOn.reduce((acc, d) => acc + d.totalMinutes, 0)))
    : null;

  const hasAnyRibbon = tracks.places.length > 0 || tracks.digital.length > 0 || tracks.health.length > 0;

  const savePlaceName = async (placeId: string, label: string) => {
    const trimmed = label.trim();
    if (!trimmed) return;
    await onSetPlaceLabel?.(placeId, trimmed);
    setNamingPlaceId(null);
    setCustomLabel('');
  };

  return (
    <View style={styles.root}>
      {/* 1. 24-Hour Multi-Track Life Ribbon — 0.5-second visual Gestalt of the whole day */}
      <View style={[styles.ribbonCard, { backgroundColor: palette.surface, borderColor: palette.line }]}>
        <View style={styles.ribbonHeader}>
          <Text style={[styles.ribbonTitle, { color: palette.ink }]}>24-hour rhythm</Text>
          <View style={styles.legendRow}>
            <LegendDot colour={palette.indigo} label="Sleep" textColour={palette.inkSoft} />
            <LegendDot colour={palette.moss} label="Places" textColour={palette.inkSoft} />
            <LegendDot colour={palette.blue} label="Screen" textColour={palette.inkSoft} />
            <LegendDot colour={palette.coral} label="Exertion" textColour={palette.inkSoft} />
          </View>
        </View>

        {hasAnyRibbon ? (
          <View style={styles.ribbonTracks}>
            <View style={[styles.trackRail, { backgroundColor: palette.surfaceMuted }]}>
              {tracks.health.filter((h) => h.kind === 'sleep' || h.kind === 'workout').map((block, idx) => (
                <View
                  key={`h-${idx}`}
                  style={[
                    styles.trackBlock,
                    {
                      left: `${(block.startMinute / 1440) * 100}%`,
                      width: `${Math.max(0.8, ((block.endMinute - block.startMinute) / 1440) * 100)}%`,
                      backgroundColor: block.kind === 'sleep' ? palette.indigo : palette.coral,
                    },
                  ]}
                />
              ))}
            </View>
            <View style={[styles.trackRail, { backgroundColor: palette.surfaceMuted }]}>
              {tracks.places.map((block, idx) => (
                <View
                  key={`p-${idx}`}
                  style={[
                    styles.trackBlock,
                    {
                      left: `${(block.startMinute / 1440) * 100}%`,
                      width: `${Math.max(0.8, ((block.endMinute - block.startMinute) / 1440) * 100)}%`,
                      backgroundColor: block.kind === 'stay' ? palette.moss : palette.coral,
                      opacity: block.kind === 'stay' ? 0.85 : 1,
                    },
                  ]}
                />
              ))}
            </View>
            <View style={[styles.trackRail, { backgroundColor: palette.surfaceMuted }]}>
              {tracks.digital.map((block, idx) => (
                <View
                  key={`d-${idx}`}
                  style={[
                    styles.trackBlock,
                    {
                      left: `${(block.startMinute / 1440) * 100}%`,
                      width: `${Math.max(0.6, ((block.endMinute - block.startMinute) / 1440) * 100)}%`,
                      backgroundColor: block.source === 'phone' ? palette.indigoGlow : palette.blue,
                    },
                  ]}
                />
              ))}
            </View>
          </View>
        ) : (
          <View style={styles.ribbonEmpty}>
            <Text style={[styles.ribbonEmptyText, { color: palette.inkSoft }]}>Unrecorded hours stay open — signals appear automatically as your day unfolds.</Text>
          </View>
        )}

        <View style={styles.axisRow}>
          {['00:00', '06:00', '12:00', '18:00', '24:00'].map((tick) => (
            <Text key={tick} style={[styles.axisTick, { color: palette.inkMuted }]}>{tick}</Text>
          ))}
        </View>
      </View>

      {/* 2. Unified Chronological Life Chapters */}
      {chapters.length > 0 && (
        <View style={styles.chaptersSection}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: palette.ink }]}>Chapters</Text>
            <Text style={[styles.sectionMeta, { color: palette.inkSoft }]}>
              {chapters.length} {chapters.length === 1 ? 'episode' : 'episodes'}
              {summary.sleep ? ` · ${formatMinutes(summary.sleep.durationMinutes)} sleep` : ''}
              {totalDigitalMinutes > 0 ? ` · ${formatMinutes(totalDigitalMinutes)} screen${avgHandsOn !== null ? ` (${avgHandsOn}% hands-on)` : ''}` : ''}
              {summary.movementKm !== null ? ` · ${summary.movementKm.toFixed(1)} km` : ''}
              {summary.awakeHeartRateMedianBpm !== null ? ` · ${summary.awakeHeartRateMedianBpm} bpm` : ''}
            </Text>
          </View>

          {chapters.map((chapter) => {
            const expanded = expandedId === chapter.id;
            const dotColour = chapter.kind === 'sleep' ? palette.indigo : chapter.kind === 'stay' ? palette.moss : chapter.kind === 'digital_block' ? palette.blue : palette.coral;
            const topApp = chapter.digitalBreakdown[0];
            const secondaryBits: string[] = [];
            if (chapter.totalDigitalMinutes > 0) {
              secondaryBits.push(topApp ? `${topApp.appName} · ${formatMinutes(chapter.totalDigitalMinutes)}` : `${formatMinutes(chapter.totalDigitalMinutes)} screen`);
            }
            if (chapter.heartRate) {
              const delta = chapter.heartRate.deltaFromAwakeBaselineBpm;
              secondaryBits.push(delta !== undefined && Math.abs(delta) >= 8 ? `${chapter.heartRate.medianBpm} bpm (${delta > 0 ? '+' : ''}${delta})` : `${chapter.heartRate.medianBpm} bpm`);
            }
            if (chapter.workouts.length > 0) {
              secondaryBits.push(`${chapter.workouts[0].workoutType} ${chapter.workouts[0].durationMinutes}m`);
            }

            return (
              <View key={chapter.id} style={[styles.chapterCard, { backgroundColor: palette.surface, borderColor: palette.line }]}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  onPress={() => setExpandedId(expanded ? null : chapter.id)}
                  style={styles.chapterRow}
                >
                  <View style={[styles.chapterDot, { backgroundColor: dotColour }]} />
                  <View style={styles.chapterMain}>
                    <View style={styles.chapterTopLine}>
                      <Text style={[styles.chapterTime, { color: palette.inkSoft }]}>{formatClock(chapter.startedAt)}–{formatClock(chapter.endedAt)}</Text>
                      <Text style={[styles.chapterDuration, { color: palette.inkMuted }]}>{formatMinutes(chapter.durationMinutes)}</Text>
                    </View>
                    <Text style={[styles.chapterTitle, { color: palette.ink }]}>{chapter.title}</Text>
                    {secondaryBits.length > 0 && (
                      <Text style={[styles.chapterSub, { color: palette.inkSoft }]}>{secondaryBits.join('  ·  ')}</Text>
                    )}
                  </View>
                  <Text style={[styles.chevron, { color: palette.inkSoft }]}>{expanded ? '−' : '+'}</Text>
                </Pressable>

                {expanded && (
                  <View style={[styles.chapterDetails, { borderTopColor: palette.line, backgroundColor: palette.surfaceElevated }]}>
                    {chapter.isUnnamedPlace && chapter.placeId && onSetPlaceLabel && (
                      <View style={[styles.namePlaceBox, { backgroundColor: palette.mossSoft }]}>
                        <Text style={[styles.namePlaceLabel, { color: palette.moss }]}>Optional: name {chapter.placeLabel}</Text>
                        <View style={styles.chipRow}>
                          {QUICK_PLACE_NAMES.map((preset) => (
                            <Pressable key={preset} accessibilityRole="button" onPress={() => void savePlaceName(chapter.placeId!, preset)} style={[styles.quickChip, { backgroundColor: palette.surface, borderColor: palette.line }]}>
                              <Text style={[styles.quickChipText, { color: palette.ink }]}>{preset}</Text>
                            </Pressable>
                          ))}
                          <Pressable accessibilityRole="button" onPress={() => setNamingPlaceId(namingPlaceId === chapter.placeId ? null : chapter.placeId!)} style={[styles.quickChip, { backgroundColor: palette.surface, borderColor: palette.line }]}>
                            <Text style={[styles.quickChipText, { color: palette.ink }]}>Custom…</Text>
                          </Pressable>
                        </View>
                        {namingPlaceId === chapter.placeId && (
                          <View style={styles.customNameRow}>
                            <TextInput
                              value={customLabel}
                              onChangeText={setCustomLabel}
                              placeholder="Name this place…"
                              placeholderTextColor={palette.inkSoft}
                              onSubmitEditing={() => void savePlaceName(chapter.placeId!, customLabel)}
                              style={[styles.customInput, { backgroundColor: palette.surface, borderColor: palette.line, color: palette.ink }]}
                            />
                            <Pressable accessibilityRole="button" onPress={() => void savePlaceName(chapter.placeId!, customLabel)} style={[styles.saveNameButton, { backgroundColor: palette.ink }]}>
                              <Text style={[styles.saveNameText, { color: palette.canvas }]}>Save</Text>
                            </Pressable>
                          </View>
                        )}
                      </View>
                    )}

                    {chapter.digitalBreakdown.length > 0 && (
                      <View style={styles.detailGroup}>
                        <Text style={[styles.detailHeading, { color: palette.inkSoft }]}>Digital attention</Text>
                        {chapter.digitalBreakdown.slice(0, 6).map((item) => {
                          const maxMin = Math.max(1, chapter.digitalBreakdown[0].minutes);
                          return (
                            <View key={`${item.deviceId}:${item.appId}`} style={styles.appRow}>
                              <View style={{ flex: 1 }}>
                                <Text style={[styles.appName, { color: palette.ink }]}>{item.appName}</Text>
                                <Text style={[styles.appDevice, { color: palette.inkSoft }]}>{item.deviceLabel}</Text>
                              </View>
                              <View style={[styles.appBarTrack, { backgroundColor: palette.surfaceMuted }]}>
                                <View style={[styles.appBarFill, { width: `${Math.max(6, Math.round((item.minutes / maxMin) * 100))}%`, backgroundColor: palette.moss }]} />
                              </View>
                              <Text style={[styles.appDuration, { color: palette.ink }]}>{formatMinutes(item.minutes)}</Text>
                            </View>
                          );
                        })}
                      </View>
                    )}

                    {(chapter.heartRate || chapter.workouts.length > 0) && (
                      <View style={styles.detailGroup}>
                        <Text style={[styles.detailHeading, { color: palette.inkSoft }]}>Body response</Text>
                        {chapter.heartRate && (
                          <Text style={[styles.detailLine, { color: palette.ink }]}>
                            Median {chapter.heartRate.medianBpm} bpm · Peak {chapter.heartRate.peakBpm} bpm ({chapter.heartRate.sampleCount} readings)
                          </Text>
                        )}
                        {chapter.workouts.map((w, idx) => (
                          <Text key={`w-${idx}`} style={[styles.detailLine, { color: palette.ink }]}>
                            Workout: {w.workoutType} · {w.durationMinutes}m{w.averageHeartRate ? ` · avg ${Math.round(w.averageHeartRate)} bpm` : ''}
                          </Text>
                        ))}
                      </View>
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

function LegendDot({ colour, label, textColour }: { colour: string; label: string; textColour: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: colour }]} />
      <Text style={[styles.legendText, { color: textColour }]}>{label}</Text>
    </View>
  );
}

function formatMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m >= 60) return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
  return `${m}m`;
}

function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const styles = createAppStyles({
  root: { gap: 16 },
  pillarGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pillarTile: { flexGrow: 1, flexBasis: 145, backgroundColor: colours.surface, borderRadius: radius.medium, borderWidth: 1, borderColor: colours.line, padding: 16 },
  pillarTileDim: { backgroundColor: '#FAF9F5' },
  pillarTop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  pillarDot: { width: 7, height: 7, borderRadius: 4 },
  pillarLabel: { fontSize: 11, fontWeight: '700', color: colours.inkSoft, letterSpacing: 0.4 },
  pillarValue: { fontSize: 22, fontWeight: '700', color: colours.ink, marginTop: 8, letterSpacing: -0.4 },
  pillarValueDim: { color: '#A5B0AD' },
  pillarDetail: { fontSize: 11, color: colours.inkSoft, marginTop: 2 },

  ribbonCard: { backgroundColor: colours.surface, borderRadius: radius.large, borderWidth: 1, borderColor: colours.line, padding: 18 },
  ribbonHeader: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 14 },
  ribbonTitle: { fontSize: 13, fontWeight: '700', color: colours.ink },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 7, height: 7, borderRadius: 4 },
  legendText: { fontSize: 11, color: colours.inkSoft },
  ribbonTracks: { gap: 6 },
  trackRail: { height: 10, borderRadius: 5, backgroundColor: colours.surfaceMuted, position: 'relative', overflow: 'hidden' },
  trackBlock: { position: 'absolute', top: 0, bottom: 0, borderRadius: 5 },
  ribbonEmpty: { paddingVertical: 14, alignItems: 'center' },
  ribbonEmptyText: { fontSize: 12, color: colours.inkSoft },
  axisRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  axisTick: { fontSize: 11, color: '#8A9693', fontWeight: '600' },

  chaptersSection: { gap: 8 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 2 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: colours.ink },
  sectionMeta: { fontSize: 11, fontWeight: '600', color: colours.inkSoft },
  chapterCard: { backgroundColor: colours.surface, borderRadius: radius.medium, borderWidth: 1, borderColor: colours.line, overflow: 'hidden' },
  chapterRow: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 },
  chapterDot: { width: 10, height: 10, borderRadius: 5 },
  chapterMain: { flex: 1, minWidth: 0 },
  chapterTopLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chapterTime: { fontSize: 11, fontWeight: '700', color: colours.inkSoft },
  chapterDuration: { fontSize: 11, fontWeight: '600', color: '#8A9693' },
  chapterTitle: { fontSize: 15, fontWeight: '700', color: colours.ink, marginTop: 2 },
  chapterSub: { fontSize: 12, color: colours.inkSoft, marginTop: 2 },
  chevron: { fontSize: 18, fontWeight: '600', color: colours.inkSoft, paddingHorizontal: 6 },

  chapterDetails: { borderTopWidth: 1, borderTopColor: colours.line, backgroundColor: '#FAF9F5', padding: 16, gap: 14 },
  namePlaceBox: { backgroundColor: colours.mossSoft, borderRadius: radius.small, padding: 12, gap: 8 },
  namePlaceLabel: { fontSize: 12, fontWeight: '700', color: colours.moss },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  quickChip: { backgroundColor: colours.surface, borderRadius: radius.pill, paddingHorizontal: 11, paddingVertical: 6, borderWidth: 1, borderColor: colours.line },
  quickChipText: { fontSize: 11, fontWeight: '600', color: colours.ink },
  customNameRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  customInput: { flex: 1, minHeight: 36, backgroundColor: colours.surface, borderRadius: radius.small, borderWidth: 1, borderColor: colours.line, paddingHorizontal: 10, fontSize: 12, color: colours.ink },
  saveNameButton: { backgroundColor: colours.ink, borderRadius: radius.small, paddingHorizontal: 14, justifyContent: 'center' },
  saveNameText: { color: colours.white, fontSize: 12, fontWeight: '700' },

  detailGroup: { gap: 8 },
  detailHeading: { fontSize: 11, fontWeight: '700', color: colours.inkSoft, letterSpacing: 0.6, textTransform: 'uppercase' },
  detailLine: { fontSize: 12, color: colours.ink },
  appRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  appName: { fontSize: 12, fontWeight: '600', color: colours.ink },
  appDevice: { fontSize: 11, color: colours.inkSoft },
  appBarTrack: { width: 88, height: 6, borderRadius: 3, backgroundColor: colours.surfaceMuted, overflow: 'hidden' },
  appBarFill: { height: 6, borderRadius: 3, backgroundColor: colours.moss },
  appDuration: { minWidth: 42, textAlign: 'right', fontSize: 12, fontWeight: '700', color: colours.ink },
});
