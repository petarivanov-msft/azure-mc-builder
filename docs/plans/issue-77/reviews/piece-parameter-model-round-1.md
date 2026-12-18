# Piece review: `parameter-model` (round 1)

## Summary

The piece is generally well contained within its approved target paths. The model, parser, store lifecycle, export behavior, and focused tests cover legacy imports, persistence, undo/redo, property/default synchronization, resource rename/removal/clone behavior, and official-export validation. The full test suite, lint, and production build pass at the reviewed head.

One blocking validation gap remains: a present-but-empty `targetResourceId` is treated as if the stable-reference field were absent. Both import migration and semantic validation therefore fall back to mutable `resourceType`/`resourceId` metadata and can accept an imported or directly-exported parameter whose stable target identifier is malformed. This conflicts with the plan's fail-closed validation requirement and the ADR's stable `ResourceInstance.id` reference.

The model's use of scalar `string`, `boolean`, and `integer` values is otherwise consistent with the piece scope. Script and credential-like values are explicitly excluded, and no UI or policy-generation work leaked into this piece.

## Acceptance checks

1. **Pass** — JSON without `parameters` becomes an empty collection.
2. **Pass** — Parameters survive snapshots, persistence, undo/redo, JSON and ZIP round-trips, and official `config.json` export.
3. **Fail** — Malformed non-empty stable references are not consistently rejected because an empty string is migrated or resolved as a legacy missing field.
4. **Pass** — Stable target IDs keep parameters attached across rename and clone, and deletion removes the affected parameter.

```json
{
  "schemaVersion": 2,
  "pieceId": "parameter-model",
  "round": 1,
  "headSha": "8ff7caace59e9aeef201c3f3cea48db64b7d542d",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "parseConfiguration defaults an absent parameters field to [] and configStore initializes fresh state with an empty collection."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "Store, persistence, export, and ZIP round-trip tests preserve parameters; full tests, lint, and build pass."
    },
    {
      "index": 3,
      "status": "fail",
      "evidence": "A present targetResourceId of '' is accepted by parser fallback and semantic validation instead of being rejected as malformed."
    },
    {
      "index": 4,
      "status": "pass",
      "evidence": "Rename uses stable resource IDs, deletion removes targeted parameters, and cloning leaves the original parameter bound to the original resource."
    }
  ],
  "findings": [
    {
      "severity": "medium",
      "criterionIndex": 3,
      "path": "src/utils/configuration.ts",
      "line": 132,
      "summary": "An explicitly present but empty targetResourceId is silently treated as a missing legacy field and repaired from mutable resource metadata.",
      "suggestion": "Migrate only when targetResourceId is undefined, and reject an empty string. Apply the same defined-vs-empty distinction in semantic validation so official export cannot accept an inconsistent stable reference."
    }
  ]
}
```
