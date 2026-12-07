# Device-scoped, insight-first Patterns

Source increment: 11 October 2026. This is implemented in the development preview and exported web build, **not installed into the running desktop alpha**. No personal observations, encryption keys or alpha-validation baseline were changed. No commit or push was made.

## Product changes

1. **Know what is being observed.** Patterns names the computers in scope, offers an all-computers/per-computer selector, shows the latest stored capture, and scopes the audit, discoveries, charts and clarification opportunities together. A saved device identity is not collection coverage. One personal PC's daytime silence is not a whole-life inactivity claim.
2. **Read the finding before the chart.** Descriptive weekday-evening and weekend-start readouts explain a computer's repeated routine, with expandable supporting evidence. Existing persisted discoveries/corrections remain available. The chart now explicitly names foreground time, recent keyboard/mouse input, days containing records, incomplete today, missing evidence and flagged totals. These are not attention or productivity scores.
3. **Understand browser activity.** Captured domains explain destinations, attribution coverage and tool categories. Gemini/Claude are mapped to AI assistance; Canva/Figma/GitHub to creation, without automatically calling that work. YouTube is mixed-use, not automatically entertainment. Existing per-device rules take precedence. Unknown domains remain unknown; there is no URL, page-content, search-term, title or incognito capture expansion.
4. **Participate only if desired.** Clarification is collapsed by default. Up to three recurring, substantial ambiguous sites can be answered as Work, Learning, Personal or Mixed/varies, or skipped. Nothing requires an answer. An answer is a reversible usual-purpose rule for that exact site and computer; it reclassifies historical and future sessions rather than asserting each individual visit had that purpose. Manage/reset it under You → Application context. Mixed use persists as unresolved purpose and stops repeat questions; Skip for now is session-only, not a durable dismissal.

## Measurement and reasoning rules

- Only non-mocked, adequate-quality, non-future desktop evidence feeds this view. Invalid/unsupported sessions remain subject to the existing normalizer.
- Temporal routines use completed local calendar days with at least 30 minutes of recorded activity, spanning at least 14 days. Weekday evening use needs at least four recorded weekdays with repeated concentration after 17:00. Weekend timing needs those weekdays plus at least two weekends and a two-hour median separation. These are first **captured** starts, not verified starts of the user's day. Today is not a completed-day comparison.
- Browser domains replace overlapping browser-process intervals; they are not added a second time. Purpose and tool category are distinct from the personal value of an activity.
- More than one minute of same-computer overlap or at least 16 recorded hours on one computer/day triggers review. A long day can be genuine: warning is not deletion or an assertion of corruption. Separate computers can legitimately overlap.
- Flagged days do not feed the new routine or browser interpretations/questions. Existing discovery cards referencing flagged observations are held back **in this Patterns view and its selected period**. Raw totals remain inspectable and marked. This is not a global historical quarantine or a rewrite of the persisted discovery engine.
- Existing sparse six-hour-plus active legacy intervals are excluded by the session normalizer, not erased. Dense long gaming sessions remain eligible.
- The new routine readouts are source-derived descriptions, not persisted character claims or newly implemented causal/whole-life explanations. Existing explanation feedback remains separate.

## Real-data checks and source boundary

The read-only companion `scripts/inspect-desktop-recording.mjs` reuses the installed collector's authenticated, bounded pagination. It prints aggregates only, never command lines, credentials, private domains or raw observation contents, and does not run/reset the alpha-validation baseline.

The installed 1.0.11 collector and the browser preview's cached repository are distinct sources. The installed collector read found no duplicate IDs or invalid desktop timestamps and four sparse long active intervals with application identity. Long idle/locked intervals are not active-use anomalies. The preview separately displayed a flagged September 14 long day and overlapping September 20/25 records; it also displayed stale October 1 capture freshness. These checks **do not establish the exact historical cause** or reconcile every difference between the two stores. Freshness is now visible in Patterns rather than inferred from an old record or paired identity.

Actual preview history produced the weekend-start readout and a domain-backed browsing explanation. No synthetic day was injected into the user's repository to make the interface appear populated.

## Verification

- `npm run check`: type-check passed; 203 source tests and 54 desktop/collector/connector tests passed.
- `node --test scripts/desktop-alpha-validation.test.mjs`: three validation tests passed after exposing its read-only collector-read helper.
- `npm run export:web`: production export passed.
- `git diff --check`: passed (line-ending notices only).
- Browser QA used the existing cached history: device selection, evidence expansion, optional questions, session-only skipping and desktop/narrow layouts. No purpose answer was guessed or written to personal history. Persistence/reload/reset was verified through a fake repository bridge in regression tests.
- The narrow 402px and desktop 1280px viewports had no document-level horizontal overflow; runtime error log was empty during the checked flow. Private screenshot proof is under ignored `desktop/data/validation/patterns-2026-10-11/`. Temporary browser sizing was reset.

## Next release and product gates

Prepare and install a fresh desktop package only as a separate release step; the earlier 1.0.12 installer does not contain this increment. Verify installed renderer freshness, classification-rule recalculation and actual extension status against the same profile. Preserve the ongoing real-day validation baseline and encrypted history.

Next contained product work: make source freshness consistent across Timeline/sidebar/You (the browser preview can retain a historical "collector live" label), then add optional context about routines and goals to complement site-purpose rules. Richer Windows meaning should continue to use source-qualified evidence and learned context rather than automatically equating creation with productive work. Cross-device reasoning still needs real second-device collection; iOS, wearable ingestion and Huawei access remain independent capability gates.
