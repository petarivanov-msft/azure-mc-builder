# Template Gallery

A visual overview of all pre-built templates included in the Azure Machine Configuration Builder.

## Expected results on stock hosts

These are expectations, not certified image results: distribution, image version, installed services, domain policy and local configuration can change every outcome. Run the audit on the target image before assignment. The disposable Linux behavior suite checks the named stock account and file-permission resources, not full-template compliance.

| Template | Stock-host expectation |
|----------|------------------------|
| Windows Security Baseline | Often non-compliant: explicitly checked registry values can be absent even when effective defaults are secure. |
| Windows Audit Policy | May be non-compliant where stock audit subcategories differ; domain policy can change the result. |
| Windows Network Security | Likely non-compliant when its specifically named rules are absent; rule presence does not establish effective exposure. |
| Windows Service Monitoring | Depends on service installation, startup and state; for example Defender may be unavailable or disabled on some images. |
| Azure Update Manager Settings - Windows (Audit) | May be non-compliant unless the machine is configured for customer-managed schedules and the selected Microsoft Update check. |
| Azure Update Manager Settings - Windows (Audit and Correct) | Same initial checks as Audit; assignment changes settings rather than merely reporting them. |
| Linux SSH Hardening | May be non-compliant due to stock SSH settings, permissions, service state, missing sshd or Match rules requiring manual review. |
| Linux File Permissions | Typical Debian/Ubuntu and RHEL-family stock account-file permissions should pass; missing files or different ownership fail. |
| Linux Script-Based Audit (nxScript) | May be non-compliant: UFW, time synchronization, swap and file contents vary, and missing tools fail their checks. |
| Linux User & Group Security | Typical stock account and file permission checks should pass, but default `login.defs` values often differ and cause non-compliance. |
| Linux Sysctl Remediation (nxScript) | Depends on live kernel values; assignment changes and persists any values that do not match. |

## Windows Templates

### Windows Security Baseline
**Mode:** Audit · **Resources:** 14 · **Module:** PSDscResources

Selected explicit registry checks; these are not a benchmark compliance assessment. An absent value is non-compliant even if the operating system's effective default is secure.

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
| Registry | WinRMClientNoUnencrypted | WinRM client unencrypted traffic disabled |
| Registry | WinRMServiceNoUnencrypted | WinRM service unencrypted traffic disabled |
| Registry | CmdLineAuditLogging | Process creation command-line audit enabled |

---

### Windows Audit Policy Baseline
**Mode:** Audit · **Resources:** 8 · **Module:** AuditPolicyDsc

Selected Windows audit policy checks, not a benchmark compliance assessment.

| Resource | Instance | What It Checks |
|----------|----------|----------------|
| AuditPolicySubcategory | AuditLogonSuccess | Logon events (success) |
| AuditPolicySubcategory | AuditLogonFailure | Logon events (failure) |
| AuditPolicySubcategory | AuditAccountManagement | Account management changes |
| AuditPolicySubcategory | AuditPolicyChange | Policy change events |
| AuditPolicySubcategory | AuditSystemIntegrity | System integrity events |
| AuditPolicySubcategory | AuditSecurityGroupMgmt | Security group management events |
| AuditPolicySubcategory | AuditProcessCreation | Process creation events |
| AuditPolicyOption | CrashOnAuditFail | CrashOnAuditFail disabled |

---

### Windows Network Security
**Mode:** Audit · **Resources:** 5 · **Modules:** NetworkingDsc, PSDscResources

Checks the presence and configuration of specific named firewall rules and the service, not effective exposure or all allow rules. The named rules may be absent on a stock host.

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

### Azure Update Manager Settings - Windows (Audit) and (Audit and Correct)
**Mode:** Audit / AuditAndSet · **Resources:** 4 · **Module:** PSDscResources

Two templates for the same question: are the Windows Update settings in place that Azure Update Manager needs, on Azure VMs
and Azure Arc-enabled servers alike? **Audit** reports; **Audit and Correct** also fixes. Both keep *Include Arc servers*
on. Every check comes from the public Update Manager documentation.

