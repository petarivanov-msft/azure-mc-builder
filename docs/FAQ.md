# Frequently Asked Questions

## Building Configurations

### What's the difference between Audit and AuditAndSet?

- **Audit** — checks if the VM matches the desired state and *reports* compliance. It never changes anything.
- **AuditAndSet** — checks compliance *and* can automatically fix drift by applying the desired configuration.

Most customers start with Audit to understand their baseline, then move to AuditAndSet for enforcement.

### Can I author packages on any OS?

Use a qualified Windows or Ubuntu authoring host with the locked toolchain. Matching-OS compilation/evaluation
is covered in native CI; macOS and arbitrary cross-OS combinations are not promised.
Evaluation runs resource code, and remediation changes the host. Use a trusted disposable test machine.

### Do I need to install modules on target VMs?

No. The `New-GuestConfigurationPackage` cmdlet bundles everything into the .zip — the DSC resource module (`PSDscResources` or `nxtools`), the MOF, and the metaconfig. The MC agent extracts and uses what's in the package.

### What's the metaconfig.json file?

The official packager creates it inside the deployable ZIP using Type and Version from the source project's
configuration. It is not a browser-generated input file. Runtime agent settings are not authored here.
Change the project and rebuild/revalidate instead of editing packaged metadata.

### Can I use custom DSC resources?

The editor supports its catalog. Adding other modules requires extending the catalog and toolchain lock and
qualifying their source, packaging and execution; custom-resource import is not currently provided by the UI.

### What does `New-GuestConfigurationPackage` actually do?

It takes your `.mof` file, resolves all referenced DSC modules (e.g. `PSDscResources`, `nxtools`), copies them into a ZIP alongside a `metaconfig.json`, and outputs a ready-to-deploy package. This is the official way to create MC packages.

---

## Linux-Specific

### Why does Linux use nxtools instead of nx?

The `nx` module on PSGallery (v1.0) is **schema-only** — it contains `.schema.mof` files but no PowerShell implementation code (`.psm1`). The actual `nx` resource logic was built into the old OMI/DSC for Linux engine as native C code. The modern MC agent (`gc_worker`) doesn't ship those native providers.

