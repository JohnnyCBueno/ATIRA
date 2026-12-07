# Desktop alpha 1.0.11 validation

## Deployment checkpoint

The installed Squirrel update completed successfully on October 1, 2026, at 13:45 London time. The installed application metadata is 1.0.11 and the generated installer SHA-256 matches the build handoff. This is an installation check, not yet an activation or rendering check.

The running 1.0.10 application was still present at the last check. The tool environment denied the command intended to flush/close it and start 1.0.11. That rejected command did not execute. Native desktop controls also failed to initialize after a kernel reset. No alternative process-killing mechanism, security bypass, reboot, uninstall, data reset or encryption-key replacement was performed.

Private backup: `C:/Users/Owner/AppData/Local/ATIRA-validation-backups/2026-10-01-pre-1.0.11`. It includes the encrypted repository/recovery copies and the collector directory, including protected keys, device identity and pairing state. Key/identity/pairing copies were hash-compared with their originals. Runtime files can change while the old application runs; this is not a forensic snapshot of a completely stopped application.

The pre-upgrade collector inventory contains 7,269 observations. Its IDs are retained privately under ignored `desktop/data/validation/alpha-1.0.11/pre-upgrade.json`. Keys and transient owner tokens are not stored in these validation reports. Do not commit the profile or reports.

## Validation procedure

Use `node scripts/desktop-alpha-validation.mjs --start` only once the installed 1.0.11 collector is actually running. It refuses another version or an existing baseline. Then use `node scripts/desktop-alpha-validation.mjs --check` for read-only follow-ups. The script authenticates local collector reads using its current transient owner token in memory. It does not pause sampling, simulate activity, change clock time, or inject input.

Private timestamped reports and `latest.json` stay under `desktop/data/validation/alpha-1.0.11`. The bounded API read fails explicitly rather than evaluating an incomplete pagination result. Three focused checker tests currently pass: inactive time/gaps, invalid/duplicate/overlapping intervals, and inactive records with an application attached.

Acceptance checkpoints:

- **Activation:** installed version 1.0.11, healthy live sampler, recent real sample, no reported storage error or damaged records.
- **History retention:** every ID from the pre-upgrade inventory remains in the installed collector. This checks the collector journal; native renderer/repository migration still needs visible confirmation when desktop controls are available.
- **Restart:** a new collector process/start timestamp after the recorded upgrade checkpoint, with history retained. A later restart is an additional check, not a mandatory machine reboot.
- **Real day:** at least 24 elapsed hours since the new-build baseline, at least 30 minutes of sampled active time and two applications. If the user is away for that whole period, the day remains pending; elapsed time alone is not a pass.
- **Overnight inactivity:** at least 30 minutes of actual idle/locked samples during local 22:00–07:00. Missing/suspended time remains unobserved, not proof of inactivity.
- **Interval integrity:** no duplicate IDs, impossible/future timestamps, overlapping native foreground intervals, inactive records with application attribution, or oversized active checkpoints after the new-build baseline.

The checker records unobserved gaps separately and uses the machine's actual local timezone. It is not an independent ground-truth diary; interpreting sleep versus deliberate late-night activity still requires context. A sleeping or powered-off computer cannot produce idle samples, and no data should be fabricated to fill that gap.

## Pending work

### Activation confirmed — 1 October, 20:26 London time

The user quit the old application normally. A read-only process check confirmed there were no remaining ATIRA processes, then the already installed 1.0.11 executable was launched normally. No forced termination, reinstall, key change or history reset was used.

The validation baseline was created exactly once at `2026-10-01T19:26:18.047Z`. The first report confirms version 1.0.11, a running sampler with a real sample 4.48 seconds old, no storage error, zero damaged records, and all 7,269 pre-upgrade IDs retained among 7,281 collector observations. Restart evidence passes. There were no interval issues at baseline; this does not yet validate a real day or overnight inactivity.

The real-day check cannot pass before 2 October, 20:26 London time, and still requires real active use. Overnight validation requires actual idle/locked samples, not a sleeping/missing interval.

The user's subsequently supplied desktop screenshot shows the refreshed interface, Today selected on Thursday 1 October, a populated timeline with 46 minutes of qualifying activity, and the live-collector indicator. This confirms visible timeline loading rather than the earlier repository error or July view. It is not a record-by-record verification of renderer repository migration. Automated native window capture remains unavailable, so no independent full renderer audit is claimed.

Activation and user-supplied visible timeline loading are confirmed. Automated follow-ups should use `--check`, never recreate the baseline. Continue evaluating real sampling, retained history, interval integrity and actual overnight/day evidence; no successful new-build day or overnight check is claimed yet.

An active thread follow-up, `validate-atira-desktop-alpha`, was created for hourly checks, bounded to 72 occurrences. It stays quiet while this known activation blocker is unchanged and starts the baseline only when the correct installed version is running. Local follow-ups depend on the computer and Codex remaining available. The user's remote request explicitly asked us to handle the switch without asking them to visit the computer; no unsupported workaround is presented as having completed that switch.