| Resource | Instance | Compliant when | Audit and Correct does | Source |
|----------|----------|----------------|------------------------|--------|
| Registry | WindowsAutomaticUpdatesOff | `HKLM\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU` `NoAutoUpdate` = 1, so patches are installed by Update Manager schedules only | Sets it to 1 | [Automatic VM guest patching](https://learn.microsoft.com/azure/virtual-machines/automatic-vm-guest-patching): `AutomaticByPlatform` sets it. Arc: not documented, applied the same way |
| Registry | NoAutoRebootWithLoggedOnUsersNotSet | Value absent from the `AU` key | Removes it | [Configure Windows Update settings](https://learn.microsoft.com/azure/update-manager/configure-wu-agent): conflicts with the reboot option of a deployment |
| Registry | AlwaysAutoRebootAtScheduledTimeNotSet | Value absent from the `AU` key | Removes it | same |
| Script | MicrosoftUpdateEnabled | Azure VM: the Microsoft Update service is registered with Automatic Updates. Arc server (the `himds` service exists): `AllowMUUpdateService` = 1 | Azure VM: registers the service with `AddService2`. Arc: sets `AllowMUUpdateService` to 1 | same page, *How to enable Microsoft Update* |

`MicrosoftUpdateEnabled` is optional: delete it in the editor if updates for other Microsoft products (SQL Server, Office)
are not wanted.

**Never checked or changed:** `AUOptions` (Update Manager writes it on Azure VMs and no correct value is documented) and
WSUS (the documentation says to configure it with Group Policy).

**Good to know**
- A machine whose patch mode is *Windows automatic updates* (`AutomaticByOS`) on purpose is reported as non-compliant.
  Assign these templates to machines that use *Customer Managed Schedules*.
- Domain Group Policy overrides local registry values, so a correction can be reverted on domain-joined machines until the
  policy is changed there. On Arc servers Group Policy fully controls update behavior.
- For `Script` checks the Machine Configuration agent reports a property comparison that quotes the script, so the
  compliance reason in Azure is verbose. The plain-language finding is returned by the script as `Result`; after `test.ps1`
  it is in `output/validation.json` under the resource's `properties.Result`. `Registry` checks give a precise reason.

---

## Linux Templates

### Linux SSH Hardening
**Mode:** Audit · **Resources:** 5 · **Modules:** nxtools

Audits selected SSH configuration and service settings; it does not remediate them or establish benchmark compliance.
The settings checks run `sshd -T -ddd -C user=root,host=localhost,addr=127.0.0.1,laddr=127.0.0.1,lport=22` and inspect OpenSSH parsing diagnostics for `Match` blocks, including in `Include` files. Any `Match` block is non-compliant and requires manual review, even if secure; missing diagnostics, a missing daemon or invalid configuration also fail closed. This conservative check does not assess other SSH security settings.

| Resource | Instance | What It Checks |
|----------|----------|----------------|
| nxFile | SSHConfigPerms | `/etc/ssh/sshd_config` permissions (0600, root:root) |
| nxScript | DisableRootLogin | Effective `PermitRootLogin no` for the specified context |
| nxScript | DisablePasswordAuth | Effective `PasswordAuthentication no` for the specified context |
| nxScript | LimitAuthTries | Effective `MaxAuthTries 4` for the specified context |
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
| nxScript | CheckNoWorldWritableFiles | No world-writable regular files within depth 3 under `/usr` and `/etc`; deeper files and directories are not checked |
| nxScript | CheckTimeSyncConfigured | NTP/chrony/systemd-timesyncd active |
| nxScript | CheckNoEmptyPasswords | No users with empty password fields (reads `/etc/shadow` directly, no extra tools) |
| nxScript | CheckSwapDisabled | Swap is disabled (for container/K8s hosts) |

---

### Linux User & Group Security
**Mode:** Audit · **Resources:** 6 · **Module:** nxtools

Selected user and group security checks, not a benchmark compliance assessment.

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
**Mode:** AuditAndSet · **Resources:** 3 · **Module:** nxtools

**Warning:** Assignment automatically changes and persists kernel settings, including network behavior. Scope assignments carefully and test on disposable hosts before deployment. IP forwarding and strict reverse-path filtering are not changed by this template.

Existing saved or previously exported configurations retain their original resources; inspect and remove `DisableIPv4Forwarding` and `EnableReversePathFiltering` from those projects if they are not appropriate for the host.

| Resource | Instance | What It Checks / Remediates |
|----------|----------|-----------------------------|
| nxScript | EnableSYNCookies | `net.ipv4.tcp_syncookies = 1` |
| nxScript | DisableICMPRedirects | `net.ipv4.conf.all.accept_redirects = 0` |
| nxScript | DisableCoreDumps | `fs.suid_dumpable = 0` |

Before assigning, securely back up `/etc/sysctl.conf` and record the current values of these three keys with `sysctl -n`. To roll back, first remove the policy assignment so it cannot reapply changes, restore the backed-up configuration after reconciling any unrelated edits, and restore each recorded runtime value with `sudo sysctl -w key=value`. Verify the effective values and persistence after reboot. This template does not automatically record previous values.

---

## Using Templates

1. Open the [builder](https://petarivanov-msft.github.io/azure-mc-builder/)
2. Click **Templates** in the top bar
3. Select a template — it loads the full configuration
4. Customise as needed (add/remove resources, change properties)
5. Click **Download source project**, then follow its README to compile, test and publish with the official tools

Templates are starting points. You can mix and match — load a template, then add resources from other categories.
