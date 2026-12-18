#Requires -Version 7.6
<#
.SYNOPSIS
    Checks that the Linux templates report the right verdict when a host is compliant and when it drifts.

.DESCRIPTION
    Runs INSIDE a disposable Linux host (root, ideally with systemd) against a matrix exported by
    src/generators/__tests__/exportMatrix.test.ts. For each scenario it puts the host into a known state,
    evaluates the real package, and asserts the verdict of every resource it names. Catches templates that can
    never reach compliance, that stay compliant after drift, or that only pass on one distribution.
    Every scenario restores what it changed, so scenarios are independent. Exits non-zero on any mismatch.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$MatrixPath,
    [string]$CachePath = '/var/cache/mc-modules',
    [string]$ResultPath
)
$ErrorActionPreference = 'Stop'
if (-not $IsLinux -or (& id -u) -ne '0') { throw 'Run as root on a disposable Linux host.' }
$env:MC_MODULE_CACHE = $CachePath
$hasSystemd = Test-Path -LiteralPath '/run/systemd/system'
$pwshPath = Join-Path $PSHOME 'pwsh'

function Sh([string]$Command) { $out = & /bin/sh -c $Command 2>&1 | Out-String; $script:lastExit = $LASTEXITCODE; $out.Trim() }
function Ensure-Built([string]$Project) {
    $dir = Join-Path $MatrixPath "projects/$Project"
    if (-not (Test-Path (Join-Path $dir 'output/build.json'))) {
        $out = & $pwshPath -NoProfile -File (Join-Path $dir 'package.ps1') -RestoreTools 2>&1 | Out-String
        if ($LASTEXITCODE -ne 0) { throw "package.ps1 failed for ${Project}: $out" }
    }
    $dir
}
function Get-Verdicts([string]$Project) {
    $dir = Ensure-Built $Project
    $out = & $pwshPath -NoProfile -File (Join-Path $dir 'test.ps1') -AcknowledgeExecution 2>&1 | Out-String
    if ($LASTEXITCODE -ne 0) { throw "test.ps1 failed for ${Project}: $out" }
    $validation = Get-Content -LiteralPath (Join-Path $dir 'output/validation.json') -Raw | ConvertFrom-Json
    $verdicts = @{}
    foreach ($r in @($validation.evaluations[0].resources)) {
        $reasons = (($r.reasons | ForEach-Object { $_.phrase }) -join ' | ') -replace '\s+', ' '
        $verdicts[([string]$r.properties.ResourceId -replace '^\[[^\]]+\]', '')] = [pscustomobject]@{ Compliant = ([string]$r.complianceStatus -in 'True', 'Compliant'); Reason = $reasons }
    }
    $verdicts
}
$unitName = if (Sh 'systemctl cat ssh.service >/dev/null 2>&1; echo $?' | Select-String '^0$') { 'ssh' } else { 'sshd' }
$sshdConfig = '/etc/ssh/sshd_config'
$hardenSsh = "chmod 0600 $sshdConfig; " +
    "printf 'Include /tmp/mc-sshd-include.conf\nPermitRootLogin no\nPasswordAuthentication no\nMaxAuthTries 4\n' > $sshdConfig; " +
    "printf 'PermitRootLogin no\nPasswordAuthentication no\nMaxAuthTries 4\n' > /tmp/mc-sshd-include.conf; " +
    "systemctl enable ssh.socket >/dev/null 2>&1; systemctl start ssh.socket >/dev/null 2>&1; systemctl enable $unitName >/dev/null 2>&1; systemctl start $unitName >/dev/null 2>&1"
$backup = "cp -a $sshdConfig /tmp/sshd_config.orig; cp -a /etc/shadow /tmp/shadow.meta.ref; stat -c '%a %U:%G' /etc/shadow /etc/gshadow > /tmp/shadow.meta"
$restore = "cp -a /tmp/sshd_config.orig $sshdConfig; " +
    "set -- `$(cat /tmp/shadow.meta | head -1); chmod `$1 /etc/shadow; chown `$2 /etc/shadow; " +
    "set -- `$(cat /tmp/shadow.meta | tail -1); chmod `$1 /etc/gshadow; chown `$2 /etc/gshadow; " +
    "systemctl enable ssh.socket >/dev/null 2>&1; systemctl start ssh.socket >/dev/null 2>&1; systemctl enable $unitName >/dev/null 2>&1; systemctl start $unitName >/dev/null 2>&1"

