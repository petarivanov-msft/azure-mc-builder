import { ConfigurationState } from '../types';
import { v4 as uuidv4 } from 'uuid';
import { sensitiveFile } from './linuxSensitiveFile';

/** Linux User Security — user/group hardening with nxScript */
export const linuxUserSecurity: ConfigurationState = {
  configName: 'LinuxUserSecurity',
  platform: 'Linux',
  mode: 'Audit',
  version: '1.0.0',
  description: 'Linux user and group security: verify root group, audit /etc/shadow and /etc/passwd permissions, check login.defs password policy',
  resources: [
    { id: uuidv4(), schemaName: 'nxGroup', instanceName: 'RootGroup',
      properties: { GroupName: 'root', Ensure: 'Present' }, dependsOn: [] },
    { id: uuidv4(), schemaName: 'nxFile', instanceName: 'EtcPasswdPerms',
      properties: { DestinationPath: '/etc/passwd', Ensure: 'Present', Type: 'File', Mode: '0644', Owner: 'root' }, dependsOn: [] },
    { id: uuidv4(), schemaName: 'nxScript', instanceName: 'EtcShadowPerms',
      properties: sensitiveFile('/etc/shadow', 'LinuxUserSecurity:EtcShadowPerms:Permissions'), dependsOn: [] },
    { id: uuidv4(), schemaName: 'nxFileLine', instanceName: 'PasswordMinDays',
      properties: { FilePath: '/etc/login.defs', ContainsLine: 'PASS_MIN_DAYS 7', DoesNotContainPattern: '^PASS_MIN_DAYS\\s+[0-6]$' }, dependsOn: [] },
    { id: uuidv4(), schemaName: 'nxFileLine', instanceName: 'PasswordMaxDays',
      properties: { FilePath: '/etc/login.defs', ContainsLine: 'PASS_MAX_DAYS 365', DoesNotContainPattern: '^PASS_MAX_DAYS\\s+99999' }, dependsOn: [] },
    { id: uuidv4(), schemaName: 'nxScript', instanceName: 'NoUidZeroBesideRoot',
      properties: {
      TestScript: "try { $lines = @(Get-Content -LiteralPath '/etc/passwd' -ErrorAction Stop) } catch { return $false }; $users = @($lines | ForEach-Object { $f = $_ -split ':'; if ($f.Count -gt 2 -and $f[2] -eq '0' -and $f[0] -ne 'root') { $f[0] } }); return ($users.Count -eq 0)",
      GetScript: "try { $lines = @(Get-Content -LiteralPath '/etc/passwd' -ErrorAction Stop); $users = @($lines | ForEach-Object { $f = $_ -split ':'; if ($f.Count -gt 2 -and $f[2] -eq '0' -and $f[0] -ne 'root') { $f[0] } }); $msg = if ($users.Count -eq 0) { 'Only root has UID 0' } else { \"Non-root UID 0 accounts found: $($users -join ', ')\" } } catch { $msg = \"/etc/passwd cannot be read, so UID 0 accounts cannot be checked: $($_.Exception.Message)\" }; return @{ Reasons = @([Reason]@{ Code = 'LinuxUserSecurity:NoUidZeroBesideRoot:UIDCheck'; Phrase = $msg }) }",
        SetScript: "throw 'Audit only — remove non-root UID 0 accounts manually'",
      },
      dependsOn: [],
    },
  ],
};
