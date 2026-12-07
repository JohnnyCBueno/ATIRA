import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colours, radius } from '../theme';

type Sync = NonNullable<NonNullable<typeof globalThis.atiraDesktop>['deviceSync']>;
interface Props {
  onImport: (restoreRemovedDevice?: boolean) => Promise<{ imported: number; deleted: number; replay: boolean } | null>;
  onExport: (pairId: string) => Promise<{ observations: number } | null>;
  onRemove: (pairId: string) => Promise<void>;
}
export function DeviceSyncControls({ onImport, onExport, onRemove }: Props) {
  const sync = globalThis.atiraDesktop?.deviceSync;
  const [status, setStatus] = useState<Awaited<ReturnType<Sync['status']>> | null>(null);
  const [offer, setOffer] = useState<{ code: string; expiresAt: string } | null>(null);
  const [code, setCode] = useState(''); const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(''); const [error, setError] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [restoreRemoved, setRestoreRemoved] = useState(false);
  useEffect(() => { let active = true; if (sync) void sync.status().then((value) => { if (active) setStatus(value); }).catch(() => { if (active) setError('Unable to read device pairings.'); }); return () => { active = false; }; }, [sync]);
  useEffect(() => { if (!offer) return; const timer = setTimeout(() => setOffer(null), Math.max(0, Date.parse(offer.expiresAt) - Date.now())); return () => clearTimeout(timer); }, [offer]);
  const run = async (action: () => Promise<void>) => { if (busy) return; setBusy(true); setError(''); setMessage(''); try { await action(); if (sync) setStatus(await sync.status()); } catch (cause) { setError(cause instanceof Error ? cause.message : 'Device transfer failed.'); } finally { setBusy(false); } };
  const button = (label: string, action: () => Promise<void>, disabled = false) => <Pressable accessibilityRole="button" disabled={busy || disabled} onPress={() => void run(action)} style={[styles.button, (busy || disabled) && { opacity: .45 }]}><Text style={styles.buttonText}>{label}</Text></Pressable>;
  return <View style={styles.card}>
    <Text style={styles.kicker}>YOUR COMPUTERS · ENCRYPTED FILE SYNC</Text>
    <Text style={styles.title}>One life, separate devices.</Text>
    <Text style={styles.body}>Pair your own Windows computers, then exchange encrypted history files. This alpha is manual, not continuous cloud sync. Work devices require your employer’s permission.</Text>
    {!sync ? <Text style={styles.body}>Available in the next Windows build. This preview cannot verify whether your installed app is collecting.</Text> : <>
      <Text style={styles.body}>On this computer, create a 15-minute invitation. On the other computer, paste it, then export its first file and import that file here before the invitation expires.</Text>
      <View style={styles.row}>{button('Create pairing invitation', async () => { setOffer(await sync.createOffer()); })}{button('Import encrypted file', async () => { const result = await onImport(restoreRemoved); if (result) { setOffer(null); setRestoreRemoved(false); setMessage(result.replay ? 'Already imported. No history changed.' : `${result.imported} new observations imported; ${result.deleted} removed by the sender.`); } })}</View>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: restoreRemoved }} disabled={busy} onPress={() => setRestoreRemoved(!restoreRemoved)}><Text style={styles.body}>{restoreRemoved ? '☑' : '☐'} Allow this import to restore a previously forgotten device. Requires a new pairing; old revoked files remain blocked.</Text></Pressable>
      {offer && <View style={styles.notice}><Text style={styles.body}>Private invitation — share only with your other computer. Expires {new Date(offer.expiresAt).toLocaleTimeString()}. Anyone with this code can impersonate that pairing.</Text><Text selectable style={styles.code}>{offer.code}</Text></View>}
      <TextInput accessibilityLabel="Private device pairing invitation" value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} maxLength={400} placeholder="Paste the other computer’s ATIRA1… invitation" placeholderTextColor={colours.inkSoft} style={styles.input} />
      {button('Accept invitation', async () => { await sync.acceptCode(code.trim()); setCode(''); setMessage('Invitation accepted. Export your first history file below and import it on the inviting computer within 15 minutes.'); }, !code.trim())}
      {(status?.peers ?? []).map((peer) => <View key={peer.id} style={styles.peer}>
        <Text style={styles.name}>{peer.label}</Text><Text style={styles.meta}>{peer.remoteDeviceId}</Text>
        <View style={styles.row}>{button('Export this computer’s history', async () => { const result = await onExport(peer.id); if (result) setMessage(`${result.observations} observations exported in an encrypted file. Import it on the paired computer.`); })}
          {confirmId !== peer.id ? button('Unpair & forget', async () => { setConfirmId(peer.id); }) : <>{button('Confirm removal', async () => { await onRemove(peer.id); setConfirmId(null); setMessage('Unpaired. Imported history removed on this computer. The other computer and existing files are not remotely erased.'); })}{button('Cancel', async () => { setConfirmId(null); })}</>}
        </View>{confirmId === peer.id && <Text style={styles.body}>This removes imported history and blocks further imports from this device. Restoring it requires a new pairing and explicit restore consent. Originals on the other computer remain untouched.</Text>}
      </View>)}
      {!!message && <Text accessibilityLiveRegion="polite" style={styles.body}>{message}</Text>}{!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
    </>}
  </View>;
}
const styles = StyleSheet.create({
  card: { backgroundColor: colours.surface, borderWidth: 1, borderColor: colours.line, borderRadius: radius.large, padding: 22, marginTop: 18, gap: 12 },
  kicker: { color: colours.moss, fontSize: 10, letterSpacing: 1.1, fontWeight: '700' },
  title: { color: colours.ink, fontSize: 22, fontWeight: '600' }, body: { color: colours.inkSoft, fontSize: 13, lineHeight: 21 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, button: { padding: 12, borderRadius: 10, backgroundColor: colours.mossSoft, alignSelf: 'flex-start' }, buttonText: { color: colours.moss, fontSize: 12, fontWeight: '600' },
  input: { borderWidth: 1, borderColor: colours.line, borderRadius: 10, padding: 12, color: colours.ink, fontSize: 12 },
  code: { color: colours.ink, fontSize: 12, lineHeight: 22 }, notice: { padding: 14, backgroundColor: colours.amberSoft, borderRadius: 10, gap: 8 },
  peer: { borderTopWidth: 1, borderTopColor: colours.line, paddingTop: 14, gap: 8 }, name: { color: colours.ink, fontSize: 14, fontWeight: '600' }, meta: { color: colours.inkSoft, fontSize: 10 }, error: { color: '#9C392A', fontSize: 13, lineHeight: 20 },
});
