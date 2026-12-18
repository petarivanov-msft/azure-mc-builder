#Requires -Version 7.6
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [string]$ProjectPath = $PSScriptRoot,
    [Parameter(Mandatory)][string]$TenantId,
    [Parameter(Mandatory)][string]$SubscriptionId,
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9]{3,24}$')][string]$StorageAccountName,
    [ValidatePattern('^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$')][string]$ContainerName = 'guestconfiguration',
    [ValidateRange(1,6)][int]$SasExpiryDays = 6,
    [ValidatePattern('^[A-Za-z0-9._-]{1,90}$')][string]$ManagementGroupId,
    [string]$ManagedIdentityResourceId,
    [switch]$UseSystemAssignedIdentity,
    [switch]$SkipLogin,
    [switch]$UseAzureCli,
    [switch]$RestoreTools,
    [switch]$AllowReleaseUpgrade,
    [string]$Repository
)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'McBuilder.psm1') -Force
$PSBoundParameters.ProjectPath = $ProjectPath
Publish-McPackage @PSBoundParameters
