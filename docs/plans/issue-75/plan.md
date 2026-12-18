# Issue 75: Repository hygiene, provenance, versioning, and metadata

## Problem

The repository still contains starter assets, ignores personal or one-off development artifacts, and does not expose the identity of the browser build that generated a source project. The exported `config.json` and generated README omit generator provenance, while the runtime-written `build.json` records package/toolchain details but not the builder that produced the inputs.

Repository version `1.0.0` and UI branding do not provide a documented release history, the TypeScript and ESLint settings disagree about the JavaScript target, TypeScript unused-code checks are disabled, and the document has no description or social metadata. These are independent maintenance concerns, but exported-project provenance must be designed carefully because `config.json` is an editable import format and `build.json` is produced only after download.

## Goals

- Remove confirmed-unreferenced Vite scaffold assets and project-irrelevant ignore entries.
- Stamp every exported source project with immutable generator name, version, and source commit; show the same values in `README.md` and the runtime `build.json`.
- Establish a lightweight, reviewable release/version process and display the application version in the UI.
- Enable unused TypeScript checks and align ESLint's ECMAScript target with the existing ES2023 compiler target without regressing the normal lint/test/build gates.
- Add descriptive and social-sharing metadata with a repository-owned preview asset.
- Preserve older saved `config.json` imports and the single official authoring workflow documented in `docs/ARCHITECTURE.md`.

## Non-goals

- Do not add a second export workflow, browser-side compiler, handwritten MOF/policy output, or a new deployment model.
- Do not change generated package semantics, resource schemas, template behavior, or the persistent policy identity.
- Do not perform or automate an external GitHub release/tag as part of the implementation plan; the repository change will define the repeatable process and changelog convention.
- Do not add analytics, cookies, remote fonts, or metadata that weakens the existing restrictive Content Security Policy.

## Approach

The work is split into five dependency-ordered pieces. Each builds on the current source-project boundary: the browser emits `config.json`, README and raw PowerShell assets; the downloaded runtime creates `build.json`. Generator provenance therefore must be a build-time value consumed by both the TypeScript exporter and the embedded runtime, not a value derived from user-entered package `version`.

The first piece is deliberately isolated so repository cleanup does not alter functional behavior. The provenance piece follows it and uses tests at the browser export boundary plus the existing PowerShell runtime-contract and native build assertions. Strictness and metadata are then independent, while the release/UI piece depends on provenance because the footer and export metadata should use one canonical application version.

```mermaid
flowchart LR
  A[Repository cleanup] --> B[Generator provenance]
  B --> C[Versioning and footer]
  D[TypeScript strictness] --> E[Search and social metadata]
  B --> E
```

### Repository evidence and constraints

- `src/App.tsx` mounts `AppLayout` without importing `src/App.css`; no source, HTML, or tracked file references the five listed scaffold assets.
- `src/generators/officialProjectGenerator.ts` is the sole source-project file-map boundary. It currently serializes `config.json`, generates the README, and supplies the raw `scripts/McBuilder.psm1`.
- `scripts/McBuilder.psm1` writes `output/build.json`; it must copy the generated project's provenance rather than inventing a second source of truth.
- `src/utils/configuration.ts` deliberately migrates older saved configurations. Generator metadata must be tolerated as non-user state and must not enter undo/redo or replace the persistent `project` identity.
- `src/components/AppLayout.tsx` is the visible application shell and currently has no footer.
- `package.json` is the canonical existing application version. `vite.config.ts` is the appropriate build-time injection point, with `git rev-parse`-style commit discovery limited to build/test tooling and a deterministic local fallback.
- `tsconfig.app.json` targets ES2023 but disables `noUnusedLocals` and `noUnusedParameters`; `eslint.config.js` still declares ES2020 and does not configure an explicit unused-variable policy beyond its recommended TypeScript preset.
- `index.html` has a restrictive CSP and favicon but no description, Open Graph, or Twitter metadata. Any preview image must be local/self-hosted under `public/`.
- Existing Vitest suites cover export contents, import round-trips, every catalog resource/template, and native/runtime build records. They are the right places to verify provenance without duplicating generator implementations.

## Risks

- A commit injected from the current checkout may be unavailable in source archives or dirty local development; use a stable fallback and test that all three generator fields remain strings.
- Adding `generator` to serialized configuration could accidentally make it editable state or break strict older-schema validation; parse the field optionally and ignore it when rebuilding application state, then always regenerate it from build-time metadata on export.
- The runtime `build.json` could diverge from the source project's `config.json`; read one exported provenance object and assert equality in unit/runtime contract tests.
- Enabling unused checks may reveal latent symbols across broad source/test areas; resolve only confirmed findings caused by the stricter checks and avoid weakening rules.
- A repository social preview asset can be visually incorrect or slow to load; keep it self-hosted, reasonably sized, static, and verify its public path plus rendered page metadata.
- A version/footer change may confuse the user-edited package version with the builder application version; label the footer and export provenance explicitly as builder metadata.

