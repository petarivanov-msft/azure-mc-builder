import JSZip from 'jszip';
import type { ConfigurationState } from '../types';
import { schemasByName } from '../schemas';
import { withResourceDefaults } from '../utils/configuration';
import { generatePs1 } from './ps1Generator';
import { assertValidConfiguration } from '../utils/resourceValidation';
import runtime from '../../scripts/McBuilder.psm1?raw';
import compiler from '../../scripts/compile.ps1?raw';
import packager from '../../scripts/package.ps1?raw';
import tester from '../../scripts/test.ps1?raw';
import deployer from '../../scripts/deploy.ps1?raw';
import deploymentStatus from '../../scripts/deployment-status.ps1?raw';
import lock from '../../scripts/toolchain.lock.json';

export function validateOfficialConfig(config: ConfigurationState): void {
  const normalized = {
    ...config,
    resources: config.resources.map(resource => withResourceDefaults(resource)),
  };
  assertValidConfiguration(normalized, { requireProject: true });
}

export function getOfficialProjectFiles(input: ConfigurationState): Record<string, string> {
  const config = { ...input, resources: input.resources.map(resource => withResourceDefaults(resource)),
    project: input.project && { schemaVersion: input.project.schemaVersion, policyId: input.project.policyId,
      definitionName: input.project.definitionName, includeArc: input.project.includeArc } };
  validateOfficialConfig(config);
  const releaseName = `${config.configName}_v${config.version.replaceAll('.', '_')}`;
  const dependencies = [...new Map(config.resources.map(r => {
    const schema = schemasByName[r.schemaName];
    const expected = Object.entries(lock.resources[config.platform]).find(([name]) => name === schema.moduleName)?.[1];
    if (expected !== schema.moduleVersion) throw new Error(`Resource/toolchain version mismatch for ${schema.moduleName}.`);
    return [schema.moduleName, { name: schema.moduleName, version: schema.moduleVersion }];
  })).values()];
  return {
    'config.json': JSON.stringify({ ...config, dependencies }, null, 2),
    'toolchain.lock.json': JSON.stringify(lock, null, 2),
    'Configuration.ps1': generatePs1({ ...config, configName: releaseName }),
    'McBuilder.psm1': runtime,
    'compile.ps1': compiler,
    'package.ps1': packager,
    'test.ps1': tester,
    'deploy.ps1': deployer,
    'deployment-status.ps1': deploymentStatus,
    'README.md': generateOfficialReadme(config),
    '.gitignore': '.modules/\noutput/\n*.zip\n',
  };
}

export async function generateOfficialProject(config: ConfigurationState): Promise<Blob> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(getOfficialProjectFiles(config))) zip.file(name, content);
  return zip.generateAsync({ type: 'blob' });
}

