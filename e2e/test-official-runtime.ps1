#Requires -Version 7.6
param([Parameter(Mandatory)][string]$ProjectPath)
$ErrorActionPreference = 'Stop'
$module = Import-Module (Join-Path $ProjectPath 'McBuilder.psm1') -PassThru -Force
& $module {
    param($root)
    function Assert($value, $message) { if (-not $value) { throw $message } }
    function Throws([scriptblock]$action, $pattern) {
        $caught = $null
        try { & $action | Out-Null } catch { $caught = $_ }
        Assert ($null -ne $caught -and $caught.Exception.Message -match $pattern) "Expected '$pattern'; received '$caught'"
    }
    $project = Read-McProject $root
    $null = New-Item -ItemType Directory -Path $project.Output -Force
    $package = Join-Path $project.Output "$($project.Release).zip"
    Set-Content -LiteralPath $package 'unit test bytes'
    $hash = (Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash
    $build = @{ schemaVersion = 1; packageFile = "$($project.Release).zip"; packageHash = $hash; fingerprints = Get-McFingerprints $project }
    Write-McJson (Join-Path $project.Output 'build.json') $build
    $receipt = @{ schemaVersion = 1; status = 'Validated'; packageHash = $hash; platform = $project.Config.platform;
        guestConfiguration = $project.Lock.guestConfiguration; remediationVerified = $false }
    Write-McJson (Join-Path $project.Output 'validation.json') $receipt
    $null = Assert-McBuild $project -RequireValidation
    $buildFile = Join-Path $project.Output 'build.json'
    $receiptFile = Join-Path $project.Output 'validation.json'
    $savedBuild = Get-Content -LiteralPath $buildFile -Raw
    $savedReceipt = Get-Content -LiteralPath $receiptFile -Raw
    Remove-Item -LiteralPath $receiptFile
    Throws { Assert-McBuild $project -RequireValidation } 'No validation receipt found\. Run test\.ps1'
    $null = Assert-McBuild $project
    Set-Content -LiteralPath $receiptFile $savedReceipt
    Move-Item -LiteralPath $package "$package.bak"
    Throws { Assert-McBuild $project } "Package file '.+' is missing.*package\.ps1"
    Move-Item -LiteralPath "$package.bak" $package
    Remove-Item -LiteralPath $buildFile
    Throws { Assert-McBuild $project } 'No build found.*Run package\.ps1 first'
    Throws { Assert-McBuild $project -RequireValidation } 'No build found'
    Set-Content -LiteralPath $buildFile $savedBuild
    $null = Assert-McBuild $project -RequireValidation
    $receipt.packageHash = 'wrong'
    Write-McJson (Join-Path $project.Output 'validation.json') $receipt
    Throws { Assert-McBuild $project -RequireValidation } 'validation'
    $receipt.packageHash = $hash
    Write-McJson (Join-Path $project.Output 'validation.json') $receipt
    Add-Content -LiteralPath $package 'changed'
    Throws { Assert-McBuild $project } 'bytes changed'
    Set-Content -LiteralPath $package 'unit test bytes'
    $source = Get-Content -LiteralPath (Join-Path $root 'Configuration.ps1') -Raw
    Add-Content -LiteralPath (Join-Path $root 'Configuration.ps1') '# change'
    Throws { Assert-McBuild $project } 'Stale build'
    [IO.File]::WriteAllText((Join-Path $root 'Configuration.ps1'), $source)
    $build.fingerprints = Get-McFingerprints $project
    Write-McJson (Join-Path $project.Output 'build.json') $build
    $evaluation = @{ complianceStatus = $false; resources = @(@{ complianceStatus = $false; reasons = @(@{ code = 'ExpectedDrift'; phrase = 'Marker absent' }) }) }
    $result = Assert-McEvaluation $evaluation 1
    Assert ($result.complianceStatus -eq $false) 'Expected drift should not be an execution failure'
    Throws { Assert-McEvaluation $null 1 } 'no result'
    Throws { Assert-McEvaluation @{ complianceStatus = 'Unknown'; resources = @() } 1 } 'invalid'
    Throws { Assert-McEvaluation @{ complianceStatus = $false; resources = @() } 1 } 'resources'
    $missingExpectedIdShapes = @(
        @{ complianceStatus = $true },
        @{ complianceStatus = $true; reasons = @() },
        @{ complianceStatus = $true; reasons = @(); properties = @{ ResourceId = '[Registry]Other'; Reasons = @() } },
        @{ complianceStatus = $true; ResourceId = '[Registry]Other'; reasons = @(); properties = @{ Reasons = @() } }
    )
    foreach ($resourceShape in $missingExpectedIdShapes) {
        Throws {
            Assert-McEvaluation @{ complianceStatus = $true; resources = @($resourceShape) } 1 @('[Registry]Expected')
        } "Expected resource '.+' is absent"
    }
    Throws {
        Assert-McEvaluationCulture 'Windows' 'de-DE' @(@{ schemaName = 'AuditPolicySubcategory' })
    } 'localized auditpol names.*en-US'
    Assert-McEvaluationCulture 'Windows' 'en-US' @(@{ schemaName = 'AuditPolicySubcategory' })
    $expectedResource = @{ complianceStatus = $true; ResourceId = '[Registry]Expected'; reasons = @(); properties = @{ Reasons = @() } }
    $unexpectedResource = @{ complianceStatus = $true; ResourceId = '[Registry]Unexpected'; reasons = @(); properties = @{ Reasons = @() } }
    $null = Assert-McEvaluation @{ complianceStatus = $true; resources = @($expectedResource, $unexpectedResource) } 2 @('[Registry]Expected')
    $agentPhrase = "sysctl: setting key `"fs.suid_dumpable`", ignoring: Read-only file system`r`nThe SendConfigurationApply function did not succeed."
    $agentFailure = @{ complianceStatus = $false; resources = @(@{ complianceStatus = $false
        properties = @{ ResourceId = 'GuestConfig agent failed to compute compliance status.'; Reasons = @(@{ Code = 'DscConfigurationExecutionFailed'; Phrase = $agentPhrase }) }
        reasons = @(@{ code = 'DscConfigurationExecutionFailed'; phrase = $agentPhrase }) }) }
    Throws { Assert-McEvaluation $agentFailure 5 } 'expected at least 5\. The Machine Configuration agent reported: sysctl: setting key.*Read-only file system The SendConfigurationApply'
    Throws { Assert-McEvaluation $agentFailure 1 } 'Resource evaluation failed: DscConfigurationExecutionFailed - sysctl: setting key.*Read-only file system'
    $message = $null; try { $null = Assert-McEvaluation $agentFailure 5 } catch { $message = $_.Exception.Message }
    Assert (([regex]::Matches($message, 'Read-only file system')).Count -eq 1) 'A reason repeated in reasons and properties must be reported once'
    $longFailure = @{ complianceStatus = $false; resources = @(@{ complianceStatus = $false; reasons = @(@{ code = 'DscConfigurationExecutionFailed'; phrase = ('x' * 2000) }) }) }
    $message = $null; try { $null = Assert-McEvaluation $longFailure 3 } catch { $message = $_.Exception.Message }
    Assert ($message.Length -lt 600 -and $message.EndsWith('...')) 'A very long agent message must be truncated'
    Throws { Assert-McEvaluation @{ complianceStatus = $false; resources = @(@{ complianceStatus = $null }) } 1 } 'invalid'
    Throws { Assert-McEvaluation @{ complianceStatus = $false; error = 'Execution failed'; resources = @() } 1 } 'execution error'
    $evaluation.resources[0].reasons[0].code = 'GetConfigurationException'
    Throws { Assert-McEvaluation $evaluation 1 } 'evaluation failed'
    $evaluation.resources[0].reasons[0].code = 'DscConfigurationExecutionFailed'
    Throws { Assert-McEvaluation $evaluation 1 } 'evaluation failed'
    $evaluation.resources[0].reasons[0].code = 'ExpectedDrift'
    Throws { Assert-McEvaluation $evaluation 1 @('[Registry]Marker') } 'absent'
    Throws { Assert-McApplyReport $evaluation 1 } 'failed Set'
    $failedApply = @{ complianceStatus = $false; resources = @(@{
        complianceStatus = $false; reasons = @(@{ code = 'DscConfigurationExecutionFailed'; phrase = 'Group was empty after file creation' })
    }) }
    Throws { Assert-McApplyReport $failedApply 1 } 'evaluation failed'
    $subsequentGet = @{ complianceStatus = $true; resources = @(@{ complianceStatus = $true; reasons = @() }) }
    $null = Assert-McEvaluation $subsequentGet 1
    $null = Assert-McApplyReport $subsequentGet 1
    Throws { Test-McPackage -ProjectPath $root } 'AcknowledgeExecution'
    Throws { Test-McPackage -ProjectPath $root -AcknowledgeExecution -Remediate } 'DisposableEnvironment'

    function script:Test-McElevated { $false }
    Throws { Test-McPackage -ProjectPath $root -AcknowledgeExecution } $(if ($IsWindows) { 'administrator' } else { 'requires root' })
    Assert ((Get-Content -LiteralPath (Join-Path $project.Output 'validation.json') -Raw | ConvertFrom-Json).status -eq 'Validated') 'An elevation failure must not touch the validation receipt'

    $cache = Join-Path $project.Output 'manifest-cache'
    foreach ($entry in @(@('PSDscResources', '2.12.0'), @('Az.Accounts', '5.3.3'))) {
        $null = New-Item -ItemType Directory -Path (Join-Path $cache "$($entry[0])/$($entry[1])") -Force
        Set-Content -LiteralPath (Join-Path $cache "$($entry[0])/$($entry[1])/$($entry[0]).psd1") '@{}'
    }
    Assert ((Get-McModuleManifest $cache 'PSDscResources' '2.12.0.0') -like '*PSDscResources?2.12.0?PSDscResources.psd1') 'A mirror-normalized 3-part folder must satisfy a 4-part lock'
    Assert ((Get-McModuleManifest $cache 'PSDscResources' '2.12.0') -like '*PSDscResources.psd1') 'Exact 3-part lock must resolve'
    Assert ((Get-McModuleManifest $cache 'Az.Accounts' '5.3.3') -like '*Az.Accounts.psd1') '3-part lock must resolve'
    Assert ($null -eq (Get-McModuleManifest $cache 'PSDscResources' '2.12.1.0')) 'A different version must not resolve'
    Assert ($null -eq (Get-McModuleManifest $cache 'Missing' '1.0.0')) 'A missing module must not resolve'
    Remove-Item -LiteralPath $cache -Recurse -Force

    $feedCache = Join-Path $project.Output 'feed-cache'
    $null = New-Item -ItemType Directory -Path (Join-Path $feedCache 'AuditPolicyDsc/1.4.0') -Force
    Set-Content -LiteralPath (Join-Path $feedCache 'AuditPolicyDsc/1.4.0/AuditPolicyDsc.psd1') "@{ ModuleVersion = '1.4.0.0' }"
    $resolved = Get-McModuleManifest $feedCache 'AuditPolicyDsc' '1.4.0.0'
    Assert ($resolved -like '*AuditPolicyDsc?1.4.0.0?AuditPolicyDsc.psd1') 'A feed-normalized folder must be renamed to the manifest ModuleVersion'
    Assert (Test-Path -LiteralPath $resolved) 'The returned manifest must exist after the rename'
    Assert (-not (Test-Path -LiteralPath (Join-Path $feedCache 'AuditPolicyDsc/1.4.0'))) 'The mismatched folder must not remain'
    Assert ((Get-Item -LiteralPath (Get-McModuleManifest $feedCache 'AuditPolicyDsc' '1.4.0.0')).FullName -eq (Get-Item -LiteralPath $resolved).FullName) 'A second lookup must resolve to the same manifest'
    $null = New-Item -ItemType Directory -Path (Join-Path $feedCache 'Other/2.12.0') -Force
    Set-Content -LiteralPath (Join-Path $feedCache 'Other/2.12.0/Other.psd1') "@{ ModuleVersion = '2.12.1.0' }"
    Assert ($null -eq (Get-McModuleManifest $feedCache 'Other' '2.12.0.0')) 'A manifest with a different version must not satisfy the lock'
    Assert (Test-Path -LiteralPath (Join-Path $feedCache 'Other/2.12.0')) 'A rejected folder must be left untouched'
    Remove-Item -LiteralPath $feedCache -Recurse -Force

    function script:Get-PSRepository { [CmdletBinding()] param() @(@{ Name = 'internal-feed' }) }
    $previousRepository = $env:MC_REPOSITORY
    try {
        $env:MC_REPOSITORY = $null
        Throws { Resolve-McRepository } "'PSGallery' is not registered.*internal-feed.*-Repository"
        Assert ((Resolve-McRepository 'internal-feed') -eq 'internal-feed') 'An explicit registered repository must be used'
        $env:MC_REPOSITORY = 'internal-feed'
        Assert ((Resolve-McRepository) -eq 'internal-feed') 'MC_REPOSITORY must select the repository'
        Throws { Resolve-McRepository 'bad;name' } 'Invalid PowerShell repository name'
    } finally { $env:MC_REPOSITORY = $previousRepository }

    $script:saveCalls = 0
    $restoreCache = Join-Path $project.Output 'restore-cache'
    function script:Start-Sleep { param($Seconds) }
    function script:Save-Module {
        param($Name, $RequiredVersion, $Path, $Repository, $AllowPrerelease, $ErrorAction)
        $script:saveCalls++
        Assert ($Repository -eq 'internal-feed') 'Restore must use the selected repository'
        $folder = Join-Path $Path "$Name/1.4.0"
        $null = New-Item -ItemType Directory -Path $folder -Force
        if ($script:saveCalls -eq 1) { throw 'Unable to save the module (End of Central Directory record could not be found).' }
        Set-Content -LiteralPath (Join-Path $folder "$Name.psd1") "@{ ModuleVersion = '$RequiredVersion' }"
    }
    $restored = Restore-McModule $restoreCache 'AuditPolicyDsc' '1.4.0.0' 'internal-feed' 3>$null
    Assert ($script:saveCalls -eq 2) 'A truncated download must be retried once and then succeed'
    Assert ($restored -like '*AuditPolicyDsc?1.4.0.0?AuditPolicyDsc.psd1' -and (Test-Path -LiteralPath $restored)) 'The retried restore must return the renamed manifest'
    $script:saveCalls = -10
    function script:Save-Module { param($Name, $RequiredVersion, $Path, $Repository, $AllowPrerelease, $ErrorAction) $script:saveCalls++; throw 'always failing feed' }
    Throws { Restore-McModule (Join-Path $project.Output 'restore-cache-2') 'AuditPolicyDsc' '1.4.0.0' 'internal-feed' 3>$null } 'always failing feed'
    Assert ($script:saveCalls -eq -7) 'A persistent failure must stop after three attempts'
    Remove-Item -LiteralPath $restoreCache, (Join-Path $project.Output 'restore-cache-2') -Recurse -Force -ErrorAction SilentlyContinue

    function script:Initialize-McTools { param($Project, [switch]$RestoreTools, [switch]$Azure, [string]$Repository) @{ Cache = $Project.Root } }
    function script:New-GuestConfigurationPolicy {
        param($PolicyId,$PolicyVersion,$ContentVersion,$ContentUri,$DisplayName,$Description,$Platform,$Mode,$Path,
            [bool]$IncludeVMSS,[switch]$ExcludeArcMachines,[switch]$UseSystemAssignedIdentity,$LocalContentPath,$ManagedIdentityResourceId)
        Assert (-not $IncludeVMSS) 'VMSS must remain excluded'
        Assert (-not $PSBoundParameters.ContainsKey('LocalContentPath')) 'SAS mode must not pass LocalContentPath'
        if ($ManagedIdentityResourceId) { Assert ($ManagedIdentityResourceId -match 'userAssignedIdentities') 'Managed identity must reach the official policy cmdlet' }
        Assert ($Mode -eq 'Audit') 'Mode mapping'
        $null = New-Item -ItemType Directory -Path $Path -Force
        $file = Join-Path $Path 'official-generated.json'
        $bytes = Get-FileHash -LiteralPath (Join-Path (Split-Path $Path) 'OfficialTest_v1_2_3.zip') -Algorithm SHA256
        Write-McJson $file @{ properties = @{ metadata = @{ guestConfiguration = @{ contentHash = $bytes.Hash } } } }
        @{ Path = $file }
    }
    $policy = New-McPolicy -ProjectPath $root -ContentUri 'https://example.invalid/package.zip'
    Assert ($policy.Path.EndsWith('official-generated.json')) 'Must consume actual cmdlet output path'
    function script:Disable-AzContextAutosave { param($Scope) }
    function script:Get-AzContext { @{ Tenant = @{ Id = 'wrong' }; Subscription = @{ Id = 'wrong' } } }
    Throws { Publish-McPackage -ProjectPath $root -TenantId '00000000-0000-0000-0000-000000000001' -SubscriptionId '00000000-0000-0000-0000-000000000002' -StorageAccountName 'test' -SkipLogin } 'context does not match'
    $script:tamperUpload = $false
    $script:cliCalls = @()
    function script:Invoke-McAzureCli {
        param([string[]]$Arguments)
        $script:cliCalls += ($Arguments[0..2] -join ' ')
        Assert ($Arguments -contains '--subscription') 'Every CLI operation must select the requested subscription'
        if ($Arguments[0] -eq 'account' -and $Arguments[1] -eq 'show') {
            return @{ tenantId = '00000000-0000-0000-0000-000000000001'; id = '00000000-0000-0000-0000-000000000002'; user = @{ name = 'unit-test' } }
        }
        if ($Arguments[1] -eq 'get-access-token') {
            return @{ tenant = '00000000-0000-0000-0000-000000000001'; subscription = '00000000-0000-0000-0000-000000000002'; accessToken = 'unit-token' }
        }
        Assert ($Arguments -contains 'login') 'Storage must use Entra login, not keys'
        if ($Arguments[2] -eq 'download') {
            $destinationIndex = [array]::IndexOf($Arguments, '--file') + 1
            Copy-Item -LiteralPath $build.Path -Destination $Arguments[$destinationIndex] -Force
            if ($script:tamperUpload) { Add-Content -LiteralPath $Arguments[$destinationIndex] 'tampered' }
            return @{ downloaded = $true }
        }
        if ($Arguments[2] -eq 'generate-sas') {
            Assert ($Arguments -contains '--as-user' -and $Arguments -contains '--https-only') 'User delegation HTTPS SAS required'
            return 'https://example.invalid/package.zip?sig=unit'
        }
    }
    function script:Connect-AzAccount {
        param($AccessToken,$AccountId,$Tenant,$Subscription,$Scope)
        Assert ($AccessToken -eq 'unit-token' -and $Scope -eq 'Process') 'Token context must be process-scoped'
    }
    function script:Get-AzContext {
        @{ Tenant = @{ Id = '00000000-0000-0000-0000-000000000001' }; Subscription = @{ Id = '00000000-0000-0000-0000-000000000002' }; Environment = @{ Name = 'AzureCloud'; StorageEndpointSuffix = 'core.windows.net' } }
    }
    $script:existingDefinitions = @()
    function script:Get-AzPolicyDefinition { param($SubscriptionId,$ManagementGroupName,[switch]$Custom) $script:existingDefinitions }
    $script:policyWrites = 0
    function script:New-AzPolicyDefinition {
        param($Name,$SubscriptionId,$ManagementGroupName,$Policy)
        $script:policyWrites++
        Assert ($Name -eq $project.Config.project.definitionName) 'Keep explicit stable ARM policy name'
        Assert (($Policy | ConvertFrom-Json).properties.metadata.guestConfiguration.contentHash -eq $hash) 'Publish exact validated hash'
        if ($ManagementGroupName) {
            Assert ($ManagementGroupName -eq 'platform') 'Policy must publish at the requested management group'
            @{ Id = "/providers/Microsoft.Management/managementGroups/$ManagementGroupName/providers/Microsoft.Authorization/policyDefinitions/$Name" }
        } else {
            @{ Id = "/subscriptions/$SubscriptionId/providers/Microsoft.Authorization/policyDefinitions/$Name" }
        }
    }
    $deployment = Publish-McPackage -ProjectPath $root -TenantId '00000000-0000-0000-0000-000000000001' -SubscriptionId '00000000-0000-0000-0000-000000000002' -StorageAccountName 'test' -UseAzureCli -Confirm:$false
    Assert ($script:cliCalls.Count -eq 6) 'CLI bridge must validate account/token, create private container, upload, download to verify, and generate SAS'
    Assert ($deployment.packageHash -eq $hash) 'Deployment result must preserve the validated package hash'
    Assert ($deployment.definitionScope -eq '/subscriptions/00000000-0000-0000-0000-000000000002') 'Subscription scope must be recorded'
    $publishLog = Get-Content -LiteralPath (Join-Path $project.Output 'deployment.log') -Raw
    Assert ($publishLog -match 'SHA256 matches the validated build' -and $publishLog -notmatch 'unit-token|sig=unit') 'Publishing logs must show verification without credentials'
    $script:cliCalls = @()
    $managedIdentity = '/subscriptions/00000000-0000-0000-0000-000000000001/resourceGroups/mc/providers/Microsoft.ManagedIdentity/userAssignedIdentities/reader'
    $managedDeployment = Publish-McPackage -ProjectPath $root -TenantId '00000000-0000-0000-0000-000000000001' `
        -SubscriptionId '00000000-0000-0000-0000-000000000002' -StorageAccountName 'test' -UseAzureCli -WarningVariable managedWarnings `
        -ManagedIdentityResourceId $managedIdentity -ManagementGroupId platform -Confirm:$false
    Assert ($script:cliCalls.Count -eq 5 -and -not ($script:cliCalls -match 'generate-sas')) 'Managed identity mode must not create a SAS'
    Assert ($managedDeployment.packageAccess -eq 'user-assigned managed identity' -and -not $managedDeployment.sasExpiresAt) 'Managed identity deployment must not record a SAS expiry'
    Assert (-not ($managedWarnings -match 'SAS expires')) 'Managed identity deployments must not warn about a nonexistent SAS expiry'
    Assert ($managedDeployment.definitionScope -eq '/providers/Microsoft.Management/managementGroups/platform') 'Management group scope must be recorded'
    $script:cliCalls = @()
    $preview = Publish-McPackage -ProjectPath $root -TenantId '00000000-0000-0000-0000-000000000001' `
        -SubscriptionId '00000000-0000-0000-0000-000000000002' -StorageAccountName 'test' -UseAzureCli -WhatIf
    Assert ($preview.status -eq 'WhatIf' -and -not ($script:cliCalls -match '^storage ')) 'WhatIf must skip Azure writes'
    $writesBeforeTamperedUpload = $script:policyWrites
    $script:tamperUpload = $true
    Throws {
        Publish-McPackage -ProjectPath $root -TenantId '00000000-0000-0000-0000-000000000001' `
            -SubscriptionId '00000000-0000-0000-0000-000000000002' -StorageAccountName 'test' -UseAzureCli -Confirm:$false
    } 'Uploaded package bytes do not match'
    Assert ($script:policyWrites -eq $writesBeforeTamperedUpload) 'A failed upload verification must not publish the policy'
    $script:tamperUpload = $false
    $script:existingDefinitions = @(@{
        Name = $project.Config.project.definitionName
        Metadata = @{ guestConfiguration = @{ name = $project.Release } }
    })
    $existingPlan = Publish-McPackage -ProjectPath $root -TenantId '00000000-0000-0000-0000-000000000001' `
        -SubscriptionId '00000000-0000-0000-0000-000000000002' -StorageAccountName 'test' -UseAzureCli -WhatIf
    Assert ($existingPlan.status -eq 'WhatIf') 'The release guard must read hash-table metadata safely for an existing managed definition'
    $script:existingDefinitions[0].Metadata.guestConfiguration.name = 'DifferentRelease'
    Throws {
        Publish-McPackage -ProjectPath $root -TenantId '00000000-0000-0000-0000-000000000001' `
            -SubscriptionId '00000000-0000-0000-0000-000000000002' -StorageAccountName 'test' -UseAzureCli -WhatIf
    } 'Review and retire old corrective assignments'
    $upgradePlan = Publish-McPackage -ProjectPath $root -TenantId '00000000-0000-0000-0000-000000000001' `
        -SubscriptionId '00000000-0000-0000-0000-000000000002' -StorageAccountName 'test' -UseAzureCli -WhatIf -AllowReleaseUpgrade
    Assert ($upgradePlan.status -eq 'WhatIf') 'Release upgrade must require explicit opt-in and then permit preview'
    $script:existingDefinitions = @(@{ Name = $project.Config.project.definitionName; Metadata = @{} })
    Throws {
        Publish-McPackage -ProjectPath $root -TenantId '00000000-0000-0000-0000-000000000001' `
            -SubscriptionId '00000000-0000-0000-0000-000000000002' -StorageAccountName 'test' -UseAzureCli -Confirm:$false
    } 'not managed by this builder'
    Write-Output 'Official runtime contract checks passed'
} $ProjectPath
