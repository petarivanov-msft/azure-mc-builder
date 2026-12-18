# Review: `node-cli`, round 1

## Verdict

Approve.

The Node adapter loads the shared scripts, lock data, and package version from the package root and passes them to the existing pure generator core. The CLI uses `parseConfiguration` and `validateOfficialConfig`, supports validation, directory and ZIP exports, and deterministic template listing, and does not depend on browser state or Vitest at runtime.

Directory and ZIP exports stage generated output before publishing it and reject existing destination paths. The CLI tests verify success and failure behavior, preserve existing output on collisions, and compare extracted archive entries and file bytes against the browser generator. The production package was also exercised from a temporary installation outside the checkout.

The focused CLI and generator tests passed (23 tests), as did lint, the production build, and `npx mc-builder list-templates`. The latest PR CI run was awaiting approval and had no jobs or failed jobs at review time. No blocking findings were identified.

```json
{
  "schemaVersion": 2,
  "pieceId": "node-cli",
  "round": 1,
  "headSha": "bb2bc836fa20b438b87b582dcaae9e1591c1b275",
  "verdict": "approve",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "src/node/cli.ts parses configuration with parseConfiguration and calls validateOfficialConfig; cli.test.ts covers valid input and structural and official validation failures."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "The export command writes every generated file to a directory after staging; cli.test.ts verifies the complete directory and error behavior for invalid input and existing destinations."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "cli.test.ts extracts the CLI and browser ZIPs and compares entry names and bytes with the generated file map; Linux directory export is also checked against browser output."
    },
    {
      "index": 4,
      "status": "pass",
      "evidence": "list-templates uses the shared catalog; cli.test.ts verifies stable output, catalog order, platform, and resource count."
    },
    {
      "index": 5,
      "status": "pass",
      "evidence": "The built CLI runs as Node from a temporary working directory and from a temporary package installation without browser state or Vitest; targeted tests and production build pass."
    }
  ],
  "findings": []
}
```
