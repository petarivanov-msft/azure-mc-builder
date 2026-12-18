# Issue 74: PowerShell static analysis and embedded-script validation

## Problem

The repository ships PowerShell from `scripts/`, uses additional PowerShell in
`e2e/` and the root `deploy.ps1`, and embeds Get/Test/Set bodies in `Script` and
`nxScript` template resources. The current fast CI job only runs ESLint,
Vitest and the production build, while the later real-host matrix exercises
behavior without performing static analysis. This leaves syntax and unsafe
PowerShell patterns detectable only when a particular execution path runs.

Repository evidence used for this plan:

- `.github/workflows/ci.yml` defines `build-and-test` as the fast gate and makes
  the `summary` job enumerate every required check.
- `docs/ARCHITECTURE.md` identifies `scripts/McBuilder.psm1` as the one shared
  runtime and explicitly assigns behavioral validation to native and real-host
  CI.
- `CONTRIBUTING.md` already requires PowerShell 7.2+ for Vitest runtime
  contracts and distinguishes isolated mock contracts from disposable native
  tests.
- `src/templates/index.ts` exposes the complete template catalog, while
  `src/schemas/index.ts` exposes the complete schema catalog. The `Script` and
  `nxScript` schemas provide the PowerShell-bearing catalog defaults and
  examples.
- `src/generators/__tests__/windowsUpdateManagerSettings.test.ts` already proves
  the usable pattern: pass script strings to `Parser.ParseInput` in PowerShell
  and fail on diagnostics.
- `e2e/test-official-runtime.ps1`, invoked by
  `src/generators/__tests__/officialProject.test.ts`, already provides isolated
  coverage for runtime functions without Pester or Azure access.

No `AGENTS.md`, `GLOSSARY.md`, ADR directory, PSScriptAnalyzer configuration, or
Pester suite exists in the repository.

## Goals

- Run a deterministic PSScriptAnalyzer rule set over `scripts/`, `e2e/` and
  `deploy.ps1`, fail on unaddressed findings, and publish SARIF to code
  scanning.
- Parse every Get/Test/Set script in every `Script` and `nxScript` template,
  plus PowerShell-bearing catalog defaults and examples, in one generic test.
- Strengthen the existing isolated Vitest-to-PowerShell runtime contract for
  pure functions rather than introduce an overlapping test framework.
- Document that PowerShell static analysis and unit coverage are required for
  new or changed runtime logic while preserving the real-host matrix as the
  behavioral gate.

## Non-goals

- Replacing the Windows/Linux real-host matrix or native compiler/runtime
  checks with static analysis.
- Introducing Pester solely to duplicate the existing Vitest harness.
- Analyzing user-entered scripts at browser runtime; the check in this issue
  covers repository-owned template and schema strings.
- Refactoring the shared runtime, changing generated Machine Configuration
  behavior, or changing unrelated TypeScript lint policy.
- Suppressing existing analyzer findings broadly to obtain a green job.

## Approach

First establish a clean, reviewable analyzer baseline with a checked-in settings
file. The documented rules must include
`PSAvoidUsingInvokeExpression`, `PSAvoidUsingPlainTextForPassword`,
`PSAvoidGlobalVars`, `PSUseShouldProcessForStateChangingFunctions`,
`PSUseApprovedVerbs`, `PSAvoidUsingEmptyCatchBlock`, and
`PSUseDeclaredVarsMoreThanAssignments`. The implementation may make small
PowerShell corrections where a rule identifies a real issue and may use only
narrow, justified suppressions for intentional boundary behavior. Pin the
analyzer module version and use the same settings locally and in CI.

Next add a required CI job. It should install the pinned analyzer, fail when
findings remain, always upload a SARIF report when one can be produced, and be
included in the existing `summary` job and its human-readable label table.
Grant `security-events` permission only where upload requires it. Deployment
must continue to wait for the same single `CI Result` gate.

Independently, add one Vitest test which derives its inventory from the exported
template and schema arrays instead of maintaining a filename or string
allowlist. It should collect all non-empty `TestScript`, `GetScript`, and
`SetScript` values from template resources whose schema is `Script` or
`nxScript`, plus the corresponding schema `defaultValue` and script examples.
The test should submit the labeled strings to
`[System.Management.Automation.Language.Parser]::ParseInput` in one `pwsh`
process, report every diagnostic by resource/property, and fail if none or any
invalid scripts are discovered. Remove the template-specific duplicate only
when the generic assertion provides equivalent coverage.

Finally, extend the existing isolated runtime contract for pure helpers such as
`ConvertTo-McVersion`, complementing its existing `Assert-McEvaluation` and
`Get-McModuleManifest` assertions. `CONTRIBUTING.md` will make analyzer, parser,
and runtime-contract expectations visible and state that new runtime logic
requires focused unit tests.

