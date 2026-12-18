# Review: `schema-version`, round 1

## Verdict

Changes requested.

The schema is published at the GitHub Pages root, included in generated `config.json` through `$schema`, and the injected generator version is serialized without changing the existing project identity or release-name generation. The schema contains resource-specific unions and property shapes; tests cover catalog agreement, templates, generated output, legacy workflow/property migration, and malformed top-level, project, resource, dependency, and property fixtures. Existing migration and identity round trips remain covered.

One acceptance detail is missing: users authoring `config.json` files are not told how to reference the published schema for editor IntelliSense. The plan explicitly calls for documenting that path, not only publishing it and adding it to generated exports.

```json
{
  "schemaVersion": 2,
  "pieceId": "schema-version",
  "round": 1,
  "headSha": "1c0862b3d3404dfe2483aafdbab88aafbb31ba93",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "fail",
      "evidence": "public/config.schema.json is published and generated config.json references it, but no user-facing documentation explains adding $schema for editor IntelliSense."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "officialProjectCore.ts serializes the injected generatorVersion and CONFIG_SCHEMA_URL; existing project identity and release-name generation remain unchanged."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "The catalog-derived schema defines resource/property shapes, and configurationSchema.test.ts rejects malformed top-level, project, resource, dependency, and property fixtures."
    },
    {
      "index": 4,
      "status": "pass",
      "evidence": "officialProject.test.ts and configStore.test.ts retain legacy import migration and policy identity round-trip coverage; the full test suite passes."
    }
  ],
  "findings": [
    {
      "severity": "medium",
      "criterionIndex": 1,
      "path": "README.md",
      "summary": "The published schema URL is not documented for authors who want editor IntelliSense in hand-authored config.json files.",
      "suggestion": "Document the published schema URL and show how to add it as the top-level $schema property in an editable config.json."
    }
  ]
}
```
