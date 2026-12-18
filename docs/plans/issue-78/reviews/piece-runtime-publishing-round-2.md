# Piece review: `runtime-publishing` (round 2)

## Verdict

Changes are requested. The round-one toolchain drift signal and release-guard probe were added, but module integrity verification remains absent. The sandbox workflow also uses an unavailable GitHub Actions context and its new container cleanup can delete data it did not create.

## Review notes

- Reviewed the piece against `main` and the round-one findings at `741fe168c5a2e0a85ac121c96af4da385bfb0fe0`. The earlier acceptance of criteria 2, 3, and 5 remains unchanged.
- The scheduled drift workflow and a mocked regression now exist; the release-guard probe and container deletion were added, but the sandbox workflow cannot currently be qualified. GitHub's [context availability table](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#context-availability) excludes `runner` from job-level `env`.
- The sandbox run for the reviewed head concluded `failure` with zero jobs and no failed-job logs; CI was `action_required`. Neither demonstrates live Azure or native-host qualification. The prior implementation reported 252 tests passed, 23 skipped, lint and build passed; those results are not a substitute for live qualification.
- The new cleanup also records the policy marker only after publishing returns. If the definition is created but writing the local receipt fails, the cleanup step cannot identify that definition for removal.

```json
{
  "schemaVersion": 2,
  "pieceId": "runtime-publishing",
  "round": 2,
  "headSha": "741fe168c5a2e0a85ac121c96af4da385bfb0fe0",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "fail",
      "evidence": "Initialize-McTools still resolves locked manifests by name/version and imports them without verifying module-tree digests or signatures. The GuestConfiguration patch digest protects only one source file."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "The existing mocked runtime tests cover SAS and user-assigned managed identity, subscription and management-group scopes, with storage roles provisioned separately."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "Existing runtime tests cover WhatIf storage writes, redacted publish logs, and rejection of altered uploaded bytes before policy publication."
    },
    {
      "index": 4,
      "status": "fail",
      "evidence": "A scheduled drift report and release-guard probe were added, but the sandbox workflow references runner.temp in job-level env and cleanup can delete a pre-existing nonempty container. The reviewed sandbox run had zero jobs."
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
      "summary": "Restored modules are still selected by version and imported without verifying their full contents or available signatures, allowing modified cached module code to execute.",
      "suggestion": "Record trustworthy pinned module digests and validate the module tree and available signatures before import or execution. Add a regression demonstrating that tampered cached code is rejected before it runs."
    },
    {
      "severity": "high",
      "criterionIndex": 4,
      "path": ".github/workflows/azure-publish-sandbox.yml",
      "line": 125,
      "summary": "Cleanup deletes the fixed-name container whenever it exists, even if it predated this run or contains unrelated blobs. Deleting a container also deletes its contents.",
      "suggestion": "Use a unique run-owned container, record successful creation, and only remove the container and resources owned by the run. Fail safely rather than deleting an existing or unexpectedly nonempty container."
    },
    {
      "severity": "medium",
      "criterionIndex": 4,
      "path": ".github/workflows/azure-publish-sandbox.yml",
      "line": 30,
      "summary": "The job-level env references runner.temp, but the runner context is unavailable in jobs.<job_id>.env, so GitHub cannot evaluate the workflow as written.",
      "suggestion": "Set MC_ARTIFACT_DIR in a step-level environment or through GITHUB_ENV after the runner starts, and validate the workflow using GitHub Actions context rules. Run the configured sandbox and inspect its cleanup evidence."
    },
    {
      "severity": "medium",
      "criterionIndex": 4,
      "path": ".github/workflows/azure-publish-sandbox.yml",
      "line": 85,
      "summary": "The policy cleanup marker is written only after deploy returns, so a failure after Azure creates the policy but before deploy returns leaves the new definition untracked and undeleted.",
      "suggestion": "Record run ownership before the first write and make cleanup safely discover and remove the run-owned definition even when deployment or local receipt creation fails. Add a failure-path qualification."
    }
  ]
}
```
