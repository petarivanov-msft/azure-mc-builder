# Review: `runtime-contracts` (round 1)

## Verdict

Changes requested.

The additions run in the existing isolated module-scoped contract and cover
version normalization, invalid versions, manifest lookup, and evaluation IDs.
The targeted Vitest suite passed (17 tests) in a temporary copy. The reviewed
commit's CI run is awaiting action and has no started jobs.

The new evaluation-ID fixture always has a reason, leaving a significant
fail-closed edge case uncovered. A direct offline reproduction with empty
`reasons` and `properties.Reasons` arrays accepted a result missing the
expected ID.

```json
{
  "schemaVersion": 2,
  "pieceId": "runtime-contracts",
  "round": 1,
  "headSha": "c41f351def48884e915865d4561b2793d8df98e3",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "Vitest creates a temporary generated project and invokes the existing PowerShell contract, which imports its runtime and runs the new assertions in module scope."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "The contract checks two-, three-, and four-part versions, prerelease suffixes, and four malformed or empty inputs; the targeted suite passed."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "Existing manifest and evaluation assertions remain intact and the targeted 17-test suite passed in an isolated copy using local fixtures and mocks, without Azure or native modules."
    }
  ],
  "findings": [
    {
      "severity": "medium",
      "path": "e2e/test-official-runtime.ps1",
      "line": 69,
      "summary": "The new evaluation-ID tests always supply a reason, missing a fail-closed defect for resources with no reasons.",
      "suggestion": "Add matching and missing expected-ID cases for a compliant resource with empty reasons and properties.Reasons arrays. Ensure the missing-ID case fails: Assert-McEvaluation currently checks IDs inside the reason loop, which is skipped when both arrays are empty."
    }
  ]
}
```
