# Issue #77 implementation plan

## Problem

Every resource property currently becomes a literal in `Configuration.ps1`, so one Machine Configuration package can only represent one compiled value per property. The editor's `ConfigurationState` has no parameter collection, JSON import/export drops unknown data, and `New-McPolicy` calls `New-GuestConfigurationPolicy` without a `Parameter` argument. Generated README examples therefore cannot show author-controlled assignment overrides.

This plan is grounded in the issue and in the current repository:

- The browser remains a static authoring and source-project exporter; official DSC and policy generation happen on the user's host (`docs/ARCHITECTURE.md`, `docs/OFFICIAL-AUTHORING.md`).
- Project schema version 2 and `parseConfiguration` own migration and saved-project compatibility (`src/types/index.ts`, `src/utils/configuration.ts`).
- Resource schemas provide the authoritative property type, enum values, and defaults (`src/schemas/index.ts`, `src/schemas/windows/accountPolicy.ts`).
- `PropertyPanel` owns per-property editing, while `configStore` owns history, persistence, import, export, and interactive validation (`src/components/PropertyPanel.tsx`, `src/store/configStore.ts`).
- Official project validation is the final fail-closed boundary before export (`src/generators/officialProjectGenerator.ts`, `src/utils/resourceValidation.ts`).
- `New-McPolicy` must continue to delegate policy shape to the pinned official cmdlet and preserve package-hash verification (`scripts/McBuilder.psm1`).
- The matrix builds, evaluates, and generates policy from real exported projects; `e2e/matrix/policy-check.ps1` is the correct place to assert generated definition parameters.

No `AGENTS.md`, `GLOSSARY.md`, existing ADR, or prior plan template is present in this checkout. There are also no issue comments beyond the issue body.

## Goals

1. Let an author mark an existing scalar resource property as an assignment policy parameter and edit its parameter name, display name, description, and default.
2. Preserve parameters through editor history, local persistence, JSON import/export, templates/config cloning, and downloaded `config.json`.
3. Reject malformed, ambiguous, or unsupported parameters before project export, while keeping older configs without `parameters` importable.
4. Pass validated parameter hashtables to the pinned `New-GuestConfigurationPolicy -Parameter` interface and keep generated default values equal to the compiled property values.
5. Add per-parameter `-PolicyParameterObject` examples to generated README assignment guidance.
6. Prove the official generated definition contains each declared parameter and extend the export matrix with at least one parameterized project.

## Non-goals

- Hand-writing, rewriting, or post-processing official Azure Policy JSON.
- Applying overrides during local package evaluation; assignment overrides are service-applied after policy generation.
- Adding a second export, compile, package, or deployment workflow.
- Parameterizing resource identity, schema metadata, dependencies, project settings, or absent resource properties.
- Supporting parameter value types that the pinned GuestConfiguration 4.12.0 `-Parameter` contract does not accept; this will be established and enforced rather than guessed.
- Creating Azure assignments, role grants, storage, or live-tenant qualification automation.

## Approach

Model parameters as top-level `ConfigurationState.parameters` records. Each record will retain the issue's proposed cmdlet-facing fields (`name`, `displayName`, `description`, `resourceType`, `resourceId`, `resourcePropertyName`, `defaultValue`, `allowedValues`) and refer to the stable editor resource ID plus schema property name. The runtime may project this model into the exact hashtable shape expected by `New-GuestConfigurationPolicy`; it must not mutate generated policy JSON.

The first implementation piece will define the contract and all fail-closed validation. In particular, a parameter must have a valid and unique name, a unique target, an existing supported resource/property, a defined scalar default matching the property's schema and its current compiled value, and allowed values derived from enum schemas when available. Old JSON without `parameters` receives an empty list. Unsupported types, dangling references, duplicate names/targets, and mismatched defaults fail import or official export according to the existing validation boundaries; the implementation must prefer rejecting ambiguity over silently repairing it.

The UI piece can then add an explicit "policy parameter" affordance in `PropertyPanel` and a parameter metadata editor. It must use existing property defaults and schema enum choices, participate in store history, and remove or update references when a resource/property becomes invalid or is removed. Parameterized projects must round-trip through `configStore.exportJSON` / `importJSON` and through ZIP `config.json`.

The policy piece will add `Parameter` to the existing cmdlet splat only when parameters are present. The compiled DSC default remains the package's no-override behavior. The generated definition is still created by the official cmdlet, and the existing content-hash check remains mandatory. README generation will add one concrete override entry per parameter while retaining Arc and auto-remediation assignment parameters.

The qualification piece will add a parameterized matrix variant, extend mock runtime contracts, and inspect the generated definition for each declared parameter and default/metadata shape. Real native matrix execution will continue to verify the package's compile-time defaults. Service-applied override behavior is not locally callable, so qualification must state that limitation rather than simulate policy-agent behavior.

