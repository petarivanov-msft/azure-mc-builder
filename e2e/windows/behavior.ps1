#Requires -Version 7.2
<#
.SYNOPSIS
    Checks that the Azure Update Manager settings templates report and correct the right things on Azure VMs and Arc servers.

.DESCRIPTION
    Runs on a DISPOSABLE, elevated Windows host against a matrix exported by src/generators/__tests__/exportMatrix.test.ts.
    For each scenario it puts the Windows Update policy keys, the Microsoft Update service registration and a stand-in
    'himds' service (the Arc agent's service, which the Microsoft Update check uses to tell Arc from an Azure VM) into a
    known state, evaluates the real package with the real Machine Configuration agent through test.ps1, and asserts the
    verdict of the resources the scenario is about. The correcting template is also remediated, which must converge, and
    the resulting machine state is checked. The original state is restored afterwards, whatever happens.
    Exits non-zero on any mismatch.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$MatrixPath,
    [string]$CachePath,
    [string]$ResultPath
)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Run this on a disposable Windows host.' }
$principal = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run from an elevated shell: package evaluation needs it.' }
if (Get-Service -Name himds -ErrorAction SilentlyContinue) { throw 'A himds service exists. This is an Arc machine, do not run the stand-in Arc scenarios here.' }

$MatrixPath = (Resolve-Path -LiteralPath $MatrixPath).Path
if (-not $CachePath) { $CachePath = Join-Path $MatrixPath 'cache' }
$env:MC_MODULE_CACHE = $CachePath
if (-not $ResultPath) { $ResultPath = Join-Path $MatrixPath 'behavior-Windows.json' }
$pwshPath = Join-Path $PSHOME 'pwsh.exe'

$au = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU'
$managed = 'NoAutoUpdate', 'AUOptions', 'NoAutoRebootWithLoggedOnUsers', 'AlwaysAutoRebootAtScheduledTime', 'AllowMUUpdateService'
$muId = '7971f918-a847-4430-9279-4a52d1efe18d'

