# Azure Permissions Guide

Everything you need to set up before deploying Machine Configuration packages.

## 1. Register the Resource Provider

The `Microsoft.GuestConfiguration` resource provider must be registered on your subscription. This is a one-time step.

```powershell
Register-AzResourceProvider -ProviderNamespace Microsoft.GuestConfiguration
(Get-AzResourceProvider -ProviderNamespace Microsoft.GuestConfiguration).RegistrationState
```

**Common error if skipped:** `The resource type 'guestConfigurationAssignments' could not be found`

## 2. Required RBAC Roles

### For creating and assigning custom policies

| Role | Scope | Why |
|------|-------|-----|
| **Resource Policy Contributor** | Subscription or Management Group | Create custom policy definitions and assign them |

This role includes:
- `Microsoft.Authorization/policyDefinitions/write` — create custom policies
- `Microsoft.Authorization/policyAssignments/write` — assign policies to scopes
- `Microsoft.Authorization/policyAssignments/delete` — remove assignments

### For uploading packages to blob storage

| Role | Scope | Why |
|------|-------|-----|
| **Storage Blob Data Contributor** | Storage account | Upload .zip packages and generate SAS tokens |

The publisher uses `New-AzStorageContext -UseConnectedAccount` or explicitly selected Azure CLI user-delegation
authentication. `-StorageAccountName` is required and identifies an existing account; no ListKeys call is made.
Container-scoped data access alone does not include the account-level delegation-key operation.

Provision the storage account and permissions separately. The scripts do not create accounts, grant themselves roles,
or support a Shared Key fallback. Tenant and subscription must be explicit.

For package retrieval with a user-assigned managed identity, provision **Storage Blob Data Reader** on the package
container and attach that identity to each target machine. Pass its resource ID using `-ManagedIdentityResourceId`.
The publisher does not grant the role; this mode writes a plain HTTPS blob URI into the policy instead of a SAS.
`-UseSystemAssignedIdentity` is also available when the target assignment identity and storage permissions are
configured for it.

To publish the policy definition at a management group, use `-ManagementGroupId <id>`. The subscription is still
required for storage access and Azure context validation, and the caller needs Resource Policy Contributor at the
selected management-group scope.

The optional weekly/manual Azure publisher qualification workflow uses OIDC and is skipped until these repository
Actions variables are configured: `MC_AZURE_SANDBOX_CLIENT_ID`, `MC_AZURE_SANDBOX_TENANT_ID`,
`MC_AZURE_SANDBOX_SUBSCRIPTION_ID`, and `MC_AZURE_SANDBOX_STORAGE_ACCOUNT`. Configure the federated credential
for this repository and grant only the documented storage and policy permissions; the workflow never creates
roles or stores Azure credentials.

### For the managed identity (auto-handled by built-in policies)

The MC agent on VMs needs a system-assigned managed identity to pull packages and report compliance. The built-in initiative handles this, but if you're setting it up manually:

| Permission | Purpose |
|------------|---------|
| `Microsoft.Authorization/roleAssignments/write` | Assign the managed identity role to VMs |
| `Microsoft.Compute/virtualMachines/write` | Enable system-assigned identity on VMs |

### For testing (creating VMs)

| Role | Scope | Why |
|------|-------|-----|
| **Virtual Machine Contributor** | Resource group | Create and manage test VMs |

## 3. Built-in Policies (Must Be Assigned)

These three policies must be assigned at the subscription or management group level. Without them, the MC agent won't be installed on VMs and compliance won't be evaluated.

### Deploy MC Extension

Automatically installs the Machine Configuration extension on VMs.

| Platform | Policy Name | Policy ID |
|----------|-------------|-----------|
| Windows | Deploy the Windows Guest Configuration extension | `385f5831-96d4-41db-9a3c-cd3af78aaae6` |
| Linux | Deploy the Linux Guest Configuration extension | `331e8ea8-378a-410f-a2e5-ae22f38bb0da` |

```powershell
# Assign Windows MC extension policy
$winDef = Get-AzPolicyDefinition -Id '/providers/Microsoft.Authorization/policyDefinitions/385f5831-96d4-41db-9a3c-cd3af78aaae6'
New-AzPolicyAssignment -Name 'deploy-mc-windows' -PolicyDefinition $winDef `
  -Scope '/subscriptions/<subscription-id>' -Location 'uksouth' -IdentityType 'SystemAssigned'

# Assign Linux MC extension policy
$linDef = Get-AzPolicyDefinition -Id '/providers/Microsoft.Authorization/policyDefinitions/331e8ea8-378a-410f-a2e5-ae22f38bb0da'
New-AzPolicyAssignment -Name 'deploy-mc-linux' -PolicyDefinition $linDef `
  -Scope '/subscriptions/<subscription-id>' -Location 'uksouth' -IdentityType 'SystemAssigned'
```

