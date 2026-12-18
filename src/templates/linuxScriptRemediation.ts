import { ConfigurationState } from '../types';
import { v4 as uuidv4 } from 'uuid';

const SYSCTL_KEY = /^[a-z0-9_]+(\.[a-z0-9_]+)+$/;
const SYSCTL_VALUE = /^[0-9]+$/;

/**
 * Builds the SetScript for one sysctl key: apply it now, then persist it in /etc/sysctl.conf.
 * Distributions such as Ubuntu ship the stock entries commented out (#net.ipv4.ip_forward=1), so only an
 * active (uncommented) line is replaced; otherwise an active line is appended. Replacing the commented
 * line would keep the leading '#' and silently persist nothing.
 */
function persistSysctl(key: string, value: string): string {
  if (!SYSCTL_KEY.test(key) || !SYSCTL_VALUE.test(value)) throw new Error(`Invalid sysctl setting: ${key}=${value}`);
  const pattern = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return `sysctl -w ${key}=${value}; $file = '/etc/sysctl.conf'; $lines = @(Get-Content $file -ErrorAction SilentlyContinue); ` +
    `if ($lines -match '^\\s*${pattern}\\s*=') { $lines -replace '^\\s*${pattern}\\s*=.*', '${key} = ${value}' | Set-Content $file } ` +
    `else { Add-Content $file '${key} = ${value}' }`;
}

function checkSysctl(key: string, value: string, instance: string, describe: boolean): string {
  const check = `$val = ''; if (Get-Command sysctl -ErrorAction SilentlyContinue) { $val = [string](sysctl -n ${key} 2>/dev/null); if ($LASTEXITCODE -ne 0) { $val = '' }; $val = $val.Trim() }; $compliant = ($val -eq '${value}'); `;
  return check + (describe
    ? `$msg = if ($compliant) { '${key} is correctly set to ${value}' } else { "${key} is set to $val (expected ${value})" }; return @{ Reasons = @([Reason]@{ Code = 'LinuxSysctlRemediation:${instance}:Sysctl'; Phrase = $msg }) }`
    : 'return $compliant');
}

/**
 * Linux Script-Based Remediation — demonstrates nxScript in AuditAndSet mode.
 *
 * IMPORTANT nxScript contract:
 *  - TestScript must return [bool] ($true = compliant, $false = non-compliant)
 *  - GetScript must return @{ Reasons = @([Reason]@{Code='...'; Phrase='...'}) }
 *  - SetScript runs actual remediation (not just "throw")
 *  - Scripts run inside the GC agent's bundled pwsh — native Linux commands work directly
 *
 * Each resource checks a sysctl parameter and fixes it if wrong, persisting to /etc/sysctl.conf.
 */
export const linuxScriptRemediation: ConfigurationState = {
  configName: 'LinuxSysctlRemediation',
  platform: 'Linux',
  mode: 'AuditAndSet',
  version: '1.0.0',
  description: 'Remediation changes and persists kernel settings, including network behavior. Scope and test on disposable hosts first; see the template documentation for rollback. IP forwarding and strict reverse-path filtering are not changed.',
  resources: [
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'EnableSYNCookies',
      properties: {
        TestScript: checkSysctl('net.ipv4.tcp_syncookies', '1', 'EnableSYNCookies', false),
        GetScript: checkSysctl('net.ipv4.tcp_syncookies', '1', 'EnableSYNCookies', true),
        SetScript: persistSysctl('net.ipv4.tcp_syncookies', '1'),
      },
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'DisableICMPRedirects',
      properties: {
        TestScript: checkSysctl('net.ipv4.conf.all.accept_redirects', '0', 'DisableICMPRedirects', false),
        GetScript: checkSysctl('net.ipv4.conf.all.accept_redirects', '0', 'DisableICMPRedirects', true),
        SetScript: persistSysctl('net.ipv4.conf.all.accept_redirects', '0'),
      },
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'DisableCoreDumps',
      properties: {
        TestScript: checkSysctl('fs.suid_dumpable', '0', 'DisableCoreDumps', false),
        GetScript: checkSysctl('fs.suid_dumpable', '0', 'DisableCoreDumps', true),
        SetScript: persistSysctl('fs.suid_dumpable', '0'),
      },
      dependsOn: [],
    },
  ],
};
