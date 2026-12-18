# ADR: Model Machine Configuration parameters as project property references

## Context

Issue #77 needs one package and policy definition to support reviewed assignment-time values. The repository currently compiles resource values directly into the MOF, has no parameter metadata in `ConfigurationState`, and does not pass `-Parameter` to `New-GuestConfigurationPolicy`.

The established architecture is important:

- The React application is a static source-project editor; it does not compile MOF or manufacture final policy JSON.
- Official authoring delegates packaging and policy generation to Microsoft tooling.
- `config.json` is the editable source of truth and must remain importable across project versions.
- Resource schemas are the source of truth for property names, types, defaults, and enums.
- Official project validation is the fail-closed boundary before download.
- Policy publication verifies the generated definition's package hash.

The pinned GuestConfiguration 4.12.0 cmdlet exposes a `Parameter` input and expects hashtables whose keys include name/display metadata, resource type and identity, target property, and default/allowed values. The exact runtime-supported value types must be checked against that pinned module during implementation rather than inferred from the editor's full type union.

## Decision

Store parameters as a top-level, typed `ConfigurationState.parameters` array. Each parameter references an existing `ResourceInstance.id` and schema property, while also carrying the cmdlet-facing `name`, `displayName`, `description`, `resourceType`, `resourcePropertyName`, `defaultValue`, and optional `allowedValues` values needed for export.

Use the resource schema and current property value as the authority:

1. A parameter can target only an existing supported scalar property.
2. Parameter names are unique, and a property has at most one parameter.
3. The parameter default must match the value compiled into `Configuration.ps1`.
4. Enum parameters derive their allowed values from the resource schema.
5. Missing `parameters` on older JSON means `[]`; malformed present data is rejected.
6. Official project validation repeats the invariants that interactive validation reports.

Keep the compiled value as the no-override behavior. `New-McPolicy` will pass a projected list to the official cmdlet's `Parameter` argument, but it will not edit generated policy documents. The cmdlet remains responsible for policy parameter metadata and assignment metadata shapes. Generated README examples will show explicit `-PolicyParameterObject` entries alongside existing Arc and remediation entries.

Package evaluation continues to test the compiled default. Assignment override application remains owned by the Azure service and is verified structurally through the official generated definition rather than simulated locally.

## Alternatives

### Store parameter metadata directly on each resource property

This would make the UI lookup convenient, but it would mix user property values with policy-specific metadata, complicate migration and cloning, and no longer mirror the official cmdlet's top-level parameter list. It is also harder to validate unique policy parameter names across all resources.

### Replace fixed property values with placeholder parameters in generated DSC

The package compiler evaluates source at build time, and the browser/runtime pipeline has no stage in which a policy assignment override is available. Changing compiled DSC to unresolved placeholders would break native package evaluation and duplicate functionality owned by Machine Configuration.

### Generate or patch policy JSON in the builder

This would avoid a cmdlet parameter call but violates the repository's official-authoring boundary and would couple the project to undocumented output details. It would also bypass the pinned toolchain's behavior and make upgrades fragile.

### Parameterize every supported property automatically

Automatic exposure would greatly expand policy surfaces, including values an author did not intend to vary, and could make required identity/key values assignment-dependent. Explicit author opt-in is safer and matches the issue's UI proposal.

## Consequences

### Positive

- One package and definition can support reviewed assignment variants without a separate build/SAS lifecycle.
- Existing no-parameter projects keep their current compiled/default behavior.
- The policy parameter contract is validated before export and represented in portable `config.json`.
- Official tooling remains the owner of policy JSON, package metadata, and assignment shapes.
- CI can verify that the generated definition matches the editor's declaration.

### Trade-offs

- The project model and editor UI gain cross-resource metadata and lifecycle rules.
- Only the intersection of editor property types and the pinned cmdlet's supported parameter types can be exposed.
- Resource deletion, cloning, and property migration need explicit parameter-reference handling.
- Service-side override evaluation is not reproduced by local package tests; qualification must combine native default evaluation with structural policy verification.
- Changing a parameter name or allowed values changes the policy definition surface and requires normal reviewed publication and version management.