```mermaid
flowchart TD
  A[Clean analyzer baseline] --> B[Required analyzer job + SARIF]
  A --> D[Focused runtime helper contracts]
  C[Generic embedded-script parser] --> E[Contributor quality policy]
  B --> E
  D --> E
```

## Risks

- **Analyzer findings may expose intentional e2e or deployment patterns.**
  Mitigate by correcting real issues first and using the smallest possible
  line/function-scoped suppression with a reason for irreducible cases.
- **A regex or filename-based script inventory could silently miss new
  templates.** Mitigate by importing the authoritative `templates` and
  `allSchemas` exports and asserting that a nonzero set of scripts is checked.
- **PowerShell 7 parsing is not identical to every execution host.** Keep the
  existing behavior matrix, and retain Windows/PowerShell behavior coverage;
  the generic parser is an early syntax gate, not a replacement for execution.
- **Code-scanning upload permissions differ for pull-request events.**
  Structure upload as a dedicated post-analysis step with explicit minimal
  permissions and preserve analyzer failure as the authoritative gate.
- **PowerShell test additions could duplicate Pester or host-dependent setup.**
  Reuse `e2e/test-official-runtime.ps1` and its Vitest invocation, keeping
  helper tests isolated and offline.

## Pieces

1. **Establish the PSScriptAnalyzer baseline** — add the settings file, tune
   narrowly justified suppressions, and fix current in-scope findings in the
   PowerShell sources.
2. **Make analysis a required code-scanning gate** — install the pinned
   analyzer in CI, run the same local command, upload SARIF, and include the
   job in `CI Result`.
3. **Parse all embedded PowerShell generically** — replace the one-template
   parser precedent with catalog-driven template and schema coverage.
4. **Cover pure runtime helpers in the existing contract suite** — add edge
   cases through the current PowerShell contract and its Vitest entry point.
5. **Document contributor quality requirements** — publish commands and the
   requirement that runtime changes include unit tests.

