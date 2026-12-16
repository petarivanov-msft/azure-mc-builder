# Template Gallery

A visual overview of all pre-built templates included in the Azure Machine Configuration Builder.

## Windows Templates

### Windows Security Baseline (CIS)
**Mode:** Audit · **Resources:** 14 · **Module:** PSDscResources

CIS Level 1 aligned registry checks covering the most impactful Windows security settings.

| Resource | Instance | What It Checks |
|----------|----------|----------------|
| Registry | DisableTLS10 | TLS 1.0 disabled on server |
| Registry | EnableTLS12 | TLS 1.2 enabled on server |
| Registry | DisableWDigest | WDigest credential caching disabled |
| Registry | EnablePUADetection | Defender PUA protection enabled |
| Registry | DontDisableDefender | Defender anti-spyware not disabled |
| Registry | EnableRealtimeProtection | Defender real-time monitoring active |
| Registry | EnableScriptScanning | Defender script scanning active |
| Registry | SafeDllSearchMode | Safe DLL search mode enabled |
| Registry | DomainFirewallOn | Domain profile firewall enabled |
| Registry | PrivateFirewallOn | Private profile firewall enabled |
| Registry | PublicFirewallOn | Public profile firewall enabled |
| Registry | DisableAutorun | Autorun disabled |
| Registry | AuditProcessCreation | Process creation audit enabled |
| Registry | EnableDEP | Data Execution Prevention enforced |

---

### Windows Audit Policy Baseline
**Mode:** Audit · **Resources:** 8 · **Module:** AuditPolicyDsc

CIS-aligned Windows audit policy covering critical security event categories.

| Resource | Instance | What It Checks |
|----------|----------|----------------|
| AuditPolicySubcategory | AuditLogonSuccess | Logon events (success) |
| AuditPolicySubcategory | AuditLogonFailure | Logon events (failure) |
| AuditPolicySubcategory | AuditAccountManagement | Account management changes |
| AuditPolicySubcategory | AuditPolicyChange | Policy change events |
| AuditPolicySubcategory | AuditSystemIntegrity | System integrity events |
| AuditPolicySubcategory | AuditPrivilegeUse | Privilege use events |
| AuditPolicySubcategory | AuditObjectAccess | Object access events |
| AuditPolicyOption | CrashOnAuditFail | CrashOnAuditFail disabled |

---

### Windows Network Security
**Mode:** Audit · **Resources:** 5 · **Modules:** NetworkingDsc, PSDscResources

Firewall rules to restrict dangerous protocols on public-facing interfaces.

| Resource | Instance | What It Checks |
|----------|----------|----------------|
| Firewall | AllowHTTPS | HTTPS (443) allowed inbound |
| Firewall | BlockRDPPublic | RDP (3389) blocked on public profile |
| Firewall | BlockSMB | SMB (445) blocked on public profile |
| Firewall | BlockWinRM | WinRM (5985-5986) blocked on public profile |
| Service | FirewallService | Windows Firewall service running |

---

### Windows Service Monitoring
**Mode:** Audit · **Resources:** 3 · **Module:** PSDscResources

Ensures critical Windows services are running.

| Resource | Instance | What It Checks |
|----------|----------|----------------|
| Service | W32Time | Windows Time service running (auto start) |
| Service | WinDefend | Windows Defender service running |
| Service | MpsSvc | Windows Firewall service running |

---

### Azure Update Manager Readiness - Windows (Azure VM)
**Mode:** Audit · **Resources:** 12 · **Module:** PSDscResources

Answers one question for an Azure Windows VM: is it set up so Azure Update Manager can assess and patch it?
Every check comes from the public Update Manager documentation. Assign it to **Azure VMs only**; the builder turns
off *Include Arc servers* when you load it.

