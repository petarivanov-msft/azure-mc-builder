# ADR: Build-time provenance and lightweight repository releases

## Context

Issue #75 combines small hygiene work with two related traceability gaps. The browser currently exports an editable `config.json` and generated README, then embeds a shared PowerShell runtime that produces `output/build.json` on the authoring host. There is no single identity that tells a support reporter which builder version, commit, runtime, and catalog produced the exported source project.

`ConfigurationState` already contains a user-edited `version` for the generated Machine Configuration package. That value cannot identify the builder application itself. The existing policy/project identity is separately migration-sensitive and must survive import/export, while `build.json` is created after the source project is packaged. The architecture document explicitly treats the browser as the sole source-project generator and the PowerShell runtime as the sole official compiler/package path.

The repository also has no tags, releases, or changelog. The application version is currently `1.0.0` in `package.json`. A release process should therefore use the package version as the application source of truth rather than maintaining a second version string in React, PowerShell, or documentation.

## Decision

1. Use `package.json` as the canonical builder application version.
2. Inject `{ name, version, commit }` at build time through Vite. Resolve the name and version from package metadata, obtain the source commit during the build, and provide a deterministic fallback for environments without Git metadata. Treat this object as immutable build provenance.
3. Add the injected object to exported `config.json` and to the generated README. Do not add it to editable `ConfigurationState`, persistent store history, or the `project` identity.
4. Treat `generator` as optional, ignored metadata while importing older or downloaded configurations. Always replace it with the current build's injected object on the next export.
5. Have the shipped PowerShell runtime copy the exported `config.generator` object into `output/build.json`, so package records describe the builder that generated their source inputs.
6. Add a changelog and a documented release checklist. Changes to release-worthy behavior update the package version and changelog; tag and GitHub release publication remain explicit maintainer actions verified by the checklist rather than automatic behavior in an application pull request.
7. Display a clearly labeled builder version in the UI footer. Keep it distinct from the configuration package version field and document this distinction.
8. Keep the unrelated cleanup, ES2023/strictness alignment, and static page metadata within the same issue but in separately reviewable implementation pieces, so provenance decisions do not become coupled to visual or repository cleanup.

## Alternatives

### Derive provenance at runtime from `package.json` or Git on the authoring host

Rejected. Downloaded source projects need not contain the builder repository or Git history, and the author's machine may have unrelated Git metadata. Runtime provenance must travel with the exported project.

### Store builder version only in `build.json`

Rejected. Users need to identify the generator before packaging, and the generated README is the first support artifact users inspect. `build.json` is still required for packaged-project evidence.

### Extend `ConfigurationState` with generator metadata

Rejected. This is build output, not user configuration, and putting it in undo/redo or saved state risks stale provenance after a user upgrades the builder. Import compatibility is better served by optional ignored metadata and deterministic regeneration.

### Add a second independent release version file

Rejected. A duplicate value would drift from `package.json` and require synchronization across the UI, exports, changelog, and build tooling.

### Create tags/releases in every merged pull request

Rejected. A code change cannot safely infer release intent or ensure a semantic version boundary. The issue permits an in-repository changelog, and an explicit maintainer checklist is the smallest reliable release process for this project.

## Consequences

- Support reports can be correlated to a builder version and source commit from `config.json`, README, or `output/build.json`.
- Existing saved configurations remain importable, and re-exporting them always stamps the currently running builder rather than preserving stale provenance.
- The UI, export metadata, and changelog use `package.json` as one application-version source, reducing drift.
- Generated package `version` and builder `version` remain separate concepts; UI copy and tests must continue to make that distinction explicit.
- Build-time commit lookup needs a tested fallback and should not become a browser runtime request.
- `noUnusedLocals`, `noUnusedParameters`, and ES2023 parity may require localized source cleanups, but they improve agreement among compiler, linter, and production build.
- Social metadata requires a maintained self-hosted image and base-path-aware links; it does not add runtime network dependencies.
