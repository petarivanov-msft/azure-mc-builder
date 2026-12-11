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
  description: 'Audit and remediate Linux kernel sysctl parameters — IP forwarding, SYN cookies, ICMP redirects, reverse path filtering, core dumps',
  resources: [
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'DisableIPv4Forwarding',
      properties: {
        TestScript: "$val = (sysctl -n net.ipv4.ip_forward 2>/dev/null).Trim(); return ($val -eq '0')",
        GetScript: "$val = (sysctl -n net.ipv4.ip_forward 2>/dev/null).Trim(); if ($val -eq '0') { $msg = 'net.ipv4.ip_forward is correctly set to 0' } else { $msg = \"net.ipv4.ip_forward is set to $val (expected 0)\" }; return @{ Reasons = @([Reason]@{ Code = 'LinuxSysctlRemediation:DisableIPv4Forwarding:Sysctl'; Phrase = $msg }) }",
        SetScript: persistSysctl('net.ipv4.ip_forward', '0'),
      },
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'EnableSYNCookies',
      properties: {
        TestScript: "$val = (sysctl -n net.ipv4.tcp_syncookies 2>/dev/null).Trim(); return ($val -eq '1')",
        GetScript: "$val = (sysctl -n net.ipv4.tcp_syncookies 2>/dev/null).Trim(); if ($val -eq '1') { $msg = 'net.ipv4.tcp_syncookies is correctly set to 1' } else { $msg = \"net.ipv4.tcp_syncookies is set to $val (expected 1)\" }; return @{ Reasons = @([Reason]@{ Code = 'LinuxSysctlRemediation:EnableSYNCookies:Sysctl'; Phrase = $msg }) }",
        SetScript: persistSysctl('net.ipv4.tcp_syncookies', '1'),
      },
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'DisableICMPRedirects',
      properties: {
        TestScript: "$val = (sysctl -n net.ipv4.conf.all.accept_redirects 2>/dev/null).Trim(); return ($val -eq '0')",
        GetScript: "$val = (sysctl -n net.ipv4.conf.all.accept_redirects 2>/dev/null).Trim(); if ($val -eq '0') { $msg = 'net.ipv4.conf.all.accept_redirects is correctly set to 0' } else { $msg = \"net.ipv4.conf.all.accept_redirects is set to $val (expected 0)\" }; return @{ Reasons = @([Reason]@{ Code = 'LinuxSysctlRemediation:DisableICMPRedirects:Sysctl'; Phrase = $msg }) }",
        SetScript: persistSysctl('net.ipv4.conf.all.accept_redirects', '0'),
      },
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'EnableReversePathFiltering',
      properties: {
        TestScript: "$val = (sysctl -n net.ipv4.conf.all.rp_filter 2>/dev/null).Trim(); return ($val -eq '1')",
        GetScript: "$val = (sysctl -n net.ipv4.conf.all.rp_filter 2>/dev/null).Trim(); if ($val -eq '1') { $msg = 'net.ipv4.conf.all.rp_filter is correctly set to 1' } else { $msg = \"net.ipv4.conf.all.rp_filter is set to $val (expected 1)\" }; return @{ Reasons = @([Reason]@{ Code = 'LinuxSysctlRemediation:EnableReversePathFiltering:Sysctl'; Phrase = $msg }) }",
        SetScript: persistSysctl('net.ipv4.conf.all.rp_filter', '1'),
      },
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'DisableCoreDumps',
      properties: {
        TestScript: "$val = (sysctl -n fs.suid_dumpable 2>/dev/null).Trim(); return ($val -eq '0')",
        GetScript: "$val = (sysctl -n fs.suid_dumpable 2>/dev/null).Trim(); if ($val -eq '0') { $msg = 'fs.suid_dumpable is correctly set to 0 (core dumps disabled for setuid)' } else { $msg = \"fs.suid_dumpable is set to $val (expected 0)\" }; return @{ Reasons = @([Reason]@{ Code = 'LinuxSysctlRemediation:DisableCoreDumps:Sysctl'; Phrase = $msg }) }",
        SetScript: persistSysctl('fs.suid_dumpable', '0'),
      },
      dependsOn: [],
    },
  ],
};
