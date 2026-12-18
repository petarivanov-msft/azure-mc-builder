#Requires -Version 7.6
[CmdletBinding()]
param(
    [string]$Repository = 'PSGallery',
    [string]$OutputPath = (Join-Path ([IO.Path]::GetTempPath()) 'mc-toolchain-drift.json')
)
$ErrorActionPreference = 'Stop'
$lock = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'toolchain.lock.json') -Raw | ConvertFrom-Json -AsHashtable

function ConvertTo-ComparableVersion {
    param([string]$Version)
    $parsed = $null
    if (-not [version]::TryParse(($Version -replace '-.*$', ''), [ref]$parsed)) {
        throw "Cannot compare toolchain version '$Version'."
    }
    [version]::new($parsed.Major, $parsed.Minor, [Math]::Max($parsed.Build, 0), [Math]::Max($parsed.Revision, 0))
}

$pinned = @{}
function Add-PinnedVersion {
    param([string]$Name, [string]$Version, [string]$Scope)
    if (-not $script:pinned.ContainsKey($Name)) { $script:pinned[$Name] = [Collections.Generic.List[object]]::new() }
    $script:pinned[$Name].Add([pscustomobject]@{ scope = $Scope; version = $Version })
}

Add-PinnedVersion 'GuestConfiguration' $lock.guestConfiguration 'guestConfiguration'
foreach ($platform in @('Windows', 'Linux')) {
    Add-PinnedVersion 'PSDesiredStateConfiguration' $lock.compiler[$platform] "compiler/$platform"
    foreach ($name in $lock.resources[$platform].Keys) {
        Add-PinnedVersion $name $lock.resources[$platform][$name] "resources/$platform"
    }
}
foreach ($name in $lock.azure.Keys) { Add-PinnedVersion $name $lock.azure[$name] 'azure' }

$toolResults = @(
    foreach ($name in ($pinned.Keys | Sort-Object)) {
        $versions = @($pinned[$name])
        $findParameters = @{ Name = $name; Repository = $Repository; ErrorAction = 'Stop' }
        if ($versions.version -match '-') { $findParameters.AllowPrerelease = $true }
        $latest = Find-Module @findParameters
        $latestComparable = ConvertTo-ComparableVersion ([string]$latest.Version)
        [pscustomobject]@{
            name = $name
            pinned = $versions
            latestAvailable = [string]$latest.Version
            versionDiffersFromLock = [bool](@($versions | Where-Object {
                (ConvertTo-ComparableVersion $_.version) -lt $latestComparable -or
                    ((ConvertTo-ComparableVersion $_.version) -eq $latestComparable -and $_.version -cne [string]$latest.Version)
            }).Count)
        }
    }
)

$temp = Join-Path ([IO.Path]::GetTempPath()) "mc-toolchain-drift-$([guid]::NewGuid())"
$patch = $lock.guestConfigurationPatch
$pinnedPatchStatus = 'unknown'
$pinnedSourceHash = $null
$latestPatchStatus = 'unknown'
$latestSourceHash = $null
$latestGuestVersion = [string]($toolResults | Where-Object name -EQ 'GuestConfiguration' | Select-Object -ExpandProperty latestAvailable)
$patchLine = '$setActionSection.details.deployment.properties.template.resources[2].properties.guestConfiguration = $guestConfigMetadataSection'
try {
    $null = New-Item -ItemType Directory -Path $temp -Force
    Save-Module -Name GuestConfiguration -RequiredVersion $lock.guestConfiguration -Path $temp `
        -Repository $Repository -ErrorAction Stop
    $moduleSource = @(Get-ChildItem -LiteralPath (Join-Path $temp 'GuestConfiguration') -Filter 'GuestConfiguration.psm1' -File -Recurse |
        Where-Object { (Split-Path -Leaf (Split-Path -Parent $_.FullName)) -eq $lock.guestConfiguration })
    if ($moduleSource.Count -ne 1) { throw 'Expected exactly one pinned GuestConfiguration.psm1 after restore.' }
    $pinnedSourceHash = (Get-FileHash -LiteralPath $moduleSource[0].FullName -Algorithm SHA256).Hash
    if ($pinnedSourceHash -ceq $patch.originalSha256) {
        $pinnedPatchStatus = 'patchRequired'
    } elseif ($pinnedSourceHash -ceq $patch.patchedSha256) {
        $pinnedPatchStatus = 'upstreamAlreadyPatched'
    } else {
        $pinnedPatchStatus = 'sourceChangedReviewRequired'
    }

    $latestRoot = Join-Path $temp 'latest'
    $null = New-Item -ItemType Directory -Path $latestRoot -Force
    Save-Module -Name GuestConfiguration -RequiredVersion $latestGuestVersion -Path $latestRoot `
        -Repository $Repository -ErrorAction Stop
    $latestSource = @(Get-ChildItem -LiteralPath (Join-Path $latestRoot 'GuestConfiguration') `
        -Filter 'GuestConfiguration.psm1' -File -Recurse)
    if ($latestSource.Count -ne 1) { throw 'Expected exactly one latest GuestConfiguration.psm1 after restore.' }
    $latestSourceHash = (Get-FileHash -LiteralPath $latestSource[0].FullName -Algorithm SHA256).Hash
    if ($latestSourceHash -ceq $patch.originalSha256) {
        $latestPatchStatus = 'patchStillRequired'
    } elseif ($latestSourceHash -ceq $patch.patchedSha256) {
        $latestPatchStatus = 'upstreamAlreadyPatched'
    } elseif ((Get-Content -LiteralPath $latestSource[0].FullName -Raw).Contains($patchLine)) {
        $latestPatchStatus = 'patchSourceChangedReviewRequired'
    } else {
        $latestPatchStatus = 'upstreamStructureChangedReviewRequired'
    }
} finally {
    if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Recurse -Force }
}

$report = [pscustomobject]@{
    checkedAt = [datetime]::UtcNow.ToString('o')
    repository = $Repository
    tools = $toolResults
    guestConfigurationPatch = [pscustomobject]@{
        pinnedVersion = $lock.guestConfiguration
        pinnedSourceSha256 = $pinnedSourceHash
        pinnedStatus = $pinnedPatchStatus
        latestAvailableVersion = $latestGuestVersion
        latestSourceSha256 = $latestSourceHash
        latestStatus = $latestPatchStatus
    }
}
$json = $report | ConvertTo-Json -Depth 20
Set-Content -LiteralPath $OutputPath -Value $json -Encoding utf8

if ($env:GITHUB_STEP_SUMMARY) {
    $rows = foreach ($tool in $toolResults) {
        "| $($tool.name) | $((@($tool.pinned | ForEach-Object { "$($_.scope): $($_.version)" }) -join ', ')) | $($tool.latestAvailable) | $($tool.versionDiffersFromLock) |"
    }
    @(
        '## Locked toolchain drift'
        ''
        '| Module | Locked version(s) | Latest available | Version differs from lock |'
        '| --- | --- | --- | --- |'
        $rows
        ''
        "GuestConfiguration patch: pinned $($lock.guestConfiguration) **$pinnedPatchStatus** (SHA256: ``$pinnedSourceHash``); latest $latestGuestVersion **$latestPatchStatus** (SHA256: ``$latestSourceHash``)."
    ) | Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY
}

$report
