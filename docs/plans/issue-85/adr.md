# ADR: In-workflow path routing with a fail-safe required gate

## Context

`.github/workflows/ci.yml` is the only workflow and currently runs all jobs for every pull request. Its job graph begins with build/unit checks, exports the complete project matrix, runs native authoring and browser tests on both Windows and Linux, and runs Windows-specific, Linux-distribution, and Windows behavior suites. `CI Result` is the single documented required check and the deployment prerequisite.

The repository needs to reduce PR latency for docs-only and single-OS changes, but a workflow-level path exclusion would make the required check absent and can leave pull requests pending. Unknown files and failures in change classification must therefore run more coverage, not less. Main deployments and post-deployment live checks must remain unchanged.

## Decision

Add an always-runnable change detector inside the existing workflow. Only `pull_request` events may produce a reduced plan; pushes to `main`, scheduled runs, manual runs, workflow-file changes, shared runtime/generator changes, explicitly forced full runs, and unclassified changes select the full suite.

Use job-level conditions and separate Windows/Linux jobs instead of filtering the workflow trigger. Preserve the `CI Result` display name and its `always()` execution. That job will interpret each dependency result against the detector decision: an expected skip is acceptable, while failure, cancellation, or a missing unexpected result fails the gate.

Treat docs and other non-code files as a lightweight-only category. Provide fail-open change detection, preserve PR concurrency cancellation, add OS-scoped caches keyed from package and toolchain locks, and parallelize only jobs whose actual artifacts and prerequisites permit it. Use the repository's existing action major-version reference convention unless the implementation uncovers a stricter local policy.

## Alternatives considered

### Workflow-level `paths` and `paths-ignore`

Rejected as the primary mechanism because a workflow skipped at the trigger level cannot report the existing required status check. Overlapping inclusion and exclusion rules also make mixed and unknown changes harder to reason about.

### Duplicate docs-only and OS-specific workflows

Rejected because duplicated jobs, summaries, and deployment dependencies would drift and could create competing required checks. A single routing graph keeps the `CI Result` compatibility point and deployment gate explicit.

### One mixed-OS matrix with step-level conditions

Rejected because the job runner can still be allocated even when all relevant steps are skipped. Separate OS jobs provide a real scheduling reduction and make the required gate's expected results explicit.

### Treat every skipped job as a successful result

Rejected because a genuine failure hidden behind a conditional could make the aggregate green. Skips must be successful only when the detector's plan expected them.

## Consequences

- Docs-only PRs start only the detector, any lightweight checks retained by the route, and `CI Result`.
- Windows-only and Linux-only PRs avoid the opposite OS runners while affected OS coverage remains complete.
- Full and fail-safe routes retain all existing jobs and coverage, including deployment and live-site validation.
- Branch protection remains compatible because the `CI Result` name is unchanged; the job's logic becomes more explicit.
- Workflow maintenance gains one classification table and a per-job routing contract. Future paths must either be classified or intentionally fall into the full suite.
- Runtime measurements must come from comparable Actions runs and be documented as approximate, because hosted-runner queueing and external module download times vary.
