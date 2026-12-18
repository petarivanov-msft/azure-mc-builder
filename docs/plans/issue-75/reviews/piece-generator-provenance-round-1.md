# Piece review: `generator-provenance` (round 1)

The implementation keeps provenance outside editable `ConfigurationState`, derives one immutable build-time object in Vite, stamps it at the existing source-project boundary, and copies that object into the runtime build record. The focused export/import and ZIP tests cover all catalog combinations, while the existing runtime contract and native-runtime assertion provide the downstream checks without introducing another generation path.

The reviewed commit has no blocking defects. Import compatibility is preserved because `parseConfiguration` explicitly reconstructs known editable fields and ignores `generator`; re-export tests confirm the current build metadata replaces stale imported provenance while the policy identity remains unchanged. All required verification commands pass, with the native-runtime test correctly skipped unless its opt-in environment is enabled.

```json
{
  "schemaVersion": 2,
  "pieceId": "generator-provenance",
  "round": 1,
  "headSha": "b1145fb070c6829f7b4a772b46a0749c49bcafef",
  "verdict": "approve",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "officialProjectGenerator.ts serializes the injected generator object into every config.json; focused tests verify name, version, and commit are present as strings across the export and catalog paths."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "The generated README receives the same generator object used for config.json and displays its exact name, version, and commit; officialProject.test.ts asserts that equality."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "McBuilder.psm1 copies project.Config.generator into output/build.json, the runtime contract fixture checks string fields, and nativeRuntime.test.ts compares build.generator to exported config.generator."
    },
    {
      "index": 4,
      "status": "pass",
      "evidence": "parseConfiguration reconstructs known editable state without generator; tests prove legacy/current imports preserve project identity and re-export stale imported provenance as the current injected metadata."
    }
  ],
  "findings": []
}
```
