# Piece review: `template-safety` (round 3)

## Verdict

Changes are requested. The SSH checks now conservatively reject configurations with `Match` rules, and the world-writable audit's limits are visible. The real-host rollback test requested in round two is still absent, and the supported-family native qualification remains incomplete.

## Review notes

- Reviewed the piece diff against `main` at `0ce2206d5482e88b0be40f74e4b1ec5d10c81caf` and the round-two findings. The implementation reports missing parsing diagnostics and detected `Match` blocks as non-compliant, including cases added to the native behavior suite. Secure `Match` blocks also require manual review, as documented.
- The previous fix reports direct OpenSSH checks on Ubuntu and Debian, but the full native behavior and remediation runs stopped because those images contain PowerShell 7.5. Azure Linux image setup failed certificate validation. CI run `50356727633` requires approval and has zero jobs. No local test suite was run during this review.
- The gallery screenshot in the fix response shows the new descriptions. CIS and Network Security wording, stock-host expectations, and shared Get/Test sources remain in place.

```json
{
  "schemaVersion": 2,
  "pieceId": "template-safety",
  "round": 3,
  "headSha": "0ce2206d5482e88b0be40f74e4b1ec5d10c81caf",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "fail",
      "evidence": "Match rules now fail closed and Include scenarios exist, but the generated package's behavior in both Include directions has not been qualified on Ubuntu, Debian, and Azure Linux."
    },
    {
      "index": 2,
      "status": "fail",
      "evidence": "The rollback test still mocks sysctl and uses a temporary file; no disposable-host assignment, real runtime and persistent rollback, or reboot test was added or run."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "CIS and Network Security claims are qualified, stock-host expectations are listed, and the world-writable check's paths, depth and regular-file-only scope are stated in the gallery and documentation."
    },
    {
      "index": 4,
      "status": "pass",
      "evidence": "The corrected SSH, sysctl, scripted audit and UID checks use shared check sources for TestScript and GetScript."
    }
  ],
  "findings": [
    {
      "severity": "medium",
      "criterionIndex": 1,
      "path": "e2e/linux/behavior.ps1",
      "line": 66,
      "summary": "The real-package Include scenarios and new Match scenarios have not been successfully run on the three required supported Linux families. Mocked scripts and direct OpenSSH probes do not establish the Machine Configuration resource verdicts across those hosts.",
      "suggestion": "Run the existing compliant and drifted Include and Match behavior scenarios through the official package on disposable systemd Ubuntu, Debian, and Azure Linux hosts with the supported PowerShell and pinned modules, and record the results."
    },
    {
      "severity": "medium",
      "criterionIndex": 2,
      "path": "src/generators/__tests__/linuxTemplates.test.ts",
      "line": 214,
      "summary": "Rollback coverage remains a simulation that replaces sysctl and restores a temporary file. It cannot verify assignment removal, real kernel and persistent settings, or the documented post-reboot result.",
      "suggestion": "Add and run a disposable-host test that records actual values and configuration, applies assignment and remediation, removes the assignment, follows the documented rollback, and verifies runtime and persistent state including after reboot."
    }
  ]
}
```
