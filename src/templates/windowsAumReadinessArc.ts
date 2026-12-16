import { ConfigurationState } from '../types';
import { minimumBuildCheck, READ_VALUE_HELPER, ScriptCheck, scriptInstance, serviceInstance, sharedWindowsUpdateChecks } from './windowsAumShared';

const NAME = 'WindowsAumReadinessArc';

/** Update Manager reads the connection state from the Connected Machine agent, which has to be installed and connected. */
const agentConnectedCheck: ScriptCheck = {
  body:
    `$exe = Join-Path $env:ProgramFiles 'AzureConnectedMachineAgent\\azcmagent.exe'; ` +
    `if (-not (Test-Path -LiteralPath $exe)) { $ok = $false; $why = 'The Azure Connected Machine agent is not installed (azcmagent.exe was not found). Update Manager needs the machine to be Azure Arc-enabled.' } ` +
    `else { $status = $null; try { $status = [string]((& $exe show --json | Out-String | ConvertFrom-Json).status) } catch { $status = $null }; ` +
    `if ($status -eq 'Connected') { $ok = $true; $why = 'The Azure Connected Machine agent is connected to Azure.' } ` +
    `else { $ok = $false; $why = ('The Azure Connected Machine agent status is ' + $(if ($status) { $status } else { 'unknown' }) + ', not Connected. Run azcmagent show and azcmagent check to find out why.') } }`,
};

/**
 * The Connected Machine agent does not support the AllSigned PowerShell execution policy, and the documented
 * working values are Bypass, RemoteSigned and Unrestricted. The Process scope is skipped because the evaluating
 * process sets its own policy.
 */
const executionPolicyCheck: ScriptCheck = {
  helpers: READ_VALUE_HELPER,
  body:
    `$effective = $null; foreach ($scope in 'MachinePolicy', 'UserPolicy', 'CurrentUser', 'LocalMachine') { $value = [string](Get-ExecutionPolicy -Scope $scope); if ($value -and $value -ne 'Undefined') { $effective = $value; break } }; ` +
    `if (-not $effective) { $productType = Get-RegValue 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\ProductOptions' 'ProductType'; $effective = $(if ($productType -eq 'WinNT') { 'Restricted' } else { 'RemoteSigned' }) }; ` +
    `if ($effective -in 'Bypass', 'RemoteSigned', 'Unrestricted') { $ok = $true; $why = ('The PowerShell execution policy is ' + $effective + ', which the Azure Connected Machine agent supports.') } ` +
    `else { $ok = $false; $why = ('The PowerShell execution policy is ' + $effective + '. The Azure Connected Machine agent needs Bypass, RemoteSigned or Unrestricted and does not support AllSigned.') }`,
};

/** Azure Update Manager readiness for Windows servers connected through Azure Arc. */
export const windowsAumReadinessArc: ConfigurationState = {
  configName: NAME,
  platform: 'Windows',
  mode: 'Audit',
  version: '1.0.0',
  description: 'Is this Azure Arc-enabled Windows server ready for Azure Update Manager? Checks the Connected Machine agent and its services, WSUS, TLS 1.2, PowerShell execution policy and conflicting restart policies. Update Manager does not change the registry on Arc servers, so Group Policy decides update behavior',
  resources: [
    serviceInstance('himds'),
    serviceInstance('GCArcService'),
    serviceInstance('ExtensionService'),
    scriptInstance(NAME, 'ConnectedMachineAgentConnected', agentConnectedCheck),
    scriptInstance(NAME, 'PowerShellExecutionPolicySupported', executionPolicyCheck),
    scriptInstance(NAME, 'WindowsVersionSupportedByArcAgent', minimumBuildCheck(9600, 'the Azure Connected Machine agent (Windows Server 2012 R2 or later)')),
    ...sharedWindowsUpdateChecks(NAME),
  ],
};
