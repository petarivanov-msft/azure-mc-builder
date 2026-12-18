# Piece review: `runtime-publishing` (round 3)

## Verdict

Changes are requested. Full restored-module integrity verification remains absent, and the sandbox cannot publish after its elevated Linux fixture creates a root-owned output directory.

## Review notes

- Reviewed the piece diff against `main` and the round-2 findings at `ed8b34bee11acac50a2cf084ab5c507cddebc707`. The earlier acceptance of criteria 2, 3, and 5 remains unchanged.
- The previous invalid job-level `runner` context is removed. The workflow now uses a per-run container, checks its creation and contents, and records the policy marker before the probe write. The mocked cleanup and drift contracts pass.
- The native runtime fixture runs `package.ps1` with `sudo` in this workflow; `Build-McPackage` creates `output` there. The later deploy runs without `sudo` and writes `deployment.log` in that directory. A local reproduction of a root-created directory produced `Permission denied` when the runner wrote a file.
- CI for the reviewed head requires approval and has no jobs. The earlier failed sandbox run also has no jobs or logs. Neither provides native-host or live Azure qualification. The preceding fix session reported 252 tests passed, 23 skipped, lint, typecheck and build passed; its native compiler attempt failed because the DSC module was unavailable.

```json
{
  "schemaVersion": 2,
  "pieceId": "runtime-publishing",
  "round": 3,
  "headSha": "ed8b34bee11acac50a2cf084ab5c507cddebc707",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "fail",
      "evidence": "Initialize-McTools still imports cached modules by version without full content or signature verification. The GuestConfiguration patch hash covers only one source file."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "The existing mocked runtime contracts cover SAS and managed identity, subscription and management-group scopes, with storage roles provisioned separately."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "The existing runtime contracts cover WhatIf storage writes, redacted publish logs, and rejection of altered uploaded bytes before policy publication."
    },
    {
      "index": 4,
      "status": "fail",
      "evidence": "The sandbox uses sudo to create the fixture output directory but deploys as the runner, which cannot write its publication log there. No successful live sandbox run establishes qualification."
    },
    {
      "index": 5,
      "status": "pass",
      "evidence": "The archived resource module, prerelease compiler, pinned compatibility guard, PowerShell floor and en-US evaluation restriction remain documented, with runtime regression coverage for the locale refusal."
    }
  ],
  "findings": [
    {
      "severity": "high",
      "criterionIndex": 1,
      "path": "scripts/McBuilder.psm1",
      "line": 146,
      "summary": "Restored modules are selected by version and imported without verifying their full contents or available signatures, allowing modified cached module code to execute.",
      "suggestion": "Record trustworthy pinned module digests and validate the module tree and available signatures before import or execution. Add a regression demonstrating that tampered cached code is rejected before it runs."
    },
    {
      "severity": "high",
      "criterionIndex": 4,
      "path": ".github/workflows/azure-publish-sandbox.yml",
      "line": 42,
      "summary": "The Linux native fixture runs packaging under sudo and creates the project output directory as root. The later unprivileged deploy cannot write deployment.log there, preventing the release-guard probe and publish/republish qualification.",
      "suggestion": "Arrange runner-writable ownership or permissions for the generated project output and module cache after elevated fixture work, without exposing credentials. Add a regression that exercises the sudo-to-runner transition and qualify the configured sandbox."
    }
  ]
}
```
