# ADR: Decouple official project generation from Vite

## Context

Issue #76 asks for headless use of the official project generator. Today, `src/generators/officialProjectGenerator.ts` imports PowerShell runtime files with Vite's `?raw` suffix and imports the toolchain lock as a JSON module. Consequently, the generator cannot be called by an ordinary Node process. CI exports its qualification matrix by running a Vitest test with `MC_MATRIX_OUT`, and the CLI workflow promised in `FUTURE.md` cannot be built directly.

The repository has an established trust and lifecycle boundary. The browser builds a source project; `scripts/McBuilder.psm1` and the copied wrappers invoke Microsoft's official compiler, package builder, evaluator, and policy generator. The browser itself does not run PowerShell or create Azure artifacts. `docs/ARCHITECTURE.md` and `CONTRIBUTING.md` explicitly require one source-project pipeline and prohibit parallel handwritten MOF or policy generation.

The desired change also has two adjacent configuration requirements: `config.json` needs a published JSON Schema, and generated files need to identify the generator version. CLI validation must not replace the editor's migrations or official readiness checks with a weaker structural-only path.

## Decision

Introduce a pure TypeScript official-project core whose environment-independent inputs include:

- the migrated `ConfigurationState`;
- the exact contents of `McBuilder.psm1`, `compile.ps1`, `package.ps1`, `test.ps1`, and `deploy.ps1`;
- the parsed toolchain lock; and
- generator metadata, including the package/generator version and published schema reference.

The core validates and returns the existing `Record<string, string>` project file map. It does not import Vite modules, read the filesystem, access the DOM, or invoke Node.

Provide two thin adapters around that core:

- The Vite adapter retains raw and JSON-module imports for the browser. Existing exports and call sites remain compatible, and JSZip continues to package the returned file map.
- The Node adapter resolves and reads the same files from `scripts/`, resolves generator metadata from the package/build, and exposes file-map generation to the CLI.

Add `bin/mc-builder` with `validate`, `export`, and `list-templates`:

- `validate` runs structural parsing/migration, JSON Schema-compatible checks, and `validateOfficialConfig`.
- `export` produces a directory by default and a ZIP when requested, without writing partial output.
- `list-templates` reads the same template catalog used by the browser and matrix.

Publish one canonical JSON Schema from the static site. Generated `config.json` references it and includes `generatorVersion`. The schema is structural; the existing TypeScript validation remains authoritative for catalog, conditional, identity, dependency, and official toolchain constraints.

Move matrix orchestration to the CLI path. CI may use a separate Node orchestrator to enumerate the existing templates, resources, and variants, but every source-project export must pass through `mc-builder export`. Preserve `projects/<name>/...` and `manifest.json` exactly as expected by the PowerShell e2e consumers.

Equivalence is defined as identical entry names and file bytes after extracting the browser and CLI archives. ZIP metadata may differ due to timestamping; equality of the container byte stream is not required.

## Alternatives

### Keep `?raw` imports and execute CLI commands through Vitest

This preserves the smallest code movement and is already used for the matrix, but it leaves a test runner in the production delivery path. It cannot provide a normal `npx mc-builder` command and continues to couple all headless users to Vite/Vitest.

### Generate standalone TypeScript copies of runtime files

Embedding generated string constants would remove `?raw` but create a duplicate source of truth. Changes to `scripts/` could silently diverge from the embedded copies, violating the repository's shared-runtime boundary.

### Move all generation to Node

A Node-only implementation would make the browser depend on Node APIs or require a separate browser implementation. That risks divergent validation and bytes and contradicts the browser/headless equivalence requirement.

### Use only JSON Schema for validation

The schema can improve editor support and hand-edited input checks, but it cannot replace all existing semantic rules, including lock/version matching, platform/catalog membership, conditional nx ownership requirements, duplicate keys, `DependsOn` graph checks, and tool support. Using only schema validation would create a weaker CLI path.

### Ship one precomputed ZIP for every project

Static archives cannot accept arbitrary pipeline configuration and would not meet the headless `--config` use case. They would also duplicate generated assets and identity-specific content.

## Consequences

### Positive

- Ordinary Node processes can validate and export projects without a browser or Vitest.
- One pure generator remains the source of truth for file naming and content in both adapters.
- CI exercises the user-facing CLI instead of a test-only environment variable.
- Editor users and CI can validate hand-authored configuration with a published JSON Schema.
- Generated projects record which generator version produced them, improving auditability and compatibility diagnosis.
- The existing PowerShell runtime remains the only compiler, packager, evaluator, and publisher.

### Negative and accepted

- There is a new runtime-assets interface to maintain when scripts are added, renamed, or reorganized.
- Package/build configuration becomes responsible for making an ESM Node entry point available to `npx`.
- Schema and metadata tests add release synchronization work alongside the package version.
- CLI output semantics need an explicit, tested overwrite or replacement policy.
- Full native matrix, browser smoke, lint, typecheck/build, and unit checks remain necessary because adapter equivalence alone cannot prove PowerShell behavior on real hosts.

### Follow-up constraints

- Do not move script content or business validation into adapter code.
- Do not allow the schema to weaken official runtime validation.
- Keep the generated project shape and manifest compatible unless a separate migration ADR approves a format change.
- Reassess whether broader validation consolidation belongs in #66 after this boundary is established; do not silently merge that separate architectural work into #76.
