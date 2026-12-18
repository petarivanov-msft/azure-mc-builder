# Piece review: `parameter-model` (round 2)

## Summary

The `parameter-model` piece satisfies its approved scope and all four acceptance checks. The implementation remains limited to the model, parser, store lifecycle, validation, official project export, and their focused tests; it does not add UI or policy-generation behavior reserved for later pieces.

The round-1 finding is fixed. `targetResourceId` is migrated only when the field is absent; a present empty string is rejected during parsing. Semantic validation and store lifecycle checks now use the same `undefined` distinction, so direct state cannot fall back to mutable `resourceType`/`resourceId` metadata for an explicitly supplied stable reference.

The targeted parameter suites pass (104 tests), as do lint and the production build. The prior full-suite run at this head completed with 212 passing tests and 15 skipped tests. No blocking findings remain.

## Acceptance checks

1. **Pass** — Legacy JSON without `parameters` imports with an empty collection.
2. **Pass** — Parameter state survives history, persistence, JSON and ZIP round-trips, and official project export.
3. **Pass** — Validation rejects malformed names and targets, duplicates, unsupported properties, mismatched defaults, invalid enum values, and empty stable IDs.
4. **Pass** — Stable targets remain correct through rename, property update, clone, platform change, and deletion behavior.

```json
{
  "schemaVersion": 2,
  "pieceId": "parameter-model",
  "round": 2,
  "headSha": "c2a43c83ab0e6a09197c7c9f0adab6f9ac642fed",
  "verdict": "approve",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "parseConfiguration initializes parameters to [] and only reads a present field."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "Store, persistence, official config.json, and ZIP round-trip tests preserve all parameter fields and history state."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "Central validation rejects malformed, duplicate, dangling, unsupported, enum-invalid, default-mismatched, and empty-ID parameters."
    },
    {
      "index": 4,
      "status": "pass",
      "evidence": "Stable targetResourceId handling survives rename and property updates; platform/resource deletion cleans references and cloning stays on the original target."
    }
  ],
  "findings": []
}
```
