#Requires -Version 7.6
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$script:RuntimePath = $PSCommandPath

function Write-McJson {
    param([string]$Path, $Value)
    $temp = "$Path.$([guid]::NewGuid()).tmp"
    try {
        $Value | ConvertTo-Json -Depth 100 | Set-Content -LiteralPath $temp -Encoding utf8
        Move-Item -LiteralPath $temp -Destination $Path -Force
    } finally {
        if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp }
    }
}

function Read-McProject {
    param([string]$ProjectPath)
    $root = (Resolve-Path -LiteralPath $ProjectPath -ErrorAction Stop).Path
    if ((Get-FileHash -LiteralPath (Join-Path $root 'McBuilder.psm1')).Hash -ne
        (Get-FileHash -LiteralPath $script:RuntimePath).Hash) { throw 'Repository and downloaded runtime versions differ. Use the runtime shipped with this project or re-export and rebuild.' }
    $config = Get-Content -LiteralPath (Join-Path $root 'config.json') -Raw | ConvertFrom-Json -AsHashtable
    $lock = Get-Content -LiteralPath (Join-Path $root 'toolchain.lock.json') -Raw | ConvertFrom-Json -AsHashtable
    if ($config.project.schemaVersion -ne 2 -or $lock.schemaVersion -ne 1) { throw 'Unsupported authoring project/toolchain schema. Re-export the project.' }
    $id = [guid]::Empty
    if (-not [guid]::TryParse($config.project.policyId, [ref]$id)) { throw 'Project policyId must be a persistent GUID.' }
    if ($config.configName -cnotmatch '^[a-zA-Z_][a-zA-Z0-9_]{0,79}$' -or
        $config.version -notmatch '^\d+\.\d+\.\d+$' -or
        $config.platform -cnotin @('Windows', 'Linux') -or
        $config.mode -cnotin @('Audit', 'AuditAndSet') -or
        $config.project.definitionName -notmatch '^[A-Za-z0-9_-]{1,64}$') { throw 'Invalid project name, version, platform, mode or policy identity.' }
    if ($config.resources.Count -eq 0) { throw 'At least one resource is required.' }
    $release = '{0}_v{1}' -f $config.configName, ($config.version -replace '\.', '_')
    [pscustomobject]@{ Root = $root; Config = $config; Lock = $lock; Release = $release; Output = Join-Path $root 'output' }
}

function ConvertTo-McVersion {
    param([string]$Text)
    $parsed = $null
    if (-not [version]::TryParse(($Text -replace '-.*$', ''), [ref]$parsed)) { return $null }
    [version]::new($parsed.Major, $parsed.Minor, [Math]::Max($parsed.Build, 0), [Math]::Max($parsed.Revision, 0))
}

function Get-McManifestVersion {
    param([string]$Manifest)
    try { [string](Import-PowerShellDataFile -LiteralPath $Manifest -ErrorAction Stop).ModuleVersion } catch { $null }
}

function Get-McModuleManifest {
    param([string]$Cache, [string]$Name, [string]$Version)
    $wanted = ConvertTo-McVersion $Version
    $moduleRoot = Join-Path $Cache $Name
    if ($null -eq $wanted -or -not (Test-Path -LiteralPath $moduleRoot)) { return $null }
    # Mirrors and proxy feeds can normalize 2.12.0.0 to 2.12.0, so compare parsed versions, not folder text.
    $candidates = @(foreach ($directory in Get-ChildItem -LiteralPath $moduleRoot -Directory) {
        $manifest = Join-Path $directory.FullName "$Name.psd1"
        if ((ConvertTo-McVersion $directory.Name) -ne $wanted -or -not (Test-Path -LiteralPath $manifest)) { continue }
        $actual = Get-McManifestVersion $manifest
        if ($actual -and (ConvertTo-McVersion $actual) -ne $wanted) { continue }
        [pscustomobject]@{ Directory = $directory; Manifest = $manifest; ModuleVersion = $actual }
    })
    $exact = $candidates | Where-Object { -not $_.ModuleVersion -or $_.Directory.Name -ceq $_.ModuleVersion } | Select-Object -First 1
    if ($exact) { return $exact.Manifest }
    $candidate = $candidates | Select-Object -First 1
    if (-not $candidate) { return $null }
    # PowerShell only discovers a versioned module when its folder name equals the manifest ModuleVersion
    # (a feed that saved 1.4.0.0 as folder 1.4.0 is invisible to Get-Module and Import-DscResource).
    $target = Join-Path $moduleRoot $candidate.ModuleVersion
    if (Test-Path -LiteralPath $target) { return $null }
    Rename-Item -LiteralPath $candidate.Directory.FullName -NewName $candidate.ModuleVersion -ErrorAction Stop
    Join-Path $target "$Name.psd1"
}

