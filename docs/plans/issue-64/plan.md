## Problem

Issue #64 identifies ten small UI and state-management inconsistencies. Property controls infer script semantics from names, script typography reaches the wrong Fluent UI slot, browser-native feedback blocks the application flow, ZIP and JSON downloads clean up differently, cloning can create invalid resources, resource badges use weaker validation than export, picker names are unique with the wrong case semantics, the mode tooltip promises automatic remediation that is not generated, page metadata is incomplete, and undo/redo discards a valid selection.

These are related by the editor's configuration model but remain separable fixes. The current store already exposes structured resource errors and the official generator already rejects case-insensitive duplicates and duplicate keys, so the plan should align UI behavior with those rules rather than introduce a second authoring pipeline.

## Goals

- Render string editors from explicit schema presentation metadata, with correct multiline and PowerShell typography.
- Replace blocking native feedback and make ZIP/JSON download cleanup deterministic through one helper.
- Make resource readiness, uniqueness, cloning, and history behavior agree with the same validation and naming rules.
- Align remediation copy and page metadata with the actual source-project workflow and product name.
- Add focused regression coverage for validation, cloning, naming, and selection restoration.

## Non-goals

- Changing DSC generation, supported resource modules, or the official PowerShell authoring runtime.
- Adding new product workflows, settings, dependencies, or browser MOF/policy generation.
- Redesigning the application layout or visual design beyond the controls and feedback required here.
- Changing the persisted `ConfigurationState` shape; optional editor-only schema metadata must remain backward-compatible.
- Treating native Windows/Ubuntu packaging as part of every small UI piece; those checks remain governed by the existing export pipeline.

## Approach

Use an optional schema presentation flag for multiline text and a separate PowerShell format marker. `PropertyPanel` will dispatch on those flags, not property names. Mark only the script fields as PowerShell and the `nxFile.Contents` field as multiline plain text; ordinary descriptions will return to the standard input treatment. Fluent's `textarea` slot receives script font styles so they apply to the native element.

Add a small browser download helper shared by the ZIP and JSON paths. It will append the anchor, trigger the click, and delay object URL/DOM cleanup consistently. The main shell will replace `alert` and `confirm` with Fluent notifications and a controlled confirmation dialog, keeping download/import failures visible and accessible.

Centralize canonical, case-insensitive instance-name availability in the configuration utilities. Use the store's structured validation result for each resource badge, including conditional requirements, enum checks, and schema pattern errors. Cloning will use the shared unique-name generator and will depend on this completed naming rule. It will not append history until the source exists, select the new clone, remove editable key values so the user is prompted to replace them, and refuse intrinsically singleton duplicates that cannot be given another key.

Undo/redo will preserve the current selection only when that resource exists in the restored configuration; otherwise selection returns to `null`. Finally, update the mode explanation and document metadata without changing generated assignment content, which intentionally sets `EnableAutoRemediation = 'false'` and requires an explicit initial remediation task.

## Risks

| Risk | Mitigation |
|---|---|
| A clone-key reset can reintroduce schema defaults during later rendering or export. | Test the persisted clone before validation/export and distinguish fixed singleton keys from keys the user can replace. |
| Resource badges could drift from the validation shown by the shell or accepted by official export. | Consume one structured store validation result for per-resource status and preserve case-insensitive/duplicate-key export guards. |
| Download cleanup can be timing-sensitive across browsers. | Keep one helper for both formats, append the anchor before click, and verify ZIP/JSON paths through browser-level visual/manual evidence. |
| New schema presentation metadata could affect saved JSON. | Keep the metadata on static schema definitions only, not on `ResourceInstance` persistence, and retain existing property defaults. |
| Fluent dialogs/toasts can alter focus or event propagation. | Use controlled open state, explicit destructive/confirm actions, and verify keyboard/focus behavior in the built application. |

```mermaid
flowchart LR
  A[schema-driven property editors]
  B[Fluent feedback and downloads]
  C[shared status and name rules]
  D[safe resource cloning]
  E[undo and redo selection]
  F[mode copy and page metadata]
  C --> D
```

## Pieces

1. **Schema-driven property editors**  
   Extend the property schema with optional editor presentation metadata, mark PowerShell and multiline fields explicitly, and make `PropertyPanel` style the native textarea slot. Descriptions become ordinary inputs while actual scripts remain monospace multiline editors.

2. **Fluent feedback and consistent downloads**  
   Replace native alerts/confirms with Fluent dialog/toast surfaces and route both JSON and ZIP through one anchored-download helper with delayed cleanup.

3. **Shared resource readiness and name rules**  
   Use structured store validation for resource badges and centralize canonical case-insensitive instance-name generation so picker, store validation, and export agree.

4. **Safe resource cloning**  
   Rely on the shared naming helper, validate the source before history mutation, avoid singleton clones with immutable keys, clear editable keys, and select the clone so invalid fields are immediately visible.

