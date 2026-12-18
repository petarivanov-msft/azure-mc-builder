# Review: `embedded-parser` (round 1)

## Verdict

Approve.

The test discovers Script and nxScript resources from the template catalog and
collects their non-empty TestScript, GetScript, and SetScript strings. It also
collects the corresponding schema defaults and placeholders, then parses the
inventory in one PowerShell process. The existing specialized test remains,
preserving its Windows PowerShell coverage.

The targeted Vitest test passed in an isolated copy, as did lint and typecheck.
Introducing invalid template and schema strings in that copy caused a failure
identifying both items and their parser locations. An empty inventory also
failed as expected. The reviewed commit's CI run requires action and has no
started jobs.

```json
{
  "schemaVersion": 2,
  "pieceId": "embedded-parser",
  "round": 1,
  "headSha": "443d84aab8472b94fca531ddac81b8bfca84c388",
  "verdict": "approve",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "The test traverses every catalog template and Script/nxScript resource, collecting each non-empty TestScript, GetScript, and SetScript value."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "The test traverses both script schemas and collects defaultValue and placeholder for each script property; the targeted test passes."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "Invalid template and schema scripts in an isolated copy produced labeled diagnostics; an empty catalog inventory failed the nonzero assertion."
    }
  ],
  "findings": []
}
```
