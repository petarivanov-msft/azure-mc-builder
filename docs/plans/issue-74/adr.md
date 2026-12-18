# ADR: PowerShell quality gates for issue 74

## Context

The repository contains a shared runtime in `scripts/McBuilder.psm1`, wrapper
and deployment scripts, an executable PowerShell `e2e/` suite, and PowerShell
bodies stored in TypeScript `Script` and `nxScript` resources. CI currently
uses ESLint for TypeScript and exercises PowerShell primarily through Vitest
contracts and disposable real hosts. It does not run PSScriptAnalyzer or a
catalog-wide parser check.

The existing architecture treats `scripts/McBuilder.psm1` as the single runtime
distributed to users. `CONTRIBUTING.md` and
`docs/ARCHITECTURE.md` deliberately distinguish fast, isolated contracts from
native/real-host behavior. A quality solution therefore needs to detect issues
before behavior tests without changing that ownership boundary.

There are no repository `AGENTS.md`, `GLOSSARY.md`, or prior ADR conventions to
constrain the decision.

## Decision

Adopt PSScriptAnalyzer as the file-level static-analysis engine and keep one
checked-in, documented `PSScriptAnalyzerSettings.psd1` at the repository root.
Run the same pinned analyzer version and settings locally and in a required CI
job over `scripts/`, `e2e/`, and `deploy.ps1`. Findings at the chosen failing
severity must be corrected or have a narrow, reviewed suppression. The job
publishes SARIF to code scanning and is included in the existing aggregate
`CI Result` gate.

Add catalog-driven syntax validation to the existing Vitest suite. The test
will import the exported template and schema catalogs, collect all
repository-owned `Script`/`nxScript` script properties and catalog script
defaults/examples, and call PowerShell's
`[System.Management.Automation.Language.Parser]::ParseInput` in a single
process. This avoids maintaining a source-file allowlist and ensures new
catalog entries are included automatically.

Continue using Vitest as the orchestrator for PowerShell unit contracts. Extend
the existing module-scoped `e2e/test-official-runtime.ps1` assertions for pure
runtime helpers rather than adding Pester. Keep the native compiler/runtime
checks and the Windows/Linux real-host matrix unchanged as behavioral gates.

Document the local commands, quality expectations, and the requirement that new
or changed runtime logic has focused unit coverage in `CONTRIBUTING.md`.

## Alternatives

### Add Pester for all PowerShell tests

Pester would provide a native PowerShell assertion vocabulary, but the
repository already runs isolated runtime contracts through Vitest and has no
Pester dependency, module bootstrap, or CI convention. Adding it now would
create a second harness and additional installation surface without improving
the real-host gate.

This remains an option if the PowerShell unit surface becomes large enough to
justify a dedicated suite.

### Parse embedded scripts by scanning TypeScript source text

A regular expression or AST search over `.ts` files would be sensitive to
formatting, string interpolation, concatenation, and future file placement. It
could also miss catalog defaults. Importing the exported runtime values provides
the actual strings shipped by templates and schemas.

### Rely only on PSScriptAnalyzer and the real-host matrix

PSScriptAnalyzer analyzes standalone PowerShell files but cannot see scripts
held as TypeScript strings. The matrix eventually executes only particular
export paths and cannot guarantee that every embedded resource/property was
parsed. Both checks are needed.

### Make analyzer findings non-blocking

A warnings-only report would satisfy visibility but not the issue's zero
unaddressed errors goal and would allow the baseline to regress. SARIF upload
should make findings visible; the analyzer command remains the blocking gate.

## Consequences

### Positive

- Unsafe or error-prone PowerShell constructs fail before long real-host jobs.
- New templates and schema script defaults are automatically included in
  parser coverage.
- Code-scanning users can inspect PSScriptAnalyzer findings alongside existing
  security results.
- Runtime helpers gain repeatable offline coverage using an existing,
  understood harness.
- Contributors receive one documented rule set and one definition of the
  required test layers.

### Negative and accepted

- The initial baseline may require localized runtime/e2e cleanup or carefully
  justified suppressions.
- CI gains PowerShell module installation and SARIF upload work.
- The parser test intentionally validates syntax, not resource semantics; the
  real-host matrix remains necessary.
- A generic parser test must run PowerShell, reinforcing the repository's
  existing PowerShell 7.2+ test prerequisite.
