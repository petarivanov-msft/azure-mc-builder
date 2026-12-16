import { ConfigurationState } from '../types';
import { v4 as uuidv4 } from 'uuid';
import { createProjectSettings } from '../utils/configuration';
import { AU_KEY, minimumBuildCheck, READ_VALUE_HELPER, scriptInstance, serviceInstance, sharedWindowsUpdateChecks, TEST_PORT_HELPER } from './windowsAumShared';

const NAME = 'WindowsAumReadinessAzureVm';

const wireServerCheck = {
  helpers: TEST_PORT_HELPER,
  body:
    `$blocked = @(80, 32526 | Where-Object { -not (Test-Port '168.63.129.16' $_ 3000) }); ` +
    `if ($blocked.Count -eq 0) { $ok = $true; $why = 'The Azure VM agent can reach WireServer (168.63.129.16) on ports 80 and 32526.' } ` +
    `else { $ok = $false; $why = ('Cannot connect to WireServer 168.63.129.16 on port(s) ' + ($blocked -join ', ') + '. The Azure VM agent needs outbound TCP 80 and 32526, so check the local firewall, proxy and routes.') }`,
};

const dotNetCheck = {
  helpers: READ_VALUE_HELPER,
  body:
    `$value = Get-RegValue 'HKLM:\\SOFTWARE\\Microsoft\\.NETFramework' 'Enable64Bit'; ` +
    `if ($value -eq 0) { $ok = $false; $why = 'Enable64Bit is 0 under HKLM\\SOFTWARE\\Microsoft\\.NETFramework, which stops the Azure VM agent from working. Set it to 1 and restart the VM.' } ` +
    `else { $ok = $true; $why = 'The .NET Framework Enable64Bit setting does not block the Azure VM agent.' }`,
};

/** Azure Update Manager readiness for Windows virtual machines running in Azure. */
export const windowsAumReadinessAzureVm: ConfigurationState = {
  // This policy targets Azure VMs only; Arc servers need the Azure Arc template.
  project: { ...createProjectSettings(), includeArc: false },
  configName: NAME,
  platform: 'Windows',
  mode: 'Audit',
  version: '1.0.0',
  description: 'Is this Azure Windows VM ready for Azure Update Manager scheduled patching? Checks the Azure VM agent, the patch mode Windows Update setting, WSUS, TLS 1.2 and conflicting restart policies',
  resources: [
    // The platform writes the patch mode into the guest: AutomaticByPlatform (Customer Managed Schedules) and Manual
    // set NoAutoUpdate to 1, AutomaticByOS sets it to 0 and leaves Windows installing updates on its own.
    {
      id: uuidv4(), schemaName: 'Registry', instanceName: 'WindowsAutoUpdateOffForPlatformPatching',
      properties: { Key: AU_KEY, ValueName: 'NoAutoUpdate', ValueType: 'Dword', ValueData: ['1'], Ensure: 'Present' },
      dependsOn: [],
    },
    serviceInstance('RdAgent', 'Automatic'),
    serviceInstance('WindowsAzureGuestAgent', 'Automatic'),
    scriptInstance(NAME, 'WireServerReachable', wireServerCheck),
    scriptInstance(NAME, 'DotNetEnable64BitNotDisabled', dotNetCheck),
    scriptInstance(NAME, 'WindowsVersionSupportedByVmAgent', minimumBuildCheck(14393, 'the Azure VM agent (Windows Server 2016 or later)')),
    ...sharedWindowsUpdateChecks(NAME),
  ],
};
