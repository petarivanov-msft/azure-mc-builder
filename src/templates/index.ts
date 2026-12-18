import { ConfigurationState } from '../types';

import { windowsSecurityBaseline } from './windowsSecurityBaseline';
import { windowsServiceMonitoring } from './windowsServiceMonitoring';
import { windowsAuditPolicy } from './windowsAuditPolicy';
import { windowsNetworkSecurity } from './windowsNetworkSecurity';
import { linuxSshHardening } from './linuxSshHardening';
import { linuxFilePermissions } from './linuxFilePermissions';
import { linuxScriptBasedAudit } from './linuxScriptBasedAudit';
import { linuxScriptRemediation } from './linuxScriptRemediation';
import { linuxUserSecurity } from './linuxUserSecurity';
import { windowsUpdateManagerSettingsAudit, windowsUpdateManagerSettingsAuditAndCorrect } from './windowsUpdateManagerSettings';

export interface TemplateInfo {
  name: string;
  description: string;
  platform: 'Windows' | 'Linux';
  resourceCount: number;
  config: ConfigurationState;
}

export const templates: TemplateInfo[] = [
  {
    name: 'Windows Security Baseline',
    description: 'Selected explicit registry checks for TLS, Defender, Firewall, WDigest and audit logging; not a benchmark compliance assessment',
    platform: 'Windows',
    resourceCount: windowsSecurityBaseline.resources.length,
    config: windowsSecurityBaseline,
  },
  {
    name: 'Windows Audit Policy',
    description: 'Selected audit policy checks: logon, account management, policy changes, system events; not a benchmark compliance assessment',
    platform: 'Windows',
    resourceCount: windowsAuditPolicy.resources.length,
    config: windowsAuditPolicy,
  },
  {
    name: 'Windows Network Security',
    description: 'Checks named firewall rules and the firewall service, not effective network exposure; named rules may be absent on stock hosts',
    platform: 'Windows',
    resourceCount: windowsNetworkSecurity.resources.length,
    config: windowsNetworkSecurity,
  },
  {
    name: 'Windows Service Monitoring',
    description: 'Ensure W32Time, Windows Defender, and Windows Firewall services are running',
    platform: 'Windows',
    resourceCount: windowsServiceMonitoring.resources.length,
    config: windowsServiceMonitoring,
  },
  {
    name: 'Azure Update Manager Settings - Windows (Audit)',
    description: 'Azure VMs and Arc servers: Windows automatic updates off, no conflicting restart policies, optional Microsoft Update check',
    platform: 'Windows',
    resourceCount: windowsUpdateManagerSettingsAudit.resources.length,
    config: windowsUpdateManagerSettingsAudit,
  },
  {
    name: 'Azure Update Manager Settings - Windows (Audit and Correct)',
    description: 'WARNING: remediation disables Windows automatic updates, removes restart policies and enables Microsoft Update. Scope and test before assignment.',
    platform: 'Windows',
    resourceCount: windowsUpdateManagerSettingsAuditAndCorrect.resources.length,
    config: windowsUpdateManagerSettingsAuditAndCorrect,
  },
  {
    name: 'Linux SSH Hardening',
    description: 'Effective SSH settings include drop-ins; configurations with Match rules require manual review and are reported non-compliant.',
    platform: 'Linux',
    resourceCount: linuxSshHardening.resources.length,
    config: linuxSshHardening,
  },
  {
    name: 'Linux Script-Based Audit (nxScript)',
    description: 'Custom checks: UFW, regular world-writable files up to depth 3 in /usr and /etc (not directories), time sync and empty passwords',
    platform: 'Linux',
    resourceCount: linuxScriptBasedAudit.resources.length,
    config: linuxScriptBasedAudit,
  },
  {
    name: 'Linux User & Group Security',
    description: 'Root group, /etc/passwd + /etc/shadow permissions, login.defs password policy, UID 0 audit',
    platform: 'Linux',
    resourceCount: linuxUserSecurity.resources.length,
    config: linuxUserSecurity,
  },
  {
    name: 'Linux Sysctl Remediation (nxScript)',
    description: 'WARNING: remediation persists kernel and network settings. Scope and test on disposable hosts; see rollback guidance. Does not change IP forwarding or reverse-path filtering.',
    platform: 'Linux',
    resourceCount: linuxScriptRemediation.resources.length,
    config: linuxScriptRemediation,
  },
  {
    name: 'Linux File Permissions',
    description: 'Audit /etc/passwd, /etc/shadow, /etc/group, /etc/gshadow permissions',
    platform: 'Linux',
    resourceCount: linuxFilePermissions.resources.length,
    config: linuxFilePermissions,
  },
];

export {
  windowsSecurityBaseline, windowsServiceMonitoring, windowsAuditPolicy, windowsNetworkSecurity,
  windowsUpdateManagerSettingsAudit, windowsUpdateManagerSettingsAuditAndCorrect,
  linuxSshHardening, linuxFilePermissions, linuxScriptBasedAudit, linuxScriptRemediation, linuxUserSecurity,
};
