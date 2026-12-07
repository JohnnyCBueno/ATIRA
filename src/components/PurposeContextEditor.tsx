import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ActivityPurpose, DigitalActivityRule } from '../domain/types';
import { purposeContextRule, PurposeRuleInput } from '../data/activityContext';
import { colours, radius } from '../theme';

export interface PurposeContextProps { rules?: DigitalActivityRule[]; onSavePurpose?: (rule: PurposeRuleInput) => Promise<void> }
export function PurposeContextEditor({ deviceId, applicationId, name, rules = [], onSavePurpose }: PurposeContextProps & { deviceId: string; applicationId: string; name: string }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState<string | null>(null);
  const declared = rules.find((r) => r.deviceId === deviceId && r.applicationId === applicationId)?.purpose;
  if (!onSavePurpose) return null;
  const save = async (purpose: ActivityPurpose) => {
    setBusy(true); setMessage(null);
    try { await onSavePurpose(purposeContextRule(deviceId, applicationId, purpose, rules)); setMessage('Usual purpose saved for this app or site on this computer. Change it here or reset it under You → Devices & context.'); }
    catch { setMessage('Could not complete the update. Check saved context under You → Devices & context before retrying.'); }
    finally { setBusy(false); }
  };
  return <View style={styles.root}>
    <Pressable accessibilityRole="button" accessibilityLabel={`Clarify purpose for ${name}`} accessibilityState={{ expanded: open }} aria-expanded={open} onPress={() => setOpen(!open)} style={styles.toggle}><Text style={styles.link}>{open ? 'Close purpose clarification' : `${declared === undefined ? 'Clarify usual purpose' : 'Edit your purpose context'} · optional`}</Text></Pressable>
    {open && <><Text style={styles.body}>What do you usually use {name} for on this computer? This applies to past and future sessions—not just this visit. No answer is required.</Text><View style={styles.choices}>{(['work', 'learning', 'personal', 'unknown'] as const).map((purpose) => <Pressable key={purpose} accessibilityRole="button" accessibilityLabel={`${purpose === 'unknown' ? 'Mixed / varies' : purpose} for ${name}`} accessibilityState={{ selected: declared === purpose, disabled: busy }} disabled={busy} onPress={() => void save(purpose)} style={[styles.choice, declared === purpose && styles.selected]}><Text style={styles.choiceText}>{purpose === 'unknown' ? 'Mixed / varies' : purpose[0].toUpperCase() + purpose.slice(1)}</Text></Pressable>)}</View><Text style={styles.note}>Your context, not independent proof of work or productivity. A mixed-use answer keeps the purpose unresolved.</Text></>}
    {message && <Text accessibilityRole="alert" style={styles.body}>{message}</Text>}
  </View>;
}
const styles = StyleSheet.create({ root: { borderTopWidth: 1, borderTopColor: colours.line, marginTop: 10, paddingTop: 4 }, toggle: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }, link: { fontSize: 11, fontWeight: '700', color: colours.moss }, body: { fontSize: 12, lineHeight: 18, color: colours.inkSoft }, note: { fontSize: 10, lineHeight: 16, color: colours.inkSoft, marginTop: 8 }, choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }, choice: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderWidth: 1, borderColor: colours.line, borderRadius: radius.small, backgroundColor: colours.surface }, selected: { borderColor: colours.moss, backgroundColor: colours.mossSoft }, choiceText: { fontSize: 11, color: colours.ink, fontWeight: '600' } });
