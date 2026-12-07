# Windows two-device alpha: Monday preparation

Prepared 1 October 2026. Source release: 1.0.12; repository schema 9; discovery engine 4.
This is manual encrypted file synchronization, not background cloud/LAN synchronization.
The installed 1.0.11 app is deliberately left running for its real-day/overnight validation.

## What is ready

- Separate random device/collector identities. Identical operating systems and provider names do not merge devices. Only explicit `legacy-desktop-*` identities are migrated automatically.
- Personal, work, mixed or unknown device roles under **You → Devices & context**. Role is declared context, not proof that the activity is work. Local labels and roles survive collector polling.
- Device-qualified collector import markers: a peer cannot advance the local collector’s pagination watermark.
- A private pairing invitation, encrypted export/import files, replay protection, deletion propagation, and unpair/forget controls under **You → Connections**.
- Repeated changes in work timing and daytime entertainment feed the real persisted discovery ledger. Their observations, reasoning, alternatives and user feedback remain inspectable.
- Multi-device Patterns distinguish elapsed observed time from summed device-time. Concurrent devices do not create additional hours in the day or prove simultaneous attention.

## Before Monday

Keep 1.0.11 running until the separate validation reports support a real active day and actual overnight idle/locked intervals. Do not replace that process merely to see the new controls. A sleeping computer provides missing coverage, not an inactivity pass.

Build 1.0.12 with `npm run check` followed by `npm run desktop:app:make`. The resulting installer is a preparation artifact, not an instruction to interrupt the current validation. Do not copy the personal Windows profile, collector identity, DPAPI keys or pairing store onto another computer. Each installation must generate its own identity and protected keys.

## Monday: button sequence

1. Confirm your employer permits installation **and transfer of work activity metadata** to your personal computer. Application names and domains can still reveal confidential work even without titles/content. If blocked, stop; there is no firewall, administrator or endpoint-security bypass in this plan.
2. Once 1.0.11 validation is finished, quit it normally and install the prepared 1.0.12 update over the personal installation, keeping user data. Install that same build independently on the work computer. Never clone its profile folder.
3. On each computer, open **You → Devices & context**. Name them “Personal laptop” and “Work laptop”; select the corresponding role. App/domain purpose rules stay device-specific and are not automatically copied between computers.
4. On the personal computer, open **You → Connections → Create pairing invitation**. Privately transfer the displayed code to the work computer. It expires in 15 minutes; it is a secret capability, not a public device identifier.
5. On the work computer, paste it into the invitation field and click **Accept invitation**. Click **Export this computer’s history** and save the encrypted `.atira-sync` file. Move that file through an employer-approved channel.
6. On the personal computer, click **Import encrypted file** and select that work export **before the invitation expires**. This binds the invitation to the work computer. No second app instance or additional network port is required.
7. To send personal history back, export from the personal computer’s paired-device row and import on the work computer. This reciprocal transfer is optional; a personal hub can just receive work history.
8. Record genuine use on each computer and repeat export/import when desired. Check both devices under Devices & context, their independent labels/rules, and their overlap under Patterns. Check that importing the same file twice says “Already imported” without adding observations.

If setup takes longer than 15 minutes, discard the expired invitation and start again. Do not lengthen its expiry by changing the clock. If the accepting computer already holds the expired pairing, unpair that incomplete connection first.

## Protocol and privacy boundaries

- AES-256-GCM authenticated encryption; random 96-bit nonces; a per-pair 256-bit shared secret; HKDF purpose separation; authenticated protocol version and pair ID. Pairing requires a trusted private channel. The symmetric secret permits either holder to impersonate its counterpart: this is not hardware attestation, forward secrecy or independent proof that a sensor told the truth.
- Pairing secrets remain in a separate encrypted Windows-DPAPI-keyed local store. Only a newly requested invitation exposes its secret to the app UI. Status and imported data never return stored keys. Save/open dialogs are native; renderer IPC cannot supply arbitrary file paths.
- Only the sender’s own Windows desktop/browser observations are exported: app names, optional domains, intervals and interaction metadata. No URLs, window titles, document content, provider tokens, phone location, health data, iOS Screen Time or other computers’ observations are forwarded. Explicit synthetic/report-restricted records are excluded.
- The first reply binds the invitation to one remote identity. Each direction has a persisted increasing sequence. The recipient’s cursor is committed with repository history; older/repeated files cannot overwrite a newer snapshot. Failed file saves may leave harmless sequence gaps.
- Transfers are complete authoritative snapshots, capped at 16 MiB before encryption. Oversized histories fail explicitly rather than silently truncating data or inferring deletions. Partial/malformed/tampered files are rejected. Same-ID raw records cannot be rewritten.
- Sender deletions disappear on the next newer successful import. Recipient deletions add local ID tombstones; later sender files cannot resurrect those observations. Tombstones remain private local metadata. They do not delete originals or files elsewhere.
- **Unpair & forget** requires confirmation, removes imported history/rules and revokes the local capability. Both primary and recovery copies retain revocation/deletion state. It does not remotely erase the other computer or exported files.
- Restoring a forgotten device requires a new pairing and the explicit unchecked-by-default **Allow this import to restore…** option. Old revoked files remain rejected; individually deleted observation IDs remain suppressed.
- Roles, correction feedback, app rules, summaries and derived hypotheses are not a cross-device settings sync. The recipient reconstructs its own summaries/discoveries from imported evidence. Devices may therefore classify the same application differently on purpose.
- Files are ignored by Git and excluded from application packaging. Keep exported files in approved private storage and delete unwanted copies yourself. Encryption does not make distribution of work metadata authorized.