function generateOfficialReadme(config: ConfigurationState): string {
  const id = config.project!.definitionName;
  return `# ${config.configName} - Machine Configuration source project

This is source, not a deployable Machine Configuration package. Keep config.json for importing back into the editor.
The exact same runtime is used by the browser export, repository wrappers and CI.

## 1. Build (does not configure this computer)

Use PowerShell 7.6+ on a qualified Windows or Ubuntu authoring host, not Windows PowerShell 5.1 or macOS.
Compilation of every resource is qualified in CI on its own OS; cross-OS compilation is not promised.
The lock selects GuestConfiguration ${lock.guestConfiguration} and PSDesiredStateConfiguration ${lock.compiler.Windows} (Windows) / ${lock.compiler.Linux} (Linux).
The isolated cache applies a hash-pinned one-line guard for an upstream non-VMSS policy generation defect;
it does not rewrite generated policy JSON or change global modules.

\`\`\`powershell
pwsh ./package.ps1 -RestoreTools
# PSGallery not registered, or you use an internal feed or mirror? Run Get-PSRepository and name a registered one:
# pwsh ./package.ps1 -RestoreTools -Repository '<registered-repository-name>'
\`\`\`

This explicitly restores exact modules from PSGallery into .modules (or MC_MODULE_CACHE), compiles Configuration.ps1,
and runs New-GuestConfigurationPackage. No handwritten MOF or ZIP-layout repair is used.
If PSGallery is not registered or your organization uses an internal feed or mirror, add -Repository <name> (or set MC_REPOSITORY);
the same option applies to test.ps1 and deploy.ps1.
Never run package operations concurrently using the same module cache; the shared runtime locks it.
Do not edit generated metaconfig or policy formats. Change the source and rebuild.

## 2. Validate the exact package

Review source and resource modules first: Get/Test can execute arbitrary code.
Run on a trusted **${config.platform}** test host. Copy the complete project and output directory if testing elsewhere.
Evaluation needs an explicitly elevated shell: **Run as administrator** on Windows (the guest agent writes to C:\\ProgramData\\GuestConfig) or root on Linux.
Windows AuditPolicySubcategory evaluation depends on localized auditpol names. Evaluation of these resources
is refused unless the Windows system locale is en-US; use an en-US Windows test host or remove those resources.
The module cache is not part of the project input hash and can be restored on that host.

\`\`\`powershell
# Run from an elevated shell (Run as administrator on Windows, sudo on Linux)
pwsh ./test.ps1 -RestoreTools -AcknowledgeExecution${config.mode === 'AuditAndSet' ? ' -Remediate -DisposableEnvironment' : ''}
# Internal feed or mirror: add -Repository '<registered-repository-name>'
\`\`\`

${config.mode === 'AuditAndSet' ? '**This modifies the test host. Use only a disposable machine.** Both remediation iterations must become compliant before publication.' : 'Noncompliance from expected drift is valid. Execution errors and missing resource results are not.'}
Validation is tied to the package hash, platform and toolchain. Editing source, metadata, runtime, or package bytes
requires rebuilding and testing again. Receipts prevent accidental stale publication; they are not security attestations.

## 3. Publish a definition (does not assign or remediate)

Provision private blob storage yourself. The publisher needs Storage Blob Data Contributor at account scope and
Resource Policy Contributor at the selected subscription or management-group scope. No account keys are listed,
roles granted, or storage accounts created.

\`\`\`powershell
pwsh ./deploy.ps1 -RestoreTools -TenantId 'Your-Tenant-ID' -SubscriptionId 'Your-Subscription-ID' -StorageAccountName 'yourstorage'
# Internal feed or mirror: add -Repository '<registered-repository-name>'
\`\`\`

Publishing uploads the tested bytes, downloads and verifies the uploaded SHA256, runs New-GuestConfigurationPolicy,
and upserts definition **${id}**. The default HTTPS-only read SAS expires in six days; renew by rerunning deploy,
not package. Use -WhatIf to preview the operation without Azure writes.
For long-lived access, use -ManagedIdentityResourceId with a user-assigned identity that has Storage Blob Data Reader
on the package container and is attached to target machines; the generated definition contains no SAS credential.
Alternatively use -UseSystemAssignedIdentity where that identity and storage permissions are configured.
Pass -ManagementGroupId to publish the definition at management-group scope; the subscription remains required for storage.
Check SAS lifetime before it expires with \`pwsh ./deployment-status.ps1 -WarningDays 2\`.
Use -SkipLogin only after selecting the exact tenant/subscription. The runtime refuses a different Azure context.
If already signed in with Azure CLI, -UseAzureCli explicitly reuses that login for storage and obtains a
short-lived ARM token for the shared Az policy-upsert path. It never changes the CLI default subscription.
In SAS mode, generated policy JSON contains a read credential: do not commit or publish the output directory.
The pinned PSDscResources 2.12.0.0 module is archived and unsupported by its maintainer. It remains pinned for
reproducibility; its resources execute on target machines, so review their limitations and monitor for a qualified successor.
The editor does not yet display per-module support badges.

## 4. Explicitly assign in a reviewed scope

\`\`\`powershell
$scope = '/subscriptions/Your-Subscription-ID/resourceGroups/Your-Test-Resource-Group'
$definition = Get-AzPolicyDefinition -Name '${id}'
$parameters = @{${config.project!.includeArc ? " IncludeArcMachines = 'true';" : ''}${config.mode === 'AuditAndSet' ? " EnableAutoRemediation = 'false';" : ''} }
${config.mode === 'AuditAndSet'
    ? `$assignment = New-AzPolicyAssignment -Name 'YourAssignmentName' -PolicyDefinition $definition -Scope $scope -Location 'Your-Region' -IdentityType SystemAssigned -PolicyParameterObject $parameters
New-AzRoleAssignment -ObjectId $assignment.Identity.PrincipalId -RoleDefinitionId '088ab73d-1256-47ae-bea9-9de8e7131f31' -Scope $scope
# Wait for identity/RBAC propagation; explicitly start first remediation for existing resources:
Start-AzPolicyRemediation -Name 'YourRemediationName' -PolicyAssignmentId $assignment.Id -Scope $scope -ResourceDiscoveryMode ReEvaluateCompliance`
    : `New-AzPolicyAssignment -Name 'YourAssignmentName' -PolicyDefinition $definition -Scope $scope -PolicyParameterObject $parameters`}
\`\`\`

VMs need the Machine Configuration extension and managed identity prerequisites.
Arc inclusion is explicit and may incur charges. VM scale sets are excluded.
GuestConfiguration ${lock.guestConfiguration} auto-remediation is a separate opt-in; false preserves the explicit first-remediation workflow.

## Updates and rollback

Policy identity survives export/import and refresh. New/template projects receive new identities.
Each package release uses a versioned name. Changing that name can leave an older guest assignment on a target:
review and retire old corrective assignments before explicitly deploying with -AllowReleaseUpgrade.
The runtime never deletes assignments or definitions. Keep old package bytes and policy snapshots for reviewed rollback.
Validate on your target machines before broadening the assignment scope. Older editor JSON can still be imported;
retired workflow selections are discarded without changing the saved policy identity.

## Microsoft references

- https://learn.microsoft.com/azure/governance/machine-configuration/how-to/develop-custom-package/1-set-up-authoring-environment
- https://learn.microsoft.com/azure/governance/machine-configuration/how-to/develop-custom-package/2-create-package
- https://learn.microsoft.com/azure/governance/machine-configuration/how-to/develop-custom-package/3-test-package
- https://learn.microsoft.com/azure/governance/machine-configuration/how-to/create-policy-definition
`;
}
