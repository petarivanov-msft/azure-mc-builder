import { ConfigurationState } from '../types';
import { v4 as uuidv4 } from 'uuid';

const SERVICE_ACTIVE = `(systemctl is-active $unit 2>/dev/null) -eq 'active'`;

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
  description: 'Warning: checks literal sshd_config lines, not effective settings from Include or Match overrides. Do not rely on this template to prove SSH security.',
  resources: [
    {
      id: uuidv4(), schemaName: 'nxFile', instanceName: 'SSHConfigPerms',
      properties: { DestinationPath: '/etc/ssh/sshd_config', Ensure: 'Present', Type: 'File', Mode: '0600', Owner: 'root', Group: 'root' },
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxFileLine', instanceName: 'DisableRootLogin',
      properties: { FilePath: '/etc/ssh/sshd_config', ContainsLine: 'PermitRootLogin no', DoesNotContainPattern: '^PermitRootLogin\\s+yes' },
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxFileLine', instanceName: 'DisablePasswordAuth',
      properties: { FilePath: '/etc/ssh/sshd_config', ContainsLine: 'PasswordAuthentication no', DoesNotContainPattern: '^PasswordAuthentication\\s+yes' },
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxFileLine', instanceName: 'LimitAuthTries',
      properties: { FilePath: '/etc/ssh/sshd_config', ContainsLine: 'MaxAuthTries 4', DoesNotContainPattern: '^MaxAuthTries\\s+[5-9]' },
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
