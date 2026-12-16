import { v4 as uuidv4 } from 'uuid';
import type { ResourceInstance } from '../types';

/**
 * Checks shared by the Azure Update Manager readiness templates for Windows. Every requirement here comes from the
 * public Update Manager documentation (links in docs/TEMPLATES.md). The Script bodies run in Windows PowerShell 5.1
 * inside the Machine Configuration agent, so they avoid newer syntax and external tools.
 */

export const AU_KEY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate\\AU';
export const WU_POLICY_KEY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate';

/** Reads one registry value and returns $null when the key or value is missing. */
const READ_VALUE = `function Get-RegValue($Path, $Name) { try { (Get-ItemProperty -Path $Path -Name $Name -ErrorAction Stop).$Name } catch { $null } }; `;
export const READ_VALUE_HELPER = READ_VALUE;

/** Opens a TCP connection with a time limit; returns $true only when the connection is established. */
const TEST_PORT = `function Test-Port($HostName, $Port, $Milliseconds) { $client = New-Object System.Net.Sockets.TcpClient; try { $pending = $client.BeginConnect($HostName, $Port, $null, $null); if ($pending.AsyncWaitHandle.WaitOne($Milliseconds, $false)) { $client.EndConnect($pending); return $client.Connected }; return $false } catch { return $false } finally { $client.Close() } }; `;

export const TEST_PORT_HELPER = TEST_PORT;

export interface ScriptCheck {
  /** PowerShell that sets $ok (bool) and $why (string). */
  body: string;
  /** Helper functions the body needs. */
  helpers?: string;
}

/** Builds the Get/Test/Set scripts of a Script resource from a check that sets $ok and $why. */
export function scriptResource(templateName: string, instanceName: string, check: ScriptCheck): Record<string, unknown> {
  const prelude = `${check.helpers ?? ''}${check.body} `;
  return {
    TestScript: `${prelude}return [bool]$ok`,
    GetScript: `${prelude}return @{ Reasons = @(@{ Code = '${templateName}:${instanceName}:Readiness'; Phrase = [string]$why }) }`,
    SetScript: `throw 'Audit only. Fix the setting described in the compliance reason, then evaluate again.'`,
  };
}

export const windowsUpdateServiceCheck: ScriptCheck = {
  helpers: READ_VALUE,
  body:
    `$start = Get-RegValue 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\wuauserv' 'Start'; ` +
    `if ($null -eq $start) { $ok = $false; $why = 'The Windows Update service (wuauserv) was not found.' } ` +
    `elseif ($start -eq 4) { $ok = $false; $why = 'The Windows Update service (wuauserv) is Disabled. Set its startup type to Manual or Automatic. While it is disabled Update Manager reports 0x8024002E or 0x80070422.' } ` +
    `else { $ok = $true; $why = 'The Windows Update service (wuauserv) is not disabled.' }`,
};

const WSUS_SETTINGS =
  `$au = '${AU_KEY}'; $policy = '${WU_POLICY_KEY}'; ` +
  `$useWsus = Get-RegValue $au 'UseWUServer'; $server = Get-RegValue $policy 'WUServer'; $statusServer = Get-RegValue $policy 'WUStatusServer'; ` +
  `$urlPattern = '^https?://[^/\\s:]+(:\\d+)?(/.*)?$'; `;

export const wsusConfiguredCheck: ScriptCheck = {
  helpers: READ_VALUE,
  body:
    `${WSUS_SETTINGS}` +
    `if ($useWsus -ne 1) { $ok = $true; $why = 'WSUS is not configured (UseWUServer is not 1), so the machine uses Windows Update or Microsoft Update.' } ` +
    `elseif (-not $server -or -not $statusServer) { $ok = $false; $why = 'UseWUServer is 1 but WUServer or WUStatusServer is not set under HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate. Set both to the WSUS server URL (error 0x8024402C).' } ` +
    `elseif (($server -notmatch $urlPattern) -or ($statusServer -notmatch $urlPattern)) { $ok = $false; $why = ('WUServer (' + $server + ') and WUStatusServer (' + $statusServer + ') must both be http:// or https:// URLs.') } ` +
    `else { $ok = $true; $why = ('WSUS is configured: ' + $server) }`,
};

