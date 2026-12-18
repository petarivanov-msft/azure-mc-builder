#Requires -Version 7.6
<#
.SYNOPSIS
    Generates the Azure Policy definition for one validated project offline and checks it against the package.
.DESCRIPTION
    Uses the project's own runtime (New-McPolicy with a local package, so no storage account or network), then
    verifies the content hash, the effect for the project's mode, the absence of VM scale set targeting, and that
    the Arc parameter exists exactly when the project includes Arc. With -ExpectRefusal the generation must fail
    with a message matching that pattern instead.
#>
param(
    [Parameter(Mandatory)][string]$Dir,
    [string]$ExpectRefusal = ''
)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $Dir 'McBuilder.psm1') -Force

$generated = $null
try {
    $generated = New-McPolicy -ProjectPath $Dir -ContentUri 'https://example.invalid/package.zip' -UseSystemAssignedIdentity 3>$null
} catch {
    if ($ExpectRefusal -and $_.Exception.Message -match $ExpectRefusal) { Write-Output "refused as expected: $($_.Exception.Message)"; exit 0 }
    Write-Output "policy generation failed: $($_.Exception.Message)"; exit 1
}
if ($ExpectRefusal) { Write-Output "policy was generated but should have been refused (/$ExpectRefusal/)"; exit 1 }

$config = Get-Content -LiteralPath (Join-Path $Dir 'config.json') -Raw | ConvertFrom-Json
$build = Get-Content -LiteralPath (Join-Path $Dir 'output/build.json') -Raw | ConvertFrom-Json
$policy = Get-Content -LiteralPath $generated.Path -Raw | ConvertFrom-Json
$problems = @()
if ($policy.properties.metadata.guestConfiguration.contentHash -cne $build.packageHash) { $problems += 'content hash differs from the validated package' }
$expectedEffect = if ($config.mode -eq 'Audit') { 'auditIfNotExists' } else { 'deployIfNotExists' }
if ($policy.properties.policyRule.then.effect -ne $expectedEffect) { $problems += "effect is $($policy.properties.policyRule.then.effect), expected $expectedEffect" }
if (($policy | ConvertTo-Json -Depth 100) -match 'virtualMachineScaleSets') { $problems += 'policy targets VM scale sets' }
$hasArcParameter = [bool]$policy.properties.parameters.PSObject.Properties['IncludeArcMachines']
if ($hasArcParameter -ne [bool]$config.project.includeArc) { $problems += "IncludeArcMachines parameter present=$hasArcParameter but includeArc=$($config.project.includeArc)" }
if (-not $ExpectRefusal) {
    $identityId = '/subscriptions/00000000-0000-0000-0000-000000000001/resourceGroups/mc-policy-check/providers/Microsoft.ManagedIdentity/userAssignedIdentities/package-reader'
    $managed = New-McPolicy -ProjectPath $Dir -ContentUri 'https://example.invalid/package.zip' `
        -ManagedIdentityResourceId $identityId 3>$null
    $managedJson = Get-Content -LiteralPath $managed.Path -Raw
    if ($managedJson -notmatch [regex]::Escape($identityId)) { $problems += 'policy does not contain the requested managed identity' }
    if ($managedJson -match 'sig=') { $problems += 'managed identity policy contains a SAS token' }
}
if ($problems.Count) { Write-Output ($problems -join '; '); exit 1 }
Write-Output 'ok'
