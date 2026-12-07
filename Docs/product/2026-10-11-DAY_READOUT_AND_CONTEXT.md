# Day explanations, session exploration and optional context

Source/preview increment, 11 October 2026. The user has explicitly deferred desktop packaging, updating and installation until more development is complete. The installed alpha, encrypted personal history, keys and validation baseline are untouched.

## Implemented

- Timeline leads with a source-derived explanation of each computer's recorded day: dominant tool types, strongest application, active-website coverage and declared versus default work-purpose labels. A computer's role is context, not proof that every session is work. The readout uses the existing domain-only privacy boundary, not page contents or URLs.
- Each computer has a chronological session ribbon with consistent category colours, readable clock labels, a legend and an optional session explorer. Evidence and session details are closed by default. Blank ribbon areas are unknown, not proven inactivity.
- Multiple computers retain separate narratives. Summed device-time and the distinct elapsed clock footprint are explicitly different quantities; legitimate cross-device overlap is not an extra hour of life or a recording fault.
- Inline usual-purpose clarification is available in selected sessions and expanded app/site details. Answers apply to that application/domain on that computer across past and future sessions, not just the selected visit. Questions are optional. Mixed use leaves purpose unresolved. Updating purpose preserves an existing alias, category and exclusion rule; resetting remains available in You.
- You → Devices & context searches all detected applications and sites, with All, Unresolved purpose and Your rules filters. The old fixed cutoff is removed. Results appear in batches of 30 with Show more, while searching always reaches the entire collection. Search/filter/device changes clear the prior selected editor.
- Save/reset/rename errors are surfaced. Error copy does not claim an atomic failure: persistence may complete before a later reconstruction step fails. Controls have larger touch targets and explicit accessible roles/state.
- Day narrative and app-detail projections share the same eligible, normalized and locally clipped foreground sessions. This removes a stale cached-summary discrepancy found during preview review. Browser destinations replace matching browser-process time rather than adding to it. If the app/site list omits unattributed browser time, it explains the difference from the wider day readout.
- Sparse legacy long records are excluded from the new interpretation, without deleting history. Same-computer overlap or unusually long recordings retain inspectable totals but withhold that computer/date's behavioural narrative. Idle, locked, mocked, invalid-quality, future-captured and report-extension-only observations cannot establish the narrative. Today is bounded to the current clock.

## Verification

- `npm run check`: TypeScript, 249 source tests and 54 desktop tests passed.
- `node --test scripts/desktop-alpha-validation.test.mjs`: three method regression tests passed; this is not a new physical overnight/restart validation result.
- `npm run export:web`: production web export passed. No desktop package was made or installed.
- New regressions cover normalization and browser replacement, independent device context, explicit-purpose provenance, reversibility, same-computer warnings, cross-computer elapsed time, midnight clipping, zero versus sub-minute display and consistency between app/hourly/day projections.
- A test-only in-memory repository bridge verifies purpose persistence across reload, exact-device reinterpretation and reset with unchanged observation IDs/content. No test answers were written into personal settings or history.
- UI review uses existing real local-preview history. October 1 shows a 32-minute day readout and matching explained app/site total. September 14's unusually long history is visibly flagged without producing a behavioural conclusion. Search reaches a site beyond the old cutoff in a 224-entry collection; filters, empty results, pagination, evidence, session selection and inline app/site clarification work.
- Responsive checks at 402 and 1280 pixels found no document-level horizontal overflow. Clock labels remain readable at narrow widths. Browser review reported no runtime errors. Temporary viewport overrides were reset.
- Private proof screenshot: ignored `desktop/data/validation/day-insights-2026-10-11/readout.jpg`.

## Boundaries and next source work

This is a deterministic explanation of captured tool use, not a newly calibrated whole-life ontology, proof of attention, productivity judgement, or diagnosis of why historical recordings were inflated. The preview still has an older cache; this increment does not reconcile it with the installed repository. The later [period insights increment](2026-10-11-PERIOD_INSIGHTS.md) replaced weekly/monthly cached aggregates with the shared day evidence foundation; the separate Patterns projection remains a consistency task.

Continue source development before creating a desktop release. Useful next increments: consistent quality/source projection across week/month and Patterns, richer device-qualified recurring activity explanations, and optional routine/goals context. Real two-computer, phone-location and wearable validation remain gated by hardware/access, not by these source improvements. When eventually packaging, produce a fresh artifact containing all pending increments; do not reuse an older installer merely because its version number matches.
