#Requires -Version 7.6
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$lock = Get-Content -LiteralPath (Join-Path $root 'scripts/toolchain.lock.json') -Raw | ConvertFrom-Json -AsHashtable

function script:Find-Module {
    param([string]$Name, [string]$Repository, [string]$ErrorAction, [switch]$AllowPrerelease)
    if ($Name -eq 'GuestConfiguration') { $version = $lock.guestConfiguration }
    elseif ($Name -eq 'PSDesiredStateConfiguration') { $version = '3.0.0-beta2' }
    elseif ($lock.azure.ContainsKey($Name)) { $version = $lock.azure[$Name] }
    else {
        $version = $null
        foreach ($platform in @('Windows', 'Linux')) {
            if ($lock.resources[$platform].ContainsKey($Name)) {
                $version = $lock.resources[$platform][$Name]
                break
            }
        }
    }
    if (-not $version) { throw "Unexpected module query '$Name'." }
    [pscustomobject]@{ Name = $Name; Version = $version }
}

function script:Save-Module {
    param([string]$Name, [string]$RequiredVersion, [string]$Path, [string]$Repository, [string]$ErrorAction)
    $modulePath = Join-Path $Path "GuestConfiguration/$RequiredVersion"
    $null = New-Item -ItemType Directory -Path $modulePath -Force
    $source = if ((Split-Path -Leaf $Path) -eq 'latest') {
        '$setActionSection.details.deployment.properties.template.resources[2].properties.guestConfiguration = $guestConfigMetadataSection'
    } else { 'pinned test source' }
    Set-Content -LiteralPath (Join-Path $modulePath 'GuestConfiguration.psm1') -Value $source
}

$outputPath = Join-Path ([IO.Path]::GetTempPath()) "mc-toolchain-drift-test-$([guid]::NewGuid()).json"
try {
    $report = & (Join-Path $root 'scripts/check-toolchain-drift.ps1') -Repository 'MockRepository' -OutputPath $outputPath
    $saved = Get-Content -LiteralPath $outputPath -Raw | ConvertFrom-Json
    if ($saved.tools.Count -ne 11) { throw 'Drift report omitted one or more locked modules.' }
    $compiler = $saved.tools | Where-Object name -EQ 'PSDesiredStateConfiguration'
    if (-not $compiler.versionDiffersFromLock) { throw 'Drift report did not detect compiler version drift.' }
    if ($saved.guestConfigurationPatch.pinnedStatus -ne 'sourceChangedReviewRequired' -or
        $saved.guestConfigurationPatch.latestStatus -ne 'patchSourceChangedReviewRequired') {
        throw 'Drift report did not flag unknown GuestConfiguration patch source for review.'
    }
    Write-Output 'Toolchain drift report regression passed.'
} finally {
    if (Test-Path -LiteralPath $outputPath) { Remove-Item -LiteralPath $outputPath -Force }
}