function Get-Raw($Name) { try { (Get-ItemProperty -Path $au -Name $Name -ErrorAction Stop).$Name } catch { $null } }
function Set-Policy {
    [System.Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Disposable-host test setup requires direct policy mutation and restores it in the finally block.')]
    param($Name, [int]$Value)
    if (-not (Test-Path -LiteralPath $au)) { New-Item -Path $au -Force | Out-Null }
    New-ItemProperty -Path $au -Name $Name -Value $Value -PropertyType DWord -Force | Out-Null
}
function Remove-Policy {
    [System.Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Disposable-host test setup requires direct policy mutation and restores it in the finally block.')]
    param($Name)
    Remove-ItemProperty -Path $au -Name $Name -ErrorAction SilentlyContinue
}
function Test-MuRegistered {
    $service = (New-Object -ComObject Microsoft.Update.ServiceManager).Services | Where-Object { $_.ServiceID -eq $muId }
    [bool]($service -and $service.IsRegisteredWithAU)
}
function Set-MuRegistered {
    [System.Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Disposable-host test setup deliberately changes Microsoft Update registration and restores it in the finally block.')]
    param([bool]$Registered)
    $manager = New-Object -ComObject Microsoft.Update.ServiceManager
    if ($Registered) { $manager.AddService2($muId, 7, '') | Out-Null }
    else {
        try { $manager.RemoveService($muId) | Out-Null }
        catch { Write-Verbose 'Microsoft Update was not registered; no service needed removal.' }
    }
}
function Set-StandInArc {
    [System.Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Disposable-host test setup creates a stand-in himds service only on the guarded runner and removes it during restoration.')]
    param([bool]$Arc)
    $exists = [bool](Get-Service -Name himds -ErrorAction SilentlyContinue)
    if ($Arc -and -not $exists) { New-Service -Name himds -BinaryPathName "$env:SystemRoot\System32\cmd.exe" -StartupType Manual | Out-Null }
    if (-not $Arc -and $exists) { & sc.exe delete himds | Out-Null; Start-Sleep -Milliseconds 500 }
}

$original = foreach ($name in $managed) { [pscustomobject]@{ Name = $name; Value = (Get-Raw $name) } }
$originalMu = Test-MuRegistered
$createdKey = -not (Test-Path -LiteralPath $au)

function Reset-State {
    [System.Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'This test-only orchestrator resets the disposable host through guarded state helpers and is always paired with restoration.')]
    param([bool]$Arc)
    foreach ($name in $managed) { Remove-Policy $name }
    Set-StandInArc $Arc
    Set-MuRegistered $false
}
function Restore-State {
    Set-StandInArc $false
    foreach ($o in $original) { if ($null -ne $o.Value) { Set-Policy $o.Name $o.Value } else { Remove-Policy $o.Name } }
    Set-MuRegistered $originalMu
    if ($createdKey -and (Test-Path -LiteralPath $au) -and -not (Get-Item -LiteralPath $au).ValueCount) { Remove-Item -LiteralPath $au }
}

function Initialize-Project([string]$Project) {
    $dir = Join-Path $MatrixPath "projects/$Project"
    if (-not (Test-Path -LiteralPath (Join-Path $dir 'output/build.json'))) {
        $built = & $pwshPath -NoProfile -NonInteractive -File (Join-Path $dir 'package.ps1') -RestoreTools 2>&1 | Out-String
        if ($LASTEXITCODE -ne 0) { throw "package.ps1 failed for ${Project}: $built" }
    }
    $dir
}
function Read-Verdicts([string]$Dir) {
    $receipt = Get-Content -LiteralPath (Join-Path $Dir 'output/validation.json') -Raw | ConvertFrom-Json
    $verdicts = @{}
    foreach ($r in @($receipt.evaluations[0].resources)) {
        $reason = (($r.reasons | ForEach-Object { $_.phrase }) -join ' | ') -replace '\s+', ' '
        $verdicts[([string]$r.properties.ResourceId -replace '^\[[^\]]+\]', '')] = [pscustomobject]@{
            Compliant = ([string]$r.complianceStatus -in 'True', 'Compliant'); Reason = $reason; Raw = $r
        }
    }
    $verdicts
}
function Get-Verdicts([string]$Project) {
    $dir = Initialize-Project $Project
    $run = & $pwshPath -NoProfile -NonInteractive -File (Join-Path $dir 'test.ps1') -AcknowledgeExecution 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) { throw "test.ps1 failed for ${Project}: $($run.Trim())" }
    Read-Verdicts $dir
}
function Invoke-Remediation([string]$Project) {
    $dir = Initialize-Project $Project
    $run = & $pwshPath -NoProfile -NonInteractive -File (Join-Path $dir 'test.ps1') -AcknowledgeExecution -Remediate -DisposableEnvironment 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) { throw "Remediation failed for ${Project}: $($run.Trim())" }
}

# Microsoft Update on or off the way the check looks for it on each platform. The other signal is set the opposite way
# so a check that looked at the wrong one would be caught.
function Set-MicrosoftUpdate {
    [System.Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'Disposable-host test setup deliberately changes both Microsoft Update signals and restores the original state in the finally block.')]
    param([bool]$Arc, [bool]$Enabled)
    if ($Arc) { Set-MuRegistered (-not $Enabled); if ($Enabled) { Set-Policy 'AllowMUUpdateService' 1 } }
    else { Set-MuRegistered $Enabled; if (-not $Enabled) { Set-Policy 'AllowMUUpdateService' 1 } }
}
function Get-MicrosoftUpdateState([bool]$Arc) { if ($Arc) { (Get-Raw 'AllowMUUpdateService') -eq 1 } else { Test-MuRegistered } }

$audit = 'AzureUpdateManagerWindowsAudit'
$correct = 'AzureUpdateManagerWindowsAuditAndCorrect'
$off = 'WindowsAutomaticUpdatesOff'; $noReboot = 'NoAutoRebootWithLoggedOnUsersNotSet'; $always = 'AlwaysAutoRebootAtScheduledTimeNotSet'; $mu = 'MicrosoftUpdateEnabled'

$verdictScenarios = @(
    @{ Name = 'nothing configured'; Setup = { }; Expect = @{ $off = $false; $noReboot = $true; $always = $true; $mu = $false } }
    @{ Name = 'Windows automatic updates off (NoAutoUpdate 1)'; Setup = { Set-Policy 'NoAutoUpdate' 1 }; Expect = @{ $off = $true } }
    @{ Name = 'Windows automatic updates on (NoAutoUpdate 0)'; Setup = { Set-Policy 'NoAutoUpdate' 0 }; Expect = @{ $off = $false } }
    @{ Name = 'conflicting restart policies set'; Setup = { Set-Policy 'NoAutoUpdate' 1; Set-Policy 'NoAutoRebootWithLoggedOnUsers' 1; Set-Policy 'AlwaysAutoRebootAtScheduledTime' 1 }
       Expect = @{ $off = $true; $noReboot = $false; $always = $false } }
    @{ Name = 'AUOptions set (never judged)'; Setup = { Set-Policy 'NoAutoUpdate' 1; Set-Policy 'AUOptions' 4 }; Expect = @{ $off = $true; $noReboot = $true; $always = $true } }
    @{ Name = 'Microsoft Update enabled'; Setup = { Set-MicrosoftUpdate $arc $true }; Expect = @{ $mu = $true } }
    @{ Name = 'Microsoft Update not enabled (other signal set)'; Setup = { Set-MicrosoftUpdate $arc $false }; Expect = @{ $mu = $false } }
)
$correctionScenarios = @(
    @{ Name = 'clean machine'; Setup = { }; Check = { (Get-Raw 'NoAutoUpdate') -eq 1 -and (Get-MicrosoftUpdateState $arc) } }
    @{ Name = 'conflicts removed, AUOptions untouched'
       Setup = { Set-Policy 'NoAutoUpdate' 0; Set-Policy 'AUOptions' 4; Set-Policy 'NoAutoRebootWithLoggedOnUsers' 1; Set-Policy 'AlwaysAutoRebootAtScheduledTime' 1; Set-MicrosoftUpdate $arc $true }
       Check = { (Get-Raw 'NoAutoUpdate') -eq 1 -and $null -eq (Get-Raw 'NoAutoRebootWithLoggedOnUsers') -and $null -eq (Get-Raw 'AlwaysAutoRebootAtScheduledTime') -and (Get-Raw 'AUOptions') -eq 4 } }
    @{ Name = 'already compliant'; Setup = { Set-Policy 'NoAutoUpdate' 1; Set-MicrosoftUpdate $arc $true }; Check = { (Get-Raw 'NoAutoUpdate') -eq 1 -and (Get-MicrosoftUpdateState $arc) } }
)

