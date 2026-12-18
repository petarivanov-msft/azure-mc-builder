# ADR: Sequence the issue 78 backlog around verified trust boundaries

## Context

Issue 78 collects 34 findings from a review of `main` at `7f5311f`. They span the resource catalog, React editor, shared PowerShell runtime, security templates, native and browser tests, CI, repository controls, dependencies, documentation, headless generation, and Machine Configuration parameters. The child issues contain detailed acceptance criteria and show several actual failures, so treating the tracker as a documentation-only task would leave the original risk unresolved.

The repository's architecture requires one authoring pipeline: the browser edits configuration state, generators build a source project, and the shared official PowerShell tooling compiles, evaluates, packages, and publishes it. `docs/ARCHITECTURE.md` explicitly rejects parallel MOF compilers, policy templates, and packaging implementations. `CONTRIBUTING.md` and CI already distinguish fast unit checks from real Windows and systemd Linux qualification.

No `AGENTS.md`, `GLOSSARY.md`, or prior ADR is present. Issue 78 has no additional comments. Current PR 79 is a draft, and the planning task is constrained to these two planning files before implementation begins.

Some backlog requirements cannot be completed by repository content alone. Branch protection and secret-scanning settings require owner permissions; live publishing requires an OIDC-federated, disposable Azure sandbox. Their verification must remain part of delivery without putting credentials or tenant configuration into the pull request.

## Decision

Implement the backlog in six dependency-ordered pieces within this pull request, each assigned to a separate Copilot session and reviewed independently:

1. Correct the catalog and establish one validator.
2. Repair the editor and create UI, browser, and accessibility regression coverage.
3. Harden native evaluation, restored content, and publication, including opt-in Azure qualification.
4. Correct dangerous or misleading template semantics.
5. Align documentation, repository controls, dependency hygiene, and CI supply-chain gates.
6. Extract headless generation and add policy parameters on the qualified shared pipeline.

The first five pieces follow the risk ordering in issue 78: first remove reproducible breakage, then make safety gates and regression evidence trustworthy, and finally address broader maintenance and roadmap work. The final piece depends on all relevant contracts because a CLI and assignment parameters would otherwise duplicate uncorrected validation or publishing behavior.

Implementation sessions must preserve the single-pipeline architecture, use pure shared modules rather than copying rules, and choose verification that matches the boundary:

- catalog claims are checked against restored modules and compiled variants;
- UI and accessibility claims use component and browser evidence;
- evaluation and remediation use disposable native hosts;
- publishing and cleanup use a non-required, OIDC-backed Azure sandbox workflow;
- repository security and protection use read-only owner verification.

External owner actions are acceptance prerequisites, not reasons to bypass controls or encode secrets. The supported baseline remains the pinned official toolchain until the child issue's explicit support decision and qualification show a safe migration.

## Alternatives

### Implement each of the 34 issues in an independent pull request

This provides the smallest reviews, but it is outside the stated same-pull-request Software Factory plan and would delay consumers waiting for coupled foundations such as shared validation, UI testing, and runtime safety. It also increases reconciliation work across the catalog, generated projects, and tests. The six pieces retain independently reviewable boundaries while sharing one integration result.

### Implement all P1 and P2 work as one session

This would be faster to schedule but would combine unrelated browser, PowerShell, Azure, security, and repository changes. Failures would be difficult to attribute, and owner-controlled prerequisites could block code review of unrelated fixes. The chosen split isolates these trust boundaries.

### Limit issue 78 to triage and defer all implementation

This is the least risky immediate change, but it conflicts with closing the tracker and leaves known reproducible failures and unsafe publication gaps unchanged. The child issues remain the acceptance criteria for the six implementation pieces.

### Build a new CLI compiler or policy implementation

This could avoid Vite coupling quickly, but it would violate the established architecture, duplicate official behavior, and increase upgrade and security risk. The plan instead extracts the existing source-project logic while keeping official tools responsible for native artifacts and policy output.

## Consequences

### Positive

- Fixes with shared dependencies land before the regression gates that rely on them.
- Every risk class gains an appropriate validation boundary instead of only unit-test coverage.
- The backlog remains traceable: every issue 44-77 belongs to one of six scopes and each piece names verification.
- The browser remains supported while pure TypeScript code enables reliable headless workflows.
- Publishing retains explicit SAS fallback while adding safer managed-identity and scope options.

### Negative or requiring attention

- All six pieces are broader than a typical bug fix and require coordinated review and durable CI capacity.
- Native and live-Azure qualification introduces slower and infrastructure-dependent checks; fork PRs must not depend on them.
- Enforcing content hashes, signatures, pins, accessibility, documentation, and PowerShell analysis may expose pre-existing debt that blocks a piece until corrected.
- Owner intervention is still required for repository settings, Azure federation, sandbox permissions, and any enabling of merge requirements.
- Pinned `PSDscResources` remains a documented risk until its module strategy is separately qualified; this ADR does not claim that archiving the module makes it safe.

