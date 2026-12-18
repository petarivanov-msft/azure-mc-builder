# Issue 78 implementation plan

## Problem

Issue 78 tracks 34 independently reported weaknesses across the catalog, editor, runtime, templates, tests, CI, repository operations, and roadmap architecture. The reports show that the current green path is not enough: hand-written DSC schemas can describe values the compiler rejects, browser interactions can lose or make work inaccessible, the evaluation gate can accept an incomplete result, and publishing depends on assumptions that ordinary tests do not exercise.

The repository guidance remains important while closing the backlog. `docs/ARCHITECTURE.md` defines one browser-to-official-tool authoring pipeline and prohibits parallel compilers, package writers, or policy generators. `CONTRIBUTING.md` distinguishes fast checks from real-host Windows/Linux qualification. The code currently has broad generator and runtime tests but no component tests, and no `AGENTS.md`, `GLOSSARY.md`, or prior ADR exists in this checkout. Issue 78 has no additional comments.

The 34 child issues are detailed specifications, not interchangeable polish. Some are unsafe to group with unrelated changes, and several require owner-controlled repository or Azure configuration. The plan therefore uses six reviewable pieces with explicit dependency boundaries, while retaining the child issues as the acceptance source.

## Goals

- Close issues 44-77 in dependency order without introducing a second authoring, validation, packaging, or publishing implementation.
- Correct user-visible catalog and editor failures before relying on new regression gates.
- Make evaluation, restored tool content, and publication fail closed and observable.
- Add native, component, accessibility, and Azure-path evidence appropriate to each risk.
- Keep documentation, generated projects, repository controls, and maintenance automation aligned with behavior.
- Preserve browser behavior while extracting a headless core and adding assignment-time parameters.

## Non-goals

- Replacing Microsoft's DSC compiler, packager, or policy generator with browser or custom implementations.
- Granting Azure roles, creating policy assignments, or deleting tenant resources automatically.
- Requiring owner credentials or a real Azure sandbox for forked pull request checks.
- Broad visual redesign beyond the accessibility and UI corrections in issues 57-65.
- Publishing or qualifying unsupported module replacements without a separately approved migration decision.

## Approach

The first piece establishes trustworthy inputs: catalog properties, catalog conformance, registry forms, and one validation contract. The second can then build safe UI behavior and regression coverage on that contract. Runtime and publication changes follow with their own fail-closed contracts and opt-in Azure qualification. Template fixes use the corrected catalog, validator, and UI warning mechanisms. Repository and CI hardening then makes the evidence repeatable. Finally, a pure headless core and parameter support can reuse the consolidated validation and qualified publish path rather than duplicating them.

Each session is expected to update the relevant child issue evidence, add focused tests before broad checks, and keep unrelated child work out of its review. Owner-only settings (branch rules, security settings, Azure OIDC federation, and sandbox access) are delivery prerequisites for their associated checks; they must be documented and verified rather than simulated by repository code.

```mermaid
flowchart TD
    A[Catalog and shared validation<br/>#44-#47, #66] --> B[UI safety and test foundation<br/>#57-#65]
    A --> C[Runtime and publishing safety<br/>#48-#56]
    A --> D[Template safety<br/>#68-#70]
    B --> D
    B --> E[CI, repository, and docs gates<br/>#67, #71-#75]
    C --> E
    D --> E
    A --> F[Headless generation and parameters<br/>#76-#77]
    B --> F
    C --> F
    E --> F
```

## Risks

- **A single session can accidentally turn a backlog wave into an unrelated mega-change.** Each piece must limit implementation to the enumerated child issues and produce independently reviewable commits.
- **Native modules and Azure APIs can differ from mocked contracts.** Keep schema conformance, Windows/Linux native tests, and scheduled OIDC publishing qualification as separate gates.
- **Security hardening can make normal authoring unusable.** Integrity, signature, managed-identity, scope, and SAS behavior changes must retain documented fallback behavior and actionable diagnostics.
- **Accessibility and storage changes can regress drafts or identity.** Use component and browser tests for blocked storage, keyboard-only use, confirmation, undo, and project identity.
- **Template changes can alter real hosts.** Run Linux behavior tests on disposable systemd hosts and make risky sysctl changes opt-in with visible warnings and rollback guidance.
- **Some acceptance criteria require owner permissions or external infrastructure.** Mark configuration evidence separately from code evidence and fail the delivery if the owner prerequisite is not verified.

## Pieces

