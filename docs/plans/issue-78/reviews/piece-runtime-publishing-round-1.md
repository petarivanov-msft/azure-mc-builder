# Piece review: `runtime-publishing` (round 1)

## Verdict

Changes are requested. Publishing safeguards and the evaluation resource-count check are covered, but the implementation does not verify restored module contents before execution, and the scheduled qualification workflow does not cover all required lifecycle and drift signals.

## Review notes

- Criteria 2, 3, and 5 pass based on the implementation, tests, and documentation. Mocked runtime tests cover SAS and managed-identity publication, subscription and management-group scopes, the release guard, dry-run behavior, redacted log output, and uploaded-byte verification.
- Criterion 1 is only partially satisfied: expected resources are enforced, but the locked toolchain is version-pinned rather than content- or signature-verified. Only the GuestConfiguration compatibility patch source is checked against digests.
- Criterion 4 is not met. The workflow publishes and republishes, but does not exercise the release guard, leaves the empty sandbox container behind, and has no toolchain drift signal. The current sandbox Actions run concluded `failure` with zero jobs; GitHub exposed no failed-job logs. The CI run is `action_required` with zero jobs, so neither provides fresh native or live Azure qualification evidence.
- The full Vitest suite, lint, build, focused runtime tests, PowerShell parsing, workflow YAML parsing, secret scan, and CodeQL were reported passing for the reviewed commit. Live Azure and native Windows qualification were not demonstrated.

```json
{
  "schemaVersion": 2,
  "pieceId": "runtime-publishing",
  "round": 1,
  "headSha": "2f3e6e893513e2be26f63ff41b0c912506cc9c5d",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "fail",
      "evidence": "Initialize-McTools resolves locked manifests and imports GuestConfiguration, but does not verify module-tree digests or available signatures before module code executes. scripts/toolchain.lock.json contains versions and only GuestConfiguration's compatibility patch has source digests."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "Runtime regressions cover SAS and user-assigned managed-identity paths, subscription and management-group policy scope, and verify that no automatic role grant is performed. Documentation describes owner-provisioned storage access."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "The WhatIf regression asserts no storage CLI writes; publishing tests verify credentials are absent from logs and reject tampered uploaded bytes before policy definition publication."
    },
    {
      "index": 4,
      "status": "fail",
      "evidence": "The scheduled workflow publishes and republishes but does not exercise a release change/guard, does not remove its empty container, and no workflow or script makes toolchain drift visible. The current sandbox run had zero jobs and yielded no live qualification evidence."
    },
    {
      "index": 5,
      "status": "pass",
      "evidence": "README.md and SECURITY.md document archived PSDscResources and the prerelease Linux compiler; the PowerShell 7.6 floor is documented and checked in CI; the GuestConfiguration patch is digest-guarded; and non-en-US AuditPolicySubcategory evaluation is refused with regression coverage."
    }
  ],
  "findings": [
    {
      "severity": "high",
      "criterionIndex": 1,
      "path": "scripts/McBuilder.psm1",
      "line": 141,
      "summary": "Locked module versions are resolved but restored module contents and signatures are not verified before execution.",
      "suggestion": "Record and verify the pinned module content digests and validate available signatures before importing or executing restored modules. Add a regression proving that modified cached module content is rejected before its code runs."
    },
    {
      "severity": "medium",
      "criterionIndex": 4,
      "path": ".github/workflows/azure-publish-sandbox.yml",
      "line": 47,
      "summary": "The OIDC qualification publishes and republishes only the same release; it never exercises the release guard, and cleanup leaves the sandbox container behind.",
      "suggestion": "Add a safe release-change guard check to the sandbox flow and delete the now-empty sandbox container during cleanup, checking the CLI exit status."
    },
    {
      "severity": "medium",
      "criterionIndex": 4,
      "path": "scripts/toolchain.lock.json",
      "line": 1,
      "summary": "The toolchain lock has no scheduled drift or patch-obsolescence signal, so updates to pinned dependencies and the compatibility patch can remain invisible.",
      "suggestion": "Add an automated scheduled check that reports newer compatible tool versions and detects when the GuestConfiguration compatibility patch is obsolete."
    }
  ]
}
```