$dumped = @{}
$results = @()
try {
    foreach ($arc in $false, $true) {
        $kind = if ($arc) { 'Arc (stand-in himds)' } else { 'Azure VM' }
        foreach ($project in $audit, $correct) {
            foreach ($s in $verdictScenarios) {
                $row = [ordered]@{ machine = $kind; project = $project; scenario = $s.Name; state = 'PASS'; detail = '' }
                try {
                    Reset-State $arc
                    & $s.Setup
                    $v = Get-Verdicts $project
                    foreach ($shapeName in $off, $mu) {
                        if (-not $dumped.ContainsKey($shapeName) -and $v.ContainsKey($shapeName)) {
                            $dumped[$shapeName] = $true
                            Write-Host "Shape of the $shapeName result: $(($v[$shapeName].Raw | ConvertTo-Json -Depth 6 -Compress))"
                        }
                    }
                    $bad = foreach ($name in $s.Expect.Keys) {
                        if (-not $v.ContainsKey($name)) { "$name missing from the result"; continue }
                        if ($v[$name].Compliant -ne $s.Expect[$name]) {
                            "$name was $(if ($v[$name].Compliant) { 'compliant' } else { 'non-compliant' }), expected $(if ($s.Expect[$name]) { 'compliant' } else { 'non-compliant' }): $($v[$name].Reason)"
                        }
                    }
                    if ($bad) { $row.state = 'FAIL'; $row.detail = @($bad) -join '; ' }
                    else { $row.detail = (($s.Expect.Keys | Sort-Object | ForEach-Object { $r = $v[$_].Reason; if ($r) { "${_}: $r" } }) -join ' | ') }
                } catch { $row.state = 'FAIL'; $row.detail = $_.Exception.Message }
                Write-Host ("{0,-5} {1,-20} {2,-42} {3}" -f $row.state, $row.machine, $row.project, $row.scenario)
                if ($row.detail) { Write-Host "        $($row.detail)" }
                $results += [pscustomobject]$row
            }
        }
        foreach ($s in $correctionScenarios) {
            $row = [ordered]@{ machine = $kind; project = $correct; scenario = "correct: $($s.Name)"; state = 'PASS'; detail = '' }
            try {
                Reset-State $arc
                & $s.Setup
                Invoke-Remediation $correct
                if (-not (& $s.Check)) { $row.state = 'FAIL'; $row.detail = 'The machine is not in the expected state after remediation.' }
                else {
                    $v = Get-Verdicts $correct
                    $stillBad = @($v.Keys | Where-Object { -not $v[$_].Compliant })
                    if ($stillBad) { $row.state = 'FAIL'; $row.detail = "Still non-compliant after remediation: $($stillBad -join ', ')" }
                }
            } catch { $row.state = 'FAIL'; $row.detail = $_.Exception.Message }
            Write-Host ("{0,-5} {1,-20} {2,-42} {3}" -f $row.state, $row.machine, $row.project, $row.scenario)
            if ($row.detail) { Write-Host "        $($row.detail)" }
            $results += [pscustomobject]$row
        }
    }
} finally {
    Restore-State
}

New-Item -ItemType Directory -Force -Path (Split-Path -Parent $ResultPath) | Out-Null
$results | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $ResultPath -Encoding utf8
$failed = @($results | Where-Object state -eq 'FAIL').Count
Write-Host "`nBehavior: $(@($results | Where-Object state -eq 'PASS').Count) passed, $failed failed"
if ($failed) { exit 1 }
exit 0