1. **Catalog correctness and one validation contract** — Resolve #44-#47 and #66 by removing unsupported credential values, correcting SecurityPolicyDsc and registry metadata, adding tool-backed catalog conformance, all-properties compile variants, intentional-difference records, and a single pure validator consumed by UI and generators.
2. **Resilient, accessible editor and UI regression coverage** — Resolve #57-#65 by fixing array editing, blocked/corrupt storage, keyboard operation and shortcuts, accessible names and remaining axe findings, replacement confirmation, policy identity controls, and the UI polish batch. Add component and browser coverage, accessibility and coverage gates, and pin the browser test toolchain.
3. **Runtime integrity, evaluation, and publishing safety** — Resolve #48-#56 by making expected-resource checks unconditional, adding module integrity/signature checks, managed-identity and management-group publication, dry-run/logging/upload verification, live Azure qualification, explicit PSDscResources support status, toolchain lifecycle monitoring, and non-en-US evaluation handling.
4. **Safe template semantics and claims** — Resolve #68-#70 by checking effective SSH configuration, guarding or making `ip_forward` remediation opt-in, adding rollback and behavior evidence, and correcting CIS, network exposure, and configured-versus-effective claims.
5. **Repository, documentation, and CI foundations** — Resolve #67 and #71-#75 by synchronizing generated/source documentation, enabling and verifying repository protections and secret scanning, catching dependency risk, pinning supply-chain inputs, running PowerShell analysis and embedded-script parsing, and cleaning repository/export metadata.
6. **Headless authoring and assignment parameters** — Resolve #76-#77 after the shared validator and qualified runtime exist: separate pure generation from Vite adapters, add byte-equivalence-tested Node export/validation, publish a config schema and generator version, and expose validated Machine Configuration parameters through UI, import/export, policy generation, docs, and CI checks.

