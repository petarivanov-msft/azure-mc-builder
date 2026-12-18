# Official authoring

The website remains static. It exports an authoring project; no PowerShell, resource code or Azure operation
runs in the browser. This is the only export workflow.

## Pipeline and output

`ConfigurationState -> Configuration.ps1 -> official DSC compiler -> New-GuestConfigurationPackage ->
explicit Get/Test/Set verification -> upload exact ZIP -> New-GuestConfigurationPolicy -> New-AzPolicyDefinition`

The source project includes `config.json`, `Configuration.ps1`, `toolchain.lock.json`, a copy of the shared
`scripts/McBuilder.psm1` runtime, and thin `package.ps1`, `test.ps1`, `deploy.ps1` wrappers.
Compiler output, real package metadata, validation receipts and official policies are created after download.
There is no custom-MOF fallback or ZIP-layout repair in this workflow.

### Pinned upstream compatibility guard

Real native tests exposed a GuestConfiguration 4.12.0 defect: with `IncludeVMSS = $false`, its private
`New-GuestConfigurationPolicySetActionSection` still assigns metadata to `resources[2]`, although the
non-VMSS template has only two resources. Installed 4.5.0, 4.7.0 and 4.11.0 contain the same line.
The runtime applies one declared guard (`if ($IncludeVMSS)`) to that line **only in the isolated cache**.
Both original and patched SHA256 digests are pinned in the toolchain lock; an unexpected module fails closed.
No generated policy JSON is rewritten, and no global module installation is changed. Re-qualify and remove
this guard when a corrected official module is selected.

Evaluation also explicitly rejects `DscConfigurationExecutionFailed` and requires the expected resource IDs.
The worker can return a noncompliant-shaped report after a catastrophic error; that is not valid drift.

Versions are pinned in `scripts/toolchain.lock.json`. Resource versions must match the catalog or export fails.
Az modules are imported at process-global scope so their nested Autorest modules see the pinned Accounts version,
not a newer transitive copy. An incompatible already-loaded Accounts module is rejected; use a fresh process.
Run `package.ps1 -RestoreTools` to explicitly restore from PSGallery into `.modules`. `MC_MODULE_CACHE` can
select a reusable cache. Module installations outside that cache are not upgraded.

The weekly/manual `Toolchain Drift` workflow reports newer published versions and compares pinned and latest
GuestConfiguration source against the compatibility-guard digests and target line. Its summary and artifact are
signals for review only: the workflow never changes the lock or treats a changed upstream source as qualified.

The restore source is selectable: `-Repository <name>` (or `MC_REPOSITORY`) on `package.ps1`, `test.ps1`, `deploy.ps1` and `restore.ps1` names a
registered PowerShell repository, for example an internal feed or mirror. An unregistered repository fails before any download with the list of
registered ones. Module folders are matched by parsed version, so a feed that normalizes `2.12.0.0` to `2.12.0` still satisfies the lock.
After a restore, a version folder whose name differs from the manifest `ModuleVersion` (for example `1.4.0` holding `1.4.0.0`) is renamed to the manifest
version, because PowerShell only discovers a module whose folder name matches exactly. A restore that fails with a truncated or corrupt package is
retried up to three times, after removing the incomplete folder.
GuestConfiguration has a shared worker directory: a file lock serializes operations using the same cache.

Only matching-OS compilation/evaluation is promised: Windows and Ubuntu, not macOS. The native CI jobs
qualify every catalog resource and template, plus one compile-only variant with every catalog property set,
rather than testing a hand-authored MOF as a proxy for compilation. `restore.ps1 -CatalogPath <manifest>`
also compares the catalog with the restored module schemas and fails on missing properties, incompatible
types, or mandatory/enum drift. Intentional UI-only enum and conversion differences are recorded with
reasons in `src/schemas/conformance.ts`; CI still reports module properties the catalog does not expose.

## Verification and safety

`package.ps1` compiles/packages but does not run the configuration. `test.ps1 -AcknowledgeExecution` explicitly
runs package Get/Test code. Even an audit package can contain arbitrary Script resource code; review it first.
Use a trusted matching-OS test host. Test results distinguish expected noncompliance from malformed or failed
resource evaluation, and require a result for every expected resource.
Evaluation requires an elevated shell and the runtime does not silently elevate: Administrator on Windows (the guest agent writes to
`C:\ProgramData\GuestConfig`) and root on Linux. A non-elevated run fails before evaluation with an explicit message and does not write a
validation receipt. The disposable Linux CI job explicitly uses sudo. Windows `AuditPolicySubcategory` uses
localized `auditpol` names and is refused when the Windows system locale is not en-US; use an en-US Windows test
host or omit those resources.

AuditAndSet publication additionally requires `test.ps1 -AcknowledgeExecution -Remediate -DisposableEnvironment`.
That operation changes the current host and must only run in a disposable lab. It performs two remediation
iterations, each followed by a compliance check. The actual Set report must succeed as well as the later Get;
a resource can partially change a machine and then throw, so checking only the resulting state is insufficient.
CI also deletes its harmless marker and verifies drift correction, and reproduces an nxFile partial-creation
failure to prove it cannot receive a successful validation receipt.
Do not remediate broad hardening templates on a developer workstation. CI remediates only the AuditAndSet
projects (the sysctl template and a Windows variant) on disposable runners and containers, and puts the host's
kernel parameters back afterwards.

