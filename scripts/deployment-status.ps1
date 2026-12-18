#Requires -Version 7.6
[CmdletBinding()]
param(
    [string]$ProjectPath = $PSScriptRoot,
    [ValidateRange(1,30)][int]$WarningDays = 2
)
$ErrorActionPreference = 'Stop'
$deploymentPath = Join-Path (Join-Path $ProjectPath 'output') 'deployment.json'
if (-not (Test-Path -LiteralPath $deploymentPath -PathType Leaf)) {
    throw "No deployment receipt found at '$deploymentPath'. Run deploy.ps1 first."
}
$deployment = Get-Content -LiteralPath $deploymentPath -Raw | ConvertFrom-Json
if (-not $deployment.sasExpiresAt) {
    $status = [pscustomobject]@{
        status = 'NoExpiry'
        packageAccess = $deployment.packageAccess
        definitionId = $deployment.definitionId
        message = 'This deployment does not record an expiring SAS credential.'
    }
    Write-Output ($status | ConvertTo-Json -Compress)
    return
}
$expiry = [datetimeoffset]::MinValue
if (-not [datetimeoffset]::TryParse([string]$deployment.sasExpiresAt, [ref]$expiry)) {
    throw 'The deployment receipt contains an invalid SAS expiry timestamp.'
}
$remaining = $expiry - [datetimeoffset]::UtcNow
if ($remaining.TotalSeconds -le 0) {
    $status = 'Expired'
    Write-Warning "The package SAS expired at $($expiry.ToString('o')). Redeploy the same validated package."
} elseif ($remaining.TotalDays -le $WarningDays) {
    $status = 'Expiring'
    Write-Warning "The package SAS expires at $($expiry.ToString('o')) (within $WarningDays day(s)). Redeploy the same validated package."
} else {
    $status = 'Valid'
}
$statusReport = [pscustomobject]@{
    status = $status
    packageAccess = $deployment.packageAccess
    definitionId = $deployment.definitionId
    sasExpiresAt = $expiry.ToString('o')
    remainingDays = [math]::Round($remaining.TotalDays, 2)
}
Write-Output ($statusReport | ConvertTo-Json -Compress)