### Add System-Assigned Managed Identity

Ensures VMs have a system-assigned managed identity (required for the MC agent to authenticate).

| Policy Name | Policy ID |
|-------------|-----------|
| Add system-assigned managed identity | `3cf2ab00-13f1-4d0c-8971-2ac904541a7e` |

```powershell
$idDef = Get-AzPolicyDefinition -Id '/providers/Microsoft.Authorization/policyDefinitions/3cf2ab00-13f1-4d0c-8971-2ac904541a7e'
New-AzPolicyAssignment -Name 'add-system-identity' -PolicyDefinition $idDef `
  -Scope '/subscriptions/<subscription-id>' -Location 'uksouth' -IdentityType 'SystemAssigned'
```

> **Tip:** There's a built-in **initiative** (policy set) that bundles all three: `Deploy prerequisites to enable Guest Configuration policies on virtual machines`. Initiative ID: `12794019-7a00-42cf-95c2-882eed337cc8`. Assigning this one initiative covers everything.

```powershell
# Assign the initiative (recommended — covers all three)
$initiative = Get-AzPolicySetDefinition -Id '/providers/Microsoft.Authorization/policySetDefinitions/12794019-7a00-42cf-95c2-882eed337cc8'
New-AzPolicyAssignment -Name 'mc-prerequisites' -PolicySetDefinition $initiative `
  -Scope '/subscriptions/<subscription-id>' -Location 'uksouth' -IdentityType 'SystemAssigned'
```

## 4. Storage Account Setup

You need a storage account to host your MC packages. The MC agent downloads packages via HTTPS (SAS token or managed identity). The container can stay private — the SAS token provides read access.

```powershell
# Create resource group and storage account
New-AzResourceGroup -Name 'MC-Packages' -Location 'uksouth'
New-AzStorageAccount -ResourceGroupName 'MC-Packages' -Name 'mcpackagesstore' -Location 'uksouth' -SkuName 'Standard_LRS'
$ctx = New-AzStorageContext -StorageAccountName 'mcpackagesstore' -UseConnectedAccount

# Create a container for packages
New-AzStorageContainer -Name 'guestconfiguration' -Context $ctx

# Upload a package
Set-AzStorageBlobContent -Container 'guestconfiguration' -File '.\output\MyConfig.zip' -Blob 'MyConfig.zip' -Context $ctx

# Generate an HTTPS-only, read-only user delegation SAS (renew before 6 days)
$uri = New-AzStorageBlobSASToken -Container 'guestconfiguration' -Blob 'MyConfig.zip' `
  -Permission r -Protocol HttpsOnly -StartTime (Get-Date).AddMinutes(-5) -ExpiryTime (Get-Date).AddDays(6) -Context $ctx -FullUri
```

Re-run deployment before expiry to update the policy URL using the same validated package bytes.
`-SasExpiryDays` accepts one to six days; storage-account expiration policies may impose stricter limits.

## 5. Complete Setup Checklist

```
[ ] Microsoft.GuestConfiguration resource provider registered
[ ] Resource Policy Contributor role assigned (subscription scope)
[ ] Storage Blob Data Contributor role assigned (storage account)
[ ] Built-in MC prerequisites initiative assigned
[ ] Storage account and container created
[ ] Source compiled and the exact package validated on a trusted matching-OS host
[ ] Package uploaded with SAS URL generated
[ ] Policy definition created with contentUri and contentHash
[ ] Policy assigned to target scope
```

## 6. Common Errors

| Error | Cause | Fix |
|-------|-------|-----|
| `The resource type 'guestConfigurationAssignments' could not be found` | Resource provider not registered | `Register-AzResourceProvider -ProviderNamespace Microsoft.GuestConfiguration` |
| `GuestConfigurationAssignmentValidationFailed` | Hash mismatch between policy and package | Rebuild, validate and publish the same bytes; do not hand-edit a hash to bypass validation |
| `couldn't find PowerShell DSC resource with moduleName:nx` | Using the legacy `nx` module instead of `nxtools` | Rebuild package with `nxtools` module (this builder handles it) |
| `Extension 'AzurePolicyforLinux' not found` | MC extension not deployed | Assign the MC prerequisites initiative |
| Compliance stuck at "Not started" | MC extension not installed or identity missing | Check VM extensions and managed identity |
| Results remain pending | Initial processing or an execution/access issue | Distinguish policy deployment from guest-level results; inspect the report and agent logs rather than assume it is normal |