```mermaid
flowchart LR
    A[Parameter model, persistence, validation] --> B[Editor controls and round-trip UX]
    A --> C[Official policy generation and README]
    B --> D[Matrix and runtime qualification]
    C --> D
```

## Risks

1. **The upstream parameter type contract may be narrower than the editor's schema types.** Mitigation: verify it against the pinned GuestConfiguration 4.12.0 command metadata during implementation and reject unsupported types with actionable export and UI validation.
2. **A parameter default can drift from the compiled resource value.** Mitigation: derive the initial default from the resource property, require equality during official validation, and test both edits and imported mismatches.
3. **Resource deletion or cloning can leave stale or ambiguous parameter targets.** Mitigation: centralize parameter cleanup/clone behavior in store actions and cover it with history and persistence tests.
4. **Official cmdlet output shape may vary across optional fields or policy metadata.** Mitigation: assert the relevant stable definition fields through the generated policy, not with brittle whole-document snapshots; continue consuming the cmdlet-returned path.
5. **Local tests cannot apply a policy assignment override.** Mitigation: qualify compile-time defaults with native package evaluation, verify parameter presence in the official definition, and document that override application remains service-owned.
6. **Sensitive or script-valued properties could accidentally become parameters.** Mitigation: limit eligibility to schema-declared supported scalar types and retain existing rejection of credential-like/unsafe values.
7. **Additional parameter metadata could break old saved configurations.** Mitigation: default an absent `parameters` field to `[]`, reject malformed present data, and add old/new round-trip migration tests.

## Pieces

1. **`parameter-model` — Define the parameter contract.** Add a typed parameter model to project state; parse, persist, clone, undo/redo, and export it; implement centralized validation for names, targets, types, defaults, and enum values; and add focused TypeScript tests. This piece deliberately excludes UI and official policy calls.
2. **`parameter-editor` — Add author controls.** Add a per-property policy-parameter toggle/editor in `PropertyPanel`, schema-aware default and enum controls, and clear inline validation. Store edits must coalesce with existing history and survive JSON round-trip and resource removal. Depends on `parameter-model`.
3. **`policy-integration` — Generate policy parameters and assignment guidance.** Convert validated config records into the pinned cmdlet hashtables, pass `-Parameter` only when needed, preserve the content-hash guard, and add per-parameter README examples and mock runtime contract coverage. Depends on `parameter-model`.
4. **`matrix-qualification` — Qualify parameterized official output.** Add a realistic matrix variant, assert each declared parameter in the generated definition, verify metadata/defaults and absence for non-parameterized projects, and keep real package evaluation tied to the compiled default. Depends on `parameter-editor` and `policy-integration`.

