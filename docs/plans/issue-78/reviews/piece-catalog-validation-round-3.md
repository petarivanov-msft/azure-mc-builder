# Piece review: `catalog-validation` (round 3)

## Verdict

Approved. The round-2 key-only qualifier defect is fixed without moving the acceptance boundary: conformance keeps key identity and mandatory semantics separate, while treating native `Key || Mandatory` as the required-state signal. The prior UI warning/error and all-message findings remain fixed.

## Review notes

- All four acceptance checks pass against reviewed head `1920ba9a643715e7df74e14762974bd91a7e71db`.
- The all-properties fixtures cover all 24 catalog resources and are included in matching-OS native compiler jobs on Windows and Linux.
- Registry short and long hive forms, HKCU warnings, shared validation, migration warnings, and complete UI message rendering are covered.
- The reasoned intentional-difference records and pinned-module conformance checks are present, including positive key-only and negative swapped-key/mandatory regressions.
- The full Vitest suite, lint, TypeScript, and production build passed. Native module restoration was not independently rerun locally because PSGallery was unavailable in this environment; CI remains correctly wired for that qualification.
- Non-blocking: one cold PowerShell conformance invocation was close to Vitest's default timeout on the first run, but subsequent suite execution passed.

```json
{
  "schemaVersion": 2,
  "pieceId": "catalog-validation",
  "round": 3,
  "headSha": "1920ba9a643715e7df74e14762974bd91a7e71db",
  "verdict": "approve",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "All 24 schemas produce all-properties fixtures; native compiler tests and Windows/Linux CI wiring compile each matching-OS catalog property set after unsupported credential values are removed or migrated."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "Registry validation accepts documented short and long hives, rejects invalid separators through the shared validator, and exposes the SYSTEM-profile HKCU warning."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "The store and both generators consume the shared issue validator; import migration warnings and all returned errors/warnings are rendered, with multi-message UI coverage."
    },
    {
      "index": 4,
      "status": "pass",
      "evidence": "Intentional differences have reasons and pinned-module conformance fails on drift; key-only native metadata is treated as mandatory while Key remains compared independently."
    }
  ],
  "findings": []
}
```
