#Requires -Version 7.2
<#
.SYNOPSIS
    Builds, evaluates and generates policy for every exported authoring project on this host.

.DESCRIPTION
    Consumes the output of src/generators/__tests__/exportMatrix.test.ts (manifest.json + projects/) and runs
    the commands a user runs on each project: package.ps1, test.ps1 and an offline policy generation, then asserts
    the outcome. Expectations are derived from the manifest (kind, mode, platform), so nothing here is a hand-kept
    list that can drift. A run exits non-zero if any step fails; skipped steps are listed and can be made failures.

    Run it on a disposable, elevated host: Administrator on Windows, root on Linux. Evaluation executes the package
    code and -IncludeRemediation changes the host.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$MatrixPath,
    [string]$CachePath,
    [string]$Repository,
    [string[]]$Name = @('*'),
    [string[]]$Kind = @('template', 'resource', 'variant'),
    [switch]$IncludeRemediation,
    [switch]$IncludeAzureGate,
    [switch]$SkipGates,
    [switch]$FailOnSkip,
    [string]$ResultPath
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

# pwsh -File cannot pass arrays, so accept comma-separated values too (-Name A,B from a launcher).
$Name = @($Name | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
$Kind = @($Kind | ForEach-Object { $_ -split ',' } | Where-Object { $_ })

$MatrixPath = (Resolve-Path -LiteralPath $MatrixPath).Path
$platform = if ($IsWindows) { 'Windows' } elseif ($IsLinux) { 'Linux' } else { throw 'Windows and Linux hosts only.' }
$isElevated = if ($IsWindows) {
    ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
} else { (& id -u) -eq '0' }
if (-not $isElevated) { throw 'Run from an elevated shell (Administrator on Windows, root on Linux): package evaluation needs it.' }
$hasSystemd = $IsLinux -and (Test-Path -LiteralPath '/run/systemd/system')
if (-not $CachePath) { $CachePath = Join-Path $MatrixPath 'cache' }
$env:MC_MODULE_CACHE = $CachePath
if ($Repository) { $env:MC_REPOSITORY = $Repository }
if (-not $ResultPath) { $ResultPath = Join-Path $MatrixPath "results-$platform.json" }
$pwshPath = Join-Path $PSHOME $(if ($IsWindows) { 'pwsh.exe' } else { 'pwsh' })

function Invoke-Pwsh {
    param([string]$File, [string[]]$Arguments = @())
    $output = & $pwshPath -NoProfile -NonInteractive -File $File @Arguments 2>&1 | Where-Object { $_ -notmatch 'Found more than one module' } | Out-String
    [pscustomobject]@{ Exit = $LASTEXITCODE; Output = $output.Trim() }
}
function Get-Tail([string]$Text, [int]$Length = 420) {
    $flat = ($Text -replace '\s+', ' ').Trim()
    if ($flat.Length -gt $Length) { '...' + $flat.Substring($flat.Length - $Length) } else { $flat }
}
function Read-Json([string]$Path) { Get-Content -LiteralPath $Path -Raw | ConvertFrom-Json -AsHashtable }
function New-Step {
    [System.Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSUseShouldProcessForStateChangingFunctions', '', Justification = 'New-Step only creates an in-memory result object; it does not change system state.')]
    param([string]$Step, [string]$State, [string]$Detail = '')
    [pscustomobject]@{ step = $Step; state = $State; detail = $Detail }
}

function Test-Package {
    param($Entry, [string]$Dir)
    $run = Invoke-Pwsh (Join-Path $Dir 'package.ps1') @('-RestoreTools')
    if ($run.Exit -ne 0) { return New-Step 'build' 'FAIL' "package.ps1 exited $($run.Exit): $(Get-Tail $run.Output)" }
    $build = Read-Json (Join-Path $Dir 'output/build.json')
    $zipPath = Join-Path $Dir "output/$($build.packageFile)"
    $zip = [IO.Compression.ZipFile]::OpenRead($zipPath)
    try {
        $mof = @($zip.Entries | Where-Object { $_.FullName -notmatch '/' -and $_.FullName -like '*.mof' })
        if ($mof.Count -ne 1) { return New-Step 'build' 'FAIL' "package has $($mof.Count) MOF files at its root" }
        $reader = [IO.StreamReader]::new($mof[0].Open()); $text = $reader.ReadToEnd(); $reader.Dispose()
        $config = Read-Json (Join-Path $Dir 'config.json')
        $missing = @($config.resources | Where-Object { $text -notmatch [regex]::Escape($_.instanceName) } | ForEach-Object { $_.instanceName })
        if ($missing.Count) { return New-Step 'build' 'FAIL' "MOF lacks instances: $($missing -join ', ')" }
        foreach ($dependency in $Entry.dependencies) {
            if (-not @($zip.Entries | Where-Object { $_.FullName -like "Modules/$dependency/*" }).Count) {
                return New-Step 'build' 'FAIL' "package lacks module $dependency"
            }
        }
    } finally { $zip.Dispose() }
    New-Step 'build' 'PASS' "$([int]((Get-Item -LiteralPath $zipPath).Length / 1KB)) KB"
}

function Test-Evaluation {
    param($Entry, [string]$Dir)
    $remediate = $Entry.mode -eq 'AuditAndSet' -and $IncludeRemediation
    $arguments = @('-AcknowledgeExecution') + $(if ($remediate) { '-Remediate', '-DisposableEnvironment' })
    # Remediation changes kernel parameters that are global to the host; put them back so later projects and the
    # host's own networking (a container engine needs ip_forward) are not affected.
    $sysctlKeys = 'net.ipv4.ip_forward', 'net.ipv4.tcp_syncookies', 'net.ipv4.conf.all.accept_redirects', 'net.ipv4.conf.all.rp_filter', 'fs.suid_dumpable'
    $savedSysctl = @()
    if ($remediate -and $IsLinux -and (Get-Command sysctl -ErrorAction SilentlyContinue)) {
        $savedSysctl = @($sysctlKeys | ForEach-Object { [pscustomobject]@{ Key = $_; Value = [string](& sysctl -n $_ 2>$null) } })
    }
    try { $run = Invoke-Pwsh (Join-Path $Dir 'test.ps1') $arguments }
    finally { foreach ($s in $savedSysctl) { if ($s.Value) { & sysctl -w "$($s.Key)=$($s.Value.Trim())" *> $null } } }
    $receiptPath = Join-Path $Dir 'output/validation.json'
    if (-not (Test-Path -LiteralPath $receiptPath)) { return New-Step 'test' 'FAIL' "no validation receipt; exit $($run.Exit): $(Get-Tail $run.Output)" }
    $receipt = Read-Json $receiptPath
    if ($run.Exit -ne 0 -or $receipt.status -ne 'Validated') { return New-Step 'test' 'FAIL' "status=$($receipt.status) $(Get-Tail ([string]$receipt.error))" }
    if ($remediate -and $receipt.remediationVerified -ne $true) { return New-Step 'test' 'FAIL' 'remediation was not verified' }
    $last = @($receipt.evaluations) | Select-Object -Last 1
    $resources = @($last.resources)
    $compliant = @($resources | Where-Object { [string]$_.complianceStatus -in 'True', 'Compliant' }).Count
    New-Step 'test' 'PASS' "$($resources.Count) resources: $compliant compliant, $($resources.Count - $compliant) not$(if ($remediate) { ' (remediated and re-checked twice)' })"
}

function Test-Policy {
    param($Entry, [string]$Dir)
    $refusal = if ($Entry.mode -eq 'AuditAndSet' -and -not $IncludeRemediation) { 'AuditAndSet requires successful remediation' } else { '' }
    $run = Invoke-Pwsh (Join-Path $PSScriptRoot 'policy-check.ps1') @('-Dir', $Dir, '-ExpectRefusal', $refusal)
    if ($run.Exit -ne 0) { return New-Step 'policy' 'FAIL' (Get-Tail $run.Output) }
    New-Step 'policy' 'PASS' $(if ($refusal) { 'correctly refused without a remediation test' } else { 'hash, effect, targeting and parameters verified' })
}

function Test-Project {
    param($Entry)
    $dir = Join-Path $MatrixPath "projects/$($Entry.name)"
    $steps = [System.Collections.Generic.List[object]]::new()
    $steps.Add((Test-Package $Entry $dir))
    if ($steps[0].state -eq 'PASS') {
        if ($Entry.needs -contains 'systemd' -and -not $hasSystemd) {
            $steps.Add((New-Step 'test' 'SKIP' 'needs systemd, which this host does not run'))
            $steps.Add((New-Step 'policy' 'SKIP' 'needs a validated package'))
        } else {
            $steps.Add((Test-Evaluation $Entry $dir))
            $steps.Add($(if ($steps[1].state -eq 'PASS') { Test-Policy $Entry $dir } else { New-Step 'policy' 'SKIP' 'evaluation failed' }))
        }
    }
    $state = if (@($steps | Where-Object state -eq 'FAIL').Count) { 'FAIL' } elseif (@($steps | Where-Object state -eq 'SKIP').Count) { 'SKIP' } else { 'PASS' }
    [pscustomobject]@{ name = $Entry.name; kind = $Entry.kind; mode = $Entry.mode; state = $state; steps = $steps }
}

function Copy-Project([string]$ProjectName, [switch]$Pristine) {
    $target = Join-Path $MatrixPath "gates/$ProjectName$(if ($Pristine) { '-fresh' })"
    if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
    $null = New-Item -ItemType Directory -Path (Split-Path $target) -Force
    Copy-Item -LiteralPath (Join-Path $MatrixPath "projects/$ProjectName") -Destination $target -Recurse
    if ($Pristine) { Remove-Item -LiteralPath (Join-Path $target 'output') -Recurse -Force -ErrorAction SilentlyContinue }
    $target
}

function Test-Gates {
    param([string]$SourceName)
    $gates = [System.Collections.Generic.List[object]]::new()
    $guid1 = '11111111-1111-1111-1111-111111111111'; $guid2 = '22222222-2222-2222-2222-222222222222'
    $check = {
        param($Label, $Result, $Pattern)
        $ok = $Result.Exit -ne 0 -and $Result.Output -match $Pattern
        $gates.Add((New-Step $Label $(if ($ok) { 'PASS' } else { 'FAIL' }) $(if ($ok) { '' } else { "exit $($Result.Exit); expected /$Pattern/; got: $(Get-Tail $Result.Output 260)" })))
    }
    $dir = Copy-Project $SourceName
    $test = Join-Path $dir 'test.ps1'; $deploy = Join-Path $dir 'deploy.ps1'
    & $check 'test.ps1 requires -AcknowledgeExecution' (Invoke-Pwsh $test) 'AcknowledgeExecution'
    & $check 'test.ps1 -Remediate requires -DisposableEnvironment' (Invoke-Pwsh $test @('-AcknowledgeExecution', '-Remediate')) 'DisposableEnvironment'
    & $check 'test.ps1 refuses to remediate an Audit package' (Invoke-Pwsh $test @('-AcknowledgeExecution', '-Remediate', '-DisposableEnvironment')) 'Audit packages must not be remediated'
    $sourceFile = Join-Path $dir 'Configuration.ps1'; $original = [IO.File]::ReadAllText($sourceFile)
    Add-Content -LiteralPath $sourceFile -Value '# edited after build'
    & $check 'a source edit after build is detected' (Invoke-Pwsh $test @('-AcknowledgeExecution')) 'Stale build'
    [IO.File]::WriteAllText($sourceFile, $original)
    $zip = Get-ChildItem -LiteralPath (Join-Path $dir 'output') -Filter '*.zip' | Select-Object -First 1
    $bytes = [IO.File]::ReadAllBytes($zip.FullName); [IO.File]::WriteAllBytes($zip.FullName, $bytes + [byte[]](1, 2, 3))
    & $check 'a modified package is detected' (Invoke-Pwsh $test @('-AcknowledgeExecution')) 'bytes changed'
    [IO.File]::WriteAllBytes($zip.FullName, $bytes)
    $fresh = Copy-Project $SourceName -Pristine
    & $check 'test.ps1 before package.ps1 names the missing step' (Invoke-Pwsh (Join-Path $fresh 'test.ps1') @('-AcknowledgeExecution')) 'No build found.*package\.ps1'
    & $check 'deploy.ps1 before package.ps1 names the missing step' (Invoke-Pwsh (Join-Path $fresh 'deploy.ps1') @('-TenantId', $guid1, '-SubscriptionId', $guid2, '-StorageAccountName', 'stub')) 'No build found.*package\.ps1'
    Remove-Item -LiteralPath (Join-Path $dir 'output/validation.json') -ErrorAction SilentlyContinue
    & $check 'deploy.ps1 before test.ps1 names the missing step' (Invoke-Pwsh $deploy @('-TenantId', $guid1, '-SubscriptionId', $guid2, '-StorageAccountName', 'stub')) 'No validation receipt found.*test\.ps1'
    & $check 'deploy.ps1 rejects an invalid tenant id' (Invoke-Pwsh $deploy @('-TenantId', 'not-a-guid', '-SubscriptionId', $guid2, '-StorageAccountName', 'stub')) 'TenantId'
    & $check 'deploy.ps1 limits the SAS lifetime to 6 days' (Invoke-Pwsh $deploy @('-TenantId', $guid1, '-SubscriptionId', $guid2, '-StorageAccountName', 'stub', '-SasExpiryDays', '7')) 'SasExpiryDays'
    if ($IncludeAzureGate) {
        # Needs a validated receipt again: rerun test.ps1 so the guard under test is the Azure context, not the receipt.
        $null = Invoke-Pwsh $test @('-AcknowledgeExecution')
        & $check 'deploy.ps1 refuses a different Azure context before any write' (Invoke-Pwsh $deploy @('-TenantId', $guid1, '-SubscriptionId', $guid2, '-StorageAccountName', 'stub', '-SkipLogin', '-RestoreTools')) 'does not match the explicitly requested tenant/subscription'
    }
    $gates
}

$manifest = @(Get-Content -LiteralPath (Join-Path $MatrixPath 'manifest.json') -Raw | ConvertFrom-Json) | Where-Object {
    $entry = $_
    $entry.platform -eq $platform -and $Kind -contains $entry.kind -and @($Name | Where-Object { $entry.name -like $_ }).Count -gt 0
}
$manifest = @($manifest)
if (-not $manifest.Count) { throw "No $platform projects matched." }

Write-Host "Matrix on $platform$(if ($hasSystemd) { ' (systemd)' }): $($manifest.Count) projects, cache $CachePath$(if ($IncludeRemediation) { ', remediation ON' })"
$results = @(foreach ($entry in $manifest) {
    $result = Test-Project $entry
    $line = ($result.steps | ForEach-Object { "$($_.step)=$($_.state)" }) -join ' '
    Write-Host ("{0,-5} {1,-30} {2,-9} {3}" -f $result.state, $result.name, $result.kind, $line)
    foreach ($step in @($result.steps | Where-Object { $_.state -ne 'PASS' })) { Write-Host "        $($step.step): $($step.detail)" }
    $result
})

$gateResults = @()
if (-not $SkipGates -and $Kind -contains 'template') {
    $source = $results | Where-Object { $_.kind -eq 'template' -and $_.mode -eq 'Audit' -and $_.state -eq 'PASS' } | Select-Object -First 1
    if ($source) {
        Write-Host "`nSafety gates (on a copy of $($source.name)):"
        $gateResults = @(Test-Gates $source.name)
        foreach ($gate in $gateResults) { Write-Host ("{0,-5} {1}" -f $gate.state, $gate.step); if ($gate.detail) { Write-Host "        $($gate.detail)" } }
    } else { Write-Host "`nNo passing Audit template to run the safety gates on."; $gateResults = @(New-Step 'safety gates' 'FAIL' 'no passing Audit template to run them on') }
}

$failed = @($results | Where-Object state -eq 'FAIL').Count + @($gateResults | Where-Object state -eq 'FAIL').Count
$skipped = @($results | Where-Object state -eq 'SKIP').Count
$passed = @($results | Where-Object state -eq 'PASS').Count
[pscustomobject]@{ platform = $platform; systemd = $hasSystemd; remediation = [bool]$IncludeRemediation; projects = $results; gates = $gateResults } |
    ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $ResultPath -Encoding utf8

$summary = [System.Text.StringBuilder]::new()
[void]$summary.AppendLine("### Authoring matrix: $platform$(if ($hasSystemd) { ' (systemd)' })")
[void]$summary.AppendLine("| Project | Kind | Result | Detail |`n|---|---|---|---|")
foreach ($r in $results) { [void]$summary.AppendLine("| $($r.name) | $($r.kind) | $($r.state) | $((($r.steps | Where-Object state -ne 'PASS' | ForEach-Object { "$($_.step): $($_.detail)" }) -join '; ') -replace '\|', '/') |") }
if ($gateResults.Count) { [void]$summary.AppendLine("`n**Safety gates:** $(@($gateResults | Where-Object state -eq 'PASS').Count)/$($gateResults.Count) passed") }
if ($env:GITHUB_STEP_SUMMARY) { Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY -Value $summary.ToString() }

Write-Host "`n$platform matrix: $passed passed, $skipped skipped, $failed failed (projects + gates). Results: $ResultPath"
if ($failed -gt 0 -or ($FailOnSkip -and $skipped -gt 0)) { exit 1 }
# Explicit: otherwise a wrapper reading $LASTEXITCODE sees the last native command (a gate that is meant to fail).
exit 0