```json
{
  "schemaVersion": 2,
  "issueNumber": 77,
  "summary": "Expose selected scalar DSC resource properties as Machine Configuration assignment parameters while preserving fixed compile-time defaults and the official policy-generation pipeline.",
  "goal": "A parameterized project survives editor round-trip, exports a matching policy definition, and produces tested assignment override guidance and CI checks.",
  "nonGoals": [
    "Do not hand-author or rewrite official Azure Policy JSON.",
    "Do not locally simulate service-applied assignment overrides.",
    "Do not add another compile, package, export, or deployment workflow.",
    "Do not create Azure assignments, grants, storage, or live-tenant test infrastructure.",
    "Do not parameterize unsupported or non-property metadata."
  ],
  "constraints": [
    "Keep the browser as a static source-project editor; official tools own MOF and policy generation.",
    "Use GuestConfiguration 4.12.0 and its native Parameter contract; unsupported editor types must fail closed.",
    "Keep old configs without parameters importable and preserve project policy identity.",
    "Parameter defaults must equal the values compiled into Configuration.ps1.",
    "Retain package-hash validation and VMSS/Arc behavior in New-McPolicy.",
    "Use existing npm, Vitest, PowerShell mock-contract, and native matrix commands."
  ],
  "risks": [
    {
      "risk": "The pinned cmdlet's accepted parameter types may be narrower than editor property types.",
      "mitigation": "Inspect the pinned 4.12.0 command metadata during implementation and reject unsupported types explicitly."
    },
    {
      "risk": "A parameter default may drift from the compiled property value.",
      "mitigation": "Derive initial defaults from the property and require exact schema-aware equality at official validation."
    },
    {
      "risk": "Resource edits or deletion may leave dangling parameter targets.",
      "mitigation": "Centralize cleanup and cloning in store actions and cover them with import, history, and deletion tests."
    },
    {
      "risk": "Service-applied override behavior cannot be exercised by local package evaluation.",
      "mitigation": "Qualify the no-override package natively and separately assert official definition parameters in CI."
    }
  ],
  "pieces": [
    {
      "id": "parameter-model",
      "title": "Define parameter model and validation",
      "scope": "Add top-level typed parameter data, backward-compatible parsing, history/persistence/clone/export behavior, and centralized validation for unique names and targets, existing supported scalar properties, matching defaults, and enum allowed values. Do not add UI or policy generation yet.",
      "targetPaths": [
        "src/types/index.ts",
        "src/utils/configuration.ts",
        "src/utils/resourceValidation.ts",
        "src/store/configStore.ts",
        "src/store/__tests__/configStore.test.ts",
        "src/generators/officialProjectGenerator.ts",
        "src/generators/__tests__/officialProject.test.ts",
        "src/generators/__tests__/integration.test.ts"
      ],
      "acceptanceChecks": [
        "Old JSON without parameters imports as an empty parameter collection",
        "Parameterized state survives store actions, local persistence, JSON round-trip, and official config.json export",
        "Malformed names, dangling targets, duplicates, unsupported types, invalid enums, and default mismatches are rejected",
        "Parameter targets follow resource removal and cloning without stale references"
      ],
      "verification": [
        "npx vitest run src/store/__tests__/configStore.test.ts",
        "npx vitest run src/generators/__tests__/officialProject.test.ts src/generators/__tests__/integration.test.ts",
        "npm run build",
        "npm run lint"
      ],
      "dependsOn": [],
      "visualEvidenceRequired": false
    },
    {
      "id": "parameter-editor",
      "title": "Add property parameter editor",
      "scope": "Extend PropertyPanel with a clear per-property policy-parameter affordance and schema-aware metadata/default controls. Use model validation for inline errors, preserve undo/redo and coalesced text edits, and keep unsupported properties disabled with an explanation.",
      "targetPaths": [
        "src/components/PropertyPanel.tsx",
        "src/store/configStore.ts",
        "src/store/__tests__/configStore.test.ts",
        "src/generators/__tests__/integration.test.ts"
      ],
      "acceptanceChecks": [
        "An eligible property can be exposed and its metadata edited in the UI",
        "Enum properties expose allowed values and invalid choices are visible",
        "Unsupported properties cannot be parameterized",
        "Removing a parameter or resource is undoable and persists correctly",
        "Export/import round-trip preserves every user-edited parameter field"
      ],
      "verification": [
        "npx vitest run src/store/__tests__/configStore.test.ts src/generators/__tests__/integration.test.ts",
        "npm run build",
        "npm run lint",
        "Manually exercise enable, edit, undo, remove, export, and import in the browser"
      ],
      "dependsOn": [
        "parameter-model"
      ],
      "visualEvidenceRequired": true
    },
    {
      "id": "policy-integration",
      "title": "Generate policy parameters and guidance",
      "scope": "Project validated configuration parameters into the official cmdlet's hashtable shape, add Parameter to the New-GuestConfigurationPolicy splat only when non-empty, preserve hash and targeting checks, and generate README PolicyParameterObject examples for configured overrides plus existing Arc/remediation parameters.",
      "targetPaths": [
        "scripts/McBuilder.psm1",
        "src/generators/officialProjectGenerator.ts",
        "src/generators/__tests__/officialProject.test.ts",
        "e2e/test-official-runtime.ps1"
      ],
      "acceptanceChecks": [
        "New-McPolicy passes exactly the validated non-empty parameter list to the official cmdlet",
        "Projects without custom parameters retain prior cmdlet invocation behavior",
        "Generated policy content hash remains bound to the validated package",
        "Generated README contains one safe assignment override example for each parameter",
        "Mock runtime contracts cover both parameterized and fixed projects"
      ],
      "verification": [
        "npx vitest run src/generators/__tests__/officialProject.test.ts",
        "npm run lint",
        "npm run build"
      ],
      "dependsOn": [
        "parameter-model"
      ],
      "visualEvidenceRequired": false
    },
    {
      "id": "matrix-qualification",
      "title": "Qualify parameterized official output",
      "scope": "Add at least one realistic parameterized export-matrix project and extend policy-check to assert parameter presence, metadata, allowed values, and defaults in official output while confirming fixed projects remain fixed. Native evaluation checks only the compile-time default; do not claim local override application.",
      "targetPaths": [
        "src/generators/__tests__/exportMatrix.test.ts",
        "e2e/matrix/policy-check.ps1",
        "e2e/matrix/run-matrix.ps1"
      ],
      "acceptanceChecks": [
        "A matrix project exposes representative scalar and enum parameters",
        "Generated definition checks map every config parameter to a policy parameter",
        "Generated defaults and allowed values agree with config and compiled values",
        "Non-parameterized projects do not gain accidental custom parameters",
        "Real package evaluation succeeds with the compile-time default on native CI"
      ],
      "verification": [
        "MC_MATRIX_OUT=./matrix-out npx vitest run src/generators/__tests__/exportMatrix.test.ts",
        "Run e2e/matrix/run-matrix.ps1 for the new variant on a qualified matching-OS elevated host",
        "npm test",
        "npm run lint",
        "npm run build"
      ],
      "dependsOn": [
        "parameter-editor",
        "policy-integration"
      ],
      "visualEvidenceRequired": false
    }
  ]
}
```
