# Review: `core-vite-adapter`, round 1

## Verdict

Approve.

The reviewed commit cleanly separates environment-independent validation and project assembly from Vite loading. `officialProjectCore.ts` has no Vite, Node, filesystem, DOM, or `?raw` dependency, while `officialProjectGenerator.ts` remains the thin Vite/JSZip adapter and preserves the existing public call signatures and browser ZIP path. The runtime scripts, parsed lock, and generator version are explicit inputs to the core contract; the existing Vite asset object supplies them.

The extraction preserves the existing generated filenames, script contents, README, lock serialization, configuration handling, and dependency version check. Existing consumers in the generator barrel, bundle adapter, editor preview, and app layout remain compatible without modification.

Focused tests verify deterministic core output matches the Vite adapter, caller and asset inputs remain unchanged, and an injected lock mismatch fails with the established error. The piece's requested generator tests passed (81 tests), lint passed, and the TypeScript/production build passed. The protected plan and ADR files are unchanged by the reviewed piece commit.

No blocking findings were identified. The generator version is intentionally introduced as injected metadata in this piece; emitting it into `config.json` remains the explicitly deferred `schema-version` piece.

```json
{
  "schemaVersion": 2,
  "pieceId": "core-vite-adapter",
  "round": 1,
  "headSha": "e0ac654ed4ce8ae2a0851b8824b057a86993ceb0",
  "verdict": "approve",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "src/generators/officialProjectCore.ts has only type/schema/utility imports and contains no Vite, Node, filesystem, DOM, or ?raw dependency."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "OfficialProjectAssets requires injected generatorVersion, five script bodies, and toolchainLock; the core reads only that explicit contract."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "The Vite adapter preserves one-argument getOfficialProjectFiles, validation exports, JSZip generation, and existing generated names/content; targeted and integration tests pass."
    },
    {
      "index": 4,
      "status": "pass",
      "evidence": "officialProject.test.ts verifies caller and asset immutability, deterministic adapter/core parity, and rejection of an injected resource/toolchain version mismatch."
    }
  ],
  "findings": []
}
```