export const wsusReachableCheck: ScriptCheck = {
  helpers: READ_VALUE + TEST_PORT,
  body:
    `${WSUS_SETTINGS}` +
    `if (($useWsus -ne 1) -or -not $server -or ($server -notmatch $urlPattern)) { $ok = $true; $why = 'WSUS is not in use, so there is no WSUS server to reach.' } ` +
    `else { $uri = [Uri]$server; $ok = Test-Port $uri.Host $uri.Port 5000; ` +
    `if ($ok) { $why = ('The WSUS server ' + $uri.Host + ' is reachable on port ' + $uri.Port + '.') } ` +
    `else { $why = ('Cannot connect to the WSUS server ' + $uri.Host + ' on port ' + $uri.Port + ' within 5 seconds. Check DNS, the firewall and any proxy (error 0x80072EE2).') } }`,
};

export const tls12Check: ScriptCheck = {
  helpers: READ_VALUE,
  body:
    `$key = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\SecurityProviders\\SCHANNEL\\Protocols\\TLS 1.2\\Client'; ` +
    `$enabled = Get-RegValue $key 'Enabled'; $disabledByDefault = Get-RegValue $key 'DisabledByDefault'; ` +
    `if ($enabled -eq 0) { $ok = $false; $why = 'TLS 1.2 is disabled for client connections (Enabled is 0 under SCHANNEL\\Protocols\\TLS 1.2\\Client). Update Manager requires TLS 1.2 or later.' } ` +
    `elseif ($disabledByDefault -eq 1) { $ok = $false; $why = 'TLS 1.2 is disabled by default for client connections (DisabledByDefault is 1 under SCHANNEL\\Protocols\\TLS 1.2\\Client). Update Manager requires TLS 1.2 or later.' } ` +
    `else { $ok = $true; $why = 'TLS 1.2 is not disabled for client connections.' }`,
};

/** Windows build numbers: Windows Server 2012 R2 is 9600, Windows Server 2016 is 14393. */
export const minimumBuildCheck = (build: number, product: string): ScriptCheck => ({
  helpers: READ_VALUE,
  body:
    `$build = [int](Get-RegValue 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion' 'CurrentBuildNumber'); ` +
    `if (-not [Environment]::Is64BitOperatingSystem) { $ok = $false; $why = '${product} requires a 64-bit operating system.' } ` +
    `elseif ($build -lt ${build}) { $ok = $false; $why = ('Windows build ' + $build + ' is older than the minimum supported build ${build} for ${product}.') } ` +
    `else { $ok = $true; $why = ('Windows build ' + $build + ' is supported by ${product}.') }`,
});

const registryAbsent = (instanceName: string, valueName: string): ResourceInstance => ({
  id: uuidv4(), schemaName: 'Registry', instanceName,
  properties: { Key: AU_KEY, ValueName: valueName, Ensure: 'Absent' },
  dependsOn: [],
});

/**
 * Update Manager's guidance on Group Policy: restart settings that conflict with the reboot option chosen in an
 * Update Manager deployment can force or block reboots, so they should not be configured on the machine.
 */
export const restartPolicyChecks = (): ResourceInstance[] => [
  registryAbsent('NoAutoRebootWithLoggedOnUsersNotSet', 'NoAutoRebootWithLoggedOnUsers'),
  registryAbsent('AlwaysAutoRebootAtScheduledTimeNotSet', 'AlwaysAutoRebootAtScheduledTime'),
];

export const scriptInstance = (templateName: string, instanceName: string, check: ScriptCheck): ResourceInstance => ({
  id: uuidv4(), schemaName: 'Script', instanceName,
  properties: scriptResource(templateName, instanceName, check),
  dependsOn: [],
});

export const serviceInstance = (name: string, startupType?: string): ResourceInstance => ({
  id: uuidv4(), schemaName: 'Service', instanceName: name,
  properties: { Name: name, State: 'Running', ...(startupType ? { StartupType: startupType } : {}), Ensure: 'Present' },
  dependsOn: [],
});

/** Checks every template in this family shares: the Windows Update client has to be usable by Update Manager. */
export const sharedWindowsUpdateChecks = (templateName: string): ResourceInstance[] => [
  scriptInstance(templateName, 'WindowsUpdateServiceNotDisabled', windowsUpdateServiceCheck),
  scriptInstance(templateName, 'WsusSettingsComplete', wsusConfiguredCheck),
  scriptInstance(templateName, 'WsusServerReachable', wsusReachableCheck),
  ...restartPolicyChecks(),
  scriptInstance(templateName, 'Tls12ClientNotDisabled', tls12Check),
];