# Each scenario: project, setup command, expected verdicts (resource instance name -> compliant?).
$scenarios = @(
    [pscustomobject]@{ Project = 'LinuxSSHHardening'; Name = 'SSH fully hardened and running'; Needs = 'systemd'; Setup = $hardenSsh
        Expect = @{ SSHConfigPerms = $true; DisableRootLogin = $true; DisablePasswordAuth = $true; LimitAuthTries = $true; SSHService = $true } }
    [pscustomobject]@{ Project = 'LinuxSSHHardening'; Name = 'SSH service stopped'; Needs = 'systemd'; Setup = "$hardenSsh; systemctl stop ssh.socket >/dev/null 2>&1; systemctl stop $unitName"
        Expect = @{ SSHService = $false; SSHConfigPerms = $true } }
    [pscustomobject]@{ Project = 'LinuxSSHHardening'; Name = 'SSH running but disabled at boot'; Needs = 'systemd'; Setup = "$hardenSsh; systemctl disable $unitName >/dev/null 2>&1; systemctl disable ssh.socket >/dev/null 2>&1"
        Expect = @{ SSHService = $false } }
    [pscustomobject]@{ Project = 'LinuxSSHHardening'; Name = 'insecure included settings override secure main file'; Needs = ''; Setup = "$hardenSsh; printf 'PermitRootLogin yes\nPasswordAuthentication yes\nMaxAuthTries 10\n' > /tmp/mc-sshd-include.conf"
        Expect = @{ DisableRootLogin = $false; DisablePasswordAuth = $false; LimitAuthTries = $false } }
    [pscustomobject]@{ Project = 'LinuxSSHHardening'; Name = 'secure included settings override insecure main file'; Needs = ''; Setup = "$hardenSsh; printf 'Include /tmp/mc-sshd-include.conf\nPermitRootLogin yes\nPasswordAuthentication yes\nMaxAuthTries 10\n' > $sshdConfig"
        Expect = @{ DisableRootLogin = $true; DisablePasswordAuth = $true; LimitAuthTries = $true } }
    [pscustomobject]@{ Project = 'LinuxSSHHardening'; Name = 'non-root Match requires review'; Needs = ''; Setup = "$hardenSsh; printf '\nMatch User admin\n PasswordAuthentication yes\n' >> $sshdConfig"
        Expect = @{ DisableRootLogin = $false; DisablePasswordAuth = $false; LimitAuthTries = $false } }
    [pscustomobject]@{ Project = 'LinuxSSHHardening'; Name = 'included Match requires review'; Needs = ''; Setup = "$hardenSsh; printf 'PermitRootLogin no\nPasswordAuthentication no\nMaxAuthTries 4\nInclude /tmp/mc-sshd-include.conf\n' > $sshdConfig; printf 'Match User admin\n PasswordAuthentication yes\n' > /tmp/mc-sshd-include.conf"
        Expect = @{ DisableRootLogin = $false; DisablePasswordAuth = $false; LimitAuthTries = $false } }
    [pscustomobject]@{ Project = 'LinuxSSHHardening'; Name = 'sshd_config readable by everyone'; Needs = ''; Setup = "$hardenSsh; chmod 0644 $sshdConfig"
        Expect = @{ SSHConfigPerms = $false; LimitAuthTries = $true } }
    [pscustomobject]@{ Project = 'LinuxFilePermissions'; Name = 'stock permissions on this distribution'; Needs = ''; Setup = ':'
        Expect = @{ EtcPasswd = $true; EtcShadow = $true; EtcGroup = $true; EtcGshadow = $true } }
    [pscustomobject]@{ Project = 'LinuxFilePermissions'; Name = 'RHEL-style root:root 0000 shadow files'; Needs = ''; Setup = 'chown root:root /etc/shadow /etc/gshadow; chmod 0000 /etc/shadow /etc/gshadow'
        Expect = @{ EtcShadow = $true; EtcGshadow = $true } }
    [pscustomobject]@{ Project = 'LinuxFilePermissions'; Name = 'shadow readable by everyone'; Needs = ''; Setup = 'chmod 0644 /etc/shadow'
        Expect = @{ EtcShadow = $false; EtcGshadow = $true } }
    [pscustomobject]@{ Project = 'LinuxFilePermissions'; Name = 'gshadow writable by its group'; Needs = ''; Setup = 'chmod 0660 /etc/gshadow'
        Expect = @{ EtcGshadow = $false; EtcShadow = $true } }
    [pscustomobject]@{ Project = 'LinuxFilePermissions'; Name = 'shadow owned by a non-root user'; Needs = ''; Setup = 'chown nobody /etc/shadow'
        Expect = @{ EtcShadow = $false } }
    [pscustomobject]@{ Project = 'LinuxScriptBasedAudit'; Name = 'no empty passwords on a clean host'; Needs = ''; Setup = ':'
        Expect = @{ CheckNoEmptyPasswords = $true } }
    [pscustomobject]@{ Project = 'LinuxScriptBasedAudit'; Name = 'an account with an empty password is detected'; Needs = ''; Setup = 'useradd -M -s /usr/sbin/nologin mcnopw && passwd -d mcnopw >/dev/null'
        Expect = @{ CheckNoEmptyPasswords = $false } }
    [pscustomobject]@{ Project = 'LinuxUserSecurity'; Name = 'stock accounts and permissions'; Needs = ''; Setup = ':'
        Expect = @{ NoUidZeroBesideRoot = $true; RootGroup = $true; EtcPasswdPerms = $true; EtcShadowPerms = $true } }
    [pscustomobject]@{ Project = 'LinuxUserSecurity'; Name = 'shadow readable by everyone'; Needs = ''; Setup = 'chmod 0644 /etc/shadow'
        Expect = @{ EtcShadowPerms = $false } }
    [pscustomobject]@{ Project = 'LinuxUserSecurity'; Name = 'a second UID 0 account is detected'; Needs = ''; Setup = 'useradd -o -u 0 -g 0 -M -s /usr/sbin/nologin mcsecond'
        Expect = @{ NoUidZeroBesideRoot = $false; RootGroup = $true } }
)

