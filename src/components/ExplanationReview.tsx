import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { PatternRecord } from '../analytics/behaviorPatterns';
import type { ExplanationKind } from '../ontology/behaviorExplanationEngine';
import { colours, radius } from '../theme';

export function ExplanationReview({ record, expanded, busy, onFeedback }: {
  record: PatternRecord; expanded: boolean; busy: boolean;
  onFeedback: (id: ExplanationKind, answer: 'fits' | 'does_not_fit' | null) => void;
}) {
  const analysis = record.explanationAnalysis;
  if (!analysis) return null;
  const leader = analysis.candidates.find((c) => c.id === analysis.leadingId);
  return <View style={styles.box}>
    <Text style={styles.kicker}>{record.dormant ? 'PREVIOUS EXPLANATIONS · FOLLOW-UP CHECKS' : leader?.id === 'coverage_or_tasks' ? 'COLLECTION-LIMITED COMPARISON' : leader ? 'WORKING EXPLANATION' : 'COMPETING EXPLANATIONS · UNRESOLVED'}</Text>
    <Text style={styles.body}>{leader?.assertion ?? 'The observation is clear, but the recorded evidence does not yet distinguish a leading explanation.'}</Text>
    {analysis.changedMind && <Text style={styles.change}>{analysis.changedMind}</Text>}
    {expanded && <>
      {analysis.collection && <View style={styles.forecast}>
        <Text style={styles.title}>Collection evidence · comparison windows only</Text>
        <Text style={styles.detail}>{analysis.collection.historical.filter((d) => d.status === 'adequate').length}/{analysis.collection.historical.length} earlier windows adequately captured. Idle and locked time count as known device states, not work.</Text>
        {analysis.collection.recent.map(({ day, assessment: a, adequateHistoricalDays }) => <View key={day}>
          <Text style={styles.detail}>{day} · {windowTime(a.startedAt)}–{windowTime(a.endedAt)} · {a.knownPercent}% known · {a.status} · {adequateHistoricalDays} usable earlier weekday matches</Text>
          <Text style={styles.detail}>{Math.round(a.activeSeconds / 60)} min active · {Math.round((a.idleSeconds + a.lockedSeconds) / 60)} min idle/locked · {Math.round(a.missingSeconds / 60)} min missing · {Math.round((a.unknownSeconds + a.unverifiedSeconds) / 60)} min unknown/unverified</Text>
        </View>)}
      </View>}
      {analysis.candidates.map((c) => {
        const selected = record.explanationFeedback?.[c.id]?.answer;
        const forecast = analysis.forecasts.find((f) => f.explanationId === c.id);
        return <View key={c.id} style={styles.candidate}>
          <Text style={styles.title}>{c.title} · {c.status === 'supported' ? 'signature supported' : c.status}</Text>
          <Text style={styles.body}>{c.assertion}</Text>
          {c.tests.map((test) => <Text key={test.id} style={styles.detail}>{test.result === 'supports' ? '+' : test.result === 'contradicts' ? '−' : '?'} {test.statement}</Text>)}
          <Text style={styles.detail}>Next check: {c.nextCheck}</Text>
          {forecast && <View style={styles.forecast}>
            <Text style={styles.title}>Later-data check · {forecast.status} · {forecast.outcomes.length}/3 days</Text>
            <Text style={styles.detail}>{forecast.statement}</Text>
            <Text style={styles.detail}>Frozen {new Date(forecast.createdAt).toLocaleDateString()}. {forecast.reason ?? 'A successful check supports this measured signature, not proof of its cause.'}</Text>
            {forecast.outcomes.map((o) => <Text key={o.day} style={styles.detail}>{o.day}: {formatMetric(o.value, forecast.metric)} vs {formatMetric(o.baselineValue, forecast.metric)} baseline · {o.result}</Text>)}
            {forecast.skippedDays?.map((d) => <Text key={d.day} style={styles.detail}>{d.day} skipped: {d.reason} {d.assessment.knownPercent}% known collection. Not scored as success or failure.</Text>)}
          </View>}
          <View style={styles.actions}><Text style={styles.detail}>This explanation:</Text>{(['fits', 'does_not_fit'] as const).map((answer) => <Pressable key={answer} disabled={busy} accessibilityRole="button" accessibilityLabel={`${answer === 'fits' ? 'Fits' : 'Does not fit'}: ${c.title}`} accessibilityState={{ selected: selected === answer, disabled: busy }} onPress={() => onFeedback(c.id, selected === answer ? null : answer)} style={[styles.button, selected === answer && styles.selected]}><Text style={styles.buttonText}>{answer === 'fits' ? 'Fits' : 'Doesn’t fit'}</Text></Pressable>)}</View>
        </View>;
      })}
      <Text style={styles.detail}>Your correction changes the interpretation, not the observations or measured test results.</Text>
      {analysis.limitations.map((line) => <Text key={line} style={styles.detail}>{line}</Text>)}
    </>}
  </View>;
}

function formatMetric(value: number, metric: string) {
  const minutes = Math.round(value);
  return metric === 'work_start_minutes' ? `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}` : `${minutes} min`;
}
function windowTime(at: string) { return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }); }

const styles = StyleSheet.create({
  box: { marginTop: 14, padding: 16, borderRadius: radius.medium, backgroundColor: colours.surfaceMuted },
  kicker: { color: colours.moss, fontSize: 10, fontWeight: '800', letterSpacing: 1, marginBottom: 8 },
  title: { color: colours.ink, fontSize: 13, fontWeight: '700', marginBottom: 6 },
  body: { color: colours.ink, fontSize: 13, lineHeight: 20 },
  detail: { color: colours.inkSoft, fontSize: 12, lineHeight: 19, marginTop: 5 },
  change: { color: colours.moss, fontSize: 12, lineHeight: 19, marginTop: 8 },
  candidate: { borderTopWidth: 1, borderTopColor: colours.line, paddingTop: 14, marginTop: 14 },
  forecast: { marginTop: 10, padding: 12, backgroundColor: colours.surface, borderRadius: radius.small },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 10 },
  button: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: radius.small, borderWidth: 1, borderColor: colours.line },
  selected: { backgroundColor: colours.surface, borderColor: colours.moss },
  buttonText: { color: colours.ink, fontSize: 12, fontWeight: '700' },
});
