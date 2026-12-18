# Piece review: `repo-ci-foundations` (round 2)

## Verdict

Changes are requested. The commit materially addresses the code-controlled CI, supply-chain, documentation, and generator-provenance gaps. Owner-controlled repository protections and dependency-maintenance decisions remain unverified, and the required Windows/Linux CI matrix has not run.

## Review notes

- CI now runs the documentation check, full unit suite (including generic embedded PowerShell parsing), PSScriptAnalyzer, a blocking production high/critical audit, and a supply-chain pin check. The local full dependency audit reports zero advisories.
- External workflow actions are SHA-pinned except the explicit `azure/login@v2.4.0` immutable-release exception. The four PowerShell container images use verified manifest digests, browser tooling is in the npm lockfile, and runner labels are explicit.
- New exports include generator name, package version, and commit in `config.json` and the generated README; the official build receipt carries that object into `build.json`. Unused scaffold assets have been deleted, and community templates/documents were added.
- Acceptance check 2 is not evidenced. The latest CI run for the reviewed commit, `50361678310`, is `action_required` and has zero jobs; GitHub returned no job logs. Available integrations do not expose the repository's branch protection and secret-scanning settings.
- Acceptance check 3 is incomplete: repository search still shows old open Dependabot PRs, including #19, #20, #21, #22, #25, #27, and #28, last updated in April 2026. There is no recorded owner decision for these stale PRs. The Windows/Linux matrix also has no results because the CI run did not start jobs.

```json
{
  "schemaVersion": 2,
  "pieceId": "repo-ci-foundations",
  "round": 2,
  "headSha": "52a7d223594ded45a3e26d484d1abf928180cc98",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "CI invokes docs:check, the Vitest suite containing the embedded-PowerShell parser, PSScriptAnalyzer, and check-supply-chain.mjs. npm audit --omit=dev --audit-level=high is blocking, and npm audit reports zero vulnerabilities for the reviewed lockfile."
    },
    {
      "index": 2,
      "status": "fail",
      "evidence": "No owner evidence verifies main protection, required CI Result, secret scanning, or push protection. Run 50361678310 is action_required with zero jobs, and no logs are available; the available repository integrations do not expose these settings."
    },
    {
      "index": 3,
      "status": "fail",
      "evidence": "Workflow actions and browser tooling are pinned, PowerShell test images have verified digests, dependency audits are clean, and community templates were added. However, search still returns old open Dependabot PRs (#19, #20, #21, #22, #25, #27, #28), last updated in April 2026 without a recorded decision. The requested full Windows/Linux matrix has not run because CI has zero jobs."
    },
    {
      "index": 4,
      "status": "pass",
      "evidence": "New exports serialize generator name, package version, and commit into config.json and the generated README; scripts/McBuilder.psm1 copies config.generator into build.json. Confirmed-unused scaffold assets were removed."
    }
  ],
  "findings": [
    {
      "severity": "high",
      "criterionIndex": 2,
      "path": ".github/workflows/ci.yml",
      "line": 23,
      "summary": "The required owner-controlled protections and secret-scanning settings are not evidenced, and the CI workflow has not executed any jobs.",
      "suggestion": "Provide read-only owner evidence that main requires CI Result and that secret scanning and push protection are enabled; approve the workflow and retain its resulting CI matrix evidence."
    },
    {
      "severity": "medium",
      "criterionIndex": 3,
      "path": ".github/dependabot.yml",
      "line": 3,
      "summary": "Dependabot is grouped and the local dependency audit is clean, but old Dependabot pull requests remain open without a recorded decision, including PRs #19, #20, #21, #22, #25, #27, and #28.",
      "suggestion": "Close superseded updates or record an owner decision and follow-up for each outstanding old Dependabot PR; complete the Windows/Linux matrix after workflow approval."
    }
  ]
}
```
