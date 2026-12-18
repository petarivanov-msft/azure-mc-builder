import { ConfigurationState } from '../types';
import { v4 as uuidv4 } from 'uuid';
import { auditCheck } from './linuxAuditCheck';

const checks = {
  firewall: `if (-not (Get-Command ufw -ErrorAction SilentlyContinue)) { $ok = $false; $why = 'UFW is not installed, so no UFW firewall is active' } else { $status = ufw status 2>/dev/null; $ok = [bool]($status -match 'Status: active'); $why = if ($ok) { 'UFW firewall is active' } else { 'UFW firewall is NOT active' } }`,
  files: `if (-not (Get-Command find -ErrorAction SilentlyContinue)) { $ok = $false; $why = 'find is not available, so world-writable files cannot be checked' } else { $files = @(find /usr /etc -maxdepth 3 -perm -0002 -type f 2>/dev/null); $ok = ($files.Count -eq 0); $why = if ($ok) { 'No world-writable files found in /usr or /etc' } else { "Found $($files.Count) world-writable files: $($files | Select-Object -First 5 | Join-String -Separator ', ')" } }`,
  time: `if (-not (Get-Command timedatectl -ErrorAction SilentlyContinue)) { $ok = $false; $why = 'timedatectl is not available, so time synchronization cannot be verified' } else { $status = timedatectl status 2>/dev/null; $ok = [bool]($status -match 'NTP service: active|System clock synchronized: yes'); $why = if ($ok) { 'NTP time synchronization is active' } else { 'NTP time synchronization is NOT configured' } }`,
  passwords: `try { $lines = @(Get-Content -LiteralPath '/etc/shadow' -ErrorAction Stop); $empty = @($lines | ForEach-Object { $f = $_ -split ':'; if ($f.Count -gt 1 -and $f[1] -eq '') { $f[0] } }); $ok = ($empty.Count -eq 0); $why = if ($ok) { 'No accounts with empty passwords found' } else { "Accounts with empty passwords: $($empty -join ', ')" } } catch { $ok = $false; $why = "/etc/shadow cannot be read, so empty passwords cannot be checked: $($_.Exception.Message)" }`,
  swap: `if (-not (Get-Command swapon -ErrorAction SilentlyContinue)) { $ok = $false; $why = 'swapon is not available, so swap status cannot be verified' } else { $swap = @(swapon --show 2>/dev/null); $ok = ($swap.Count -le 1); $why = if ($ok) { 'Swap is disabled' } else { "Swap is enabled: $($swap | Select-Object -Skip 1 | Select-Object -First 1)" } }`,
};

/**
 * Linux Script-Based Audit — demonstrates nxScript for custom compliance checks.
 *
 * IMPORTANT nxScript contract:
 *  - TestScript must return [bool] ($true = compliant, $false = non-compliant)
 *  - GetScript must return @{ Reasons = @([Reason]@{Code='...'; Phrase='...'}) }
 *  - SetScript runs remediation (use "throw 'Audit only'" for audit-only configs)
 *  - Scripts run inside the GC agent's bundled pwsh — native Linux commands work directly
 *  - Every external command is checked with Get-Command first: a missing tool is reported as non-compliant with a clear reason
 *    instead of throwing, because an exception makes the whole assignment fail to compute compliance.
 */
export const linuxScriptBasedAudit: ConfigurationState = {
  configName: 'LinuxScriptBasedAudit',
  platform: 'Linux',
  mode: 'Audit',
  version: '1.0.0',
  description: 'Custom script-based compliance checks for Linux VMs using nxScript — demonstrates how to audit arbitrary conditions with TestScript/GetScript/SetScript',
  resources: [
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'CheckFirewallActive',
      properties: auditCheck(checks.firewall, 'LinuxScriptBasedAudit:CheckFirewallActive:FirewallStatus',
        "throw 'Audit only — enable firewall manually: sudo ufw enable'"),
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'CheckNoWorldWritableFiles',
      properties: auditCheck(checks.files, 'LinuxScriptBasedAudit:CheckNoWorldWritableFiles:WorldWritable',
        "throw 'Audit only — review and fix world-writable files manually'"),
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'CheckTimeSyncConfigured',
      properties: auditCheck(checks.time, 'LinuxScriptBasedAudit:CheckTimeSyncConfigured:NTPStatus',
        "throw 'Audit only — configure NTP: sudo timedatectl set-ntp true'"),
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'CheckNoEmptyPasswords',
      properties: auditCheck(checks.passwords, 'LinuxScriptBasedAudit:CheckNoEmptyPasswords:EmptyPasswords',
        "throw 'Audit only — lock accounts with empty passwords'"),
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'CheckSwapDisabled',
      properties: auditCheck(checks.swap, 'LinuxScriptBasedAudit:CheckSwapDisabled:SwapStatus',
        "throw 'Audit only — disable swap: sudo swapoff -a'"),
      dependsOn: [],
    },
  ],
};
