import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { DesktopRecordingStatus } from '../collectors/desktopRecordingStatus';
import { colours, radius, useTheme } from '../theme';

export function DesktopRecordingNotice({ recording, compact = false }: { recording: DesktopRecordingStatus; compact?: boolean }) {
  const { palette, mode } = useTheme();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const accent = recording.healthy ? palette.moss : palette.amber;
  const bg = recording.healthy
    ? palette.mossSoft
    : mode === 'dark'
      ? 'rgba(246, 183, 86, 0.10)'
      : 'rgba(255, 244, 232, 0.85)';
  const border = recording.healthy
    ? palette.glassBorder
    : mode === 'dark'
      ? 'rgba(246, 183, 86, 0.28)'
      : 'rgba(185, 120, 26, 0.22)';

  return (
    <View
      style={[
        styles.notice,
        { backgroundColor: bg, borderColor: border },
        Platform.OS === 'web'
          ? ({ backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' } as any)
          : null,
      ]}
    >
      <View style={styles.heading}>
        <View style={[styles.dot, { backgroundColor: accent }]} />
        <Text style={[styles.title, { color: palette.ink }]}>{recording.label}</Text>
        <Text style={[styles.scope, { color: palette.inkMuted }]}>THIS INSTALLATION</Text>
      </View>
      <Text style={[styles.body, { color: palette.inkSoft }]}>{recording.detail}</Text>
      {compact && (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: detailsOpen }} onPress={() => setDetailsOpen(!detailsOpen)} style={styles.link}>
          <Text style={[styles.linkText, { color: accent }]}>{detailsOpen ? 'Hide recording details' : 'Recording details'}</Text>
        </Pressable>
      )}
      {(!compact || detailsOpen) && (
        <>
          {recording.lastHeartbeatAt && <Text style={[styles.meta, { color: palette.inkSoft }]}>Sampling verified at: {formatCaptureTime(recording.lastHeartbeatAt)}</Text>}
          <Text style={[styles.meta, { color: palette.inkSoft }]}>
            Last successful import here: {recording.lastImportAt ? formatCaptureTime(recording.lastImportAt) : 'not verified'} · Latest saved desktop capture across this view: {recording.latestStoredAt ? formatCaptureTime(recording.latestStoredAt) : 'none'}
          </Text>
        </>
      )}
    </View>
  );
}
export function formatCaptureTime(value: string) { return new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); }
const styles = StyleSheet.create({
  notice: { borderRadius: radius.medium, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.mossSoft, padding: 14, marginTop: 14, marginBottom: 10 },
  heading: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }, dot: { width: 6, height: 6, borderRadius: 3 },
  title: { fontSize: 13, fontWeight: '700', color: colours.ink }, scope: { fontSize: 8, letterSpacing: .8, color: colours.inkSoft },
  body: { fontSize: 12, lineHeight: 18, color: colours.inkSoft, marginTop: 6 }, meta: { fontSize: 10, lineHeight: 16, color: colours.inkSoft, marginTop: 6 },
  link: { minHeight: 36, alignSelf: 'flex-start', justifyContent: 'center', marginTop: 2 }, linkText: { fontSize: 11, color: colours.moss, fontWeight: '700' },
});
