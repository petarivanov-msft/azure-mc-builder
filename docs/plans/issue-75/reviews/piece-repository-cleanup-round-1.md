# Piece review: `repository-cleanup` (round 1)

The implementation removes all five requested scaffold files and limits the code diff to the approved target paths. `.gitignore` and `eslint.config.js` retain the active project concerns while removing the personal-agent and obsolete one-off patterns. Both `npm run lint` and `npm run build` pass at the reviewed head.

Criterion 1 does not pass as written: the tracked plan documentation still contains the exact names of all five removed assets, and the required repository-wide `rg` check therefore reports matches. These are plan records rather than live application references, but the criterion explicitly includes documentation and its verification command does not exclude `docs/plans/`. Because that document is protected by the implementation guardrails, this conflict should be resolved explicitly through the plan/review process before approval.

```json
{
  "schemaVersion": 2,
  "pieceId": "repository-cleanup",
  "round": 1,
  "headSha": "d649d63eefeba755db63a74bc314c383830663f0",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "fail",
      "evidence": "At the reviewed head, git grep finds App.css, hero.png, react.svg, vite.svg, and icons.svg in the tracked plan documentation at docs/plans/issue-75/plan.md:41 and :126-132; no application, HTML, or test references remain."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "The resulting .gitignore and eslint.config.js remove the personal-agent and one-off script entries while retaining logs, dependencies, build output, editor settings, local environment files, and ZIP output."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "At d649d63, npm run lint completed successfully and npm run build completed successfully with Vite after TypeScript compilation."
    }
  ],
  "findings": [
    {
      "severity": "medium",
      "criterionIndex": 1,
      "path": "docs/plans/issue-75/plan.md",
      "line": 126,
      "summary": "Tracked documentation still names every removed scaffold asset, so the criterion's repository-wide reference check fails.",
      "suggestion": "Resolve the protected-plan contradiction explicitly: either remove/generalize the obsolete asset names in an approved plan revision or narrow criterion 1 and its verification command to active application, HTML, test, and non-plan documentation."
    }
  ]
}
```
