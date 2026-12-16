import { v4 as uuidv4 } from 'uuid';
import type { ConfigMode, ConfigurationState, ResourceInstance } from '../types';

/**
 * Windows Update settings Azure Update Manager needs, for Azure VMs and Azure Arc-enabled servers alike.
 * Sources (links in docs/TEMPLATES.md):
 *  - https://learn.microsoft.com/azure/update-manager/configure-wu-agent
 *  - https://learn.microsoft.com/azure/virtual-machines/automatic-vm-guest-patching (AutomaticByPlatform sets NoAutoUpdate to 1)
 * The Script body runs in Windows PowerShell 5.1 inside the Machine Configuration agent, so it avoids newer syntax.
 */

export const AU_KEY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate\\AU';
const MICROSOFT_UPDATE_SERVICE_ID = '7971f918-a847-4430-9279-4a52d1efe18d';

const registry = (instanceName: string, properties: Record<string, unknown>): ResourceInstance => ({
  id: uuidv4(), schemaName: 'Registry', instanceName, properties, dependsOn: [],
});

const READ_VALUE = `function Get-RegValue($Path, $Name) { try { (Get-ItemProperty -Path $Path -Name $Name -ErrorAction Stop).$Name } catch { $null } }; `;

/** Microsoft Update: on Azure VMs the service is registered, on Arc servers the Group Policy value is set. Arc is told by the himds service. */
const MICROSOFT_UPDATE_CHECK =
  `${READ_VALUE}$id = '${MICROSOFT_UPDATE_SERVICE_ID}'; $arc = [bool](Get-Service -Name himds -ErrorAction SilentlyContinue); ` +
  `if ($arc) { $ok = ((Get-RegValue '${AU_KEY}' 'AllowMUUpdateService') -eq 1); ` +
  `if ($ok) { $why = 'Microsoft Update is enabled (AllowMUUpdateService is 1).' } ` +
  `else { $why = 'Microsoft Update is not enabled. Turn on Install updates for other Microsoft products under Configure Automatic Updates in Group Policy (AllowMUUpdateService = 1).' } } ` +
  `else { $ok = $false; try { $service = (New-Object -ComObject Microsoft.Update.ServiceManager).Services | Where-Object { $_.ServiceID -eq $id }; $ok = [bool]($service -and $service.IsRegisteredWithAU) } catch { $ok = $false }; ` +
  `if ($ok) { $why = 'Microsoft Update is enabled (the service is registered).' } ` +
  `else { $why = 'Microsoft Update is not enabled. Register the Microsoft Update service with AddService2 so updates for other Microsoft products are offered.' } } `;

const MICROSOFT_UPDATE_FIX =
  `$id = '${MICROSOFT_UPDATE_SERVICE_ID}'; ` +
  `if (Get-Service -Name himds -ErrorAction SilentlyContinue) { $key = '${AU_KEY}'; if (-not (Test-Path -LiteralPath $key)) { New-Item -Path $key -Force | Out-Null }; ` +
  `New-ItemProperty -Path $key -Name 'AllowMUUpdateService' -PropertyType DWord -Value 1 -Force | Out-Null } ` +
  `else { (New-Object -ComObject Microsoft.Update.ServiceManager).AddService2($id, 7, '') | Out-Null }`;

const microsoftUpdateScript = (mode: ConfigMode): ResourceInstance => ({
  id: uuidv4(), schemaName: 'Script', instanceName: 'MicrosoftUpdateEnabled',
  properties: {
    // The Machine Configuration agent allows GetScript to return exactly one key, Result, holding a string.
    TestScript: `${MICROSOFT_UPDATE_CHECK}return [bool]$ok`,
    GetScript: `${MICROSOFT_UPDATE_CHECK}return @{ Result = [string]$why }`,
    SetScript: mode === 'AuditAndSet'
      ? MICROSOFT_UPDATE_FIX
      : `throw 'Audit only. Fix the setting described in the compliance reason, then evaluate again.'`,
  },
  dependsOn: [],
});

function build(configName: string, mode: ConfigMode, description: string): ConfigurationState {
  return {
    configName,
    platform: 'Windows',
    mode,
    version: '1.0.0',
    description,
    resources: [
      // AutomaticByPlatform (Customer Managed Schedules) sets this on Azure VMs; it turns off Windows automatic updates
      // so patches are installed by Update Manager schedules only.
      // Force lets the correction overwrite a value that already exists (for example NoAutoUpdate = 0); without it the resource refuses.
      registry('WindowsAutomaticUpdatesOff', { Key: AU_KEY, ValueName: 'NoAutoUpdate', ValueType: 'Dword', ValueData: ['1'], Ensure: 'Present', Force: true }),
      // These two restart policies conflict with the reboot option chosen in an Update Manager deployment.
      registry('NoAutoRebootWithLoggedOnUsersNotSet', { Key: AU_KEY, ValueName: 'NoAutoRebootWithLoggedOnUsers', Ensure: 'Absent' }),
      registry('AlwaysAutoRebootAtScheduledTimeNotSet', { Key: AU_KEY, ValueName: 'AlwaysAutoRebootAtScheduledTime', Ensure: 'Absent' }),
      // Optional: delete this resource in the editor if Microsoft Update (SQL Server, Office) is not wanted.
      microsoftUpdateScript(mode),
    ],
  };
}

export const windowsUpdateManagerSettingsAudit = build(
  'AzureUpdateManagerWindowsAudit', 'Audit',
  'Reports Windows machines (Azure VMs and Azure Arc-enabled servers) where Windows automatic updates are on, conflicting restart policies are set, or Microsoft Update is not enabled, which Azure Update Manager needs to control patching');

export const windowsUpdateManagerSettingsAuditAndCorrect = build(
  'AzureUpdateManagerWindowsAuditAndCorrect', 'AuditAndSet',
  'Reports and corrects Windows machines (Azure VMs and Azure Arc-enabled servers): turns off Windows automatic updates, removes conflicting restart policies and enables Microsoft Update, which Azure Update Manager needs to control patching');
