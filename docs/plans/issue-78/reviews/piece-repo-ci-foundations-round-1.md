# Piece review: `repo-ci-foundations` (round 1)

## Verdict

Changes are requested. The commit adds useful checks for template/catalog documentation and a production dependency audit, but most of the piece's repository, CI, supply-chain, PowerShell, and generator-provenance requirements remain unimplemented or unverified.

## Review notes

- The new Vitest checks compare template counts and resource-instance tables with source definitions. Generated README toolchain versions now use the lock file. However, the consistency test does not check the hard-coded toolchain claims in `README.md`, `docs/OFFICIAL-AUTHORING.md`, or `docs/ARCHITECTURE.md`.
- The production-only audit is blocking in CI, but a full audit is informational (`continue-on-error`). The current lock still reports 22 vulnerabilities, including high and critical development-tool advisories. Updating `uuid` fixes the known runtime advisory.
- Actions remain pinned to mutable version tags, Playwright is installed at run time outside the lock file, and the Linux Containerfile uses a mutable image tag. There is no PSScriptAnalyzer CI job or generic embedded-PowerShell parser gate.
- The generated project still exports `config.json` without generator metadata, and the runtime's `build.json` does not record builder name, version, or commit. The `.gitignore` cleanup is partial; unused scaffold assets remain tracked.
- Owner-controlled repository protection and secret-scanning settings could not be verified. CI run `50358827307` concluded `action_required` and exposes zero jobs, so it provides no test or matrix evidence for this commit.

```json
{
  "schemaVersion": 2,
  "pieceId": "repo-ci-foundations",
  "round": 1,
  "headSha": "182b4e90bc1a1abf1788875e5e5ad96a28c3ae66",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "fail",
      "evidence": "src/generators/__tests__/documentation.test.ts checks catalog counts and template tables, but not toolchain documentation drift. The full npm audit is non-blocking in .github/workflows/ci.yml, no PowerShell analyzer or embedded-script parsing gate exists, and mutable supply-chain references are not checked."
    },
    {
      "index": 2,
      "status": "fail",
      "evidence": "No owner evidence confirms main protection, required CI, secret scanning, or push protection. The Actions run 50358827307 is action_required with zero jobs. Repository settings could not be verified through the available read-only integration."
    },
    {
      "index": 3,
      "status": "fail",
      "evidence": "Only the uuid runtime dependency was updated and Dependabot groups were added. Development advisories remain; workflow actions use tags, Playwright is installed ad hoc, container images are mutable, PowerShell analysis and embedded parsing are absent, community templates/settings verification are missing, and tracked scaffold assets remain."
    },
    {
      "index": 4,
      "status": "fail",
      "evidence": "src/generators/officialProjectGenerator.ts exports config.json without generator metadata. scripts/McBuilder.psm1 build.json records package and toolchain details but no generator name, version, or commit. The ignore cleanup does not remove unused tracked scaffold files."
    }
  ],
  "findings": [
    {
      "severity": "high",
      "criterionIndex": 1,
      "path": ".github/workflows/ci.yml",
      "line": 35,
      "summary": "The CI dependency audit does not meet the planned advisory gate: the full audit is explicitly allowed to fail, while only production high-severity issues block. There are still high and critical development dependency advisories.",
      "suggestion": "Remediate the outstanding high/critical advisories or document approved exceptions and make the required audit result enforceable in CI."
    },
    {
      "severity": "high",
      "criterionIndex": 1,
      "path": ".github/workflows/ci.yml",
      "line": 27,
      "summary": "The workflow still references actions by mutable release tags, installs Playwright outside package-lock.json, and does not check for unapproved mutable supply-chain references. No PowerShell analysis or generic embedded-script parse job is present.",
      "suggestion": "Pin action references to full commit SHAs, lock and install browser tooling through npm ci, pin or explicitly justify test images/runners, and add CI gates for PowerShell analysis, embedded-script parsing, and mutable references."
    },
    {
      "severity": "high",
      "criterionIndex": 4,
      "path": "src/generators/officialProjectGenerator.ts",
      "line": 35,
      "summary": "Generated projects have no builder provenance. config.json is serialized from configuration and dependencies only; build.json likewise lacks generator name, version, and commit.",
      "suggestion": "Inject the current generator name/version/commit into exported config.json, generated README, and build.json, and test that each export contains the metadata."
    },
    {
      "severity": "high",
      "criterionIndex": 2,
      "path": ".github/workflows/ci.yml",
      "line": 1,
      "summary": "The required owner-controlled protection and secret-scanning evidence is absent. The current CI run requires approval and has zero jobs, so required status and matrix evidence are also unavailable.",
      "suggestion": "Capture read-only evidence that main protection requires CI Result and that secret scanning and push protection are enabled; approve the workflow and retain its resulting Windows/Linux matrix evidence."
    },
    {
      "severity": "medium",
      "criterionIndex": 1,
      "path": "src/generators/__tests__/documentation.test.ts",
      "line": 8,
      "summary": "The new documentation checks cover catalog counts and template rows, but do not validate toolchain references in the user-facing docs. README.md and other docs still contain hard-coded toolchain versions.",
      "suggestion": "Extend the consistency check to derive or validate documented toolchain versions against scripts/toolchain.lock.json."
    },
    {
      "severity": "medium",
      "criterionIndex": 3,
      "path": "src/App.css",
      "line": 1,
      "summary": "The ignore rules were simplified, but unused scaffold assets such as src/App.css, src/assets/hero.png, src/assets/react.svg, src/assets/vite.svg, and public/icons.svg remain tracked. Community issue/PR templates and verified repository settings are also not present.",
      "suggestion": "Remove only confirmed-unused scaffold files, complete the project-specific repository hygiene work, and add community templates as appropriate."
    }
  ]
}
```