## Contextual reasoning and presence

The engine compares three recent completed, sufficiently observed weekdays with at least six earlier work-bearing days, matching each weekday separately. Historical work days need an hour of classified work spanning at least three hours; recent days need an hour of device evidence. Earlier/recent cohorts are disjoint, span at least two weeks, and have two historical matches per recent weekday. Today, absent days, overlaps and stale cohorts are not zero-valued controls.

Spillover means at least 30 observed work minutes an hour beyond that weekday’s learned finishing time, repeating on two recent days with an increase of at least 20 minutes or three times typical variation. Daytime entertainment uses the corresponding learned weekday window and additionally requires a declared work device. These are eligibility rules, not calibrated statistical significance or productivity scores.

Workload and avoidance are explanations to investigate, not facts established by a single late session or Netflix use. Missing capture after an afternoon is not proof that the working day ended. These findings compare recorded application behaviour; they are not verified working-hour logs.

Phone at home, person at home, laptop at home and band being worn remain separate propositions. Other evidence can test presence: recent input on a genuinely known stationary home computer, co-presence with a verified worn sensor, or an independently observed visit. A portable laptop’s “personal/work” role is not a place anchor. This stage does not manufacture any of those unavailable location/wearable signals, or count a home conclusion derived from the same phone fix as independent corroboration.

## What still needs actual devices

The automated service test exchanges encrypted files between independent simulated Windows services; it is not a physical two-laptop test. Monday must verify installation/permissions, native dialogs, actual DPAPI persistence, real sampling on both computers, restart, pairing, day boundaries, deletion/revocation and refreshed renderer summaries. Native iOS SQLite schema migration remains separately unexecuted. Automatic transport and key rotation are subsequent development, not features of this alpha.

The installed 1.0.11 visualization refresh is already bundled: **Patterns** contains Time & engagement, Activity petals and Weekly rhythm. Timeline deliberately retains sequential bars. Sparse evidence can make charts sparse; it does not remove chart types.

## Completed build and verification

- `npm run check`: TypeScript, 160 source tests and 53 Node tests passed after the explanatory-engine stage. The three desktop-alpha checker tests also passed separately: 216 automated tests in total. These are not physical-device tests.
- `npm run desktop:app:make`: completed with the final stale-summary write guard included. Web production export, Windows x64 packaging and the Squirrel installer build passed.
- Installer: `C:/Users/Owner/Documents/ATIRA/out/make/squirrel.windows/x64/ATIRA-1.0.12 Setup.exe`. The rebuild now includes competing device-context explanations and later-data checks, described in `Docs/product/2026-10-01-EXPLANATORY_ENGINE.md`. Consult that document for the final artifact hash; the earlier pairing-only build hash is superseded.
- The packaged version is 1.0.12; its sync service hash matches source; the renderer contains the deletion/stale-summary guard. Packaged files contain no runtime collector data or `.atira`, `.atira-sync`, `.ndjson`, `.log`, `.pid` or `.env*` files.
- This alpha installer is **unsigned**. No signing, corporate deployment approval or automatic updates are claimed. If employer/Windows policy blocks it, do not bypass that policy.
- No installer was launched, no running app was closed, and no installed profile/key/history was changed. Source changes are not an installed-app update. Browser visual automation failed with a missing runtime-assets path, so no independent visual/native-dialog inspection is claimed for this new release.
- The separate read-only 1.0.11 validation at `2026-10-01T21:26:06.640Z` still reported a healthy sampler, all 7,269 pre-upgrade IDs retained, 7,443 current records and zero interval issues. Real-day and overnight acceptance were still pending. Its original baseline was not reset.

Do not install this preparation release over the currently validating 1.0.11 app yet. The next physical release gate is successful 1.0.11 day/overnight validation, followed by a normal 1.0.12 upgrade and Monday’s two-device test.