```json
{
  "schemaVersion": 2,
  "issueNumber": 78,
  "summary": "Resolve the 34-issue review backlog in six dependency-ordered pieces, starting with trustworthy catalog and validation behavior, then UI safety, runtime and publishing controls, template semantics, CI and repository foundations, and finally headless generation and Machine Configuration parameters.",
  "goal": "Close issues 44-77 while preserving the single official authoring pipeline and requiring evidence appropriate to each user, host, supply-chain, accessibility, and Azure risk.",
  "nonGoals": [
    "Do not implement a second DSC compiler, package builder, or policy generator.",
    "Do not automatically grant Azure RBAC, create assignments, or delete tenant resources.",
    "Do not require live Azure credentials in ordinary fork pull request checks.",
    "Do not perform a broad visual redesign outside issues 57-65.",
    "Do not replace archived PSDscResources without a separately approved migration decision."
  ],
  "constraints": [
    "Keep browser, generated project, and CLI export behavior derived from one validated source-project pipeline.",
    "Use native Windows and systemd Linux hosts for resource, remediation, and template behavior that mocks cannot prove.",
    "Use OIDC and a disposable least-privilege sandbox for real Azure publication; never store sandbox secrets in repository files.",
    "Owner-only repository and Azure settings must be explicitly verified because code alone cannot enable them.",
    "Run npm test, npm run lint, and npm run build for every applicable implementation piece.",
    "Do not alter files under docs/plans/issue-78 after this planning session except through an approved plan revision."
  ],
  "risks": [
    {
      "risk": "A grouped piece may become too broad to review or bisect.",
      "mitigation": "Limit each piece to the named child issues and make separately reviewable, tested commits inside the same pull request."
    },
    {
      "risk": "Mocked schema, module, UI, or Azure behavior may differ on real hosts.",
      "mitigation": "Retain tool-backed conformance, component and browser tests, disposable native hosts, and opt-in OIDC Azure qualification."
    },
    {
      "risk": "Integrity or publication hardening may block supported environments.",
      "mitigation": "Preserve explicit fallback modes, validate signed and mirrored modules, and emit actionable diagnostics without weakening fail-closed checks."
    },
    {
      "risk": "UI recovery and identity changes may overwrite drafts or publish to the wrong policy definition.",
      "mitigation": "Test blocked storage, corrupt drafts, confirmation, undo, import identity choice, validation, and stable export identity."
    },
    {
      "risk": "SSH or sysctl changes may alter host connectivity or security unexpectedly.",
      "mitigation": "Test effective configuration on disposable systemd hosts and require opt-in warnings and rollback guidance for dangerous remediation."
    },
    {
      "risk": "Owner-controlled settings or infrastructure may remain incomplete after code review.",
      "mitigation": "Track repository rules, security settings, OIDC federation, and sandbox cleanup as explicit verification prerequisites."
    }
  ],
  "pieces": [
    {
      "id": "catalog-validation",
      "title": "Fix catalog correctness and consolidate validation",
      "scope": "Resolve #44-#47 and #66. Correct credential, SecurityPolicyDsc, enum, key/mandatory and registry metadata; remove or sanitize unsupported credential values on import/export; implement tool-backed comparison with pinned DSC modules, all-properties compile fixtures, and an explicit intentional-difference allow-list; replace the three divergent validators with one pure issue-returning validator used by the store and generators.",
      "targetPaths": [
        "src/schemas",
        "src/types",
        "src/utils",
        "src/store",
        "src/generators",
        "scripts/restore.ps1",
        "scripts/toolchain.lock.json",
        ".github/workflows/ci.yml",
        "docs/OFFICIAL-AUTHORING.md"
      ],
      "acceptanceChecks": [
        "All catalog properties and values compile as validated by #44-#46, including all-properties variants on Windows and Linux.",
        "Registry paths follow documented hive forms and invalid imported values are reported by the shared validator.",
        "UI, source generation, import, and project export use the same validator and report all errors consistently.",
        "Intentional schema differences are documented with a reason and pinned-module drift fails CI."
      ],
      "verification": [
        "Run focused catalog, validation, generator, and migration Vitest suites.",
        "Compile every all-properties resource project on disposable Windows and Linux hosts.",
        "Run npm test, npm run lint, and npm run build."
      ],
      "dependsOn": [],
      "visualEvidenceRequired": false
    },
    {
      "id": "ui-safety",
      "title": "Make the editor resilient, accessible, and testable",
      "scope": "Resolve #57-#65. Fix string-array editing and enum arrays, blocked and corrupt storage recovery, keyboard resource actions and history shortcuts, labels and accessible names, contrast/focus/landmarks/responsive behavior, template replacement confirmation and undo, editable or regenerable policy identity, and the small UI polish batch. Add jsdom component tests, Playwright regression flows, axe gates, coverage reporting, and a lockfile-pinned browser toolchain.",
      "targetPaths": [
        "src/components",
        "src/store",
        "src/utils",
        "src/types",
        "src/schemas",
        "e2e/smoke",
        "package.json",
        "package-lock.json",
        "vite.config.ts",
        ".github/workflows/ci.yml"
      ],
      "acceptanceChecks": [
        "Array typing, paste, removal, blocked storage, corrupt-draft recovery, shortcuts, template confirmation, and identity handling have regression tests.",
        "The main editor flow works keyboard-only and axe reports no unapproved serious or critical violations.",
        "Component tests and coverage run in normal CI, and the smoke flow uses accessible-name queries.",
        "The editor remains usable at 320 px and with forced colors; preview scrolling is keyboard accessible."
      ],
      "verification": [
        "Run focused component and store Vitest suites.",
        "Run the Playwright keyboard, blocked-storage, responsive, and axe smoke scenarios.",
        "Run npm test, npm run lint, and npm run build."
      ],
      "dependsOn": [
        "catalog-validation"
      ],
      "visualEvidenceRequired": true
    },
    {
      "id": "runtime-publishing",
      "title": "Harden evaluation, tool integrity, and publication",
      "scope": "Resolve #48-#56. Unconditionally enforce expected evaluation resources; verify pinned module content and available signatures before execution; add managed-identity package access, management-group publication, dry-run, redacted verbose logging, upload verification and input validation; add OIDC Azure end-to-end qualification and cleanup; record PSDscResources support status; automate toolchain update and patch-obsolescence signals; align the PowerShell floor and handle non-en-US evaluation with a tested fix or precise refusal.",
      "targetPaths": [
        "scripts",
        "deploy.ps1",
        "e2e",
        "src/generators",
        "package.json",
        ".github/workflows",
        "docs/OFFICIAL-AUTHORING.md",
        "docs/PERMISSIONS.md",
        "docs/ARCHITECTURE.md",
        "README.md",
        "SECURITY.md"
      ],
      "acceptanceChecks": [
        "Incomplete evaluations fail for every result shape and restored module tampering fails before module code executes.",
        "SAS and managed-identity modes and subscription and management-group scopes are covered, with no automatic role grant.",
        "Dry runs perform no Azure writes, logs contain no credentials, and uploaded bytes are verified before definition publication.",
        "A scheduled OIDC sandbox test proves publish, republish, release guard, and cleanup, and toolchain drift is visible.",
        "PSDscResources, prerelease compiler, compatibility patch, PowerShell floor, and non-en-US behavior have documented tested decisions."
      ],
      "verification": [
        "Run PowerShell runtime contract, nativeCompiler, and nativeRuntime tests on disposable Windows and Linux hosts.",
        "Run the matrix policy check for SAS, identity, and management-group output.",
        "Run the opt-in live Azure sandbox workflow and inspect cleanup artifacts.",
        "Run npm test, npm run lint, and npm run build."
      ],
      "dependsOn": [
        "catalog-validation"
      ],
      "visualEvidenceRequired": false
    },
    {
      "id": "template-safety",
      "title": "Correct dangerous or misleading template semantics",
      "scope": "Resolve #68-#70. Replace literal SSH line checks with evaluation of effective sshd configuration including Include and Match behavior; make ip_forward remediation opt-in or safely guarded and provide rollback guidance; make all high-risk template behavior visible in the editor and docs; qualify CIS terminology with a mapping or rename claims, correct Network Security wording or behavior, state stock-host expectations, and share PowerShell check logic between GetScript and TestScript.",
      "targetPaths": [
        "src/templates",
        "src/components",
        "src/schemas/linux",
        "src/generators/__tests__",
        "e2e/linux",
        "e2e/matrix",
        "docs/TEMPLATES.md",
        "docs/ARCHITECTURE.md",
        "README.md"
      ],
      "acceptanceChecks": [
        "SSH compliance reflects effective included values in both compliant and drifted directions across supported Linux families.",
        "Forwarding and other dangerous remediation requires an explicit informed choice and a documented tested rollback.",
        "CIS claims are mapped or reworded and Network Security semantics and stock-host expectations are accurate.",
        "Template GetScript and TestScript evaluate a shared source for each corrected scripted check."
      ],
      "verification": [
        "Run focused template and generated-script Vitest suites.",
        "Run disposable systemd Linux behavior and remediation tests on Ubuntu, Debian, and Azure Linux.",
        "Run the full export matrix plus npm run lint and npm run build."
      ],
      "dependsOn": [
        "catalog-validation",
        "ui-safety"
      ],
      "visualEvidenceRequired": true
    },
    {
      "id": "repo-ci-foundations",
      "title": "Make documentation, repository, and CI maintenance trustworthy",
      "scope": "Resolve #67 and #71-#75. Derive or check catalog, template, and toolchain documentation; verify main protection and required CI, secret scanning and push protection; add community templates as appropriate; remediate dependency alerts and tune Dependabot; pin actions, browser tooling, and test images; add PSScriptAnalyzer and parse all embedded PowerShell; remove stale scaffold/ignore content; and record/export generator metadata. Keep owner-only settings as explicit verification evidence.",
      "targetPaths": [
        ".github",
        ".gitignore",
        "eslint.config.js",
        "package.json",
        "package-lock.json",
        "src/generators",
        "src/templates",
        "scripts",
        "e2e",
        "docs",
        "README.md",
        "CONTRIBUTING.md",
        "SECURITY.md",
        "FUTURE.md"
      ],
      "acceptanceChecks": [
        "CI fails on documentation drift, runtime high or critical advisories, PowerShell analysis errors, and unapproved mutable supply-chain references.",
        "Repository settings show main is protected and secret scanning and push protection are enabled; owner evidence is captured in the PR.",
        "Dependency, Dependabot, action, browser, image, and cleanup outcomes meet #72-#75.",
        "Generated projects include the current generator version and no unused scaffold or stale ignore material remains."
      ],
      "verification": [
        "Run documentation consistency, dependency audit, PowerShell analysis, script parsing, lint, unit, and build checks.",
        "Verify GitHub ruleset, required status, secret scanning, and push-protection settings via read-only repository APIs.",
        "Run the full Windows/Linux CI matrix after pinning or updating dependencies and tooling."
      ],
      "dependsOn": [
        "ui-safety",
        "runtime-publishing",
        "template-safety"
      ],
      "visualEvidenceRequired": false
    },
    {
      "id": "headless-parameters",
      "title": "Add a headless generator and policy parameters",
      "scope": "Resolve #76-#77 after common contracts are stable. Extract a pure core whose generator accepts runtime and lock contents as inputs; keep thin Vite and Node adapters; add CLI validation, listing, directory and ZIP export with byte-for-byte browser equivalence; use it for matrix export; publish the config schema and generator version; model, validate, import/export, compile-default and expose Machine Configuration parameters in policy generation and generated assignment docs.",
      "targetPaths": [
        "src/generators",
        "src/components",
        "src/schemas",
        "src/store",
        "src/types",
        "src/utils",
        "scripts",
        "e2e/matrix",
        "bin",
        "package.json",
        "package-lock.json",
        ".github/workflows/ci.yml",
        "README.md",
        "FUTURE.md",
        "docs/OFFICIAL-AUTHORING.md"
      ],
      "acceptanceChecks": [
        "Node export and browser download produce byte-equivalent project files and CI uses the CLI for the export matrix.",
        "config.json has a published schema and generator version and invalid hand-edited projects use the shared validator.",
        "A supported property can be marked as a validated parameter and survives UI import and export.",
        "Generated policy definitions contain parameters, defaults agree with compiled values, and assignment examples show overrides."
      ],
      "verification": [
        "Run unit and integration tests for browser and Node adapters, CLI commands, schema, byte equivalence, and parameter validation.",
        "Run the export and policy matrices and inspect parameter presence.",
        "Run npm test, npm run lint, and npm run build."
      ],
      "dependsOn": [
        "catalog-validation",
        "ui-safety",
        "runtime-publishing",
        "repo-ci-foundations"
      ],
      "visualEvidenceRequired": true
    }
  ]
}
```
