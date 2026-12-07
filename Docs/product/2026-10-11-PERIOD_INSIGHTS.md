# Source-backed week and month insights

Source/preview increment, 11 October 2026. Desktop packaging, updating and installation remain explicitly deferred. No installed app lifecycle, encrypted profile, keys, personal history or validation baseline was changed.

## Implemented

- Timeline week/month views now use the day readout's eligible, normalized, locally clipped sessions instead of cached day totals. A period normalizes the source once, then projects its local calendar dates. Browser destinations replace matching browser-process time.
- Computer filters, previous/next navigation, Latest 7 days and Current month controls qualify the view. Week means seven dates ending on the selected anchor; month means the calendar month containing it. Future navigation is disabled.
- Weekly line charts break at missing or review-only dates. The compact monthly heatmap distinguishes usable time, review markers, unknown dates, future dates and incomplete today. Recorded dates drill into the corresponding day, including source-backed dates without a cached day record; display-only placeholders do not write history.
- Usable device-time and distinct clock footprint are separate. Concurrent computers do not create extra hours of life. Missing dates never become proven inactivity or zero screen use; counts describe elapsed calendar dates with evidence, not measured collector coverage.
- Period explanations identify tool composition, strongest identified apps/sites, website-context completeness, explicit work-purpose rules versus app defaults, and period-scoped evening concentration when at least three substantial completed days support it. Today contributes captured time but not that recurring timing comparison. These are readings of captured computer use, not attention, output, whole-life habits or productivity scores.
- An unattributed browser-process remainder contributes to time and coverage facts but cannot displace an identified website as the strongest semantic destination. Existing domain-only privacy limits remain unchanged.
- Same-computer overlap or unusually long recording warnings exclude only the affected computer/date from period conclusions. Sparse legacy long intervals remain held out. Other valid records, including another computer on the same date, stay usable. Raw history remains intact and review dates are inspectable through day drill-down.
- On-demand evidence is collapsed by default. Category ring charts accompany the written explanations and expose numeric durations and accessible labels. Empty periods produce no forced narrative or composition score.

## Verification

- `npm run check`: TypeScript, 267 source tests and 54 desktop tests passed (321 total).
- `npm run export:web`: production export passed; no desktop package was produced or installed.
- `git diff --check`: passed. Git emitted existing Windows line-ending advisories, not whitespace failures.
- Regressions cover batched/individual day parity, browser replacement and semantic remainder, quality/restricted-source gates, per-computer review isolation, legitimate cross-device overlap, purpose rules and exclusions, sparse legacy deduplication, future/unknown/current-day treatment, leap/month/year boundaries, the London daylight-saving fold, source immutability and accessible/empty/review UI states.
- Real local-preview September history shows 20 of 30 dates with usable sessions, 39h 59m device-time, 39h 58m clock footprint, six unknown dates and five dates with review markers. Review markers can coexist with usable records. September 14 drill-down retains its flagged 19h 20m raw normalized day without promoting it into a behavioural narrative.
- Computer selection, week/month navigation, latest/current reset, evidence disclosure, review-day drill-down and empty latest-week states were checked in the preview. The preview's older saved cache is explicitly stale; this work does not reconcile it with the installed repository or establish current live collection.
- Responsive visual checks at 402 and 1280 pixels found no document-level horizontal overflow. Weekly labels, compact calendar and ring legends remained legible. A React SVG transform-origin warning found during review was repaired with an explicit group rotation and covered in a presentation regression; no new error appeared on the final reload. Temporary viewport overrides were reset.
- Private screenshots are ignored under `desktop/data/validation/period-insights-2026-10-11/`.

## Next source work

Unify the separate Patterns window/quality projection with this day/period foundation before adding richer recurring activity explanations. Optional routine/goals context can follow without making the passive product depend on user answers. Physical multi-computer, phone and wearable validation remain separate gates. This increment is not a new real-day, overnight or restart validation result. Any eventual installer must be freshly built with all pending increments rather than reusing the existing artifact.
