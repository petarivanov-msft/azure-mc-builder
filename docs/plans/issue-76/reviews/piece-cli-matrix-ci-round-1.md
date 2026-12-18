# Review: `cli-matrix-ci`, round 1

## Verdict

Approve.

The matrix artifact is now produced by `npm run export-matrix`, which invokes the Node CLI rather than using a Vitest test as the exporter. The CLI writes projects through the same file-map and staged directory-export path used by regular CLI exports. It preserves the `projects/<name>/` layout and the manifest fields consumed by the PowerShell runners.

The matrix regression test exports all 39 catalog, resource, and variant projects through the CLI, then compares every generated file name and byte against the Vite generator. Focused matrix and integration tests passed (64 tests), lint passed, and the CLI matrix command completed successfully. The CI run for the reviewed SHA (`50346671592`) was marked `action_required` and had zero jobs, so it provides no job-level verification. The `site-download` and `live-check` jobs remain in the workflow.

No blocking findings.

```json
{
  "schemaVersion": 2,
  "pieceId": "cli-matrix-ci",
  "round": 1,
  "headSha": "f27c5eab7c3f734cf9feb7e48987fa849f3c58a6",
  "verdict": "approve",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": ".github/workflows/ci.yml runs npm run export-matrix to produce artifacts. The Vitest test now verifies CLI output parity rather than writing CI artifacts."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "The CLI produces projects/<name>/ and manifest.json with name, kind, platform, mode, resources, dependencies, and needs. The matrix test verifies manifest entries correspond to project directories."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "exportMatrix.test.ts compares names and bytes from the Vite generator for every exported matrix configuration. The matrix and integration tests passed: 64 tests."
    },
    {
      "index": 4,
      "status": "pass",
      "evidence": "The CI workflow retains the site-download and live-check jobs. The reviewed SHA's CI run was action_required with zero jobs; focused local matrix export and parity checks passed."
    }
  ],
  "findings": []
}
```
