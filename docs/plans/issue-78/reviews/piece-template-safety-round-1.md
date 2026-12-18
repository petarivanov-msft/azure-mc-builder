# Piece review: `template-safety` (round 1)

## Verdict

Changes are requested. The sysctl default is safer and several claims are clearer, but the SSH checks still inspect literal lines, the rollback procedure is not tested, and duplicated script checks remain.

## Review notes

- Reviewed the piece diff against `main` at `3ca9024dcbba008185433d5f4b0d3e52a4bb3749`.
- The PR run for this head is `action_required` with zero jobs. No disposable Linux behavior or remediation qualification is available for this review. Earlier Ubuntu and Debian container attempts used PowerShell 7.5 although the matrix requires 7.6; Azure Linux image setup failed while synchronizing package repositories because of certificate errors.
- Removing `ip_forward` and strict reverse-path filtering from the default template reduces the host-impact risk. The template gallery screenshot also shows its warning. CIS claims were renamed or qualified, and the Windows Network Security wording now explains that it checks named rule presence rather than effective exposure.

```json
{
  "schemaVersion": 2,
  "pieceId": "template-safety",
  "round": 1,
  "headSha": "3ca9024dcbba008185433d5f4b0d3e52a4bb3749",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "fail",
      "evidence": "DisableRootLogin, DisablePasswordAuth and LimitAuthTries remain nxFileLine checks against only /etc/ssh/sshd_config; Include and Match effective values are not evaluated."
    },
    {
      "index": 2,
      "status": "fail",
      "evidence": "The default remediation no longer changes forwarding or strict rp_filter, but the documented manual rollback has no regression or disposable-host test, and three sysctl settings remain automatically enforced."
    },
    {
      "index": 3,
      "status": "fail",
      "evidence": "CIS claims and Network Security wording are improved, but the docs do not state expected stock-host outcomes for each template; stock absence is noted only for selected values and named firewall rules."
    },
    {
      "index": 4,
      "status": "fail",
      "evidence": "The sysctl checks now share checkSysctl, but LinuxScriptBasedAudit and LinuxUserSecurity still duplicate TestScript and GetScript conditions and can report divergent compliance and reasons."
    }
  ],
  "findings": [
    {
      "severity": "high",
      "criterionIndex": 1,
      "path": "src/templates/linuxSshHardening.ts",
      "line": 35,
      "summary": "The SSH security resources still inspect literal lines in the main config. An insecure included drop-in or Match override can leave a resource falsely compliant, while secure included settings can be falsely non-compliant.",
      "suggestion": "Replace the three line checks with fail-closed effective sshd configuration evaluation, including documented Match connection parameters. Add behavior cases for compliant and drifted Include overrides on supported Linux families."
    },
    {
      "severity": "medium",
      "criterionIndex": 2,
      "path": "src/generators/__tests__/linuxTemplates.test.ts",
      "line": 74,
      "summary": "Tests cover sysctl persistence mechanics but do not exercise the documented rollback procedure or verify that restored runtime and persistent values survive remediation removal.",
      "suggestion": "Add a disposable-host rollback test that records prior values, applies remediation, removes the assignment, restores the configuration and runtime values, and verifies the result. Keep rollback steps aligned with the test."
    },
    {
      "severity": "medium",
      "criterionIndex": 3,
      "path": "docs/TEMPLATES.md",
      "line": 1,
      "summary": "The document does not give expected stock-host outcomes for each template. It notes absent registry values and named firewall rules, but users cannot see which other templates are expected to pass or fail on stock images.",
      "suggestion": "Add a stock-host expectation for every template, backed by the existing behavior tests where applicable, and ensure the Network Security rule-presence semantics remain explicit."
    },
    {
      "severity": "medium",
      "criterionIndex": 4,
      "path": "src/templates/linuxScriptBasedAudit.ts",
      "line": 23,
      "summary": "TestScript and GetScript independently implement each Linux audit condition; for example, firewall, world-writable-file, time-sync, empty-password and swap checks duplicate their decision logic.",
      "suggestion": "Factor each check into a shared PowerShell source builder that returns the same compliance result used by TestScript and the reason used by GetScript. Apply the same pattern to the duplicated UID check in linuxUserSecurity.ts."
    }
  ]
}
```