$null = Sh $backup
$results = foreach ($s in $scenarios) {
    $row = [ordered]@{ project = $s.Project; scenario = $s.Name; state = 'PASS'; detail = '' }
    if ($s.Needs -eq 'systemd' -and -not $hasSystemd) { $row.state = 'SKIP'; $row.detail = 'needs systemd'; [pscustomobject]$row; Write-Host ("SKIP  {0,-24} {1}" -f $s.Project, $s.Name); continue }
    try {
        $null = Sh $restore
        $null = Sh $s.Setup
        $v = Get-Verdicts $s.Project
        $bad = foreach ($name in $s.Expect.Keys) {
            if (-not $v.ContainsKey($name)) { "$name missing from the result"; continue }
            if ($v[$name].Compliant -ne $s.Expect[$name]) { "$name was $(if ($v[$name].Compliant) { 'compliant' } else { 'non-compliant' }), expected $(if ($s.Expect[$name]) { 'compliant' } else { 'non-compliant' }): $($v[$name].Reason)" }
        }
        if ($bad) { $row.state = 'FAIL'; $row.detail = @($bad) -join '; ' }
    } catch { $row.state = 'FAIL'; $row.detail = $_.Exception.Message }
    finally { $null = Sh $restore; if ($s.Name -like '*second UID 0*') { $null = Sh 'userdel mcsecond 2>/dev/null; true' }; if ($s.Setup -match 'mcnopw') { $null = Sh 'userdel mcnopw 2>/dev/null; true' } }
    Write-Host ("{0,-5} {1,-24} {2}" -f $row.state, $s.Project, $s.Name)
    if ($row.detail) { Write-Host "        $($row.detail)" }
    [pscustomobject]$row
}
if ($ResultPath) { $results | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $ResultPath -Encoding utf8 }
$failed = @($results | Where-Object state -eq 'FAIL').Count
Write-Host "`nBehavior: $(@($results | Where-Object state -eq 'PASS').Count) passed, $(@($results | Where-Object state -eq 'SKIP').Count) skipped, $failed failed"
if ($failed) { exit 1 }
exit 0
