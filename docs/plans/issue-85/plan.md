# Issue 85 plan

## Problem

The repository has one GitHub Actions workflow, `.github/workflows/ci.yml`. Every pull request starts the same long graph: lint/unit/build, project export, native Windows and Ubuntu authoring, Windows project and behavior tests, four Linux distributions, browser download tests on Windows and Linux, and the aggregate `CI Result`. Docs-only changes therefore run native and browser work unnecessarily, while an OS-specific change still waits for the other OS.

The existing `CI Result` job is the single documented required check and posts a PR summary. It currently treats skipped dependencies as failure. Any optimization must preserve that check name and make intentional skips successful without making ordinary failures green.

## Goals

- Inventory the existing jobs, dependencies, and measured durations, then retain before/after evidence in the implementation PR.
- Classify pull-request changes as docs/non-code, Windows, Linux, shared configuration, or unclassified, with unclassified changes running the full suite.
- Skip irrelevant heavy native, e2e, and browser jobs while keeping `CI Result` conclusive.
- Run the full suite for `main`, scheduled runs, manual runs, workflow changes, shared runtime/generator changes, and an explicit full-run override.
- Add cache reuse and remove avoidable serial dependencies without reducing full-suite coverage.
- Document routing rules, evidence expectations, and the full-run override.

## Non-goals

- No application, generator, schema, template, or PowerShell runtime behavior changes.
- No removal of Windows, Linux, native, e2e, browser, or deployment coverage from full runs.
- No macOS support, supply-chain pinning cleanup, branch-protection migration, Dependabot cleanup, or PowerShell static-analysis expansion.

## Approach

Keep filtering inside the workflow rather than putting `paths`/`paths-ignore` on the workflow trigger. A detector job will run for every pull request, classify changed files, and emit `full`, `docs`, `windows`, `linux`, and `heavy` decisions. Pull-request event failures and files that do not match a known group default to `full=true`. Pushes to `main`, schedules, manual dispatch, the `ci-full` label, and workflow changes also select the full suite.

Path groups will distinguish `docs/**` and Markdown/non-code files from OS-specific resources, templates, and e2e scripts. Shared groups include `scripts/**`, generators, store and other shared application code, lock/configuration files, and `.github/workflows/**`. Generic schema/template index files and unknown files must fail safe to a full run.

The required `CI Result` job will continue to run with `if: always()` and retain its existing name. It will fail on failed or cancelled required jobs, but accept skipped jobs only when the detector proves they were intentionally omitted. OS matrix work will be split into Windows and Linux jobs so an irrelevant runner is never started. Existing `concurrency` behavior for PRs is retained: superseded PR runs cancel, while main and deployment runs finish.

Caching will reuse npm's existing setup-node cache and add OS-scoped PowerShell module and Playwright browser caches keyed by the relevant lock files. Jobs that only require the same prerequisite will start in parallel. Deployment remains gated on `CI Result`; post-deployment live verification remains after deployment.

```mermaid
flowchart TD
    A[Detect changes] --> B{Pull request and classified?}
    B -- No or fail safe --> C[Full suite]
    B -- Docs only --> D[Light checks and CI Result]
    B -- Windows --> E[Shared checks + Windows jobs]
    B -- Linux --> F[Shared checks + Linux jobs]
    C --> G[CI Result]
    D --> G
    E --> G
    F --> G
    G --> H[Main deploy and live check]
```

## Risks

- An incomplete matcher could suppress a needed test. Mitigation: use explicit groups plus a catch-all fail-safe, unit-check decision combinations in workflow expressions, and test representative paths for every category.
- A skipped dependency can leave `CI Result` green incorrectly or pending. Mitigation: keep the gate name, use `always()`, evaluate each `needs` result against the expected routing decision, and prove skipped scenarios in test PRs or equivalent dry-run runs.
- Cache reuse can hide missing restore behavior or cross-OS contamination. Mitigation: scope module/browser caches by OS and key them from `package-lock.json` and `scripts/toolchain.lock.json`; verify misses and hits and keep restore steps authoritative.
- Scheduled or manual runs could accidentally inherit PR-only routing. Mitigation: compute full-suite intent before job conditions and make every non-PR event unconditionally full.
- Timing evidence can vary by runner load. Mitigation: record job and wall-clock durations from multiple comparable runs and label them approximate rather than as performance guarantees.

## Pieces

