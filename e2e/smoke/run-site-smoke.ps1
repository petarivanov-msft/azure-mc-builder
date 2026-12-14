#Requires -Version 7.2
<#
.SYNOPSIS
    Downloads a template from a running copy of the site and runs the first two commands a user runs on it.

.DESCRIPTION
    Opens the site in a real browser, loads the template, clicks "Download source project", checks the ZIP, then
    runs package.ps1 -RestoreTools and test.ps1 -AcknowledgeExecution in the extracted project and requires a
    Validated receipt. Needs Node with the playwright package and a browser, and (for test.ps1) an elevated
    shell or passwordless sudo on Linux. Use a disposable machine.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Url,
    [Parameter(Mandatory)][string]$Template,
    [string]$Out = (Join-Path ([IO.Path]::GetTempPath()) 'mc-site-smoke'),
    [string]$Repository
)
$ErrorActionPreference = 'Stop'

if (Test-Path -LiteralPath $Out) { Remove-Item -LiteralPath $Out -Recurse -Force }
$output = & node (Join-Path $PSScriptRoot 'site-download.mjs') --url $Url --template $Template --out $Out
if ($LASTEXITCODE -ne 0) { throw "Downloading '$Template' from $Url failed." }
$output | ForEach-Object { Write-Host $_ }
$project = [string]($output | Select-Object -Last 1)
if (-not (Test-Path -LiteralPath (Join-Path $project 'package.ps1'))) { throw "The downloaded project was not extracted to $project." }

$pwshPath = Join-Path $PSHOME $(if ($IsWindows) { 'pwsh.exe' } else { 'pwsh' })
$repositoryArguments = if ($Repository) { @('-Repository', $Repository) } else { @() }
Push-Location $project
try {
    & $pwshPath -NoProfile -File ./package.ps1 -RestoreTools @repositoryArguments
    if ($LASTEXITCODE -ne 0) { throw "package.ps1 failed (exit $LASTEXITCODE)." }
    if ($IsLinux -and (& id -u) -ne '0') { & sudo -E $pwshPath -NoProfile -File ./test.ps1 -AcknowledgeExecution }
    else { & $pwshPath -NoProfile -File ./test.ps1 -AcknowledgeExecution }
    if ($LASTEXITCODE -ne 0) { throw "test.ps1 failed (exit $LASTEXITCODE)." }
    $receipt = Get-Content -LiteralPath (Join-Path $project 'output/validation.json') -Raw | ConvertFrom-Json
    if ($receipt.status -ne 'Validated') { throw "Expected a Validated receipt, got '$($receipt.status)'." }
    Write-Host "OK: '$Template' downloaded from $Url, packaged and validated ($(@($receipt.evaluations[0].resources).Count) resources evaluated)."
} finally { Pop-Location }