function Restore-McModule {
    param([string]$Cache, [string]$Name, [string]$Version, [string]$Repository)
    $repositoryName = Resolve-McRepository $Repository
    Write-Host "Restoring $Name $Version from $repositoryName into project tool cache..."
    $save = @{ Name = $Name; RequiredVersion = $Version; Path = $Cache; Repository = $repositoryName; ErrorAction = 'Stop' }
    if ($Version -like '*-*') { $save.AllowPrerelease = $true }
    $wanted = ConvertTo-McVersion $Version
    $attempts = 3
    foreach ($attempt in 1..$attempts) {
        try { Save-Module @save; break }
        catch {
            # Feeds and proxies occasionally return a truncated package; drop any incomplete folder and try again.
            $moduleRoot = Join-Path $Cache $Name
            if (Test-Path -LiteralPath $moduleRoot) {
                foreach ($directory in Get-ChildItem -LiteralPath $moduleRoot -Directory) {
                    if ((ConvertTo-McVersion $directory.Name) -eq $wanted -and -not (Test-Path -LiteralPath (Join-Path $directory.FullName "$Name.psd1"))) {
                        Remove-Item -LiteralPath $directory.FullName -Recurse -Force
                    }
                }
            }
            if ($attempt -eq $attempts) { throw }
            Write-Warning "Restoring $Name $Version failed (attempt $attempt of $attempts): $($_.Exception.Message) Retrying..."
            Start-Sleep -Seconds (2 * $attempt)
        }
    }
    Get-McModuleManifest $Cache $Name $Version
}

function Resolve-McRepository {
    param([string]$Repository)
    $name = if ($Repository) { $Repository } elseif ($env:MC_REPOSITORY) { $env:MC_REPOSITORY } else { 'PSGallery' }
    if ($name -notmatch '^[A-Za-z0-9][A-Za-z0-9 ._-]{0,63}$') { throw "Invalid PowerShell repository name '$name'." }
    if (Get-Command Get-PSRepository -ErrorAction SilentlyContinue) {
        $registered = @(Get-PSRepository -ErrorAction SilentlyContinue | ForEach-Object Name)
        if ($registered -notcontains $name) {
            $known = if ($registered.Count) { $registered -join ', ' } else { 'none' }
            throw "PowerShell repository '$name' is not registered on this machine (registered: $known). Pass -Repository <name> (or set MC_REPOSITORY) to use your approved feed or mirror, or register PSGallery with Register-PSRepository -Default."
        }
    }
    $name
}

function Test-McElevated {
    if ($IsWindows) {
        return ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    }
    (& id -u) -eq '0'
}

function Initialize-McTools {
    param($Project, [switch]$RestoreTools, [switch]$Azure, [string]$Repository)
    if (-not $IsWindows -and -not $IsLinux) { throw 'Official authoring supports Windows and Ubuntu, not macOS.' }
    $hostPlatform = if ($IsWindows) { 'Windows' } else { 'Linux' }
    $cache = if ($env:MC_MODULE_CACHE) { $env:MC_MODULE_CACHE } else { Join-Path $Project.Root '.modules' }
    $null = New-Item -ItemType Directory -Path $cache -Force
    $required = [ordered]@{
        PSDesiredStateConfiguration = $Project.Lock.compiler[$hostPlatform]
        GuestConfiguration = $Project.Lock.guestConfiguration
    }
    foreach ($dependency in $Project.Config.dependencies) {
        if ($dependency.name -notmatch '^[A-Za-z][A-Za-z0-9_.-]*$' -or $dependency.version -notmatch '^\d+(\.\d+){1,3}$') {
            throw 'Invalid locked resource dependency.'
        }
        $required[$dependency.name] = $dependency.version
    }
    if ($Azure) { foreach ($name in $Project.Lock.azure.Keys) { $required[$name] = $Project.Lock.azure[$name] } }
    $manifests = @{}
    foreach ($name in $required.Keys) {
        $version = $required[$name]
        if ($name -notmatch '^[A-Za-z][A-Za-z0-9_.-]*$' -or $version -notmatch '^\d+(\.\d+){1,3}(-beta1)?$') {
            throw "Invalid toolchain entry: $name"
        }
        $manifest = Get-McModuleManifest $cache $name $version
        if (-not $manifest) {
            if (-not $RestoreTools) { throw "Missing $name $version in '$cache'. Run package.ps1 -RestoreTools (or deploy.ps1 -RestoreTools for Azure dependencies)." }
            $manifest = Restore-McModule $cache $name $version $Repository
        }
        if (-not $manifest) { throw "Restore did not produce the required manifest for $name $version in '$cache'." }
        $manifests[$name] = $manifest
    }
    $env:PSModulePath = "$cache$([IO.Path]::PathSeparator)$env:PSModulePath"
    $guestSource = Join-Path (Split-Path -Parent $manifests['GuestConfiguration']) 'GuestConfiguration.psm1'
    Invoke-McWorker @{ Cache = $cache } {
        $patch = $Project.Lock.guestConfigurationPatch
        if ($Project.Lock.guestConfiguration -ne '4.12.0' -or $patch.id -ne 'non-vmss-set-index-guard-1') {
            throw 'Unqualified GuestConfiguration version or compatibility patch.'
        }
        $hash = (Get-FileHash -LiteralPath $guestSource -Algorithm SHA256).Hash
        if ($hash -ceq $patch.originalSha256) {
            $source = [IO.File]::ReadAllText($guestSource)
            $line = '$setActionSection.details.deployment.properties.template.resources[2].properties.guestConfiguration = $guestConfigMetadataSection'
            $patched = $source.Replace($line, ('if ($IncludeVMSS) { ' + $line + ' }'))
            $bytes = [Text.UTF8Encoding]::new($false).GetBytes($patched)
            if ([Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes)) -cne $patch.patchedSha256) {
                throw 'Pinned upstream compatibility patch did not match. No module was changed.'
            }
            Write-Warning 'Applying locked GuestConfiguration 4.12.0 non-VMSS compatibility guard to the isolated cache. See OFFICIAL-AUTHORING.md.'
            [IO.File]::WriteAllBytes($guestSource, $bytes)
        } elseif ($hash -cne $patch.patchedSha256) { throw 'GuestConfiguration source does not match the pinned original or patched digest.' }
    }
    Import-Module $manifests['GuestConfiguration'] -Force
    if ($Azure) {
        $loadedAccounts = Get-Module Az.Accounts
        if ($loadedAccounts -and $loadedAccounts.Version.ToString() -ne $Project.Lock.azure['Az.Accounts']) {
            throw 'An incompatible Az.Accounts is already loaded. Start a fresh PowerShell process with the locked toolchain.'
        }
        foreach ($name in @('Az.Accounts','Az.Storage','Az.Resources')) {
            # Autorest submodules search the global session, not this module's private scope.
            Import-Module $manifests[$name] -Global -ErrorAction Stop
        }
    }
    [pscustomobject]@{ Cache = $cache; CompilerVersion = ($required.PSDesiredStateConfiguration -replace '-.*$', '') }
}