1. **Add fail-safe change detection and baseline inventory**
   - Add a detector to the existing CI workflow, following the repository's current major-version action-reference style.
   - Preserve existing event coverage, add scheduling if absent, and expose decisions for docs, Windows, Linux, shared/full, and unclassified changes.
   - Inventory all current jobs, `needs` edges, required-check behavior, and approximate durations for the implementation PR.

2. **Route OS and heavy jobs through the stable gate**
   - Split OS matrix jobs where necessary so Windows-only and Linux-only changes do not start the opposite host.
   - Gate export, native, e2e, and browser work; keep lightweight and aggregate reporting conclusive for docs-only PRs.
   - Make `CI Result` accept expected skips but fail unexpected, failed, or cancelled results, and preserve deployment ordering.

3. **Add cache reuse and safe parallelism**
   - Preserve setup-node npm caching and add OS-specific module and Playwright caches with lock-derived keys.
   - Wire all PowerShell restore/e2e consumers to the intended cache directory through `MC_MODULE_CACHE` or explicit `-CachePath`.
   - Remove only artificial serial edges; keep artifact and deployment prerequisites intact.

4. **Document and prove filtered scenarios**
   - Document path groups, fail-safe behavior, cache behavior, and the `ci-full` label/manual full-run mechanism in the contributor guide.
   - Validate workflow syntax, decision truth tables, and representative docs-only, Windows-only, Linux-only, shared/workflow, main, manual, and scheduled cases.
   - Record before/after job graphs, approximate durations, and a second-run cache hit in the PR description without weakening tests or coverage.