[`nxtools`](https://github.com/Azure/nxtools) (v1.6.0) is the official replacement, built specifically for Machine Configuration. It has full PowerShell class-based DSC resources that the MC agent can execute.

### My Linux config fails with "couldn't find PowerShell DSC resource"

This means the package references `moduleName: nx` instead of `moduleName: nxtools`. Rebuild the configuration using this builder — it generates the correct `nxtools` references automatically.

### What Linux resources are available?

All from the `nxtools` module:

| Resource | Purpose |
|----------|---------|
| `nxFile` | Manage files, directories, symlinks, permissions |
| `nxFileLine` | Ensure specific lines exist in config files |
| `nxFileContentReplace` | Regex-based search and replace in files |
| `nxService` | Check systemd/init service state |
| `nxPackage` | Verify installed packages (apt/yum/dnf) |
| `nxUser` | Manage local user accounts |
| `nxGroup` | Manage local groups and membership |
| `nxScript` | Custom PowerShell-based compliance checks |

---

## Deployment & Compliance

### What Azure policies need to be in place before MC works?

Three things must be assigned at the subscription level:

1. **Deploy MC Extension** — installs the `ConfigurationforWindows` or `ConfigurationforLinux` extension on VMs
2. **Add System-Assigned Managed Identity** — the MC agent needs an identity to authenticate
3. **Your custom policy** — the one created from this builder's output

There's a built-in initiative that covers #1 and #2: *"Deploy prerequisites to enable Guest Configuration policies on virtual machines"* (ID: `12794019-7a00-42cf-95c2-882eed337cc8`).

### How long until compliance results appear?

- **First evaluation:** 5–15 minutes after the assignment is created (the MC agent checks in every ~15 minutes)
- **Subsequent checks:** Every 15 minutes
- **After policy assignment:** Can take up to 30 minutes for the first full cycle (extension install → package download → evaluation → report)

### What's the contentHash in the policy for?

Integrity verification. When the MC agent downloads the package, it computes the SHA256 hash and compares it to the hash in the policy definition. If they don't match, the assignment fails with `GuestConfigurationAssignmentValidationFailed`. Always regenerate the hash when you update a package.

### How do I update an existing policy?

Increment the builder version, download a source project, rebuild, validate and publish. The official generator
sets the URI/hash metadata and deployment parameters. The script upserts the stable policy definition without
deleting assignments. A changed release name requires explicit `-AllowReleaseUpgrade` after reviewing old
corrective guest assignments. Follow the [documented policy lifecycle](https://learn.microsoft.com/azure/governance/machine-configuration/how-to/create-policy-definition#policy-lifecycle).

For fixed configurations, the official cmdlet uses a compliance-only existence condition. `parameterHash` checks policy overrides, not package versions; adding it without parameters is not an update mechanism.

### Why is configurationParameter an object in metadata but an array in the assignment?

These are different contracts: metadata maps policy parameter names to DSC properties, while assignment resources
take name/value overrides. The official generator owns those shapes and can omit optional fields when no overrides
are exposed. Fixed values stay in the compiled MOF; the builder does not duplicate them into policy overrides.

### Why does the deployment SAS expire after six days?

By default, publishing uses Microsoft Entra ID and a user delegation SAS. Re-run deployment before the printed
expiry, without rebuilding the validated package. For long-lived package access, deploy with a managed identity
that has Storage Blob Data Reader on the container; this stores a plain blob URI instead of a SAS in the policy.
Check the saved expiry with `pwsh ./deployment-status.ps1 -WarningDays 2`.
Shared-key-disabled storage works; Shared Key deployment is not supported. See [permissions](PERMISSIONS.md).

### Can I still import older configurations?

Yes. Old JSON and previous project metadata are migrated without losing the saved policy identity. Retired
workflow selectors are discarded. Downloads always contain an authoring project.

### Why does nxFile require Mode, Owner and Group for remediation?

nxtools 1.6.0 calls those setters unconditionally when it creates a missing item. Choose the values explicitly
for AuditAndSet with Ensure=Present. Audit and Ensure=Absent do not gain ownership defaults.

### Does a successful remediation deployment mean the machine is compliant?

No. It confirms deployment of the guest assignment. Check the guest report separately.
The local validation gate also checks the actual Set report: partial creation followed by an exception is a failure,
even when a later Get happens to be compliant.

### Are VM scale sets supported?

Not by these generated policies. They target individual Azure VMs and Arc-enabled servers only; there is no unreachable VMSS deployment branch.

### What are "Reasons" in compliance reports?

Each resource in a MC package can return structured `Reasons` — a code and a human-readable phrase explaining *why* something is non-compliant. For example:

```json
{
  "code": "nxFileLine:nxFileLine:LineNotFound",
  "phrase": "Can't find the expected line 'PermitRootLogin no'."
}
```

This is much more useful than a simple pass/fail — it tells you exactly what's wrong.

---

## Troubleshooting

### `-RestoreTools` fails with "Unable to find repository 'PSGallery'"

PSGallery is not registered on this machine (common when an organization replaces it with an internal feed or mirror). Run
`Get-PSRepository` to see what is registered, then pass it explicitly: `pwsh ./package.ps1 -RestoreTools -Repository <name>`
(or set `MC_REPOSITORY`). The same option is available on `test.ps1` and `deploy.ps1`. Feeds that normalize four-part
versions such as `2.12.0.0` to `2.12.0` are supported.

### Compilation fails with "Could not find the module '<AuditPolicyDsc, 1.4.0.0>'"

Some feeds and mirrors save a module in a folder such as `1.4.0` while its manifest says `1.4.0.0`, and PowerShell cannot find a module whose
folder name differs from its manifest version. The runtime now renames the folder after restoring, so rerun `package.ps1 -RestoreTools`.
If a restore fails with "End of Central Directory record could not be found", the feed returned a truncated package; the runtime retries up to
three times, so rerun the command if it still fails.

### `test.ps1` fails with "Evaluation returned 1 resources; expected at least N"

The Machine Configuration agent could not evaluate the package and returned a single placeholder result. The text after the message ("The Machine Configuration agent reported: ...") is the agent's own reason, for example a missing command, a read-only file system or a service manager that is not supported on that host. Fix that condition on the test host, or choose a host that matches the target (for example a full VM with systemd rather than a minimal container), and run `test.ps1` again.

### `test.ps1` fails with "requires an elevated ... PowerShell session" or "Access is denied" under `C:\ProgramData\GuestConfig`

The Machine Configuration agent writes to `C:\ProgramData\GuestConfig` on Windows (and needs root on Linux). Reopen PowerShell with
**Run as administrator** (or use `sudo pwsh` on Linux) on a trusted test host and rerun `test.ps1 -AcknowledgeExecution`.
### Package creation fails with "Found a dependency on PSDesiredStateConfiguration"

The `GuestConfiguration` module doesn't allow resources from `PSDesiredStateConfiguration`. This builder uses the
pinned `PSDscResources` 2.12.0.0 package for compatibility, but that module is archived and unsupported by its
maintainer; it is not a generally supported drop-in replacement. Review this risk and monitor for a qualified successor.

### Compliance shows "Not started" after 30+ minutes

Check:
1. Is the MC extension installed on the VM? (`Get-AzVMExtension -ResourceGroupName '<rg>' -VMName '<vm>' | Select Name, ProvisioningState`)
2. Does the VM have a system-assigned managed identity? (`(Get-AzVM -ResourceGroupName '<rg>' -Name '<vm>').Identity`)
3. Is the SAS URL still valid and accessible?
4. Check the MC agent logs:
   - **Windows:** `C:\ProgramData\GuestConfig\gc_agent_logs\gc_agent.log`
   - **Linux:** `/var/lib/GuestConfig/gc_agent_logs/gc_agent.log`

### Hash mismatch error

If you see `GuestConfigurationAssignmentValidationFailed`, inspect which package bytes were uploaded.
Rebuild if necessary, revalidate, then publish through `deploy.ps1`. The runtime compares the official generator's
hash to the validated package; do not bypass that check by hand-editing a hash.
