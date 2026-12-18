# Piece review: `policy-integration` (round 2)

## Summary

The policy integration still meets the direct runtime and package-hash checks: `New-McPolicy` maps configured declarations to the official cmdlet fields only when non-empty, and the mock contracts cover parameterized, fixed, and legacy projects. The focused official-project suite passes (22 tests). The latest GitHub CI run is `action_required` with zero jobs, so it provides no additional test result.

Two medium findings block approval. Parameter validation compares defaults with raw editor values even though DSC source generation removes NUL bytes and standalone carriage returns, allowing the policy default to diverge from the value compiled into the package. Also, user-defined parameter names can collide case-insensitively with enabled Arc or remediation parameters, making the generated README assignment hashtable invalid.

## Acceptance checks

1. **Fail** — The runtime projects the declared list to the cmdlet, but a default containing a NUL byte or standalone carriage return can pass validation while compiling to a different property value.
2. **Pass** — The runtime omits `Parameter` for fixed and legacy projects without custom parameters.
3. **Pass** — The generated policy content hash is still compared with the validated package hash before policy output is returned.
4. **Fail** — README values are safely encoded, but parameter names colliding with enabled built-ins produce duplicate PowerShell hashtable keys.
5. **Pass** — Mock runtime tests cover parameterized, fixed, and legacy projects and assert the projected fields and values.

```json
{
  "schemaVersion": 2,
  "pieceId": "policy-integration",
  "round": 2,
  "headSha": "9812d2ef3130ee3d1eb3302258be72b05d41a334",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "fail",
      "evidence": "resourceValidation.ts compares the parameter default to the raw property value, while ps1Generator.ts removes NUL bytes and standalone carriage returns before compilation. Such a value therefore passes validation but is not the compiled default."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "The runtime contract tests assert that fixed and legacy projects do not bind Parameter when the collection is absent or empty."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "New-McPolicy compares the generated definition contentHash with the validated package hash and refuses a mismatch."
    },
    {
      "index": 4,
      "status": "fail",
      "evidence": "README generation appends custom names to IncludeArcMachines and EnableAutoRemediation entries without checking collisions. PowerShell rejects a hashtable literal with case-insensitive duplicate keys."
    },
    {
      "index": 5,
      "status": "pass",
      "evidence": "The PowerShell runtime contract executes parameterized, fixed, and legacy projects and checks exact projected parameter fields and values."
    }
  ],
  "findings": [
    {
      "severity": "medium",
      "criterionIndex": 1,
      "path": "src/utils/resourceValidation.ts",
      "line": 85,
      "summary": "A policy default containing a NUL byte or standalone carriage return can differ from the value compiled into Configuration.ps1.",
      "suggestion": "Reject these characters in parameter defaults or apply exactly the same normalization to the parameter default and compiled property."
    },
    {
      "severity": "medium",
      "criterionIndex": 4,
      "path": "src/utils/resourceValidation.ts",
      "line": 36,
      "summary": "Custom parameter names can collide with enabled built-in assignment parameters, producing duplicate keys in the generated README hashtable.",
      "suggestion": "Reject case-insensitive collisions with IncludeArcMachines when Arc is enabled and EnableAutoRemediation in AuditAndSet mode."
    }
  ]
}
```
