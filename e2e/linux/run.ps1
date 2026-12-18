#Requires -Version 7.6
<#
.SYNOPSIS
    Runs the authoring matrix on a disposable Ubuntu host with systemd, in a container.

.DESCRIPTION
    Builds e2e/linux/Containerfile (Ubuntu or Debian) or Containerfile.rpm (Azure Linux) with systemd, sshd and PowerShell, starts it privileged with
    systemd as PID 1, and runs e2e/matrix/run-matrix.ps1 inside it as root against a matrix exported by
    src/generators/__tests__/exportMatrix.test.ts. Works with Podman (locally) and Docker (CI).

.EXAMPLE
    $env:MC_MATRIX_OUT = './matrix-out'; npx vitest run src/generators/__tests__/exportMatrix.test.ts
    ./e2e/linux/run.ps1 -MatrixPath ./matrix-out
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$MatrixPath,
    [ValidateSet('auto', 'podman', 'docker')][string]$Engine = 'auto',
    [string]$Base = 'mcr.microsoft.com/powershell:ubuntu-22.04@sha256:a3affe99603400235501b8da8be5f9e40152d4db6557f698a91da0280f9e1469',
    [string]$Image = ('mc-linux-' + (($Base -split ':')[-1] -replace '[^a-z0-9.-]', '-')),
    [string]$ContainerName = 'mc-linux-matrix',
    [string]$Containerfile = $(if ($Base -match 'azurelinux|mariner|centos|fedora|alma|rocky|rhel') { 'Containerfile.rpm' } else { 'Containerfile' }),
    [string[]]$Name = @('*'),
    [ValidateSet('template', 'resource', 'variant')][string[]]$Kind = @('template', 'resource', 'variant'),
    [switch]$IncludeRemediation,
    [switch]$FailOnSkip,
    [switch]$Behavior,
    [switch]$BehaviorOnly,
    [switch]$ForceNeutralKernel,
    [switch]$KeepContainer,
    [switch]$SkipBuild
)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$MatrixPath = (Resolve-Path -LiteralPath $MatrixPath).Path

if ($Engine -eq 'auto') {
    $Engine = if (Get-Command podman -ErrorAction SilentlyContinue) { 'podman' } elseif (Get-Command docker -ErrorAction SilentlyContinue) { 'docker' } else { throw 'Install Podman or Docker.' }
}
function Invoke-Engine { & $Engine @args; if ($LASTEXITCODE -ne 0) { throw "$Engine $($args[0]) failed (exit $LASTEXITCODE)" } }

if (-not $SkipBuild) {
    Write-Host "Building $Image with $Engine..."
    Invoke-Engine build --build-arg "BASE=$Base" -t $Image -f (Join-Path $repo "e2e/linux/$Containerfile") (Join-Path $repo 'e2e/linux')
}

& $Engine rm -f $ContainerName 2>&1 | Out-Null
$runArguments = @('run', '-d', '--name', $ContainerName, '--privileged',
    '-v', "${MatrixPath}:/host", '-v', "$(Join-Path $repo 'e2e'):/opt/e2e:ro")
if ($Engine -eq 'podman') { $runArguments += '--systemd=always' }
else { $runArguments += @('--cgroupns=host', '-v', '/sys/fs/cgroup:/sys/fs/cgroup:rw', '--tmpfs', '/run', '--tmpfs', '/run/lock') }
$runArguments += $Image
Invoke-Engine @runArguments | Out-Null

try {
    $state = ''
    foreach ($attempt in 1..60) {
        $state = (& $Engine exec $ContainerName systemctl is-system-running 2>&1 | Select-Object -First 1).ToString().Trim()
        if ($state -in 'running', 'degraded') { break }
        Start-Sleep -Seconds 2
    }
    if ($state -notin 'running', 'degraded') { throw "systemd did not come up in the container (state: $state)" }
    Write-Host "systemd is $state; sshd: $((& $Engine exec $ContainerName systemctl is-active ssh).Trim())"
    $failedUnits = (& $Engine exec $ContainerName systemctl --failed --no-legend 2>&1 | Out-String).Trim()
    if ($failedUnits) { Write-Host "Failed units (informational):`n$failedUnits" }

    # The Machine Configuration agent decides "Ubuntu or Debian" from /proc/version, which is the HOST kernel's string,
    # then compares it with the container's own release. A Debian container on an Ubuntu host (or the reverse) is
    # therefore judged as, say, "Ubuntu 12" and refused. Present a neutral kernel string so the agent judges the
    # release it is actually running on; nothing else about the host changes.
    $kernel = (& $Engine exec $ContainerName cat /proc/version | Out-String).Trim()
    $release = (& $Engine exec $ContainerName sh -c '. /etc/os-release; echo $ID' | Out-String).Trim()
    $named = if ($kernel -match 'Ubuntu') { 'ubuntu' } elseif ($kernel -match 'Debian') { 'debian' } else { '' }
    if ($ForceNeutralKernel -or ($named -and $named -ne $release)) {
        Write-Host "Host kernel names '$named' but the container is '$release'; presenting a neutral /proc/version for the agent's OS preflight."
        & $Engine exec $ContainerName sh -c 'printf "Linux version 6.1.0-mc-e2e (build@mc-e2e) #1 SMP\n" > /run/mc-proc-version && mount --bind /run/mc-proc-version /proc/version'
        if ($LASTEXITCODE -ne 0) { throw 'Could not present a neutral /proc/version in the container.' }
    }

    & $Engine exec $ContainerName sh -c 'rm -rf /matrix && mkdir -p /matrix && cp -r /host/projects /host/manifest.json /matrix/'
    if ($LASTEXITCODE -ne 0) { throw 'Could not copy the matrix into the container.' }

    $inner = @('exec', $ContainerName, 'pwsh', '-NoProfile', '-File', '/opt/e2e/matrix/run-matrix.ps1',
        '-MatrixPath', '/matrix', '-CachePath', '/var/cache/mc-modules', '-ResultPath', '/host/results-Linux.json')
    if (($Name -join ',') -ne '*') { $inner += @('-Name', ($Name -join ',')) }
    if ($Kind.Count -lt 3) { $inner += @('-Kind', ($Kind -join ',')) }
    if ($IncludeRemediation) { $inner += '-IncludeRemediation' }
    if ($FailOnSkip) { $inner += '-FailOnSkip' }
    $exitCode = 0
    if (-not $BehaviorOnly) { & $Engine @inner; $exitCode = $LASTEXITCODE }
    if ($Behavior -or $BehaviorOnly) {
        Write-Host "`nCompliance behavior (compliant and drifted states):"
        & $Engine exec $ContainerName pwsh -NoProfile -File /opt/e2e/linux/behavior.ps1 -MatrixPath /matrix -CachePath /var/cache/mc-modules -ResultPath /host/behavior-Linux.json
        if ($LASTEXITCODE -ne 0) { $exitCode = 1 }
    }
} finally {
    if (-not $KeepContainer) { & $Engine rm -f $ContainerName 2>&1 | Out-Null }
}
exit $exitCode