For `nxFile` in AuditAndSet with Ensure=Present, explicitly choose **Mode, Owner and Group**.
nxtools 1.6.0 invokes all three setters when an item is missing, even though the module schema calls those
properties optional. The builder blocks incomplete remediation configs rather than silently changing ownership
to root. Audit-only and Ensure=Absent configurations do not gain these requirements.

Build records contain SHA256 fingerprints of project metadata, compiler source, lock, compiler wrapper and runtime.
Validation is bound to the exact ZIP, platform and GuestConfiguration version. Changing any build input or package
bytes invalidates publication. These files prevent accidental stale deployment; they are not signed attestations.

No test is counted as native verification when its native-test flag is unset. Normal `npm test` runs mocked
runtime contracts; the **Official Authoring** CI jobs separately enable real compiler/package/evaluation tests.

## Policy and deployment

Official `deploy.ps1` requires TenantId, SubscriptionId and StorageAccountName. It refuses a mismatching Azure
context. The caller must provision storage and roles; the runtime never silently creates an account or grants roles.
It uses Entra ID storage access and no Shared Key fallback. By default, it creates an HTTPS-only read SAS valid
at most six days. For identity-based retrieval, pass `-ManagedIdentityResourceId` (or use
`-UseSystemAssignedIdentity` where applicable); target machines must have that identity attached and authorized
for `Storage Blob Data Reader` on the container. `-ManagementGroupId` publishes the policy definition at a
management group; the explicitly selected subscription is still used for storage operations.
`-WhatIf` previews the validated package, target scope and access mode without making Azure writes.
The optional `-UseAzureCli` reuses an existing CLI login without changing the default subscription. It checks
the account and token tenant/subscription, uses CLI data-plane operations in user-delegation mode, and passes
a short-lived ARM token to the same Az policy-upsert path. Tokens are held in process memory, not printed or persisted.

The policy generator receives a persistent GUID, platform, mode, release version and `IncludeVMSS = $false`.
It uses the cmdlet's returned file path and verifies its content hash against the validated package before upsert.
The runtime downloads the uploaded blob to a temporary file and compares its SHA256 with the validated package
before publishing a definition. Temporary verification files are removed whether verification succeeds or fails.
The user-assigned identity mode writes a plain HTTPS blob URI into the policy; no SAS is generated or stored.
Target identity permissions are never provisioned automatically.

An assignment for Arc targets must explicitly include `IncludeArcMachines = 'true'` (and accept applicable charges).
The generated instructions set `EnableAutoRemediation = 'false'` for AuditAndSet: service-side auto-remediation is
a separate opt-in; the initial remediation task remains explicit. Scope assignments to a test resource group first.
Windows/Linux VMs require the Guest Configuration extension and a managed identity.

## Identity, migration and rollback

Project schema version 2 keeps a policy GUID and ARM definition name separately. Old JSON imports get a GUID
once and retain `MC-<ConfigName>` as the definition name when valid. Existing projects retain identity across
refresh, edits and exports. New configurations and templates create a fresh identity. Saved `workflow` fields
from earlier versions are accepted and discarded; all exports use the shared authoring runtime.

`PSDscResources` 2.12.0.0 is archived and unsupported by its maintainer. The project keeps this exact version
pinned for reproducible builds while no qualified successor has been selected. Its code executes on target
machines; assess the support and security trade-off before using these resources. The editor does not currently
show module support status.

The native compiler exposed invalid properties in the legacy catalog:
`DisallowStartIfOnBatteries` migrates to the inverse `AllowStartIfOnBatteries`, preserving intent.
Credential-typed `User.Password`, `WindowsProcess.Credential`, and
`ScheduledTask.ExecuteAsCredential` values are removed during import with a visible warning, because
plain text cannot safely represent those objects and must not enter a distributable package. Legacy
SecurityOption property names are migrated to the pinned module's `including_secure_RPC` names.

Each package release uses an identifier-safe `<ConfigName>_v<Major>_<Minor>_<Patch>` name. Updating a
definition to a new release name requires explicit `-AllowReleaseUpgrade`: review old guest assignments first
so multiple corrective configurations cannot compete on a target. The runtime does not delete definitions,
assignments or old packages. Retain package bytes and policy snapshots for a reviewed rollback.

SAS renewal republishes the same validated bytes; do not rebuild simply to renew access. A failed policy
operation may leave an uploaded blob, which is safe to inspect and clean up explicitly.
Generated policy JSON contains a read credential; downloaded `.gitignore` excludes `.modules` and `output`.

## References

- [Authoring environment](https://learn.microsoft.com/azure/governance/machine-configuration/how-to/develop-custom-package/1-set-up-authoring-environment)
- [Create package](https://learn.microsoft.com/azure/governance/machine-configuration/how-to/develop-custom-package/2-create-package)
- [Test package](https://learn.microsoft.com/azure/governance/machine-configuration/how-to/develop-custom-package/3-test-package)
- [Create policy](https://learn.microsoft.com/azure/governance/machine-configuration/how-to/create-policy-definition)
