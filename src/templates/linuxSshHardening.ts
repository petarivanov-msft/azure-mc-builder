import { ConfigurationState } from '../types';
import { v4 as uuidv4 } from 'uuid';
import { auditCheck } from './linuxAuditCheck';

const SERVICE_ACTIVE = `(systemctl is-active $unit 2>/dev/null) -eq 'active'`;

function effectiveSetting(key: string, expected: string, instance: string) {
  const read = `$ok = $false; $why = 'sshd is not available'; ` +
    `if (Get-Command sshd -ErrorAction SilentlyContinue) { ` +
    `$output = @(sshd -T -ddd -C 'user=root,host=localhost,addr=127.0.0.1,laddr=127.0.0.1,lport=22' 2>&1 | ForEach-Object { "$_" }); ` +
    `if ($LASTEXITCODE -ne 0) { $why = 'sshd -T failed; effective SSH configuration cannot be verified' } else { ` +
    `if (-not ($output -match '^debug2: parse_server_config_depth: config ')) { $why = 'sshd did not provide configuration parsing diagnostics; Match rules cannot be ruled out' } ` +
    `elseif ($output -match "^debug3: checking syntax for 'Match\\s") { $why = 'sshd configuration contains Match rules; other connection contexts require manual review' } else { ` +
    `$lines = @($output | Where-Object { $_ -match '^${key}\\s+' }); ` +
    `if ($lines.Count -ne 1 -or $lines[0] -notmatch '^${key}\\s+\\S+\\s*$') { $why = 'sshd -T did not return exactly one valid ${key} value' } else { ` +
    `$actual = ($lines[0] -split '\\s+')[1]; $ok = ($actual -eq '${expected}'); ` +
    `$why = "${key} is $actual for the documented connection context (expected ${expected})" } } } }`;
  return auditCheck(read, `LinuxSSHHardening:${instance}:EffectiveSetting`,
    "throw 'Audit only — review the effective SSH configuration manually'");
}

/**
 * The SSH daemon is ssh.service on Debian/Ubuntu (sshd is only an alias, which nxService does not count as
 * enabled) and sshd.service on RHEL, Azure Linux and SUSE; Ubuntu 24.04 can also start it from ssh.socket.
 * One nxService name cannot be right on all of them, so this checks the units that exist.
 */
const sshServiceScript = (describe: boolean): string =>
  `if (-not (Get-Command systemctl -ErrorAction SilentlyContinue)) { $running = $false; $enabled = $false; $why = 'systemctl is not available' } else { ` +
  `$running = $false; $enabled = $false; ` +
  `foreach ($unit in 'ssh', 'sshd') { if (${SERVICE_ACTIVE}) { $running = $true }; if ((systemctl is-enabled $unit 2>/dev/null) -in 'enabled', 'enabled-runtime') { $enabled = $true } }; ` +
  `if ((systemctl is-active ssh.socket 2>/dev/null) -eq 'active') { $running = $true; if ((systemctl is-enabled ssh.socket 2>/dev/null) -eq 'enabled') { $enabled = $true } }; ` +
  `$why = if ($running -and $enabled) { 'SSH service is running and enabled' } elseif ($running) { 'SSH service is running but not enabled at boot' } else { 'SSH service (ssh, sshd or ssh.socket) is not running' } }; ` +
  (describe
    ? `return @{ Reasons = @([Reason]@{ Code = 'LinuxSSHHardening:SSHService:ServiceState'; Phrase = $why }) }`
    : `return ($running -and $enabled)`);

/** Linux SSH Hardening */
export const linuxSshHardening: ConfigurationState = {
  configName: 'LinuxSSHHardening',
  platform: 'Linux',
  mode: 'Audit',
  version: '1.0.0',
  description: 'Audits effective SSH settings and fails closed when Match rules require manual review.',
  resources: [
    {
      id: uuidv4(), schemaName: 'nxFile', instanceName: 'SSHConfigPerms',
      properties: { DestinationPath: '/etc/ssh/sshd_config', Ensure: 'Present', Type: 'File', Mode: '0600', Owner: 'root', Group: 'root' },
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'DisableRootLogin',
      properties: effectiveSetting('permitrootlogin', 'no', 'DisableRootLogin'),
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'DisablePasswordAuth',
      properties: effectiveSetting('passwordauthentication', 'no', 'DisablePasswordAuth'),
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'LimitAuthTries',
      properties: effectiveSetting('maxauthtries', '4', 'LimitAuthTries'),
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'SSHService',
      properties: {
        TestScript: sshServiceScript(false),
        GetScript: sshServiceScript(true),
        SetScript: "throw 'Audit only — start and enable the SSH service: sudo systemctl enable --now ssh (or sshd)'",
      },
      dependsOn: [],
    },
  ],
};
