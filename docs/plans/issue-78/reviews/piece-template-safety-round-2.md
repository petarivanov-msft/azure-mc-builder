# Piece review: `template-safety` (round 2)

## Verdict

Changes are requested. The new effective-configuration checks, shared script builders, stock-host table, and safer sysctl defaults improve the piece, but the SSH verdict misses other connection-specific overrides and rollback remains untested on a disposable host.

## Review notes

- Reviewed the piece changes against `main` at `bcf5db33b2cced3a309d23a11b402ea58112e881` and checked the round-one findings. The checks now consume `sshd -T` output and the native suite contains both Include directions, but the new connection context does not cover the `Match User admin` case in issue #68.
- The prior fix reports Ubuntu and Debian native runs blocked by PowerShell 7.5 and Azure Linux image setup blocked by certificate validation. CI run `50354161590` requires approval and has zero jobs. No successful native qualification is available for this head. No local test suite was run during this review.
- CIS and named-firewall-rule claims are clarified, and each template has a qualified stock-host expectation. The audit documentation still overstates the world-writable check's scope.

```json
{
  "schemaVersion": 2,
  "pieceId": "template-safety",
  "round": 2,
  "headSha": "bcf5db33b2cced3a309d23a11b402ea58112e881",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "fail",
      "evidence": "sshd -T evaluates Include and Match only for root at loopback; a Match User admin override can still be reported compliant. Native Include scenarios have not been qualified on the three requested Linux families."
    },
    {
      "index": 2,
      "status": "fail",
      "evidence": "Forwarding and strict rp_filter were removed from the default, with warnings and rollback instructions, but the new rollback test mocks sysctl and does not exercise assignment removal, real persistence, or a reboot on a disposable host."
    },
    {
      "index": 3,
      "status": "fail",
      "evidence": "CIS and Network Security claims are clarified and stock-host expectations are listed, but the world-writable audit is still described as covering system paths without its depth and file-type limits."
    },
    {
      "index": 4,
      "status": "pass",
      "evidence": "The corrected SSH, sysctl, scripted audit and UID checks derive TestScript and GetScript from shared check sources; focused tests cover paired verdicts and reasons."
    }
  ],
  "findings": [
    {
      "severity": "high",
      "criterionIndex": 1,
      "path": "src/templates/linuxSshHardening.ts",
      "line": 10,
      "summary": "All three settings are evaluated only for root from loopback. For example, global PasswordAuthentication no followed by Match User admin and PasswordAuthentication yes yields a compliant password check even though the admin connection permits passwords.",
      "suggestion": "Avoid reporting unqualified compliance for unexamined Match contexts: evaluate the relevant configured contexts or fail closed when they cannot be covered, and add real sshd Include and non-root Match regressions. Document any remaining limitations and qualify behavior on Ubuntu, Debian, and Azure Linux."
    },
    {
      "severity": "medium",
      "criterionIndex": 2,
      "path": "src/generators/__tests__/linuxTemplates.test.ts",
      "line": 214,
      "summary": "The rollback regression replaces sysctl with an in-memory function and restores a temporary file; it does not prove that the documented removal and rollback procedure restores real runtime and persistent values.",
      "suggestion": "Add and run a disposable-host test that records the actual values and configuration, applies the assignment and remediation, removes the assignment, performs the documented rollback, and verifies runtime and persistent state including after reboot."
    },
    {
      "severity": "medium",
      "criterionIndex": 3,
      "path": "docs/TEMPLATES.md",
      "line": 166,
      "summary": "The world-writable audit is described as checking system paths generally, but it only checks regular files up to depth three under /usr and /etc; deeper files and directories are not checked.",
      "suggestion": "Describe the exact paths, depth and file-type limitations in the template documentation and user-visible description, or widen the check and add matching behavior tests."
    }
  ]
}
```