```json
{
  "schemaVersion": 2,
  "issueNumber": 74,
  "summary": "Add a clean PSScriptAnalyzer baseline and required SARIF gate, validate every repository-owned embedded PowerShell script in Vitest, and strengthen existing isolated runtime tests without replacing real-host behavior checks.",
  "goal": "Make PowerShell syntax and selected unsafe patterns fail CI while preserving the existing behavioral matrix and Vitest-based testing model.",
  "nonGoals": [
    "Do not replace native compiler, package, remediation, or real-host behavior tests.",
    "Do not add Pester solely to duplicate the existing Vitest-to-PowerShell contract harness.",
    "Do not parse or execute arbitrary user-authored scripts in the browser.",
    "Do not refactor unrelated runtime behavior or generated project formats."
  ],
  "constraints": [
    "Cover scripts/, e2e/, and root deploy.ps1 with PSScriptAnalyzer settings checked into the repository.",
    "Upload analyzer SARIF to code scanning and keep CI Result as the deployment gate.",
    "Discover embedded scripts from the authoritative template and schema exports, not a maintained filename allowlist.",
    "Reuse the existing offline Vitest and PowerShell runtime-contract path for pure helper tests.",
    "Keep all analyzer suppressions narrow and justified in review."
  ],
  "risks": [
    {
      "risk": "Analyzer rules report intentional e2e or deployment patterns.",
      "mitigation": "Correct genuine findings and use only narrowly scoped, documented suppressions for unavoidable boundary behavior."
    },
    {
      "risk": "A static script inventory misses future templates or catalog defaults.",
      "mitigation": "Import the template and schema catalog arrays and assert a nonzero discovered script count."
    },
    {
      "risk": "PowerShell 7 parser acceptance diverges from a target host.",
      "mitigation": "Retain the real-host matrix and host-specific behavioral tests; parser validation is only an early syntax gate."
    },
    {
      "risk": "SARIF upload permissions differ across pull-request contexts.",
      "mitigation": "Give the upload job only the required permission and keep analyzer failure separate from upload availability."
    },
    {
      "risk": "Runtime coverage creates a second, redundant test framework.",
      "mitigation": "Extend the existing e2e/test-official-runtime.ps1 contract invoked by Vitest rather than adding Pester."
    }
  ],
  "pieces": [
    {
      "id": "analyzer-baseline",
      "title": "Establish a clean PSScriptAnalyzer baseline",
      "scope": "Add a root PSScriptAnalyzerSettings.psd1 with the issue's required documented rules, pin the analyzer version for reproducible local and CI use, fix in-scope findings, and add only narrowly justified suppressions for intentional behavior.",
      "targetPaths": [
        "PSScriptAnalyzerSettings.psd1",
        "scripts",
        "e2e",
        "deploy.ps1"
      ],
      "acceptanceChecks": [
        "The checked-in settings include every security, global-state, ShouldProcess, approved-verb, empty-catch, and unused-variable rule named by issue #74.",
        "A local analyzer run over scripts/, e2e/, and deploy.ps1 has zero unaddressed errors.",
        "Any suppression is scoped to the affected code and records why the pattern is intentional."
      ],
      "verification": [
        "Run Invoke-ScriptAnalyzer against scripts/, e2e/, and deploy.ps1 with the checked-in settings and require no findings at the failing severity.",
        "Inspect the settings and suppressions to confirm all required rules are represented and no broad path is exempted."
      ],
      "dependsOn": [],
      "visualEvidenceRequired": false
    },
    {
      "id": "analyzer-ci",
      "title": "Run analyzer and upload SARIF in CI",
      "scope": "Add a fast PowerShell analysis job to .github/workflows/ci.yml that installs the pinned PSScriptAnalyzer version, uses the checked-in settings, fails on analyzer errors, uploads SARIF to code scanning when produced, and becomes an input to the summary job.",
      "targetPaths": [
        ".github/workflows/ci.yml"
      ],
      "acceptanceChecks": [
        "CI analyzes the same PowerShell paths and settings as the documented local command.",
        "SARIF is uploaded to code scanning with only the permissions required by that step.",
        "The CI Result summary includes PSScriptAnalyzer and fails when the analyzer job fails."
      ],
      "verification": [
        "Validate .github/workflows/ci.yml syntax.",
        "Run the analyzer command locally using the exact module version and arguments from the workflow.",
        "Confirm the pull request workflow exposes the analyzer job and its SARIF artifact/upload step."
      ],
      "dependsOn": [
        "analyzer-baseline"
      ],
      "visualEvidenceRequired": false
    },
    {
      "id": "embedded-parser",
      "title": "Parse every embedded PowerShell script",
      "scope": "Add a generic Vitest test that imports the template and schema catalogs, gathers all Script/nxScript TestScript/GetScript/SetScript values plus PowerShell-bearing default values and examples, and parses every item with Parser.ParseInput in one labeled pwsh invocation. Remove the specialized template parser assertion only if generic coverage supersedes it.",
      "targetPaths": [
        "src/generators/__tests__/embeddedPowerShell.test.ts",
        "src/generators/__tests__/windowsUpdateManagerSettings.test.ts"
      ],
      "acceptanceChecks": [
        "Every Script and nxScript resource exported by the template catalog contributes all non-empty script properties.",
        "PowerShell-bearing defaultValue and placeholder fields from the Script/nxScript schema catalog are included.",
        "Failures identify the template or schema, resource, and property, and the test fails if no scripts are discovered."
      ],
      "verification": [
        "npx vitest run src/generators/__tests__/embeddedPowerShell.test.ts",
        "npx vitest run src/generators/__tests__/windowsUpdateManagerSettings.test.ts if that file is changed",
        "Introduce a temporary invalid script during local verification and confirm the new test names the affected item."
      ],
      "dependsOn": [],
      "visualEvidenceRequired": false
    },
    {
      "id": "runtime-contracts",
      "title": "Cover pure runtime helpers in existing tests",
      "scope": "Extend e2e/test-official-runtime.ps1, which is already run through Vitest, with focused offline cases for pure runtime helpers including ConvertTo-McVersion and any uncovered edge cases of Get-McModuleManifest and Assert-McEvaluation. Do not add Pester or a parallel harness.",
      "targetPaths": [
        "e2e/test-official-runtime.ps1"
      ],
      "acceptanceChecks": [
        "New runtime helper logic is exercised through the existing isolated module-scoped contract test.",
        "Version normalization and invalid-version cases are covered for ConvertTo-McVersion.",
        "Existing manifest and evaluation behavior remains covered and failures do not contact Azure or require native modules."
      ],
      "verification": [
        "npx vitest run src/generators/__tests__/officialProject.test.ts"
      ],
      "dependsOn": [
        "analyzer-baseline"
      ],
      "visualEvidenceRequired": false
    },
    {
      "id": "contributor-policy",
      "title": "Document PowerShell quality requirements",
      "scope": "Update CONTRIBUTING.md with the PSScriptAnalyzer command, generic embedded-script test command, existing real-host role, and an explicit requirement that new or changed runtime logic include focused unit tests.",
      "targetPaths": [
        "CONTRIBUTING.md"
      ],
      "acceptanceChecks": [
        "Contributors can run the same analyzer settings and parser test used by CI.",
        "The pull request checklist states that PowerShell runtime changes require unit tests.",
        "The documentation explains that static and isolated tests complement rather than replace the real-host matrix."
      ],
      "verification": [
        "Review the rendered CONTRIBUTING.md commands against the final workflow and package test entry points."
      ],
      "dependsOn": [
        "analyzer-ci",
        "embedded-parser",
        "runtime-contracts"
      ],
      "visualEvidenceRequired": false
    }
  ]
}
```
