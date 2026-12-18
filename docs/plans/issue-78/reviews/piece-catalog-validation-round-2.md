# Piece review: `catalog-validation` (round 2)

## Verdict

Changes are requested. Round 1's UI findings are fixed: all warnings and errors are rendered, and the regression verifies more than three messages. The conformance check now distinguishes `Key` from an explicit mandatory qualifier, but it still does not model the required semantics of a key-only DSC property, so the normal catalog can fail the conformance gate without module drift.

## Review notes

- Criteria 1, 2, and 3 pass. Credential values are migrated away, documented Registry hive forms and shared-generator validation are covered, and the UI no longer truncates validator output.
- Local Vitest completed with 248 passing tests and 23 skipped, while ESLint, TypeScript, and the production build passed.
- The Windows and Linux native conformance branches both use separate key and mandatory flags; however, their mandatory inputs exclude the key qualifier even though key properties are mandatory DSC inputs.
- The positive key/mandatory regression is absent: the existing test deliberately sets the catalog property's `required` flag to false before simulating a swapped native property, so it does not exercise a matching key-only catalog/native pair.

```json
{
  "schemaVersion": 2,
  "pieceId": "catalog-validation",
  "round": 2,
  "headSha": "5e8f615b07731da8cd25537059af27cb1406faab",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "All 24 schemas produce valid all-properties projects; matching-OS nativeCompiler fixtures and Windows/Ubuntu CI wiring cover real compile checks, and credential-typed catalog values remain removed."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "Registry validation accepts documented short/long hive forms, rejects colon after long hives, exposes HKCU warnings, and generator validation shares the same pattern rule."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "The shared validator is used by the store and generators, and AppLayout now renders every warning and error; the component test verifies all six supplied issues."
    },
    {
      "index": 4,
      "status": "fail",
      "evidence": "Key and mandatory flags are compared separately, but native key-only properties are supplied with Mandatory=false while catalog keys are required=true, causing false drift on valid DSC schemas."
    }
  ],
  "findings": [
    {
      "severity": "medium",
      "criterionIndex": 4,
      "path": "scripts/restore.ps1",
      "line": 60,
      "summary": "Conformance treats a Key qualifier as not mandatory, so ordinary key-only DSC properties report mandatory mismatches despite matching the module.",
      "suggestion": "Preserve the separate key comparison, but compare catalog required semantics with native Key OR explicit Required/Mandatory. Add positive Windows and Linux-style metadata tests showing a key-only property passes alongside the swapped-flag regression."
    }
  ]
}
```
