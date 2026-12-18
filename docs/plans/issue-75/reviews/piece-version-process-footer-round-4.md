# Piece review: `version-process-footer` (round 4)

The implementation satisfies all three acceptance checks. The footer explicitly labels the builder application version, release guidance covers version updates, changelog notes, validation, tagging, and GitHub Release publication, and the footer/export provenance use the version sourced from `package.json`. The exported configuration's user-controlled `version` remains separate and continues to determine its package release name.

The reviewed commit has no blocking defects. Lint, the full test suite, and production build pass. The production preview at `/azure-mc-builder/` displays “Azure MC Builder application version 1.0.0” in the footer.

```json
{
  "schemaVersion": 2,
  "pieceId": "version-process-footer",
  "round": 4,
  "headSha": "56c811ff10b65a82340e106144805b895663e617",
  "verdict": "approve",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "pass",
      "evidence": "src/components/AppLayout.tsx:254-263 renders the explicit label “Azure MC Builder application version” with generator.version."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "CONTRIBUTING.md:151-162 documents the canonical version source, package/lockfile update, changelog entry, validation, annotated tag, and GitHub Release publication."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "package.json:4 provides the application version; vite.config.ts:6-18 injects it as generator.version, used by AppLayout.tsx:262 and officialProjectGenerator.ts:79,87. The user configuration version remains in config.version and drives the package release name at officialProjectGenerator.ts:71. officialProject.test.ts:53-71 covers provenance and import compatibility."
    }
  ],
  "verification": [
    {
      "command": "npm run lint",
      "status": "pass"
    },
    {
      "command": "npm test",
      "status": "pass",
      "result": "200 passed, 15 skipped"
    },
    {
      "command": "npm run build",
      "status": "pass"
    },
    {
      "command": "Manual production preview at /azure-mc-builder/",
      "status": "pass",
      "result": "Footer displays Azure MC Builder application version 1.0.0."
    }
  ],
  "findings": []
}
```