## Pieces

### Piece 1: Remove scaffold and stale ignore leftovers

Delete the five unreferenced Vite artifacts and remove obsolete one-off/debug and personal-agent ignore patterns from `.gitignore` and `eslint.config.js`. Keep generated dependencies/build output, logs, editor files, local environment files, and downloaded ZIPs project-oriented.

### Piece 2: Add generator provenance to exports and build records

Define one build-time generator identity (name, application version, source commit), expose it to browser TypeScript, and add an exact `generator` object to exported `config.json` and generated `README.md`. The shipped PowerShell runtime must propagate that same object into `output/build.json`. Preserve tolerant import behavior, and extend unit, integration, runtime-contract, and native assertions without changing `ConfigurationState` semantics.

### Piece 3: Define application versioning and show the builder version

Use the `package.json` version as the single application-version source, add a concise changelog and documented release/tagging procedure, and render a clearly labeled builder version in `AppLayout`'s footer. Keep this distinct from each exported configuration's package version and add focused UI/version metadata coverage if the existing test setup supports component assertions.

### Piece 4: Enable compiler unused checks and align ECMAScript level

Enable `noUnusedLocals` and `noUnusedParameters`, set ESLint's `ecmaVersion` to ES2023, and fix only the diagnostics surfaced by those changes. Confirm the agreed behavior of the recommended TypeScript unused-variable rules rather than adding a duplicate or conflicting policy.

### Piece 5: Add page description and social preview metadata

Add a concise description plus Open Graph and Twitter card metadata to `index.html`, add a self-hosted preview image beneath `public/`, and preserve CSP compatibility. Verify the generated HTML references existing absolute/base-safe assets and exercise the production build/smoke path.

