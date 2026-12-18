# Piece review: `parameter-editor` (round 1)

## Summary

The editor adds per-property controls, schema-based eligibility, enum information, and inline model validation. Store tests cover metadata, persistence, history, and JSON round-trips. The implementation comment includes browser evidence and reports passing targeted and full tests, build, and lint; this review did not rerun them.

Three medium defects block approval. Editing metadata can silently change the compiled property in an imported project with a mismatched default. Removing an invalid parameter can leave the global validation and download state stale. The Project preview and its copy action also omit all parameter declarations, so that export path loses the edited fields.

## Acceptance checks

1. **Fail** — Metadata is editable, but editing it can change an existing compiled property value.
2. **Pass** — Enum options and schema allowed values are displayed, with inline validation for invalid defaults and allowed values.
3. **Pass** — Unsupported properties cannot be newly exposed; existing invalid declarations remain removable.
4. **Fail** — Removal is undoable and persisted, but removing an invalid declaration can leave stale errors and a disabled download button.
5. **Fail** — JSON export and ZIP round-trip preserve fields, but copying the Project preview drops the parameters.

```json
{
  "schemaVersion": 2,
  "pieceId": "parameter-editor",
  "round": 1,
  "headSha": "1f4ad40ce64c6f39dcacf60829c71ad9f7a527f3",
  "verdict": "changes_requested",
  "criteriaChecks": [
    {
      "index": 1,
      "status": "fail",
      "evidence": "Editing metadata calls upsertParameter, which overwrites the resource property with the parameter default even when an imported mismatch should remain visible."
    },
    {
      "index": 2,
      "status": "pass",
      "evidence": "PropertyPanel renders schema enum options and allowed values, and displays centralized parameter validation errors inline."
    },
    {
      "index": 3,
      "status": "pass",
      "evidence": "The expose checkbox uses the shared supported-property predicate and explains disabled properties."
    },
    {
      "index": 4,
      "status": "fail",
      "evidence": "Removal persists and is undoable, but AppLayout memoizes validation without parameters, leaving an invalid removed parameter's errors and download state stale."
    },
    {
      "index": 5,
      "status": "fail",
      "evidence": "Store JSON and ZIP preserve fields, but the Project preview constructs its config without parameters and copies an empty collection."
    }
  ],
  "findings": [
    {
      "severity": "medium",
      "criterionIndex": 1,
      "path": "src/components/PropertyPanel.tsx",
      "line": 170,
      "summary": "Editing parameter metadata can silently overwrite the compiled resource property when an imported parameter default does not match it.",
      "suggestion": "Separate metadata-only edits from property/default updates. Preserve the resource value and mismatch validation until the user explicitly changes the property or default."
    },
    {
      "severity": "medium",
      "criterionIndex": 4,
      "path": "src/components/AppLayout.tsx",
      "line": 29,
      "summary": "Removing an invalid parameter does not refresh the global validation or re-enable download because the memo dependencies omit parameters and removal does not replace resources.",
      "suggestion": "Include the parameter collection in the validation memo dependencies and official validation input, and cover removal of an invalid parameter in the UI."
    },
    {
      "severity": "medium",
      "criterionIndex": 5,
      "path": "src/components/OutputPreview.tsx",
      "line": 27,
      "summary": "The Project preview and its copy action generate config.json without the edited parameters, so copying and importing that project loses all declarations.",
      "suggestion": "Pass store parameters to getOfficialProjectFiles and include them in the preview memo dependencies; verify copied output round-trips."
    }
  ]
}
```
