# Piece review: `policy-integration` (round 1)

## Summary

The `policy-integration` piece satisfies its approved scope and all five acceptance checks. The runtime projects source parameter fields into the pinned cmdlet's hashtable contract only when the collection is non-empty, without changing package creation or the official policy JSON boundary. Hash validation remains in place before publication.

The generated assignment example preserves existing Arc/remediation entries, includes one value per configured parameter, and safely quotes or encodes string values. Mock runtime coverage exercises fixed, legacy-without-parameters, and parameterized projects. The focused suite passed (22 tests) on rerun; lint and the production build pass. The policy-generation commit's CodeQL run succeeded. The separate pull-request CI run is `action_required` with zero jobs and no failed-job logs, rather than a reported test failure.

## Acceptance checks

1. **Pass** — `New-McPolicy` projects the declared metadata, default, and optional allowed values into the cmdlet shape; the runtime contract verifies exact field and parameter counts.
2. **Pass** — Fixed and legacy projects omit `Parameter`; runtime tests assert the argument is absent.
3. **Pass** — The existing validated package hash comparison remains before returning policy output; contract tests exercise both matching and mismatched hashes.
4. **Pass** — Generated assignment guidance includes each custom parameter alongside existing Arc and remediation parameters. Tests execute the generated PowerShell with string, boolean, integer, and enum values, including metacharacters and control characters.
5. **Pass** — Mock runtime contracts cover parameterized, fixed, and legacy projects without contacting Azure.

```json
{
  "schemaVersion": 2,
  "pieceId": "policy-integration",
  "round": 1,
  "headSha": "36cba97dec6242efe52df2fa6ef333b390595b99",
  "verdict": "approve",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "New-McPolicy maps each source declaration to the official hashtable fields; the parameterized runtime test asserts exact count, values, supported defaults, and no extra fields."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "The splat adds Parameter only for a present non-empty collection. Fixed and legacy runtime contracts assert Parameter is not bound."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "New-McPolicy compares the generated definition contentHash with the validated package hash; mocked matching and mismatch paths pass."
    },
    {
      "index": 4,
      "status": "pass",
      "evidence": "README generation produces one safe hashtable entry per configured parameter and retains Arc/remediation entries. A PowerShell execution test verifies string escaping/encoding and scalar values."
    },
    {
      "index": 5,
      "status": "pass",
      "evidence": "The runtime contract test runs parameterized, fixed, and legacy configurations without Azure access."
    }
  ],
  "findings": []
}
```