```json
{
  "schemaVersion": 2,
  "issueNumber": 75,
  "summary": "Clean Vite and ignore leftovers, add exported-project provenance, establish lightweight versioning, tighten TypeScript checks, and add description/social metadata.",
  "goal": "Make the builder and its generated projects traceable, release-aware, clean, and correctly described without changing authoring semantics.",
  "nonGoals": [
    "Do not add another export, compilation, deployment, or policy-generation workflow.",
    "Do not change resource schemas, templates, package behavior, or persistent policy identity.",
    "Do not create external tags or GitHub releases during implementation; document and support the release process in-repository."
  ],
  "constraints": [
    "Only use the existing single official source-project workflow described in docs/ARCHITECTURE.md.",
    "Derive application version from package.json and keep it distinct from the user-editable configuration package version.",
    "Keep exported config.json backward-importable and do not persist generated provenance in editor/undo state.",
    "Read build.json only as runtime output created after a downloaded project is packaged.",
    "Preserve the current CSP, localhost/offline tests, and existing lint, Vitest, build, runtime-contract, and native validation gates."
  ],
  "risks": [
    {
      "risk": "A source commit is unavailable outside a normal checkout.",
      "mitigation": "Use a deterministic build-time fallback, inject a string for every build, and cover fallback/local and normal checkout cases."
    },
    {
      "risk": "Generator provenance breaks saved configuration imports or leaks into editable state.",
      "mitigation": "Accept optional provenance on import without retaining it, then regenerate it from canonical build metadata during export."
    },
    {
      "risk": "config.json, generated README, and build.json report different builder identities.",
      "mitigation": "Generate one provenance object at export time, propagate it through the runtime, and assert field equality in focused tests."
    },
    {
      "risk": "Unused checks uncover unrelated latent diagnostics.",
      "mitigation": "Make only localized fixes justified by the newly enabled checks and keep the existing lint and production build green."
    },
    {
      "risk": "Social metadata is omitted, broken by base-path deployment, or violates the CSP.",
      "mitigation": "Use a repository-owned public asset, verify emitted URLs in the built HTML, and smoke-test the GitHub Pages base path."
    }
  ],
  "pieces": [
    {
      "id": "repository-cleanup",
      "title": "Remove scaffold and stale ignore leftovers",
      "scope": "Delete unreferenced App.css, hero.png, react.svg, vite.svg, and icons.svg assets. Remove personal-agent and obsolete one-off script ignores while preserving project build, dependency, log, environment, editor, and ZIP ignores.",
      "targetPaths": [
        "src/App.css",
        "src/assets/hero.png",
        "src/assets/react.svg",
        "src/assets/vite.svg",
        "public/icons.svg",
        ".gitignore",
        "eslint.config.js"
      ],
      "acceptanceChecks": [
        "No tracked application, HTML, test, or documentation file references a removed scaffold asset.",
        "Ignore files contain only active project, tooling, editor, local, or generated-output concerns.",
        "Lint and production build remain green."
      ],
      "verification": [
        "rg -n \"App\\\\.css|hero\\\\.png|react\\\\.svg|vite\\\\.svg|icons\\\\.svg\" . --glob '!package-lock.json'",
        "npm run lint",
        "npm run build"
      ],
      "dependsOn": [],
      "visualEvidenceRequired": false
    },
    {
      "id": "generator-provenance",
      "title": "Stamp generator provenance into exported projects",
      "scope": "Create canonical build-time name/version/commit metadata, inject it through Vite, serialize it into exported config.json and README, tolerate it on import without retaining it as editor state, and propagate it from config.json into runtime output/build.json.",
      "targetPaths": [
        "package.json",
        "vite.config.ts",
        "src/types/index.ts",
        "src/generators/officialProjectGenerator.ts",
        "src/utils/configuration.ts",
        "scripts/McBuilder.psm1",
        "src/generators/__tests__/officialProject.test.ts",
        "src/generators/__tests__/integration.test.ts",
        "src/generators/__tests__/nativeRuntime.test.ts",
        "e2e/test-official-runtime.ps1"
      ],
      "acceptanceChecks": [
        "Every source-project config.json contains generator with string name, version, and commit values.",
        "Generated README displays the exact same generator values as config.json.",
        "Runtime output/build.json contains the exact exported generator object.",
        "Legacy and current configurations still import and export with their project identity unchanged."
      ],
      "verification": [
        "npx vitest run src/generators/__tests__/officialProject.test.ts src/generators/__tests__/integration.test.ts",
        "npx vitest run src/generators/__tests__/nativeRuntime.test.ts",
        "npm run lint",
        "npm run build"
      ],
      "dependsOn": [
        "repository-cleanup"
      ],
      "visualEvidenceRequired": false
    },
    {
      "id": "version-process-footer",
      "title": "Document versioning and show the builder version",
      "scope": "Add a changelog and contributor release/tag checklist, keep package.json as the canonical application version source, and add a labeled builder version to the AppLayout footer without confusing it with configuration.version.",
      "targetPaths": [
        "package.json",
        "src/components/AppLayout.tsx",
        "CHANGELOG.md",
        "CONTRIBUTING.md",
        "README.md"
      ],
      "acceptanceChecks": [
        "The UI footer is explicitly labeled with the builder application version.",
        "Release steps cover version update, changelog, validation, tag, and GitHub release publication.",
        "The footer and export provenance derive from the same package version and do not alter user package version fields."
      ],
      "verification": [
        "npm run lint",
        "npm test",
        "npm run build",
        "Manually inspect the preview footer at the GitHub Pages base path"
      ],
      "dependsOn": [
        "generator-provenance"
      ],
      "visualEvidenceRequired": true
    },
    {
      "id": "strict-ts-config",
      "title": "Enable unused checks and align ES2023",
      "scope": "Enable TypeScript noUnusedLocals and noUnusedParameters, align ESLint ecmaVersion with the ES2023 tsconfig target, fix only resulting diagnostics, and retain the consciously selected recommended TypeScript unused-variable behavior.",
      "targetPaths": [
        "tsconfig.app.json",
        "eslint.config.js",
        "src",
        "scripts",
        "e2e"
      ],
      "acceptanceChecks": [
        "Both TypeScript unused options are true.",
        "ESLint and TypeScript target ES2023.",
        "There are no new dead-code suppressions or conflicting duplicate unused-variable rules."
      ],
      "verification": [
        "npm run lint",
        "npm run build",
        "npm test"
      ],
      "dependsOn": [
        "repository-cleanup"
      ],
      "visualEvidenceRequired": false
    },
    {
      "id": "search-social-metadata",
      "title": "Add description and social preview metadata",
      "scope": "Add a page description, Open Graph, and Twitter card tags to index.html, create a compact static preview image under public, and ensure all URLs work with the existing GitHub Pages base and CSP.",
      "targetPaths": [
        "index.html",
        "public/social-preview.png"
      ],
      "acceptanceChecks": [
        "The built HTML contains non-empty description, Open Graph, and Twitter metadata.",
        "The metadata preview image exists and is served from the application base path.",
        "The production page remains usable under the existing CSP with no new remote requests."
      ],
      "verification": [
        "npm run build",
        "Inspect dist/index.html and verify every preview image URL resolves in Vite preview",
        "Run the existing browser site-download smoke test against Vite preview"
      ],
      "dependsOn": [
        "generator-provenance",
        "strict-ts-config"
      ],
      "visualEvidenceRequired": true
    }
  ]
}
```
