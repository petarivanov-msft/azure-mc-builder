# Review: `runtime-contracts` (round 2)

## Verdict

Approve.

The round 1 finding is fixed: expected resource IDs are checked independently
of reasons, and the contract covers matching and missing IDs with empty reason
arrays for evaluation and apply reports. Direct offline verification confirmed
the behavior. The existing module-scoped contract retains version, manifest,
and evaluation coverage.

The targeted Vitest suite passed (17 tests) in a temporary copy. The reviewed
commit's CI run is awaiting action and has no started jobs.

```json
{
  "schemaVersion": 2,
  "pieceId": "runtime-contracts",
  "round": 2,
  "headSha": "643c4170a2e26e3fe78ef937fde9b2adc617d9ab",
  "verdict": "approve",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "Vitest invokes the existing PowerShell contract against a temporary generated project; the new helper assertions execute in the imported module scope."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "The contract covers two-, three-, and four-part normalization, prerelease suffixes, and malformed or empty versions; the targeted suite passed."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "Existing manifest and evaluation assertions remain, and empty-reasons ID checks now reject missing resources. The targeted 17-test suite passed with local fixtures and mocks."
    }
  ],
  "findings": []
}
```
