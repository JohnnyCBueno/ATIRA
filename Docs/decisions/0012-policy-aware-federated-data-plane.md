# 0012: Policy-aware federated data plane

## Status

Accepted as the architectural direction. Provider-specific transfer permissions remain subject to entitlement review and current platform terms.

## Context

ATIRA must combine evidence across a person's computers, phones, tablets and provider accounts. A purely device-local design cannot support cross-device triangulation, but a conventional central cloud data lake conflicts with ATIRA's privacy promise and may violate source-specific restrictions.

Apple Screen Time makes this constraint explicit. Exact report data is confined to a privacy-sandboxed extension, Family Controls data has a narrow permitted purpose, and the transfer of raw or derived usage information cannot be assumed merely because the server stores ciphertext. HealthKit and future sensitive sources have their own purpose and disclosure limits.

ATIRA therefore cannot assign one universal storage or transport rule to every observation.

## Decision

ATIRA will use a federated hybrid rather than a central-cloud or single-device architecture.

### Encrypted user vault

Sources permitted to synchronize may replicate immutable observations, device identities, corrections, rules and cursors through an end-to-end encrypted user vault. The relay sees only the minimum routing metadata required to deliver ciphertext between authorized user devices.

### Source-local processing boundaries

Restricted observations remain on the device or extension that obtained them. The shared ontology engine is portable and may run on that device. Permitted context from other ATIRA devices can be synchronized into the restricted device so cross-source reasoning occurs where the sensitive evidence is allowed to exist.

### Policy-aware evidence

Every source and derived object will declare:

- data residency;
- transfer policy;
- temporal precision;
- device and collector provenance;
- raw, derived or confirmed role;
- local versus remotely available evidence references;
- rule and model version.

The engine must be able to create a decision record whose supporting evidence is partly local-only. It must not silently copy restricted observations to make a central computation easier.

### Derived assertions

A derived assertion is not automatically exportable. Its transfer policy follows the restrictions of its supporting lineage until platform terms, entitlement review and explicit user consent justify a narrower derived export.

### Cloud role

The cloud is a blind encrypted relay and availability layer, not the mandatory owner of the personal model. Sensitive inference occurs on authorized user devices by default. Future narrowly scoped server-side computation requires a separate decision and disclosure.

## Consequences

- ATIRA remains useful when a sensitive source cannot leave its originating device.
- The same ontology engine must run on Windows, iOS, Android and later macOS.
- Some insights may initially appear only on the device that can legally compute them.
- Cross-device sync contracts must support immutable IDs, cursors, deduplication, revocation, key rotation, correction conflicts and offline queues.
- The UI should describe precision and availability without exposing legal or engineering jargon.
- Encryption is necessary but never treated as permission to ignore a provider's rules.
- Provider policy changes alter adapters and transfer policies rather than forcing a redesign of the ontology.

## Initial residency classes

- `local_device_only`
- `report_extension_only`
- `e2ee_user_vault`
- `provider_cloud`
- `explicit_user_export`

## Initial transfer policies

- `never_export`
- `user_devices_e2ee`
- `explicit_user_export`
- `provider_defined`

## Follow-up work

1. Add residency, transfer-policy and temporal-precision contracts before new source schemas are finalized.
2. Wire the current triangulation kernel into local decision records.
3. Define encrypted sync envelopes without implementing a production backend.
4. Build the iOS Screen Time research harness described in `Docs/integrations/IOS_SCREEN_TIME_STRATEGY.md` when Mac access and signing are available.
5. Review current provider agreements before enabling each source in a production sync path.