function Restore-McToolchain {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$CachePath, [string]$Repository)
    $lock = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'toolchain.lock.json') -Raw | ConvertFrom-Json -AsHashtable
    $platform = if ($IsWindows) { 'Windows' } else { 'Linux' }
    $dependencies = @($lock.resources[$platform].Keys | ForEach-Object { @{ name = $_; version = $lock.resources[$platform][$_] } })
    $env:MC_MODULE_CACHE = $CachePath
    $null = Initialize-McTools ([pscustomobject]@{ Root = $PSScriptRoot; Lock = $lock; Config = @{ dependencies = $dependencies } }) -RestoreTools -Repository $Repository
}

function Invoke-McWorker {
    param($Tools, [scriptblock]$Action)
    # GuestConfiguration resets a shared temp directory inside its module installation.
    $lockPath = Join-Path $Tools.Cache '.mc-worker.lock'
    try { $handle = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None') }
    catch { throw "Another authoring operation is using '$($Tools.Cache)'. Wait for it to finish. $($_.Exception.Message)" }
    try { & $Action } finally { $handle.Dispose() }
}

function Get-McFingerprints {
    param($Project)
    $hashes = [ordered]@{}
    foreach ($file in @('config.json','Configuration.ps1','toolchain.lock.json','McBuilder.psm1','compile.ps1')) {
        $hashes[$file] = (Get-FileHash -LiteralPath (Join-Path $Project.Root $file) -Algorithm SHA256).Hash
    }
    $hashes
}

function Assert-McArchive {
    param($Project, [string]$Path)
    $zip = [IO.Compression.ZipFile]::OpenRead($Path)
    try {
        $size = ($zip.Entries | Measure-Object -Property Length -Sum).Sum
        if ($size -gt 100MB) { throw 'Uncompressed package exceeds the documented 100 MB limit.' }
        $mofs = @($zip.Entries | Where-Object { $_.FullName -notmatch '[/\\]' -and $_.FullName -like '*.mof' })
        if ($mofs.Count -ne 1 -or $mofs[0].FullName -cne "$($Project.Release).mof") { throw 'Package must contain exactly the compiled release MOF at its root.' }
        $entry = $zip.GetEntry("$($Project.Release).metaconfig.json")
        if ($null -eq $entry) { throw 'Official package metadata is missing.' }
        $reader = [IO.StreamReader]::new($entry.Open())
        try { $meta = $reader.ReadToEnd() | ConvertFrom-Json -AsHashtable } finally { $reader.Dispose() }
        if ($meta.Type -cne $Project.Config.mode -or $meta.Version -cne $Project.Config.version) { throw 'Packaged Type/Version does not match project.' }
        foreach ($dep in $Project.Config.dependencies) {
            $entries = @($zip.Entries | Where-Object { $_.FullName -like "Modules/$($dep.name)/*" })
            if ($entries.Count -eq 0) { throw "Missing dependency in official package: $($dep.name)" }
        }
    } finally { $zip.Dispose() }
}

function Build-McPackage {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$ProjectPath, [switch]$RestoreTools, [string]$Repository)
    $project = Read-McProject $ProjectPath
    $tools = Initialize-McTools $project -RestoreTools:$RestoreTools -Repository $Repository
    $null = New-Item -ItemType Directory -Path $project.Output -Force
    foreach ($file in @('build.json','validation.json')) {
        $path = Join-Path $project.Output $file
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path }
    }
    Invoke-McWorker $tools {
        $compiled = Join-Path $project.Output "compiled-$([guid]::NewGuid())"
        try {
            & (Join-Path $PSHOME $(if ($IsWindows) { 'pwsh.exe' } else { 'pwsh' })) -NoProfile -NonInteractive -File (Join-Path $project.Root 'compile.ps1') `
                -SourcePath (Join-Path $project.Root 'Configuration.ps1') -ConfigurationName $project.Release `
                -CompilerVersion $tools.CompilerVersion -OutputPath $compiled
            if ($LASTEXITCODE -ne 0) { throw "Official DSC compilation failed (exit $LASTEXITCODE). No fallback MOF was generated." }
            $mofs = @(Get-ChildItem -LiteralPath $compiled -Filter '*.mof' -File)
            if ($mofs.Count -ne 1) { throw 'Compiler must produce exactly one MOF.' }
            $package = New-GuestConfigurationPackage -Name $project.Release -Configuration $mofs[0].FullName `
                -Type $project.Config.mode -Version $project.Config.version -Path $project.Output -Force
            Assert-McArchive $project $package.Path
            $build = [ordered]@{
                schemaVersion = 1; packageFile = "$($project.Release).zip"; packageHash = (Get-FileHash -LiteralPath $package.Path -Algorithm SHA256).Hash
                fingerprints = Get-McFingerprints $project; releaseName = $project.Release; platform = $project.Config.platform
                mode = $project.Config.mode; version = $project.Config.version; builtAt = [datetime]::UtcNow.ToString('o')
                powershell = $PSVersionTable.PSVersion.ToString(); guestConfiguration = $project.Lock.guestConfiguration
                generator = $project.Config.generator
            }
            Write-McJson (Join-Path $project.Output 'build.json') $build
            Write-Host 'Official package built. Next: explicitly test it on a trusted, matching-OS test machine before deployment.'
            [pscustomobject]$build
        } finally {
            if (Test-Path -LiteralPath $compiled) { Remove-Item -LiteralPath $compiled -Recurse -Force }
        }
    }
}

function Assert-McBuild {
    param($Project, [switch]$RequireValidation)
    $buildFile = Join-Path $Project.Output 'build.json'
    if (-not (Test-Path -LiteralPath $buildFile -PathType Leaf)) {
        throw 'No build found in the output folder. Run package.ps1 first, then test.ps1 -AcknowledgeExecution, before continuing.'
    }
    $build = Get-Content -LiteralPath $buildFile -Raw | ConvertFrom-Json -AsHashtable
    if ($build.schemaVersion -ne 1 -or $build.packageFile -cne "$($Project.Release).zip") { throw 'Invalid build record. Rebuild the project.' }
    $fingerprints = Get-McFingerprints $Project
    foreach ($key in $fingerprints.Keys) {
        if ($build.fingerprints[$key] -cne $fingerprints[$key]) { throw "Stale build: '$key' changed. Rebuild and revalidate." }
    }
    $packagePath = Join-Path $Project.Output $build.packageFile
    if (-not (Test-Path -LiteralPath $packagePath -PathType Leaf)) { throw "Package file '$($build.packageFile)' is missing from the output folder. Rebuild with package.ps1." }
    if ((Get-FileHash -LiteralPath $packagePath -Algorithm SHA256).Hash -cne $build.packageHash) { throw 'Package bytes changed. Rebuild and revalidate.' }
    if ($RequireValidation) {
        $receiptFile = Join-Path $Project.Output 'validation.json'
        if (-not (Test-Path -LiteralPath $receiptFile -PathType Leaf)) {
            throw 'No validation receipt found. Run test.ps1 -AcknowledgeExecution (add -Remediate -DisposableEnvironment for AuditAndSet) on a trusted test host before publishing.'
        }
        $report = Get-Content -LiteralPath $receiptFile -Raw | ConvertFrom-Json -AsHashtable
        if ($report.schemaVersion -ne 1 -or $report.status -cne 'Validated' -or $report.packageHash -cne $build.packageHash -or
            $report.platform -cne $Project.Config.platform -or $report.guestConfiguration -cne $Project.Lock.guestConfiguration) {
            throw 'Missing, failed or stale package validation.'
        }
        if ($Project.Config.mode -eq 'AuditAndSet' -and $report.remediationVerified -ne $true) {
            throw 'AuditAndSet requires successful remediation and repeat-evaluation checks on a disposable test host.'
        }
    }
    [pscustomobject]@{ Build = $build; Path = $packagePath }
}

function Get-McReasonText {
    param($Resources, [int]$Limit = 400)
    $phrases = foreach ($resource in @($Resources)) {
        $propertyReasons = if ($resource['properties']) { $resource['properties']['Reasons'] } else { @() }
        foreach ($reason in @($resource['reasons']) + @($propertyReasons)) {
            if ($null -ne $reason -and $reason['phrase']) { ([string]$reason['phrase'] -replace '\s+', ' ').Trim() }
        }
    }
    $text = (@($phrases | Select-Object -Unique) | Select-Object -First 2) -join ' | '
    if ($text.Length -gt $Limit) { $text = $text.Substring(0, $Limit) + '...' }
    $text
}

function Assert-McEvaluation {
    param($Result, [int]$ExpectedResources, [string[]]$ExpectedIds = @())
    if ($null -eq $Result) { throw 'Evaluation returned no result.' }
    $data = $Result | ConvertTo-Json -Depth 100 | ConvertFrom-Json -AsHashtable
    $allowed = @('True','False','Compliant','NonCompliant')
    if ([string]$data.complianceStatus -notin $allowed) { throw 'Evaluation returned an invalid compliance status.' }
    if ($data['errors'] -or $data['error'] -or $data['status'] -in @('Failed','Error')) { throw 'Package evaluation reported an execution error.' }
    $resources = @($data.resources)
    if ($resources.Count -lt $ExpectedResources) {
        # A failing agent returns one placeholder resource; its reason holds the real cause.
        $detail = Get-McReasonText $resources
        $suffix = if ($detail) { " The Machine Configuration agent reported: $detail" } else { '' }
        throw "Evaluation returned $($resources.Count) resources; expected at least $ExpectedResources.$suffix"
    }
    foreach ($resource in $resources) {
        if ([string]$resource['complianceStatus'] -notin $allowed -or $resource['errors'] -or $resource['error'] -or $resource['status'] -in @('Failed','Error')) {
            throw 'A resource failed evaluation or returned an invalid compliance status.'
        }
        $propertyReasons = if ($resource['properties']) { $resource['properties']['Reasons'] } else { @() }
        foreach ($reason in @($resource['reasons']) + @($propertyReasons)) {
            if ($null -ne $reason -and [string]$reason['code'] -match '(DscConfigurationExecutionFailed|Exception|ExecutionError|ResourceNotFound|GetConfigurationError)') {
                $detail = Get-McReasonText @($resource)
                throw "Resource evaluation failed: $($reason['code'])$(if ($detail) { " - $detail" })"
            }
        }
    }
    $returnedIds = @($resources | ForEach-Object {
        $resourceId = if ($_['properties']) { $_['properties']['ResourceId'] } else { $null }
        if (-not $resourceId) { $resourceId = $_['ResourceId'] }
        $resourceId
    } | Where-Object { $null -ne $_ -and $_ -ne '' })
    foreach ($id in $ExpectedIds) {
        if ($id -notin $returnedIds) { throw "Expected resource '$id' is absent from the evaluation result." }
    }
    $data
}

function Assert-McEvaluationCulture {
    param([string]$Platform, [string]$CultureName, $Resources)
    if ($Platform -eq 'Windows' -and $CultureName -cne 'en-US' -and
        @($Resources | Where-Object schemaName -CEQ 'AuditPolicySubcategory').Count -gt 0) {
        throw "Windows AuditPolicySubcategory evaluation depends on localized auditpol names and is only qualified on the en-US system locale (current: $CultureName). Run test.ps1 on an en-US Windows host or remove those resources."
    }
}

function Test-McPackage {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$ProjectPath, [switch]$AcknowledgeExecution,
        [switch]$Remediate, [switch]$DisposableEnvironment, [switch]$RestoreTools, [string]$Repository)
    if (-not $AcknowledgeExecution) { throw 'Get/Test executes package code. Review it and pass -AcknowledgeExecution on a trusted test host.' }
    if ($Remediate -and -not $DisposableEnvironment) { throw 'Remediation modifies this machine. Use -DisposableEnvironment only on an explicitly approved disposable host.' }
    if (($IsWindows -or $IsLinux) -and -not (Test-McElevated)) {
        if ($IsWindows) { throw 'Windows package evaluation writes to C:\ProgramData\GuestConfig and requires an elevated (Run as administrator) PowerShell session on a trusted test host. No automatic elevation is performed.' }
        throw 'Linux package evaluation requires root on a trusted disposable host. Rerun explicitly with sudo; no automatic elevation is performed.'
    }
    $project = Read-McProject $ProjectPath
    $hostPlatform = if ($IsWindows) { 'Windows' } elseif ($IsLinux) { 'Linux' } else { 'Unsupported' }
    if ($hostPlatform -cne $project.Config.platform) { throw "Test this $($project.Config.platform) package on a matching-OS test host." }
    if ($hostPlatform -eq 'Windows') {
        Assert-McEvaluationCulture $hostPlatform (Get-WinSystemLocale).Name $project.Config.resources
    }
    if ($Remediate -and $project.Config.mode -cne 'AuditAndSet') { throw 'Audit packages must not be remediated.' }
    $build = Assert-McBuild $project
    $expectedIds = @($project.Config.resources | ForEach-Object { "[$($_.schemaName)]$($_.instanceName)" })
    $tools = Initialize-McTools $project -RestoreTools:$RestoreTools -Repository $Repository
    $receipt = Join-Path $project.Output 'validation.json'
    if (Test-Path -LiteralPath $receipt) { Remove-Item -LiteralPath $receipt }
    Invoke-McWorker $tools {
        try {
            $results = @()
            $result = Get-GuestConfigurationPackageComplianceStatus -Path $build.Path
            $results += Assert-McEvaluation $result $project.Config.resources.Count $expectedIds
            if ($Remediate) {
                foreach ($iteration in 1..2) {
                    $applied = Assert-McApplyReport (Start-GuestConfigurationPackageRemediation -Path $build.Path) $project.Config.resources.Count $expectedIds
                    $results += $applied
                    $after = Assert-McEvaluation (Get-GuestConfigurationPackageComplianceStatus -Path $build.Path) $project.Config.resources.Count $expectedIds
                    if ([string]$after.complianceStatus -notin @('True','Compliant')) { throw "Remediation iteration $iteration did not converge." }
                    $results += $after
                }
            }
            $report = @{ schemaVersion = 1; status = 'Validated'; packageHash = $build.Build.packageHash
                platform = $hostPlatform; guestConfiguration = $project.Lock.guestConfiguration
                remediationVerified = [bool]$Remediate; evaluatedAt = [datetime]::UtcNow.ToString('o'); evaluations = $results }
            Write-McJson $receipt $report
            [pscustomobject]$report
        } catch {
            Write-McJson $receipt @{ schemaVersion = 1; status = 'Failed'; packageHash = $build.Build.packageHash; error = $_.Exception.Message }
            throw
        }
    }
}

function Assert-McApplyReport {
    param($Result, [int]$ExpectedResources, [string[]]$ExpectedIds = @())
    $report = Assert-McEvaluation $Result $ExpectedResources $ExpectedIds
    if ([string]$report.complianceStatus -notin @('True','Compliant')) {
        throw 'Remediation reported failure or noncompliance. A later successful Get cannot validate a failed Set.'
    }
    $report
}

function New-McPolicy {
    [CmdletBinding()]
    param([Parameter(Mandatory)][string]$ProjectPath, [Parameter(Mandatory)][uri]$ContentUri,
        [switch]$UseSystemAssignedIdentity, [string]$ManagedIdentityResourceId,
        [switch]$RestoreTools, [string]$Repository)
    if ($ContentUri.Scheme -cne 'https' -and -not ($ContentUri.IsLoopback -and $ContentUri.Scheme -eq 'http')) { throw 'Package URI must use HTTPS (HTTP is allowed only for loopback tests).' }
    if ($UseSystemAssignedIdentity -and $ManagedIdentityResourceId) {
        throw 'Choose either -UseSystemAssignedIdentity or -ManagedIdentityResourceId, not both.'
    }
    if ($ManagedIdentityResourceId -and $ManagedIdentityResourceId -notmatch '^/subscriptions/[0-9a-fA-F-]{36}/resourceGroups/[^/]+/providers/Microsoft\.ManagedIdentity/userAssignedIdentities/[^/]+$') {
        throw 'ManagedIdentityResourceId must be a user-assigned managed identity resource ID.'
    }
    $project = Read-McProject $ProjectPath
    $build = Assert-McBuild $project -RequireValidation
    $tools = Initialize-McTools $project -RestoreTools:$RestoreTools -Repository $Repository
    Invoke-McWorker $tools {
        $parameters = @{
            PolicyId = $project.Config.project.policyId; PolicyVersion = $project.Config.version
            ContentVersion = $project.Config.version; ContentUri = $ContentUri
            DisplayName = "Machine Configuration: $($project.Config.configName)"
            Description = $(if ($project.Config.description) { $project.Config.description } else { "Machine Configuration: $($project.Config.configName)" })
            Platform = $project.Config.platform; Mode = $(if ($project.Config.mode -eq 'Audit') { 'Audit' } else { 'ApplyAndAutoCorrect' })
            Path = Join-Path $project.Output 'policies'; IncludeVMSS = $false
        }
        if (-not $project.Config.project.includeArc) { $parameters.ExcludeArcMachines = $true }
        if ($UseSystemAssignedIdentity) { $parameters.UseSystemAssignedIdentity = $true; $parameters.LocalContentPath = $build.Path }
        if ($ManagedIdentityResourceId) { $parameters.ManagedIdentityResourceId = $ManagedIdentityResourceId }
        $policy = New-GuestConfigurationPolicy @parameters
        $document = Get-Content -LiteralPath $policy.Path -Raw | ConvertFrom-Json -AsHashtable
        if ($document.properties.metadata.guestConfiguration.contentHash -cne $build.Build.packageHash) {
            throw 'Official policy hash differs from the validated package. No policy was published.'
        }
        [pscustomobject]@{ Path = $policy.Path; PolicyId = $project.Config.project.policyId; DefinitionName = $project.Config.project.definitionName }
    }
}

function Invoke-McAzureCli {
    param([string[]]$Arguments)
    $output = & az @Arguments --only-show-errors --output json
    if ($LASTEXITCODE -ne 0) { throw "Azure CLI $($Arguments[0]) $($Arguments[1]) failed (exit $LASTEXITCODE)." }
    if ($output) { ($output -join "`n") | ConvertFrom-Json }
}

function Write-McPublishLog {
    param([string]$Path, [string]$Message)
    $line = "$([datetime]::UtcNow.ToString('o')) $Message"
    Add-Content -LiteralPath $Path -Value $line -Encoding utf8
    Write-Verbose $Message
}

function Publish-McPackage {
    [CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
    param([Parameter(Mandatory)][string]$ProjectPath, [Parameter(Mandatory)][guid]$TenantId,
        [Parameter(Mandatory)][guid]$SubscriptionId, [Parameter(Mandatory)][string]$StorageAccountName,
        [string]$ContainerName = 'guestconfiguration', [ValidateRange(1,6)][int]$SasExpiryDays = 6,
        [string]$ManagementGroupId, [string]$ManagedIdentityResourceId, [switch]$UseSystemAssignedIdentity,
        [switch]$SkipLogin, [switch]$RestoreTools, [switch]$AllowReleaseUpgrade, [switch]$UseAzureCli, [string]$Repository)
    if ($StorageAccountName -cnotmatch '^[a-z0-9]{3,24}$') { throw 'StorageAccountName must contain 3-24 lowercase letters or digits.' }
    if ($ContainerName -cnotmatch '^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$' -or $ContainerName -match '--') {
        throw 'ContainerName must contain 3-63 lowercase letters, digits or single hyphens, and start and end with a letter or digit.'
    }
    if ($ManagementGroupId -and $ManagementGroupId -cnotmatch '^[A-Za-z0-9._-]{1,90}$') {
        throw 'ManagementGroupId must be a 1-90 character Azure management group ID.'
    }
    if ($UseSystemAssignedIdentity -and $ManagedIdentityResourceId) {
        throw 'Choose either -UseSystemAssignedIdentity or -ManagedIdentityResourceId, not both.'
    }
    if ($ManagedIdentityResourceId -and $ManagedIdentityResourceId -notmatch '^/subscriptions/[0-9a-fA-F-]{36}/resourceGroups/[^/]+/providers/Microsoft\.ManagedIdentity/userAssignedIdentities/[^/]+$') {
        throw 'ManagedIdentityResourceId must be a user-assigned managed identity resource ID.'
    }
    if ($UseAzureCli -and -not (Get-Command az -ErrorAction SilentlyContinue)) {
        throw 'Azure CLI was not found. Install az or omit -UseAzureCli to use the current Az PowerShell login.'
    }
    $project = Read-McProject $ProjectPath
    $build = Assert-McBuild $project -RequireValidation
    $logPath = Join-Path $project.Output 'deployment.log'
    $null = Initialize-McTools $project -RestoreTools:$RestoreTools -Azure -Repository $Repository
    $definitionScope = if ($ManagementGroupId) { "/providers/Microsoft.Management/managementGroups/$ManagementGroupId" } else { "/subscriptions/$SubscriptionId" }
    $identityMode = if ($ManagedIdentityResourceId) { 'user-assigned managed identity' } elseif ($UseSystemAssignedIdentity) { 'system-assigned managed identity' } else { "read-only SAS ($SasExpiryDays day(s))" }
    Write-McPublishLog $logPath "Validated package $($project.Release), SHA256 $($build.Build.packageHash)."
    Write-McPublishLog $logPath "Preparing publication of '$($project.Config.project.definitionName)' at '$definitionScope' using $identityMode."
    Disable-AzContextAutosave -Scope Process | Out-Null
    if ($UseAzureCli) {
        $account = Invoke-McAzureCli @('account','show','--subscription',$SubscriptionId.ToString())
        if ($account.tenantId -ne $TenantId.ToString() -or $account.id -ne $SubscriptionId.ToString()) {
            throw 'Azure CLI account does not match the explicitly requested tenant/subscription.'
        }
        $token = Invoke-McAzureCli @('account','get-access-token','--subscription',$SubscriptionId.ToString())
        if ($token.tenant -ne $TenantId.ToString() -or $token.subscription -ne $SubscriptionId.ToString()) { throw 'Azure CLI token is for a different tenant/subscription.' }
        # Az.Accounts 5.3.3 accepts an ARM token but has no storage-token parameter.
        # Reuse CLI auth for blob operations; keep official policy generation/upsert shared.
        Connect-AzAccount -AccessToken $token.accessToken -AccountId $account.user.name -Tenant $TenantId `
            -Subscription $SubscriptionId -Scope Process | Out-Null
        $token = $null
    } elseif (-not $SkipLogin) { Connect-AzAccount -Tenant $TenantId -Subscription $SubscriptionId -Scope Process | Out-Null }
    $context = Get-AzContext
    if ($null -eq $context -or $context.Tenant.Id -ne $TenantId.ToString() -or $context.Subscription.Id -ne $SubscriptionId.ToString()) {
        throw 'Azure context does not match the explicitly requested tenant/subscription. No Azure writes were performed.'
    }
    Write-McPublishLog $logPath 'Azure tenant and subscription context verified.'
    $existingDefinitions = if ($ManagementGroupId) {
        Get-AzPolicyDefinition -ManagementGroupName $ManagementGroupId -Custom
    } else {
        Get-AzPolicyDefinition -SubscriptionId $SubscriptionId -Custom
    }
    $existing = $existingDefinitions |
        Where-Object { $_.Name -eq $project.Config.project.definitionName }
    if ($existing) {
        $metadata = if ($existing -is [Collections.IDictionary]) {
            $existing['Metadata']
        } elseif ($existing.PSObject.Properties['Metadata']) {
            $existing.Metadata
        } else { $null }
        $guestMetadata = if ($metadata -is [Collections.IDictionary]) {
            $metadata['guestConfiguration']
        } elseif ($metadata -and $metadata.PSObject.Properties['guestConfiguration']) {
            $metadata.guestConfiguration
        } else { $null }
        $managedRelease = if ($guestMetadata -is [Collections.IDictionary]) {
            $guestMetadata['name']
        } elseif ($guestMetadata -and $guestMetadata.PSObject.Properties['name']) {
            $guestMetadata.name
        } else { $null }
        if (-not $managedRelease) {
            throw "A policy definition named '$($project.Config.project.definitionName)' already exists at '$definitionScope' but is not managed by this builder. Choose another definition name."
        }
        if ($managedRelease -ne $project.Release -and -not $AllowReleaseUpgrade) {
            throw 'This changes the guest assignment release name. Review and retire old corrective assignments before using -AllowReleaseUpgrade. The definition was not changed.'
        }
    }
    $blobName = "$($project.Release)-$($build.Build.packageHash.ToLower()).zip"
    $expiry = [datetime]::UtcNow.AddDays($SasExpiryDays)
    $operation = "Upload '$blobName' to '$StorageAccountName/$ContainerName' and publish definition '$($project.Config.project.definitionName)' at '$definitionScope'"
    if (-not $PSCmdlet.ShouldProcess($definitionScope, $operation)) {
        Write-McPublishLog $logPath "Preview only: $operation."
        return [pscustomobject]@{ status = 'WhatIf'; definitionName = $project.Config.project.definitionName
            definitionScope = $definitionScope; blobName = $blobName; packageHash = $build.Build.packageHash }
    }
    Write-McPublishLog $logPath "Uploading validated package as '$blobName'."
    if ($UseAzureCli) {
        $common = @('--account-name',$StorageAccountName,'--auth-mode','login','--subscription',$SubscriptionId.ToString())
        $null = Invoke-McAzureCli (@('storage','container','create','--name',$ContainerName,'--public-access','off') + $common)
        $null = Invoke-McAzureCli (@('storage','blob','upload','--container-name',$ContainerName,'--name',$blobName,'--file',$build.Path,'--overwrite','true') + $common)
        if ($UseSystemAssignedIdentity -or $ManagedIdentityResourceId) {
            $uri = "https://$StorageAccountName.blob.$($context.Environment.StorageEndpointSuffix)/$ContainerName/$blobName"
        } else {
            $uri = Invoke-McAzureCli (@('storage','blob','generate-sas','--container-name',$ContainerName,'--name',$blobName,
                '--permissions','r','--https-only','--as-user','--full-uri','--start',([datetime]::UtcNow.AddMinutes(-5).ToString('yyyy-MM-ddTHH:mm:ssZ')),
                '--expiry',$expiry.ToString('yyyy-MM-ddTHH:mm:ssZ')) + $common)
        }
    } else {
        $storage = New-AzStorageContext -StorageAccountName $StorageAccountName -UseConnectedAccount -Environment $context.Environment.Name
        $containers = @(Get-AzStorageContainer -Context $storage)
        if (-not ($containers | Where-Object Name -EQ $ContainerName)) {
            New-AzStorageContainer -Name $ContainerName -Context $storage -Permission Off | Out-Null
        }
        Set-AzStorageBlobContent -File $build.Path -Container $ContainerName -Blob $blobName -Context $storage -Force | Out-Null
        if ($UseSystemAssignedIdentity -or $ManagedIdentityResourceId) {
            $uri = "https://$StorageAccountName.blob.$($context.Environment.StorageEndpointSuffix)/$ContainerName/$blobName"
        } else {
            $uri = New-AzStorageBlobSASToken -Container $ContainerName -Blob $blobName -Context $storage `
                -Permission r -Protocol HttpsOnly -StartTime ([datetime]::UtcNow.AddMinutes(-5)) -ExpiryTime $expiry -FullUri
        }
    }
    $verifyPath = Join-Path ([IO.Path]::GetTempPath()) "mc-publish-verify-$([guid]::NewGuid()).zip"
    try {
        if ($UseAzureCli) {
            $null = Invoke-McAzureCli (@('storage','blob','download','--container-name',$ContainerName,'--name',$blobName,
                '--file',$verifyPath,'--overwrite','true') + $common)
        } else {
            Get-AzStorageBlobContent -Container $ContainerName -Blob $blobName -Context $storage -Destination $verifyPath -Force | Out-Null
        }
        $uploadedHash = (Get-FileHash -LiteralPath $verifyPath -Algorithm SHA256).Hash
        if ($uploadedHash -cne $build.Build.packageHash) { throw 'Uploaded package bytes do not match the validated build. The policy definition was not published.' }
    } finally {
        if (Test-Path -LiteralPath $verifyPath) { Remove-Item -LiteralPath $verifyPath -Force }
    }
    Write-McPublishLog $logPath 'Uploaded package SHA256 matches the validated build.'
    $policyParameters = @{ ProjectPath = $project.Root; ContentUri = $uri }
    if ($UseSystemAssignedIdentity) { $policyParameters.UseSystemAssignedIdentity = $true }
    if ($ManagedIdentityResourceId) { $policyParameters.ManagedIdentityResourceId = $ManagedIdentityResourceId }
    $policy = New-McPolicy @policyParameters
    $definitionParameters = @{ Name = $project.Config.project.definitionName; Policy = (Get-Content -LiteralPath $policy.Path -Raw) }
    if ($ManagementGroupId) { $definitionParameters.ManagementGroupName = $ManagementGroupId }
    else { $definitionParameters.SubscriptionId = $SubscriptionId }
    $definition = New-AzPolicyDefinition @definitionParameters
    Write-McPublishLog $logPath "Published definition '$($project.Config.project.definitionName)' at '$definitionScope'."
    $deployment = @{ schemaVersion = 1; tenantId = $TenantId; subscriptionId = $SubscriptionId
        definitionId = $definition.Id; blobName = $blobName; storageAccount = $StorageAccountName; container = $ContainerName
        definitionScope = $definitionScope; packageHash = $build.Build.packageHash; releaseName = $project.Release
        packageAccess = $identityMode; sasExpiresAt = $(if ($UseSystemAssignedIdentity -or $ManagedIdentityResourceId) { $null } else { $expiry.ToString('o') }) }
    Write-McJson (Join-Path $project.Output 'deployment.json') $deployment
    if (-not ($UseSystemAssignedIdentity -or $ManagedIdentityResourceId)) {
        Write-Warning "SAS expires $($expiry.ToString('u')). Renew by redeploying the same validated package before expiry."
    }
    Write-Host 'Definition published. No policy assignment or remediation was started. Follow the README for the explicit next step.'
    [pscustomobject]$deployment
}

Export-ModuleMember -Function Build-McPackage, Test-McPackage, New-McPolicy, Publish-McPackage, Restore-McToolchain
