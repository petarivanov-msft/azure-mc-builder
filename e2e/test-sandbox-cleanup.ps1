$ErrorActionPreference = 'Stop'
$workflow = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../.github/workflows/azure-publish-sandbox.yml') -Raw
function Get-Step([string]$name) {
    $pattern = '(?ms)^      - name: ' + [regex]::Escape($name) + '\r?\n.*?^        run: \|\r?\n(?<body>(?:^          [^\r\n]*(?:\r?\n|$))+)'
    $match = [regex]::Match($workflow, $pattern)
    if (-not $match.Success) { throw "Workflow step not found: $name" }
    return [scriptblock]::Create($match.Groups['body'].Value)
}
$createContainer = Get-Step 'Create isolated sandbox container'
$guard = Get-Step 'Prove the release-change guard'
$cleanup = Get-Step 'Remove sandbox policy definition and package'
$root = Join-Path ([System.IO.Path]::GetTempPath()) "mc-sandbox-test-$([guid]::NewGuid())"
try {
    $env:MC_ARTIFACT_DIR = $root
    $env:MC_SANDBOX_CONTAINER = 'mc-sandbox-test'
    $env:SUBSCRIPTION_ID = 'test'
    $env:STORAGE_ACCOUNT = 'test'
    $project = Join-Path $root 'MCVerifyLinuxAudit'
    New-Item -ItemType Directory -Path (Join-Path $project 'output') -Force | Out-Null
    '{"project":{"definitionName":"test-policy"}}' | Set-Content (Join-Path $project 'config.json')
    '{"releaseName":"release","packageHash":"ABCD"}' | Set-Content (Join-Path $project 'output/build.json')
    function global:az {
        $global:LASTEXITCODE = 0
        $command = $args[0..2] -join ' '
        $global:calls += $command
        switch ($command) {
            'storage container create' { return '{"created":false}' }
            'policy definition list' { return $global:definitions }
            'policy definition create' { $global:LASTEXITCODE = 1; return }
            'storage blob list' { return $global:blobs }
        }
    }

    $global:calls = @()
    try { & $createContainer; throw 'Existing container was accepted.' }
    catch { if ($_.Exception.Message -notmatch 'not newly created') { throw } }
    & $cleanup
    if ($global:calls -contains 'storage container delete') { throw 'Deleted an unowned container.' }

    $global:calls = @()
    $global:definitions = '[{"name":"test-policy"}]'
    try { & $guard; throw 'Existing policy was accepted.' }
    catch { if ($_.Exception.Message -notmatch 'already exists') { throw } }
    & $cleanup
    if ($global:calls -contains 'policy definition delete' -or $global:calls -contains 'policy definition create') { throw 'Modified an unowned policy.' }

    $global:calls = @()
    $global:definitions = '[]'
    try { & $guard; throw 'Failed policy creation was accepted.' }
    catch { if ($_.Exception.Message -notmatch 'Could not create') { throw } }
    if (-not (Test-Path (Join-Path $root '.sandbox-policy-created'))) { throw 'Policy ownership was not recorded before the write.' }
    $global:definitions = '[{"name":"test-policy"}]'
    & $cleanup
    if ($global:calls -notcontains 'policy definition delete') { throw 'Policy left after a failed write.' }

    Set-Content (Join-Path $root '.sandbox-container-created') '1'
    $global:calls = @()
    $global:blobs = '[{"name":"unrelated"}]'
    try { & $cleanup; throw 'Unexpected blob was accepted.' }
    catch { if ($_.Exception.Message -notmatch 'unexpected blobs') { throw } }
    if ($global:calls -contains 'storage container delete' -or $global:calls -contains 'storage blob delete') { throw 'Deleted unexpected content.' }

    $global:calls = @()
    $global:blobs = '[{"name":"release-abcd.zip"}]'
    & $cleanup
    if ($global:calls -notcontains 'storage blob delete' -or $global:calls -notcontains 'storage container delete') { throw 'Owned resources were not cleaned up.' }
    $global:calls = @()
    $global:blobs = '[]'
    & $cleanup
    if ($global:calls -contains 'storage blob delete' -or $global:calls -notcontains 'storage container delete') { throw 'Empty container cleanup failed.' }
    Write-Host 'Sandbox cleanup contract checks passed.'
} finally {
    Remove-Item function:global:az -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}
