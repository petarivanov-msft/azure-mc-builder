#Requires -Version 7.2
<#
.SYNOPSIS
    Checks that the Azure Update Manager readiness templates report the right verdict for compliant and drifted hosts.

.DESCRIPTION
    Runs on a DISPOSABLE, elevated Windows host against a matrix exported by src/generators/__tests__/exportMatrix.test.ts.
    For each scenario it puts the Windows Update policy keys (and the wuauserv startup type) into a known state, evaluates
    the real package with the real Machine Configuration agent through test.ps1, and asserts the verdict of the resources
    the scenario is about. The original values are restored afterwards, whatever happens. Exits non-zero on any mismatch.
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

$MatrixPath = (Resolve-Path -LiteralPath $MatrixPath).Path
if (-not $CachePath) { $CachePath = Join-Path $MatrixPath 'cache' }
$env:MC_MODULE_CACHE = $CachePath
if (-not $ResultPath) { $ResultPath = Join-Path $MatrixPath 'behavior-Windows.json' }
$pwshPath = Join-Path $PSHOME 'pwsh.exe'

$au = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU'
$policy = 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate'
$managed = @(
    @($au, 'UseWUServer'), @($au, 'NoAutoUpdate'), @($au, 'NoAutoRebootWithLoggedOnUsers'), @($au, 'AlwaysAutoRebootAtScheduledTime'),
    @($policy, 'WUServer'), @($policy, 'WUStatusServer')
)

function Get-Raw($Path, $Name) { try { (Get-ItemProperty -Path $Path -Name $Name -ErrorAction Stop).$Name } catch { $null } }
function Set-Policy($Path, $Name, $Value) {
    if (-not (Test-Path -LiteralPath $Path)) { New-Item -Path $Path -Force | Out-Null }
    $type = if ($Value -is [int]) { 'DWord' } else { 'String' }
    New-ItemProperty -Path $Path -Name $Name -Value $Value -PropertyType $type -Force | Out-Null
}
function Remove-Policy($Path, $Name) { Remove-ItemProperty -Path $Path -Name $Name -ErrorAction SilentlyContinue }

$original = foreach ($m in $managed) { [pscustomobject]@{ Path = $m[0]; Name = $m[1]; Value = (Get-Raw $m[0] $m[1]) } }
$createdKeys = @($au, $policy) | Where-Object { -not (Test-Path -LiteralPath $_) }
$updateServiceOriginal = (Get-Service -Name wuauserv).StartType

function Reset-State {
    foreach ($o in $original) { Remove-Policy $o.Path $o.Name }
    Set-Service -Name wuauserv -StartupType Manual
}
function Restore-State {
    foreach ($o in $original) {
        if ($null -ne $o.Value) { Set-Policy $o.Path $o.Name $o.Value } else { Remove-Policy $o.Path $o.Name }
    }
    Set-Service -Name wuauserv -StartupType $updateServiceOriginal
    foreach ($k in $createdKeys) {
        if ((Test-Path -LiteralPath $k) -and -not (Get-Item -LiteralPath $k).ValueCount -and -not (Get-ChildItem -LiteralPath $k)) { Remove-Item -LiteralPath $k }
    }
}

function Get-Verdicts([string]$Project) {
    $dir = Join-Path $MatrixPath "projects/$Project"
    if (-not (Test-Path -LiteralPath (Join-Path $dir 'output/build.json'))) {
        $built = & $pwshPath -NoProfile -NonInteractive -File (Join-Path $dir 'package.ps1') -RestoreTools 2>&1 | Out-String
        if ($LASTEXITCODE -ne 0) { throw "package.ps1 failed for ${Project}: $built" }
    }
    $run = & $pwshPath -NoProfile -NonInteractive -File (Join-Path $dir 'test.ps1') -AcknowledgeExecution 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) { throw "test.ps1 failed for ${Project}: $($run.Trim())" }
    $receipt = Get-Content -LiteralPath (Join-Path $dir 'output/validation.json') -Raw | ConvertFrom-Json
    $verdicts = @{}
    foreach ($r in @($receipt.evaluations[0].resources)) {
        $reason = (($r.reasons | ForEach-Object { $_.phrase }) -join ' | ') -replace '\s+', ' '
        $verdicts[([string]$r.properties.ResourceId -replace '^\[[^\]]+\]', '')] = [pscustomobject]@{
            Compliant = ([string]$r.complianceStatus -in 'True', 'Compliant'); Reason = $reason; Raw = $r
        }
    }
    $verdicts
}