| Resource | Instance | What It Checks | Source |
|----------|----------|----------------|--------|
| Registry | WindowsAutoUpdateOffForPlatformPatching | `HKLM\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU` `NoAutoUpdate` = 1. The platform sets this for patch mode *Customer Managed Schedules* (`AutomaticByPlatform`) and *Manual*; `AutomaticByOS` sets 0 and leaves Windows installing updates on its own | [Automatic VM guest patching](https://learn.microsoft.com/azure/virtual-machines/automatic-vm-guest-patching), [Update options](https://learn.microsoft.com/azure/update-manager/updates-maintenance-schedules) |
| Service | RdAgent | Azure VM agent service running, startup Automatic | [Troubleshoot the Windows VM agent](https://learn.microsoft.com/troubleshoot/azure/virtual-machines/windows/windows-azure-guest-agent) |
| Service | WindowsAzureGuestAgent | Windows Azure Guest Agent service running, startup Automatic | same |
| Script | WireServerReachable | Outbound TCP 80 and 32526 to `168.63.129.16` | [168.63.129.16](https://learn.microsoft.com/azure/virtual-network/what-is-ip-address-168-63-129-16) |
| Script | DotNetEnable64BitNotDisabled | `HKLM\SOFTWARE\Microsoft\.NETFramework` `Enable64Bit` is not 0 | [Troubleshoot the Windows VM agent](https://learn.microsoft.com/troubleshoot/azure/virtual-machines/windows/windows-azure-guest-agent) |
| Script | WindowsVersionSupportedByVmAgent | 64-bit Windows Server 2016 (build 14393) or later | [Azure Windows VM agent](https://learn.microsoft.com/azure/virtual-machines/extensions/agent-windows) |
| Script | WindowsUpdateServiceNotDisabled | `wuauserv` is not Disabled (errors `0x8024002E`, `0x80070422`) | [Troubleshoot Update Manager](https://learn.microsoft.com/azure/update-manager/troubleshoot) |
| Script | WsusSettingsComplete | If `UseWUServer` = 1, `WUServer` and `WUStatusServer` are set to http(s) URLs (error `0x8024402C`) | [Troubleshoot Update Manager](https://learn.microsoft.com/azure/update-manager/troubleshoot), [Windows Update settings](https://learn.microsoft.com/windows/deployment/update/waas-wu-settings) |
| Script | WsusServerReachable | If WSUS is used, the server answers on its port within 5 seconds (error `0x80072EE2`) | [Prerequisites](https://learn.microsoft.com/azure/update-manager/prerequisites) |
| Registry | NoAutoRebootWithLoggedOnUsersNotSet | Value absent from the `AU` key | [Configure Windows Update settings](https://learn.microsoft.com/azure/update-manager/configure-wu-agent) |
| Registry | AlwaysAutoRebootAtScheduledTimeNotSet | Value absent from the `AU` key | same |
| Script | Tls12ClientNotDisabled | `SCHANNEL\Protocols\TLS 1.2\Client` has no `Enabled` = 0 or `DisabledByDefault` = 1 | [Troubleshoot Update Manager](https://learn.microsoft.com/azure/update-manager/troubleshoot) |

The two restart values are the ones Update Manager lists as able to force or block reboots against the reboot option
you choose in a deployment. Not setting them is the safe state.

---

### Azure Update Manager Readiness - Windows (Azure Arc)
**Mode:** Audit · **Resources:** 12 · **Module:** PSDscResources

The same question for an Azure Arc-enabled Windows server. Update Manager does **not** modify the registry on Arc
servers and Group Policy fully controls update behavior, so unlike the Azure VM template there is no registry value
to force; the template checks the Connected Machine agent instead. Assign it only to Arc-enabled servers: the
generated policy can also match Azure VMs, which have no Connected Machine agent and would report non-compliant.

| Resource | Instance | What It Checks | Source |
|----------|----------|----------------|--------|
| Service | himds | Azure Hybrid Instance Metadata Service running | [Connected Machine agent](https://learn.microsoft.com/azure/azure-arc/servers/agent-overview) |
| Service | GCArcService | Machine configuration Arc service running | same |
| Service | ExtensionService | Extension service running (installs the Update Manager extensions) | same |
| Script | ConnectedMachineAgentConnected | `azcmagent show --json` reports `status` = Connected | [Prerequisites](https://learn.microsoft.com/azure/update-manager/prerequisites), [azcmagent show](https://learn.microsoft.com/azure/azure-arc/servers/azcmagent-show) |
| Script | PowerShellExecutionPolicySupported | Effective policy is Bypass, RemoteSigned or Unrestricted (AllSigned is not supported) | [Agent prerequisites](https://learn.microsoft.com/azure/azure-arc/servers/prerequisites) |
| Script | WindowsVersionSupportedByArcAgent | 64-bit Windows Server 2012 R2 (build 9600) or later | [Agent prerequisites](https://learn.microsoft.com/azure/azure-arc/servers/prerequisites) |
| Script | WindowsUpdateServiceNotDisabled, WsusSettingsComplete, WsusServerReachable, Tls12ClientNotDisabled | Same as the Azure VM template | see above |
| Registry | NoAutoRebootWithLoggedOnUsersNotSet, AlwaysAutoRebootAtScheduledTimeNotSet | Same as the Azure VM template | see above |

**What neither template can check from inside the machine:** the VM's patch orchestration property (set it to
*Customer Managed Schedules* in Update settings, or enforce it with the Update Manager policies), the
`Microsoft.Compute` resource provider registration for Arc servers, role assignments, and the network allow list for
the Windows Update endpoints and any proxy. Those are listed in the
[prerequisites](https://learn.microsoft.com/azure/update-manager/prerequisites).

Both templates are **Audit** only. The right values depend on the patch mode and on the Group Policy you already
run, so the template reports and explains; it does not change update settings.

**Reading the results.** `Registry` and `Service` checks give a precise reason (`Property "ValueData" | Expected: ["1"] | Actual: ["0"]`).
For `Script` checks the Machine Configuration agent reports a property comparison that quotes the script, so the
policy compliance reason is verbose. The plain-language finding (for example *UseWUServer is 1 but WUServer or
WUStatusServer is not set*) is returned by the script as `Result`; after `test.ps1` it is in
`output/validation.json` under the resource's `properties.Result`.

---

## Linux Templates

### Linux SSH Hardening
**Mode:** Audit · **Resources:** 5 · **Modules:** nxtools

Hardens SSH configuration based on CIS and NIST guidelines.

| Resource | Instance | What It Checks |
|----------|----------|----------------|
| nxFile | SSHConfigPerms | `/etc/ssh/sshd_config` permissions (0600, root:root) |
| nxFileLine | DisableRootLogin | `PermitRootLogin no` present in sshd_config |
| nxFileLine | DisablePasswordAuth | `PasswordAuthentication no` present |
| nxFileLine | LimitAuthTries | `MaxAuthTries 4` present |
| nxScript | SSHService | SSH daemon running and enabled at boot (`ssh` on Debian/Ubuntu, `sshd` on RHEL-family and Azure Linux, or `ssh.socket` on Ubuntu 24.04) |

---

### Linux File Permissions
**Mode:** Audit · **Resources:** 4 · **Module:** nxtools

Audits permissions on critical system files.

| Resource | Instance | What It Checks |
|----------|----------|----------------|
| nxFile | EtcPasswd | `/etc/passwd` — mode 0644, root:root |
| nxScript | EtcShadow | `/etc/shadow` — owner root, group root or shadow, mode 0640 or stricter (Debian/Ubuntu ship root:shadow 0640, RHEL-family ships root:root 0000) |
| nxFile | EtcGroup | `/etc/group` — mode 0644, root:root |
| nxScript | EtcGshadow | `/etc/gshadow` — owner root, group root or shadow, mode 0640 or stricter |

---

### Linux Script-Based Audit (nxScript)
**Mode:** Audit · **Resources:** 5 · **Module:** nxtools

Custom compliance checks using `nxScript` with the `[Reason]` class pattern for rich compliance reporting.

| Resource | Instance | What It Checks |
|----------|----------|----------------|
| nxScript | CheckFirewallActive | UFW/iptables has active rules |
| nxScript | CheckNoWorldWritableFiles | No world-writable files in system paths |
| nxScript | CheckTimeSyncConfigured | NTP/chrony/systemd-timesyncd active |
| nxScript | CheckNoEmptyPasswords | No users with empty password fields (reads `/etc/shadow` directly, no extra tools) |
| nxScript | CheckSwapDisabled | Swap is disabled (for container/K8s hosts) |

---

### Linux User & Group Security
**Mode:** Audit · **Resources:** 6 · **Module:** nxtools

User and group security checks based on CIS benchmarks.

| Resource | Instance | What It Checks |
|----------|----------|----------------|
| nxGroup | RootGroup | Root group exists with correct GID |
| nxFile | EtcPasswdPerms | `/etc/passwd` permissions |
| nxScript | EtcShadowPerms | `/etc/shadow` — owner root, group root or shadow, mode 0640 or stricter |
| nxFileLine | PasswordMinDays | Minimum password age in `/etc/login.defs` |
| nxFileLine | PasswordMaxDays | Maximum password age in `/etc/login.defs` |
| nxScript | NoUidZeroBesideRoot | Only root has UID 0 (reads `/etc/passwd` directly, no extra tools) |

---

### Linux Sysctl Remediation (nxScript)
**Mode:** AuditAndSet · **Resources:** 5 · **Module:** nxtools

The only remediation template — audits kernel parameters AND automatically fixes drift.

| Resource | Instance | What It Checks / Remediates |
|----------|----------|-----------------------------|
| nxScript | DisableIPv4Forwarding | `net.ipv4.ip_forward = 0` |
| nxScript | EnableSYNCookies | `net.ipv4.tcp_syncookies = 1` |
| nxScript | DisableICMPRedirects | `net.ipv4.conf.all.accept_redirects = 0` |
| nxScript | EnableReversePathFiltering | `net.ipv4.conf.all.rp_filter = 1` |
| nxScript | DisableCoreDumps | `fs.suid_dumpable = 0` |

> **Note:** This is the only template using `AuditAndSet` mode. The GC agent will automatically apply the correct sysctl values if they drift.

---

## Using Templates

1. Open the [builder](https://petarivanov-msft.github.io/azure-mc-builder/)
2. Click **Templates** in the top bar
3. Select a template — it loads the full configuration
4. Customise as needed (add/remove resources, change properties)
5. Click **Download source project**, then follow its README to compile, test and publish with the official tools

Templates are starting points. You can mix and match — load a template, then add resources from other categories.
