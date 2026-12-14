import { ConfigurationState } from '../types';
import { v4 as uuidv4 } from 'uuid';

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
      properties: {
        TestScript: "if (-not (Get-Command ufw -ErrorAction SilentlyContinue)) { return $false }; $status = ufw status 2>/dev/null; if ($status -match 'Status: active') { return $true } else { return $false }",
        GetScript: "if (-not (Get-Command ufw -ErrorAction SilentlyContinue)) { $msg = 'UFW is not installed, so no UFW firewall is active' } else { $status = ufw status 2>/dev/null; if ($status -match 'Status: active') { $msg = 'UFW firewall is active' } else { $msg = 'UFW firewall is NOT active' } }; return @{ Reasons = @([Reason]@{ Code = 'LinuxScriptBasedAudit:CheckFirewallActive:FirewallStatus'; Phrase = $msg }) }",
        SetScript: "throw 'Audit only — enable firewall manually: sudo ufw enable'",
      },
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'CheckNoWorldWritableFiles',
      properties: {
        TestScript: "if (-not (Get-Command find -ErrorAction SilentlyContinue)) { return $false }; $files = @(find /usr /etc -maxdepth 3 -perm -0002 -type f 2>/dev/null); return ($files.Count -eq 0)",
        GetScript: "if (-not (Get-Command find -ErrorAction SilentlyContinue)) { $msg = 'find is not available, so world-writable files cannot be checked' } else { $files = @(find /usr /etc -maxdepth 3 -perm -0002 -type f 2>/dev/null); if ($files.Count -eq 0) { $msg = 'No world-writable files found in /usr or /etc' } else { $msg = \"Found $($files.Count) world-writable files: $($files[0..4] -join ', ')\" } }; return @{ Reasons = @([Reason]@{ Code = 'LinuxScriptBasedAudit:CheckNoWorldWritableFiles:WorldWritable'; Phrase = $msg }) }",
        SetScript: "throw 'Audit only — review and fix world-writable files manually'",
      },
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'CheckTimeSyncConfigured',
      properties: {
        TestScript: "if (-not (Get-Command timedatectl -ErrorAction SilentlyContinue)) { return $false }; $status = timedatectl status 2>/dev/null; if ($status -match 'NTP service: active|System clock synchronized: yes') { return $true } else { return $false }",
        GetScript: "if (-not (Get-Command timedatectl -ErrorAction SilentlyContinue)) { $msg = 'timedatectl is not available, so time synchronization cannot be verified' } else { $status = timedatectl status 2>/dev/null; if ($status -match 'NTP service: active|System clock synchronized: yes') { $msg = 'NTP time synchronization is active' } else { $msg = 'NTP time synchronization is NOT configured' } }; return @{ Reasons = @([Reason]@{ Code = 'LinuxScriptBasedAudit:CheckTimeSyncConfigured:NTPStatus'; Phrase = $msg }) }",
        SetScript: "throw 'Audit only — configure NTP: sudo timedatectl set-ntp true'",
      },
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'CheckNoEmptyPasswords',
      properties: {
        TestScript: "try { $lines = @(Get-Content -LiteralPath '/etc/shadow' -ErrorAction Stop) } catch { return $false }; $empty = @($lines | Where-Object { $_ -and ($_ -split ':')[1] -eq '' }); return ($empty.Count -eq 0)",
        GetScript: "try { $lines = @(Get-Content -LiteralPath '/etc/shadow' -ErrorAction Stop); $empty = @($lines | ForEach-Object { $f = $_ -split ':'; if ($f.Count -gt 1 -and $f[1] -eq '') { $f[0] } }); $msg = if ($empty.Count -eq 0) { 'No accounts with empty passwords found' } else { \"Accounts with empty passwords: $($empty -join ', ')\" } } catch { $msg = \"/etc/shadow cannot be read, so empty passwords cannot be checked: $($_.Exception.Message)\" }; return @{ Reasons = @([Reason]@{ Code = 'LinuxScriptBasedAudit:CheckNoEmptyPasswords:EmptyPasswords'; Phrase = $msg }) }",
        SetScript: "throw 'Audit only — lock accounts with empty passwords'",
      },
      dependsOn: [],
    },
    {
      id: uuidv4(), schemaName: 'nxScript', instanceName: 'CheckSwapDisabled',
      properties: {
        TestScript: "if (-not (Get-Command swapon -ErrorAction SilentlyContinue)) { return $false }; $swap = @(swapon --show 2>/dev/null); return ($swap.Count -le 1)",
        GetScript: "if (-not (Get-Command swapon -ErrorAction SilentlyContinue)) { $msg = 'swapon is not available, so swap status cannot be verified' } else { $swap = swapon --show 2>/dev/null; if (-not $swap -or $swap.Count -le 1) { $msg = 'Swap is disabled' } else { $msg = \"Swap is enabled: $($swap | Select-Object -Skip 1 | Select-Object -First 1)\" } }; return @{ Reasons = @([Reason]@{ Code = 'LinuxScriptBasedAudit:CheckSwapDisabled:SwapStatus'; Phrase = $msg }) }",
        SetScript: "throw 'Audit only — disable swap: sudo swapoff -a'",
      },
      dependsOn: [],
    },
  ],
};
