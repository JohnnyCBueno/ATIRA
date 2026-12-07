# Pattern correction memory

Completed source-development chunk: 1 October 2026. This change is not included in the already-built desktop 1.0.11 installer; desktop activation and real-day/overnight validation remain separate work.

## User experience

Selecting **Doesn't fit** moves a discovery out of the main discoveries. It remains available under **View reviewed discoveries**, including its reasoning and source lineage. Feedback is optional: passive pattern generation still works without answering anything.

If a pattern temporarily stops meeting its eligibility thresholds, its review memory is retained while its source observations remain stored. It is labelled as not current, rather than presented as a live discovery. Selecting the highlighted feedback button again undoes that answer. Undoing a dormant answer removes that inactive review record; an eligible claim can subsequently be generated normally.

An approval belongs to the specific interpretation the person approved. It is not silently transferred to a different interpretation.

## Reasoning policy

Feedback snapshots the claim's semantic key, evidence dates, revision and answer time. Semantic identity is separate from the engine's fingerprint: more samples, higher percentages, revised wording or another revision number do not by themselves create a new claim.

A rejected claim stays reviewed. A changed interpretation can return to the main discoveries only when all of these hold:

- Its semantic claim differs from the rejected baseline (for example, a different recurring work window).
- It includes at least three distinct evidence days strictly after the feedback's local calendar day and not already in that baseline.
- Its latest source evidence timestamp is at least seven elapsed days after the correction.

The returning discovery is explicitly labelled **Changed pattern — new evidence**. The earlier rejection remains saved and is not treated as endorsement of the replacement. Repeated samples on one day and backfilled older days do not meet the new-day requirement; waiting without additional evidence is insufficient.

These are explicit product eligibility rules, not statistically calibrated confidence levels. The three-day/week gate controls repetition; it does not establish causation or prove that the updated interpretation is correct. Current non-window families keep a stable semantic identity and therefore do not automatically repeat the same rejected assertion.

## Storage and compatibility

The existing local pattern ledger stores the feedback baseline; no new service, permission or database schema migration is introduced. Legacy feedback without a baseline is enriched from its original saved claim before replacing that claim. Legacy window identity is recovered from the saved window hours; missing historical evidence dates are not invented.

Repositories reconcile against their latest feedback and retained source IDs, rather than trusting feedback carried by an earlier engine computation. Web/desktop mutations use the existing serialized repository queue; native reconciliation uses the existing exclusive SQLite transaction. A stale refresh cannot restore deleted source lineage or a cleared dormant correction. Deleting any required source observation removes the dependent record and its feedback.

## Verification and boundaries

- `npm run check`: TypeScript passes; 94 source tests and 36 desktop/connector tests pass.
- `npm run export:web`: production web bundle exports successfully.
- New policy tests cover suppression, changed claims, evidence-day gates, old endorsements, legacy compatibility, temporary ineligibility, undo and stale refreshes.
- The persisted-ledger test exercises the web repository through a cloned desktop IPC-style bridge, including concurrent feedback and refresh, reload, dormant undo and source deletion.
- Native SQLite code is typechecked and shares the tested reconciliation policy; execution on an actual Apple/Android device is not verified in this chunk.

This is correction memory, not a complete adaptive ontology. It does not yet learn an alternative explanation from free-text feedback, generalize a rejection across unrelated pattern families, or infer physiological causes. Those are separate engine tasks.
