# Review: `analyzer-ci` (round 1)

## Verdict

Approve.

The workflow installs and imports PSScriptAnalyzer 1.25.0, analyzes the three
baseline paths using the checked-in settings, and reports syntax errors in an
additional pass. The exact analysis step returned no findings locally. A
temporary fixture with a rule violation and a syntax error failed the step
while producing SARIF and setting the upload output.

The SARIF upload is conditional on report creation and has job-scoped
`security-events: write` permission. The summary includes the analyzer and
requires every listed job to succeed; deployment still depends on that summary.
The workflow YAML parsed successfully.

The PR workflow run for the reviewed commit is `action_required` with no jobs
started, so a live SARIF upload could not be verified. Contributor-facing
commands are assigned to the later contributor-policy piece.

```json
{
  "schemaVersion": 2,
  "pieceId": "analyzer-ci",
  "round": 1,
  "headSha": "01952ede41c260f1a65519ecfb141790e6d3c2ff",
  "verdict": "approve",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "The workflow analyzes scripts/, e2e/, and deploy.ps1 with the checked-in settings and pinned version; its exact analyzer step returned zero findings locally."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "The job grants contents: read and security-events: write, and uploads generated SARIF even after analysis findings. The live PR run requires action and has not started."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "CI Result needs and labels powershell-analysis and fails for any non-success result; deployment continues to depend on CI Result."
    }
  ],
  "findings": []
}
```
