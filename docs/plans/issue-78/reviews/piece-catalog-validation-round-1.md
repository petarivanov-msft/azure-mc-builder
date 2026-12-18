# Piece review: `catalog-validation` (round 1)

## Verdict

Changes are requested. The catalog corrections and all-properties compile fixtures are well covered, but the implementation does not yet satisfy the visible-warning and all-errors user contract, and the conformance gate does not distinguish DSC key properties from mandatory non-key properties.

## Review notes

- Local `npm test` completed with 246 passing tests and 23 skipped, while `npm run lint`, `npx tsc -b`, and `npm run build` passed.
- The reviewed CI run at `39fa81d7` was not executed because GitHub reported `action_required`; the workflow is correctly wired for Windows and Ubuntu native checks, but this review cannot claim fresh native-run evidence.
- The shared validator now collects multiple structured issues, and the generators consume it consistently.
- The credential and SecurityOption migrations are tested, including warning collection in store state.

```json
{
  "schemaVersion": 2,
  "pieceId": "catalog-validation",
  "round": 1,
  "headSha": "39fa81d7d96721805d5ce350969b30ca875e63cb",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "All 24 schemas have generated all-properties fixtures; nativeCompiler.test.ts compiles one per matching OS, and CI invokes it on Windows and Ubuntu. Credential fields were removed and old values are sanitized."
    },
    {
      "index": 2,
      "status": "fail",
      "evidence": "The Registry pattern accepts the documented short and long hive forms and rejects invalid separators through shared validation, but AppLayout renders only a warning count and hides the explanatory HKCU message."
    },
    {
      "index": 3,
      "status": "fail",
      "evidence": "Store, source generation, and project export call the shared validator and tests cover multi-error collection, but AppLayout renders only the first three errors, so the UI does not report all issues consistently."
    },
    {
      "index": 4,
      "status": "fail",
      "evidence": "Intentional differences are recorded with reasons and conformance is wired into CI, but the gate collapses Key and Mandatory into one boolean and cannot detect a key/non-key catalog mismatch."
    }
  ],
  "findings": [
    {
      "severity": "medium",
      "criterionIndex": 2,
      "path": "src/components/AppLayout.tsx",
      "line": 167,
      "summary": "Validation warnings are counted but never rendered, so HKCU and credential-migration warnings are not visible or explanatory in the UI.",
      "suggestion": "Render warning messages, preferably in the same validation area as errors, while keeping the warning count. Add a UI/store integration test proving the HKCU and migrated-credential text is visible."
    },
    {
      "severity": "medium",
      "criterionIndex": 3,
      "path": "src/components/AppLayout.tsx",
      "line": 169,
      "summary": "The UI truncates the shared validator result to the first three errors while the count can report more, so users cannot see all actionable errors shown by generators.",
      "suggestion": "Render all collected errors or provide an expandable list that exposes every message. Add a component regression test with more than three validation errors."
    },
    {
      "severity": "medium",
      "criterionIndex": 4,
      "path": "scripts/restore.ps1",
      "line": 44,
      "summary": "Conformance compares one combined mandatory flag and cannot distinguish a native key property from a required non-key property.",
      "suggestion": "Inspect and compare Key and Mandatory independently on each platform, and pass separate native flags into the comparison. Add a conformance regression proving that a catalog key/mandatory swap fails."
    }
  ]
}
```