5. **Selection-preserving history**  
   Keep the selected resource across undo/redo when it exists in the restored state, otherwise clear selection, with focused store regressions.

6. **Accurate mode copy and metadata**  
   Explain that AuditAndSet requires an explicit initial remediation action rather than promising automatic recurrence, and add product title/description/social metadata to the page.

```json
{
  "schemaVersion": 2,
  "issueNumber": 64,
  "summary": "Polish the editor with schema-driven fields, Fluent feedback, consistent downloads, validation-aligned badges and names, safe cloning, selection-preserving history, and accurate mode/page copy.",
  "goal": "Resolve the ten UI polish defects while keeping persisted configuration and official source-project generation backward-compatible.",
  "nonGoals": [
    "Do not change DSC generation, supported modules, or the PowerShell package/test/publish runtime.",
    "Do not redesign the application layout or add a new authoring workflow.",
    "Do not add browser-side MOF, package, or policy generation.",
    "Do not change the persisted ConfigurationState shape for editor presentation metadata."
  ],
  "constraints": [
    "Use the existing Fluent UI components and avoid new runtime dependencies.",
    "Keep official source-project validation fail-closed and preserve saved configuration import behavior.",
    "Use existing npm test, lint, and production build commands for verification.",
    "Require visual evidence for browser-facing changes."
  ],
  "risks": [
    {
      "risk": "Clearing clone keys may be undone by schema defaults before export.",
      "mitigation": "Test the stored clone and export result, and prohibit cloning immutable singleton key sets."
    },
    {
      "risk": "Resource badge status may still diverge from validation or official export.",
      "mitigation": "Use structured shared validation and retain canonical case-insensitive and duplicate-key checks."
    },
    {
      "risk": "Browser download cleanup may vary by timing and DOM behavior.",
      "mitigation": "Use one helper, attach the anchor before clicking, and delay revocation after download starts."
    },
    {
      "risk": "Schema editor metadata could leak into persisted project JSON.",
      "mitigation": "Keep presentation metadata on static schemas only and keep ResourceInstance unchanged."
    },
    {
      "risk": "Controlled Fluent confirmation and notification surfaces may disrupt focus or event propagation.",
      "mitigation": "Verify keyboard/focus behavior and explicit cancel/confirm actions in browser evidence."
    }
  ],
  "pieces": [
    {
      "id": "schema-driven-editors",
      "title": "Render fields from explicit schema metadata",
      "scope": "Add optional multiline and format presentation metadata to PropertySchema. Mark Script and nxScript fields as PowerShell and nxFile Contents as multiline plain text. Refactor PropertyPanel to use these flags, send monospace styling through the Fluent textarea slot, and leave Description fields on the standard single-line editor. Add schema assertions that prevent a name-based regression.",
      "targetPaths": [
        "src/types/index.ts",
        "src/components/PropertyPanel.tsx",
        "src/schemas/windows/script.ts",
        "src/schemas/linux/nxScript.ts",
        "src/schemas/linux/nxFile.ts",
        "src/generators/__tests__/allResources.test.ts"
      ],
      "acceptanceChecks": [
        "Description properties render as standard inputs for Service, User, Firewall, ScheduledTask, and nxUser.",
        "Script and nxScript fields render as multiline editors with monospace styling on the native textarea.",
        "nxFile Contents remains multiline without implying PowerShell, and rendering no longer branches on a property-name substring.",
        "Existing saved configurations require no migration."
      ],
      "verification": [
        "npx vitest run src/generators/__tests__/allResources.test.ts",
        "npm run lint",
        "npm run build",
        "Capture browser evidence for Description, Script.GetScript, nxScript, and nxFile.Contents."
      ],
      "dependsOn": [],
      "visualEvidenceRequired": true
    },
    {
      "id": "fluent-feedback-downloads",
      "title": "Use Fluent feedback and one download path",
      "scope": "Introduce a reusable browser download helper that appends the anchor, starts the download, and delays object URL cleanup. Use it for both ZIP and JSON exports. Replace the download alert with a Fluent toast or message surface and replace the New action confirm call with a controlled Fluent dialog that preserves cancel behavior.",
      "targetPaths": [
        "src/components/AppLayout.tsx",
        "src/utils/download.ts",
        "src/utils/__tests__/download.test.ts"
      ],
      "acceptanceChecks": [
        "ZIP and JSON downloads both use attached anchors and delayed URL revocation.",
        "A packaging failure appears in Fluent UI, remains testable, and never uses alert.",
        "New requests confirmation only when current resources exist, and Cancel makes no state or history change.",
        "The UI contains no window alert or confirm calls after this piece."
      ],
      "verification": [
        "npx vitest run src/utils/__tests__/download.test.ts",
        "npm run lint",
        "npm run build",
        "Capture browser evidence for cancel/confirm and a simulated download failure."
      ],
      "dependsOn": [],
      "visualEvidenceRequired": true
    },
    {
      "id": "shared-status-names",
      "title": "Align readiness and instance-name uniqueness",
      "scope": "Use the store's structured validation result to determine each ResourceList badge so conditional requirements, enum constraints, and patterns participate in readiness. Add a shared canonical-name helper in configuration utilities, use lowercase comparison in ResourcePicker and store validation, and cover names differing only by case.",
      "targetPaths": [
        "src/components/ResourceList.tsx",
        "src/components/ResourcePicker.tsx",
        "src/store/configStore.ts",
        "src/utils/configuration.ts",
        "src/store/__tests__/configStore.test.ts",
        "src/generators/__tests__/officialProject.test.ts"
      ],
      "acceptanceChecks": [
        "A resource badge is not ready when conditional, enum, required/key, or pattern validation fails.",
        "Picker-generated names avoid existing names case-insensitively and remain valid identifiers.",
        "Store and official validation use the same case-insensitive uniqueness rule.",
        "Focused tests cover case-only collisions and a badge-relevant invalid nxFile/enum/pattern value."
      ],
      "verification": [
        "npx vitest run src/store/__tests__/configStore.test.ts src/generators/__tests__/officialProject.test.ts",
        "npm run lint",
        "npm run build",
        "Capture browser evidence comparing a resource badge with conditional and pattern errors."
      ],
      "dependsOn": [],
      "visualEvidenceRequired": true
    },
    {
      "id": "safe-cloning",
      "title": "Create valid, editable resource clones",
      "scope": "Build on the shared name helper to clone with a unique case-insensitive instance name. Resolve the source before pushHistory, deep-copy non-key properties, clear editable key values, select the clone, and expose its fields for correction. Disable or explain cloning for intrinsically singleton resources whose fixed key cannot be changed, and cover repeated cloning and missing IDs.",
      "targetPaths": [
        "src/components/ResourceList.tsx",
        "src/components/PropertyPanel.tsx",
        "src/store/configStore.ts",
        "src/utils/configuration.ts",
        "src/store/__tests__/configStore.test.ts"
      ],
      "acceptanceChecks": [
        "Repeated clones receive distinct names even with case-only existing-name differences.",
        "Cloning a missing resource is a no-op with no history entry.",
        "A normal clone retains non-key values but does not retain editable key values.",
        "The new clone is selected and its key fields are visibly required until corrected.",
        "Immutable singleton resources cannot create guaranteed duplicate-key clones."
      ],
      "verification": [
        "npx vitest run src/store/__tests__/configStore.test.ts",
        "npm run lint",
        "npm run build",
        "Capture browser evidence for a first clone, second clone, missing-key highlight, and singleton action."
      ],
      "dependsOn": [
        "shared-status-names"
      ],
      "visualEvidenceRequired": true
    },
    {
      "id": "history-selection",
      "title": "Preserve selection through undo and redo",
      "scope": "Capture the current selectedResourceId before undo/redo, preserve it if the restored resource list contains that ID, and otherwise set selection to null. Keep persisted snapshots and coalesced history behavior unchanged, and add regressions for selection restoration and deleted/added resources.",
      "targetPaths": [
        "src/store/configStore.ts",
        "src/store/__tests__/configStore.test.ts"
      ],
      "acceptanceChecks": [
        "Undo and redo retain selection when the selected resource exists in both states.",
        "Selection clears only when the restored state no longer contains the selected resource.",
        "History, localStorage snapshots, and coalescing continue to persist configuration without selection.",
        "Undo/redo with no history remains a no-op."
      ],
      "verification": [
        "npx vitest run src/store/__tests__/configStore.test.ts",
        "npm run lint",
        "npm run build",
        "Capture browser evidence that the same resource remains selected after undo and redo."
      ],
      "dependsOn": [],
      "visualEvidenceRequired": true
    },
    {
      "id": "copy-and-metadata",
      "title": "Align product copy and page metadata",
      "scope": "Update the ConfigHeader mode tooltip to state that AuditAndSet can remediate through an explicit initial remediation task rather than automatically every 15 minutes. Replace the bare repository title in index.html with the product name and add description plus Open Graph/Twitter title and description metadata consistent with the homepage README.",
      "targetPaths": [
        "src/components/ConfigHeader.tsx",
        "index.html"
      ],
      "acceptanceChecks": [
        "Mode help matches the generated EnableAutoRemediation=false and explicit Start-AzPolicyRemediation workflow.",
        "The page title names Azure Machine Configuration Builder.",
        "Meta description and social title/description tags describe the browser-based source-project builder.",
        "README and generated download workflow semantics are unchanged."
      ],
      "verification": [
        "npm run lint",
        "npm run build",
        "Inspect the built document metadata and capture the mode tooltip in browser evidence."
      ],
      "dependsOn": [],
      "visualEvidenceRequired": true
    }
  ]
}
```