$vm = 'WindowsAumReadinessAzureVm'
$arc = 'WindowsAumReadinessArc'
$arcInstalled = Test-Path -LiteralPath (Join-Path $env:ProgramFiles 'AzureConnectedMachineAgent\azcmagent.exe')
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$listener.Start()
$openPort = $listener.LocalEndpoint.Port
$closedPort = 1

$shared = {
    param($Name, $Setup, $Expect)
    foreach ($project in $vm, $arc) { [pscustomobject]@{ Project = $project; Name = $Name; Setup = $Setup; Expect = $Expect } }
}
$scenarios = @(
    & $shared 'no policy configured and wuauserv set to Manual' { } @{
        WindowsUpdateServiceNotDisabled = $true; WsusSettingsComplete = $true; WsusServerReachable = $true
        NoAutoRebootWithLoggedOnUsersNotSet = $true; AlwaysAutoRebootAtScheduledTimeNotSet = $true; Tls12ClientNotDisabled = $true }
    & $shared 'Windows Update service disabled' { Set-Service -Name wuauserv -StartupType Disabled } @{ WindowsUpdateServiceNotDisabled = $false }
    & $shared 'WSUS configured and reachable' { Set-Policy $au 'UseWUServer' 1; Set-Policy $policy 'WUServer' "http://127.0.0.1:$openPort"; Set-Policy $policy 'WUStatusServer' "http://127.0.0.1:$openPort" } @{
        WsusSettingsComplete = $true; WsusServerReachable = $true }
    & $shared 'WSUS configured but nothing answers' { Set-Policy $au 'UseWUServer' 1; Set-Policy $policy 'WUServer' "http://127.0.0.1:$closedPort"; Set-Policy $policy 'WUStatusServer' "http://127.0.0.1:$closedPort" } @{
        WsusSettingsComplete = $true; WsusServerReachable = $false }
    & $shared 'WSUS enabled without a status server' { Set-Policy $au 'UseWUServer' 1; Set-Policy $policy 'WUServer' "http://127.0.0.1:$openPort" } @{
        WsusSettingsComplete = $false; WsusServerReachable = $true }
    & $shared 'conflicting restart policies configured' { Set-Policy $au 'NoAutoRebootWithLoggedOnUsers' 1; Set-Policy $au 'AlwaysAutoRebootAtScheduledTime' 1 } @{
        NoAutoRebootWithLoggedOnUsersNotSet = $false; AlwaysAutoRebootAtScheduledTimeNotSet = $false }
    [pscustomobject]@{ Project = $vm; Name = 'patch mode set by the platform (NoAutoUpdate 1)'; Setup = { Set-Policy $au 'NoAutoUpdate' 1 }; Expect = @{ WindowsAutoUpdateOffForPlatformPatching = $true } }
    [pscustomobject]@{ Project = $vm; Name = 'Windows automatic updates on (NoAutoUpdate 0)'; Setup = { Set-Policy $au 'NoAutoUpdate' 0 }; Expect = @{ WindowsAutoUpdateOffForPlatformPatching = $false } }
    [pscustomobject]@{ Project = $vm; Name = 'patch mode never set (no NoAutoUpdate)'; Setup = { }; Expect = @{ WindowsAutoUpdateOffForPlatformPatching = $false } }
)
if (-not $arcInstalled) {
    $scenarios += [pscustomobject]@{ Project = $arc; Name = 'Connected Machine agent not installed'; Setup = { }; Expect = @{
        ConnectedMachineAgentConnected = $false; himds = $false; GCArcService = $false; ExtensionService = $false } }
}

$dumped = @{}
$results = @()
try {
    foreach ($s in $scenarios) {
        $row = [ordered]@{ project = $s.Project; scenario = $s.Name; state = 'PASS'; detail = '' }
        try {
            Reset-State
            & $s.Setup
            $v = Get-Verdicts $s.Project
            foreach ($shapeName in 'WsusSettingsComplete', 'NoAutoRebootWithLoggedOnUsersNotSet', 'himds', 'RdAgent') {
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
        Write-Host ("{0,-5} {1,-28} {2}" -f $row.state, $row.project, $row.scenario)
        if ($row.detail) { Write-Host "        $($row.detail)" }
        $results += [pscustomobject]$row
    }
} finally {
    $listener.Stop()
    Restore-State
}

New-Item -ItemType Directory -Force -Path (Split-Path -Parent $ResultPath) | Out-Null
$results | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $ResultPath -Encoding utf8
$failed = @($results | Where-Object state -eq 'FAIL').Count
Write-Host "`nBehavior: $(@($results | Where-Object state -eq 'PASS').Count) passed, $failed failed"
if ($failed) { exit 1 }
exit 0
