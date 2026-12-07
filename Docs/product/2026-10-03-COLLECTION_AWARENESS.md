# Collection-aware desktop explanations

## Outcome

ATIRA now asks **whether it captured enough of the comparison** before explaining a change in recorded work or entertainment. Missing time is not inactivity. Adequate collection is not proof of productivity, personal presence or an entirely observed day.

This extends the live device-context explanation stage documented in `2026-10-01-EXPLANATORY_ENGINE.md`. Behaviour pattern engine version is now **6**. It covers the expansion/shifted-schedule and displacement/added-break rivals, their prospective checks and their review UI. Other pattern families are not newly made collection-aware by this stage; cross-device causal reasoning is still a subsequent task.

## What counts as collection

Only primary `desktop_foreground` sampler intervals on the same device can establish known active, idle or locked time. They must have verified continuity, at least two integer samples, sample density of no worse than 30 seconds per sample, sufficient observation quality, valid bounded timestamps and no future capture. The density check is an integrity guard, not independent proof of every sample.

Browser tabs, calendars, another device, simulated observations, report-restricted data, aggregates, a recent heartbeat, late capture timestamps and the distance between first and last activity do not fill gaps. Legacy primary records without continuity remain unverified. Explicit unknown readings remain unknown even with quality zero.

The coverage calculator uses interval union: duplicates cannot inflate time. Conflicting known states or explicit unknown readings overlapping a known state produce uncertainty. Independently verified evidence can establish a state despite a legacy unverified interval. Adjacent missing/unknown/unverified spans form one continuous uncertain gap. Boundary clipping uses elapsed time, including midnight and daylight-saving changes.

## Comparison rules

- Each weekday comparison uses the **same window** on both sides, spanning learned work hours and recorded work in both cohorts. Capturing only the earlier active sessions is not equivalent to capturing the extended recent window.
- A window is adequate only with at least **90% known time** and no continuous uncertain gap longer than **five minutes**. These are inspectable initial engineering thresholds, not calibrated statistical confidence.
- Each recent day needs adequate collection and at least two adequate earlier same-weekday controls. Two of three recent days must support each required behavioural test before its explanation can lead.
- An explicit collection-limit rival is tested. If two of three comparisons are unavailable it can lead: the apparent difference cannot yet be separated from a collection change. Rejecting that interpretation cannot bypass the behavioural evidence gates.
- Remaining uncertainty is bounded, not silently rounded down to zero. Recorded work totals form a lower bound; uncaptured minutes provide a conservative upper bound. A supporting or opposing signature must hold throughout the possible difference range. A small gap can therefore keep a threshold result unresolved even when collection is otherwise adequate.
- First-work-start comparisons are unresolved if an earlier gap inside the comparison window could conceal earlier work. Starts outside that named window are not independently ruled out.

The possible work-time bounds conservatively use uncertainty across the whole comparison window, even when a narrower daytime metric is tested. They do not estimate what actually happened during a gap or reconstruct offline work.

## Later-day tests and review

Forecasts freeze weekday baselines, comparison windows and baseline uncertainty before outcomes. A later day with incomplete/unverified collection, work outside the frozen window or enough uncertainty to change the tested outcome is **skipped**, not scored as a success or failure. An earlier gap can also invalidate a first-start outcome. Training days, incomplete days and ineligible days remain excluded by the existing rules.

Older forecasts without the collection-aware version marker become inconclusive. Their frozen records are not rewritten as new evidence or retrospectively passed. Classification/role changes still invalidate forecasts; corrections still affect interpretations rather than observations.

Patterns → Discoveries → Why this shows collection windows, known percentage, active time, idle/locked time, missing time, unknown/unverified time, usable historical matches and skipped-day reasons. Coverage evidence contributes observation IDs to explanation and prediction lineage. Deleting supporting capture evidence prevents stale persisted interpretations from returning.

## Paired Windows metadata

Approved encrypted file exchange now preserves the optional `sampleContinuity: verified` field alongside sample counts. Unsupported continuity values are rejected. This does not widen exchange to private content, health, location, keys or forwarded peer data.

**Both computers need the updated implementation** to exchange files containing the new field: older receivers use a strict whitelist and may reject it. New receivers can accept older files, but do not assume legacy records establish verified collection. This remains manual encrypted file exchange, not automatic cloud synchronisation.

## Verification and release boundary

- TypeScript check, 184 source tests and 54 desktop/connector tests pass. Three separate alpha-validation checker tests pass: **241 automated tests total**.
- Regression cases include full synthetic active/idle/locked windows, restart/sleep gaps, quality-zero unknown states, inadmissible sources, sparse/legacy samples, duplicate/conflicting intervals, bounded gaps, daylight-saving time, matched controls, small-gap uncertainty, concealed earlier work, prospective skips, old forecast invalidation, correction and deletion lineage.
- Three component tests check static rendered content and accessible controls with mocked React Native primitives. This is not visual layout or native click-through verification.
- Scenario intervals and complete capture days in the fixtures are explicitly synthetic test support. They were not inserted into personal history and do not constitute real overnight or active-day validation.
- Production web export passed. No installer was rebuilt or installed in this task. The existing prepared 1.0.12 installer from the preceding stage does **not** contain this addition; package/release preparation remains a separate step.
- The installed alpha, its encrypted history, keys, running process and real-day/overnight validation baseline were untouched. Native SQLite execution, physical two-device behaviour and actual prospective outcomes are not claimed as verified by these tests.

Implementation: `src/analytics/desktopCollectionCoverage.ts`, `src/ontology/behaviorExplanationEngine.ts`, `src/analytics/deviceContextPatterns.ts`, `src/analytics/behaviorPatterns.ts`, `src/components/ExplanationReview.tsx` and the paired snapshot protocol.
