## Context

Issue #64 combines ten small editor defects spanning field presentation, Fluent UI feedback, browser download behavior, validation consistency, cloning, history selection, remediation copy, and page metadata. The application already models field constraints in static resource schemas, keeps editor state and history in Zustand, exposes structured validation errors from the store, and validates official exports separately before generating a source-project ZIP.

The defects are small enough for independent review, but a few share dependencies. Resource cloning must not invent a third naming rule, and resource badges must not infer readiness from values while the store already computes conditional, enum, and pattern errors. New UI decisions must also preserve the existing `ConfigurationState` format and the official export path.

## Decision

Execute the batch as six sequential, independently reviewable pieces.

1. Move editor presentation into optional static schema metadata. Use explicit multiline and PowerShell format markers instead of property-name inference, and pass native textarea styling through the Fluent UI slot.
2. Replace native `alert`/`confirm` with controlled Fluent surfaces, and put ZIP/JSON browser-download lifecycle handling in one helper.
3. Make `ResourceList` use structured store validation and add a shared case-insensitive instance-name utility for picker, validation, and cloning.
4. Make cloning use that shared utility, fail before history when the source is absent, clear editable key values, select the clone, and reject fixed singleton clones.
5. Restore selection after history transitions only when the selected resource still exists.
6. Correct remediation help and add product/description/social metadata without changing generated project behavior.

New presentation metadata remains on resource schemas and does not enter persisted `ResourceInstance` data. The existing Fluent UI package remains sufficient, so this batch does not require a dependency addition.

## Alternatives considered

One large implementation could touch all affected components at once. It was rejected because it would mix unrelated UI, utility, and store changes into a difficult review and weaken isolation of regressions.

Keeping the existing property-name heuristic and special-casing `Description` was rejected because it would leave the original design flaw and create another list that must be maintained when schemas expand.

Separate badge, picker, and clone naming implementations were rejected because they can diverge from export validation. A shared canonical-name utility and the existing structured store errors provide a narrower source of truth.

Returning only a generic Fluent notification for cloning validation was rejected. Clearing editable keys and selecting the clone is more useful because the editor can highlight the exact fields that must change; intrinsically singleton resources are not cloned at all.

## Consequences

- Description-like fields stop inheriting script presentation accidentally, while schema-defined PowerShell fields retain multiline monospace editing.
- Download and destructive-confirm paths become application-controlled, accessible, and easier to exercise than native dialogs.
- Resource readiness and generated-name behavior more closely match official export validation, while duplicate-name and duplicate-key failures remain fail-closed.
- Clone behavior may require the user to supply a meaningful key immediately; this is preferable to creating an apparently valid clone that cannot export. Fixed singleton resources will not expose an invalid duplicate action.
- Undo/redo becomes less disruptive without changing persisted snapshots or history grouping.
- Browser-facing pieces require screenshots or equivalent visual evidence, in addition to focused Vitest, lint, and production build checks.
- No dependency, persisted JSON shape, supported-resource, generator, or native PowerShell runtime changes are planned.