```json
{
  "schemaVersion": 2,
  "issueNumber": 85,
  "summary": "Introduce fail-safe pull-request change detection, separate Windows and Linux job lanes, preserve the CI Result required gate, add dependency caches, and document and measure the optimized CI graph without changing product behavior.",
  "goal": "Reduce unnecessary PR CI runtime while preserving complete coverage for affected code and every full-suite event.",
  "nonGoals": [
    "Do not change application, generator, schema, template, or PowerShell runtime behavior.",
    "Do not remove Windows or Linux native, e2e, browser, or deployment coverage from full runs.",
    "Do not expand into supply-chain pinning, static analysis, branch protection, Dependabot, or macOS work."
  ],
  "constraints": [
    "Preserve the existing CI Result check name and its role as the single deployment and merge gate.",
    "Keep full coverage for main pushes, schedules, manual runs, shared changes, workflow changes, and unclassified changes.",
    "Use only existing workflow, contributor documentation, and CI-support paths; do not modify product code or separate security concerns.",
    "Keep action references consistent with the repository's existing major-version convention."
  ],
  "risks": [
    {
      "risk": "An incomplete path matcher suppresses a job needed by the changed code.",
      "mitigation": "Use explicit groups, an unclassified catch-all, fail-open defaults, and representative path-decision tests."
    },
    {
      "risk": "A skipped dependency leaves the required CI Result pending or incorrectly succeeds.",
      "mitigation": "Keep CI Result running with if: always() and evaluate each skipped result against the detector's expected plan."
    },
    {
      "risk": "Cache reuse crosses operating systems or masks a restore defect.",
      "mitigation": "Scope cache keys by OS and lock files, keep restore authoritative, and verify a miss followed by a hit."
    },
    {
      "risk": "Runner-load variance makes timing comparisons misleading.",
      "mitigation": "Report approximate job and wall-clock durations from comparable before/after runs, not as guarantees."
    }
  ],
  "pieces": [
    {
      "id": "detect-changes",
      "title": "Add fail-safe change detection and baseline inventory",
      "scope": "In the existing CI workflow, inventory the current jobs and needs graph, record baseline durations in the implementation PR, add pull-request change classification for docs/non-code, Windows, Linux, shared, full, and unclassified paths, and make all non-PR events select the full suite. Preserve current action pinning style and retain existing PR cancellation semantics.",
      "targetPaths": [
        ".github/workflows/ci.yml"
      ],
      "acceptanceChecks": [
        "Detector outputs cover docs/non-code, Windows-specific, Linux-specific, shared, and unclassified groups.",
        "Workflow, runtime, generator, lock/configuration, and unknown files force full=true.",
        "Main pushes, schedules, and workflow_dispatch runs always force the full suite.",
        "PR concurrency retains cancel-in-progress while deployment and main runs are not cancelled.",
        "The implementation PR contains the pre-change job graph and approximate baseline durations."
      ],
      "verification": [
        "Run actionlint on .github/workflows/ci.yml if available.",
        "Exercise or dry-run detector decisions for representative paths in every category.",
        "Inspect the workflow event and concurrency expressions and confirm all non-PR events emit full."
      ],
      "dependsOn": [],
      "visualEvidenceRequired": false
    },
    {
      "id": "route-os-jobs",
      "title": "Route OS and heavy jobs through the stable gate",
      "scope": "Use detector decisions to gate heavy export, native, e2e, and browser jobs and separate mixed-OS matrices when needed so irrelevant runners never start. Docs-only PRs retain a successful lightweight/reporting path. Update CI Result to treat only expected skips as success, fail ordinary failures/cancellations, and keep its name and deployment dependencies unchanged.",
      "targetPaths": [
        ".github/workflows/ci.yml"
      ],
      "acceptanceChecks": [
        "Docs-only PRs skip native Windows/Linux, e2e, and browser jobs and still receive a successful CI Result.",
        "Windows-only and Linux-only PRs run matching jobs and skip the opposite native and browser lanes.",
        "Shared, generator, runtime, lock, workflow, and unclassified changes run every existing full-suite job.",
        "CI Result still runs with if: always(), accepts expected skips, and fails unexpected or unsuccessful needs results.",
        "Deploy and live-check remain gated by successful CI Result on main."
      ],
      "verification": [
        "Run actionlint after all job conditions and needs relationships are updated.",
        "Validate a decision truth table for docs-only, Windows-only, Linux-only, shared, full override, and unclassified changes.",
        "Run or inspect representative PR workflows and confirm no intentionally skipped job leaves a pending required check."
      ],
      "dependsOn": [
        "detect-changes"
      ],
      "visualEvidenceRequired": false
    },
    {
      "id": "cache-parallelize",
      "title": "Add cache reuse and safe parallelism",
      "scope": "Add OS-scoped GitHub Actions caches for PowerShell modules under the configured MC_MODULE_CACHE/.modules location and Playwright browsers, while retaining setup-node npm caching. Derive keys from package-lock.json and scripts/toolchain.lock.json, wire each consumer to the cached path, and remove artificial serial dependencies without bypassing artifact or deployment prerequisites.",
      "targetPaths": [
        ".github/workflows/ci.yml"
      ],
      "acceptanceChecks": [
        "npm caching remains active wherever Node dependencies are installed.",
        "PowerShell cache paths use MC_MODULE_CACHE or the existing restore -CachePath interface and are OS-specific.",
        "Playwright browser caches are OS-specific and do not replace browser/package installation checks.",
        "Cache keys include package-lock.json and toolchain.lock.json as appropriate.",
        "Independent post-build jobs start without unnecessary chaining; artifact and deployment dependencies remain."
      ],
      "verification": [
        "Run actionlint and inspect cache key expressions and restore paths.",
        "Run the workflow twice with an unchanged lock state and verify a cache miss/save followed by a hit.",
        "Run the normal lint, unit-test, and build commands and verify the full suite remains available.",
        "Inspect the resulting job graph for retained artifact and deployment ordering."
      ],
      "dependsOn": [
        "route-os-jobs"
      ],
      "visualEvidenceRequired": false
    },
    {
      "id": "document-verify",
      "title": "Document and prove filtered scenarios",
      "scope": "Update CONTRIBUTING.md with the path groups, fail-safe behavior, intentional skips, ci-full manual override, cache expectations, and how to request a full run. Add the before/after graph, per-category measured durations, and cache-hit evidence to the implementation PR; validate all routing scenarios and that full-suite coverage is unchanged.",
      "targetPaths": [
        "CONTRIBUTING.md"
      ],
      "acceptanceChecks": [
        "Contributor documentation lists docs/non-code, Windows, Linux, shared, workflow, unclassified, and full-run event behavior.",
        "The documentation explains how to force a full run and that CI Result is the required check.",
        "PR evidence contains before/after graphs and approximate durations for docs-only, Windows-only, Linux-only, and shared changes.",
        "A second unchanged run demonstrates each introduced cache can hit.",
        "Actionlint and the repository's lint, tests, build, and available full native/e2e suite pass."
      ],
      "verification": [
        "Run actionlint on .github/workflows/ci.yml if available.",
        "Run npm run lint, npm test, and npm run build.",
        "Verify representative docs, Windows, Linux, shared, workflow, unknown, main, schedule, and manual workflow decisions.",
        "Compare the after job graph and durations with the recorded baseline and verify a second-run cache hit."
      ],
      "dependsOn": [
        "cache-parallelize"
      ],
      "visualEvidenceRequired": false
    }
  ]
}
```
