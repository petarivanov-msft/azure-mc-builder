# Piece review: `policy-integration` (round 3)

## Summary

The two round-two findings are fixed. Shared validation now rejects parameter defaults containing NUL or standalone carriage returns, preserving agreement with generated DSC, and rejects case-insensitive collisions with enabled Arc and remediation parameters. Regression tests also cover disabled built-ins and valid CRLF and LF defaults.

The remaining policy projection, fixed-project behavior, package-hash check, README examples, and mock contracts remain intact. The preceding fix session reported 31 focused tests and 228 full-suite tests passing, along with typecheck, lint, build, and CodeQL; this review did not rerun them. The latest CI run for the reviewed commit is `action_required` with zero jobs. Native official-output qualification remains the next planned piece.

## Acceptance checks

1. **Pass** — Validated custom parameters are projected into the official cmdlet's field shape; defaults altered by DSC sanitization are rejected.
2. **Pass** — Fixed and legacy projects omit the `Parameter` argument.
3. **Pass** — Generated policy content hash is checked against the validated package.
4. **Pass** — README examples include typed, safely encoded custom values alongside applicable built-ins, and validation prevents collisions with those built-ins.
5. **Pass** — Mock contracts cover parameterized, fixed, and legacy projects, checking the projected fields and hash mismatch behavior.

```json
{
  "schemaVersion": 2,
  "pieceId": "policy-integration",
  "round": 3,
  "headSha": "0b4faa2c66c6fa269385a39cdc6e343f7abf5cbb",
  "verdict": "approve",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "New-McPolicy maps non-empty declarations to the cmdlet fields. Shared validation rejects NUL and standalone CR defaults that DSC generation would alter."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "Fixed and legacy mock contracts assert that Parameter is not bound when declarations are empty or absent."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "New-McPolicy compares the generated contentHash with the validated package hash; the mock contract exercises the mismatch refusal."
    },
    {
      "index": 4,
      "status": "pass",
      "evidence": "README generation produces typed custom entries and enabled built-ins. Shared validation now rejects case-insensitive name collisions; tests cover both enabled and disabled cases."
    },
    {
      "index": 5,
      "status": "pass",
      "evidence": "Mock runtime tests exercise parameterized, fixed, and legacy projects, checking exact projected fields and parameter counts."
    }
  ],
  "findings": []
}
```
