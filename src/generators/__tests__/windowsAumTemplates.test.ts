import { afterAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { windowsAumReadinessArc, windowsAumReadinessAzureVm } from '../../templates';
import { templates } from '../../templates';
import { AU_KEY, WU_POLICY_KEY } from '../../templates/windowsAumShared';
import { IDENTIFIER_PATTERN } from '../../utils/configuration';
import { useConfigStore } from '../../store/configStore';
import type { ConfigurationState, ResourceInstance } from '../../types';

// The Machine Configuration agent runs Script resources in Windows PowerShell 5.1, so check that on Windows too.
const engines = ['pwsh', ...(process.platform === 'win32' ? ['powershell.exe'] : [])];

interface Scenario {
  name: string;
  registry?: Record<string, unknown>;
  policy?: Record<string, string>;
  env?: Record<string, string>;
  ok: boolean;
  reason: RegExp;
}

const find = (config: ConfigurationState, name: string): ResourceInstance => config.resources.find(r => r.instanceName === name)!;
const script = (config: ConfigurationState, name: string) => find(config, name).properties as { TestScript: string; GetScript: string; SetScript: string };
const key = (path: string, name: string) => `${path}|${name}`;

function runEngine(engine: string, source: string, payload: unknown): { json: unknown; output: string } {
  const dir = mkdtempSync(join(tmpdir(), 'mc-aum-'));
  try {
    writeFileSync(join(dir, 'payload.json'), JSON.stringify(payload));
    writeFileSync(join(dir, 'run.ps1'), source);
    const result = spawnSync(engine, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(dir, 'run.ps1'), '-Dir', dir],
      { encoding: 'utf8', timeout: 90_000, windowsHide: true });
    const line = result.stdout.split(/\r?\n/).find(l => l.startsWith('@@JSON@@'));
    return {
      output: `${result.stdout}\n${result.stderr}`,
      json: line ? JSON.parse(Buffer.from(line.slice('@@JSON@@'.length), 'base64').toString('utf8')) : undefined,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const harness = `
param($Dir)
$ErrorActionPreference = 'Stop'
function Emit($value) { '@@JSON@@' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $value -Depth 6 -Compress))) }
$p = Get-Content -Raw (Join-Path $Dir 'payload.json') | ConvertFrom-Json
function Get-ItemProperty {
    param($Path, $Name, $ErrorAction)
    $k = $Path + '|' + $Name
    if (-not $global:McRegistry.ContainsKey($k)) { throw 'Property does not exist' }
    $o = New-Object psobject
    $o | Add-Member -NotePropertyName $Name -NotePropertyValue $global:McRegistry[$k]
    $o
}
function Get-ExecutionPolicy {
    param($Scope)
    if ($global:McPolicy.ContainsKey([string]$Scope)) { $global:McPolicy[[string]$Scope] } else { 'Undefined' }
}
$rows = foreach ($s in $p.scenarios) {
    $global:McRegistry = @{}
    if ($s.registry) { foreach ($property in $s.registry.PSObject.Properties) { $global:McRegistry[$property.Name] = $property.Value } }
    $global:McPolicy = @{}
    if ($s.policy) { foreach ($property in $s.policy.PSObject.Properties) { $global:McPolicy[$property.Name] = $property.Value } }
    if ($s.env) { foreach ($property in $s.env.PSObject.Properties) { Set-Item -Path ('Env:' + $property.Name) -Value $property.Value } }
    $row = [ordered]@{ name = $s.name; ok = $null; reason = $null; error = $null }
    try {
        $row.ok = & ([scriptblock]::Create($p.test))
        $got = & ([scriptblock]::Create($p.get))
        $row.getKeys = @($got.Keys)
        $row.reason = [string]$got.Result
    } catch { $row.error = $_.Exception.Message }
    $row
}
Emit @($rows)
`;

interface Row { name: string; ok: boolean | null; reason: string | null; getKeys: string[] | null; error: string | null }

function evaluate(engine: string, config: ConfigurationState, instance: string, scenarios: Scenario[]): Row[] {
  const properties = script(config, instance);
  const { json, output } = runEngine(engine, harness, {
    test: properties.TestScript, get: properties.GetScript,
    scenarios: scenarios.map(s => ({ name: s.name, registry: s.registry, policy: s.policy, env: s.env })),
  });
  expect(json, output).toBeDefined();
  return json as Row[];
}

function expectScenarios(engine: string, config: ConfigurationState, instance: string, scenarios: Scenario[]) {
  const rows = evaluate(engine, config, instance, scenarios);
  expect(rows).toHaveLength(scenarios.length);
  scenarios.forEach((s, i) => {
    expect(rows[i].error, `${instance}: ${s.name}`).toBeNull();
    expect(rows[i].ok, `${instance}: ${s.name} (${rows[i].reason})`).toBe(s.ok);
    expect(rows[i].reason, `${instance}: ${s.name}`).toMatch(s.reason);
    // The agent rejects a Script resource whose GetScript returns anything but a Result string.
    expect(rows[i].getKeys, instance).toEqual(['Result']);
  });
}

describe('Azure Update Manager readiness templates: structure', () => {
  const both = [windowsAumReadinessAzureVm, windowsAumReadinessArc];

  it('is offered in the template gallery as two Windows audit templates', () => {
    const names = templates.map(t => t.name);
    expect(names).toContain('Azure Update Manager Readiness - Windows (Azure VM)');
    expect(names).toContain('Azure Update Manager Readiness - Windows (Azure Arc)');
    for (const config of both) {
      expect(config.platform).toBe('Windows');
      expect(config.mode).toBe('Audit');
      expect(IDENTIFIER_PATTERN.test(config.configName)).toBe(true);
    }
  });

  it('has unique, valid instance names and only catalog resource types', () => {
    for (const config of both) {
      const names = config.resources.map(r => r.instanceName);
      expect(new Set(names).size).toBe(names.length);
      for (const name of names) expect(IDENTIFIER_PATTERN.test(name), name).toBe(true);
      for (const r of config.resources) expect(['Registry', 'Service', 'Script']).toContain(r.schemaName);
    }
  });

  it('shares the Windows Update client checks and differs where Azure VMs and Arc servers differ', () => {
    const shared = ['WindowsUpdateServiceNotDisabled', 'WsusSettingsComplete', 'WsusServerReachable', 'NoAutoRebootWithLoggedOnUsersNotSet',
      'AlwaysAutoRebootAtScheduledTimeNotSet', 'Tls12ClientNotDisabled'];
    for (const config of both) {
      for (const name of shared) expect(find(config, name), `${config.configName} ${name}`).toBeDefined();
    }
    const vm = windowsAumReadinessAzureVm.resources.map(r => r.instanceName);
    const arc = windowsAumReadinessArc.resources.map(r => r.instanceName);
    expect(vm).toEqual(expect.arrayContaining(['RdAgent', 'WindowsAzureGuestAgent', 'WireServerReachable', 'WindowsAutoUpdateOffForPlatformPatching']));
    expect(arc).toEqual(expect.arrayContaining(['himds', 'GCArcService', 'ExtensionService', 'ConnectedMachineAgentConnected']));
    for (const name of ['RdAgent', 'WindowsAzureGuestAgent', 'WireServerReachable', 'WindowsAutoUpdateOffForPlatformPatching']) expect(arc).not.toContain(name);
    for (const name of ['himds', 'GCArcService', 'ExtensionService', 'ConnectedMachineAgentConnected']) expect(vm).not.toContain(name);
    expect(vm).toHaveLength(12);
    expect(arc).toHaveLength(12);
  });

  it('expects what the Update Manager documentation says the platform sets on an Azure VM, and leaves the registry to Group Policy on Arc', () => {
    expect(find(windowsAumReadinessAzureVm, 'WindowsAutoUpdateOffForPlatformPatching').properties).toEqual({
      Key: AU_KEY, ValueName: 'NoAutoUpdate', ValueType: 'Dword', ValueData: ['1'], Ensure: 'Present',
    });
    const arcPresent = windowsAumReadinessArc.resources.filter(r => r.schemaName === 'Registry' && r.properties.Ensure === 'Present');
    expect(arcPresent).toHaveLength(0);
    for (const config of both) {
      for (const name of ['NoAutoRebootWithLoggedOnUsersNotSet', 'AlwaysAutoRebootAtScheduledTimeNotSet']) {
        expect(find(config, name).properties).toMatchObject({ Key: AU_KEY, Ensure: 'Absent' });
      }
    }
    for (const name of ['RdAgent', 'WindowsAzureGuestAgent']) {
      expect(find(windowsAumReadinessAzureVm, name).properties).toMatchObject({ Name: name, State: 'Running', StartupType: 'Automatic' });
    }
    for (const name of ['himds', 'GCArcService', 'ExtensionService']) {
      expect(find(windowsAumReadinessArc, name).properties).toMatchObject({ Name: name, State: 'Running' });
    }
  });

  it('targets Azure VMs only for the Azure VM template and keeps Arc for the Arc template when it is loaded', () => {
    const load = (config: ConfigurationState) => { useConfigStore.getState().loadTemplate(config); return useConfigStore.getState().project.includeArc; };
    expect(load(windowsAumReadinessAzureVm)).toBe(false);
    expect(load(windowsAumReadinessArc)).toBe(true);
    const other = templates.find(t => t.config.configName === 'WindowsSecurityBaseline')!.config;
    expect(load(other)).toBe(true);
  });

  it('keeps every script audit-only and free of syntax newer than Windows PowerShell 5.1', () => {
    for (const config of both) {
      for (const r of config.resources.filter(x => x.schemaName === 'Script')) {
        const { TestScript, GetScript, SetScript } = r.properties as Record<string, string>;
        expect(SetScript, r.instanceName).toMatch(/^throw '/);
        for (const text of [TestScript, GetScript]) {
          expect(text, r.instanceName).not.toMatch(/\?\?|\?\.|&&|\|\|| \? .* : /);
          expect(text, r.instanceName).not.toMatch(/`/);
        }
        expect(TestScript.trim(), r.instanceName).toMatch(/return \[bool\]\$ok$/);
        expect(GetScript.trim(), r.instanceName).toMatch(/return @\{ Result = \[string\]\$why \}$/);
      }
    }
  });
});

describe.each(engines)('Azure Update Manager readiness scripts (%s)', engine => {
  it('parse without errors', () => {
    const scripts = [windowsAumReadinessAzureVm, windowsAumReadinessArc].flatMap(config =>
      config.resources.filter(r => r.schemaName === 'Script').flatMap(r => {
        const p = r.properties as Record<string, string>;
        return [{ id: `${config.configName}/${r.instanceName}/Test`, text: p.TestScript }, { id: `${config.configName}/${r.instanceName}/Get`, text: p.GetScript }, { id: `${config.configName}/${r.instanceName}/Set`, text: p.SetScript }];
      }));
    const { json, output } = runEngine(engine, `
param($Dir)
function Emit($value) { '@@JSON@@' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $value -Depth 6 -Compress))) }
$items = Get-Content -Raw (Join-Path $Dir 'payload.json') | ConvertFrom-Json
$bad = @(foreach ($i in $items) {
    $errors = $null; $tokens = $null
    [void][System.Management.Automation.Language.Parser]::ParseInput($i.text, [ref]$tokens, [ref]$errors)
    if ($errors.Count) { [ordered]@{ id = $i.id; message = $errors[0].Message } }
})
Emit @{ checked = @($items).Count; bad = $bad }
`, scripts);
    expect(json, output).toBeDefined();
    expect(json).toEqual({ checked: scripts.length, bad: [] });
  }, 130_000);

  it('Windows Update service: only a disabled or missing service is non-compliant', () => {
    const k = key('HKLM:\\SYSTEM\\CurrentControlSet\\Services\\wuauserv', 'Start');
    expectScenarios(engine, windowsAumReadinessAzureVm, 'WindowsUpdateServiceNotDisabled', [
      { name: 'manual (the default)', registry: { [k]: 3 }, ok: true, reason: /not disabled/ },
      { name: 'automatic', registry: { [k]: 2 }, ok: true, reason: /not disabled/ },
      { name: 'disabled', registry: { [k]: 4 }, ok: false, reason: /Disabled.*0x8024002E/ },
      { name: 'missing', registry: {}, ok: false, reason: /not found/ },
    ]);
  }, 130_000);

  it('WSUS settings: incomplete or malformed configuration is non-compliant, no WSUS or a complete one is compliant', () => {
    const use = key(AU_KEY, 'UseWUServer');
    const server = key(WU_POLICY_KEY, 'WUServer');
    const status = key(WU_POLICY_KEY, 'WUStatusServer');
    for (const config of [windowsAumReadinessAzureVm, windowsAumReadinessArc]) {
      expectScenarios(engine, config, 'WsusSettingsComplete', [
        { name: 'no policy', registry: {}, ok: true, reason: /not configured/ },
        { name: 'UseWUServer 0', registry: { [use]: 0, [server]: 'http://wsus01:8530' }, ok: true, reason: /not configured/ },
        { name: 'complete', registry: { [use]: 1, [server]: 'http://wsus01:8530', [status]: 'http://wsus01:8530' }, ok: true, reason: /WSUS is configured: http:\/\/wsus01:8530/ },
        { name: 'https', registry: { [use]: 1, [server]: 'https://wsus01.contoso.com:8531', [status]: 'https://wsus01.contoso.com:8531' }, ok: true, reason: /configured/ },
        { name: 'missing status server', registry: { [use]: 1, [server]: 'http://wsus01:8530' }, ok: false, reason: /WUStatusServer.*0x8024402C/ },
        { name: 'missing server', registry: { [use]: 1, [status]: 'http://wsus01:8530' }, ok: false, reason: /WUServer/ },
        { name: 'not a URL', registry: { [use]: 1, [server]: 'wsus01', [status]: 'wsus01' }, ok: false, reason: /http:\/\/ or https:\/\//i },
      ]);
    }
  }, 130_000);

  it('WSUS reachability: connects for real to a local listener, and fails when nothing listens', () => {
    const use = key(AU_KEY, 'UseWUServer');
    const server = key(WU_POLICY_KEY, 'WUServer');
    const status = key(WU_POLICY_KEY, 'WUStatusServer');
    const { json, output } = runEngine(engine, `
param($Dir)
function Emit($value) { '@@JSON@@' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $value -Depth 6 -Compress))) }
$p = Get-Content -Raw (Join-Path $Dir 'payload.json') | ConvertFrom-Json
$global:McRegistry = @{}
function Get-ItemProperty { param($Path, $Name, $ErrorAction); $k = $Path + '|' + $Name; if (-not $global:McRegistry.ContainsKey($k)) { throw 'x' }; $o = New-Object psobject; $o | Add-Member -NotePropertyName $Name -NotePropertyValue $global:McRegistry[$k]; $o }
function Run($url) {
    $global:McRegistry = @{}; $global:McRegistry[$p.use] = 1; $global:McRegistry[$p.server] = $url; $global:McRegistry[$p.status] = $url
    [ordered]@{ ok = (& ([scriptblock]::Create($p.test))); reason = [string]((& ([scriptblock]::Create($p.get))).Result) }
}
$listener = New-Object System.Net.Sockets.TcpListener([Net.IPAddress]::Loopback, 0); $listener.Start(); $port = $listener.LocalEndpoint.Port
$open = Run ('http://127.0.0.1:' + $port)
$listener.Stop()
$closed = Run ('http://127.0.0.1:' + $port)
$global:McRegistry = @{}; $global:McRegistry[$p.use] = 0
$unused = [ordered]@{ ok = (& ([scriptblock]::Create($p.test))); reason = [string]((& ([scriptblock]::Create($p.get))).Result) }
Emit ([ordered]@{ open = $open; closed = $closed; unused = $unused })
`, { test: script(windowsAumReadinessArc, 'WsusServerReachable').TestScript, get: script(windowsAumReadinessArc, 'WsusServerReachable').GetScript, use, server, status });
    expect(json, output).toBeDefined();
    const result = json as Record<'open' | 'closed' | 'unused', { ok: boolean; reason: string }>;
    expect(result.open.ok, result.open.reason).toBe(true);
    expect(result.open.reason).toMatch(/is reachable on port/);
    expect(result.closed.ok, result.closed.reason).toBe(false);
    expect(result.closed.reason).toMatch(/Cannot connect.*0x80072EE2/);
    expect(result.unused.ok).toBe(true);
    expect(result.unused.reason).toMatch(/not in use/);
  }, 130_000);

  it('TLS 1.2: explicitly disabling the client is non-compliant, the default is compliant', () => {
    const base = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\SecurityProviders\\SCHANNEL\\Protocols\\TLS 1.2\\Client';
    for (const config of [windowsAumReadinessAzureVm, windowsAumReadinessArc]) {
      expectScenarios(engine, config, 'Tls12ClientNotDisabled', [
        { name: 'defaults', registry: {}, ok: true, reason: /not disabled/ },
        { name: 'enabled explicitly', registry: { [key(base, 'Enabled')]: 1, [key(base, 'DisabledByDefault')]: 0 }, ok: true, reason: /not disabled/ },
        { name: 'Enabled 0', registry: { [key(base, 'Enabled')]: 0 }, ok: false, reason: /disabled for client connections/ },
        { name: 'DisabledByDefault 1', registry: { [key(base, 'DisabledByDefault')]: 1 }, ok: false, reason: /disabled by default/ },
      ]);
    }
  }, 130_000);

  it('operating system build: Azure VM agent needs Windows Server 2016 or later, the Arc agent Windows Server 2012 R2 or later', () => {
    const build = key('HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion', 'CurrentBuildNumber');
    expectScenarios(engine, windowsAumReadinessAzureVm, 'WindowsVersionSupportedByVmAgent', [
      { name: 'Windows Server 2022', registry: { [build]: '20348' }, ok: true, reason: /supported/ },
      { name: 'Windows Server 2016', registry: { [build]: '14393' }, ok: true, reason: /supported/ },
      { name: 'Windows Server 2012 R2', registry: { [build]: '9600' }, ok: false, reason: /older than the minimum/ },
    ]);
    expectScenarios(engine, windowsAumReadinessArc, 'WindowsVersionSupportedByArcAgent', [
      { name: 'Windows Server 2012 R2', registry: { [build]: '9600' }, ok: true, reason: /supported/ },
      { name: 'Windows Server 2012', registry: { [build]: '9200' }, ok: false, reason: /older than the minimum/ },
    ]);
  }, 130_000);

  it('.NET Enable64Bit: only an explicit 0 breaks the Azure VM agent', () => {
    const k = key('HKLM:\\SOFTWARE\\Microsoft\\.NETFramework', 'Enable64Bit');
    expectScenarios(engine, windowsAumReadinessAzureVm, 'DotNetEnable64BitNotDisabled', [
      { name: 'not set', registry: {}, ok: true, reason: /does not block/ },
      { name: '1', registry: { [k]: 1 }, ok: true, reason: /does not block/ },
      { name: '0', registry: { [k]: 0 }, ok: false, reason: /Enable64Bit is 0/ },
    ]);
  }, 130_000);

  it('PowerShell execution policy: AllSigned is rejected, policy scopes take precedence, defaults depend on server or client', () => {
    const product = key('HKLM:\\SYSTEM\\CurrentControlSet\\Control\\ProductOptions', 'ProductType');
    expectScenarios(engine, windowsAumReadinessArc, 'PowerShellExecutionPolicySupported', [
      { name: 'RemoteSigned', policy: { LocalMachine: 'RemoteSigned' }, ok: true, reason: /RemoteSigned.*supports/ },
      { name: 'Bypass', policy: { LocalMachine: 'Bypass' }, ok: true, reason: /Bypass/ },
      { name: 'Unrestricted', policy: { LocalMachine: 'Unrestricted' }, ok: true, reason: /Unrestricted/ },
      { name: 'AllSigned', policy: { LocalMachine: 'AllSigned' }, ok: false, reason: /AllSigned.*does not support AllSigned/ },
      { name: 'Group Policy AllSigned overrides a local RemoteSigned', policy: { MachinePolicy: 'AllSigned', LocalMachine: 'RemoteSigned' }, ok: false, reason: /AllSigned/ },
      { name: 'current user Bypass overrides a local AllSigned', policy: { CurrentUser: 'Bypass', LocalMachine: 'AllSigned' }, ok: true, reason: /Bypass/ },
      { name: 'nothing set on a server', registry: { [product]: 'ServerNT' }, ok: true, reason: /RemoteSigned/ },
      { name: 'nothing set on a client', registry: { [product]: 'WinNT' }, ok: false, reason: /Restricted/ },
    ]);
  }, 130_000);
});

describe.each(engines)('Azure Connected Machine agent check (%s)', engine => {
  const root = mkdtempSync(join(tmpdir(), 'mc-aum-agent-'));
  const agentDir = join(root, 'AzureConnectedMachineAgent');
  const exe = join(agentDir, 'azcmagent.exe');
  const output = join(agentDir, 'azcmagent-output.txt');
  // The check calls azcmagent.exe under %ProgramFiles%\AzureConnectedMachineAgent, so a stand-in is only possible
  // on Windows. It is a tiny .NET program that prints whatever the test wrote next to it.
  let canFake = false;
  if (process.platform === 'win32') {
    mkdirSync(agentDir, { recursive: true });
    const csc = join(process.env.windir ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
    if (existsSync(csc)) {
      writeFileSync(join(agentDir, 'agent.cs'), 'using System; using System.IO; class P { static int Main() { string f = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "azcmagent-output.txt"); if (File.Exists(f)) Console.Write(File.ReadAllText(f)); return 0; } }');
      canFake = spawnSync(csc, ['/nologo', `/out:${exe}`, join(agentDir, 'agent.cs')], { encoding: 'utf8', windowsHide: true }).status === 0;
    }
  }
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const status = (engineName: string, text: string | null, installed = true) => {
    if (text !== null) writeFileSync(output, text);
    const empty = mkdtempSync(join(tmpdir(), 'mc-aum-empty-'));
    try {
      return evaluate(engineName, windowsAumReadinessArc, 'ConnectedMachineAgentConnected',
        [{ name: 'agent', env: { ProgramFiles: installed ? root : empty }, ok: false, reason: /./ }])[0];
    } finally { rmSync(empty, { recursive: true, force: true }); }
  };

  it('is non-compliant with a clear reason when the agent is not installed', () => {
    const row = status(engine, null, false);
    expect(row.error).toBeNull();
    expect(row.ok).toBe(false);
    expect(row.reason).toMatch(/not installed.*Azure Arc-enabled/);
  }, 130_000);

  it.skipIf(!canFake)('reads the connection status from azcmagent show --json', () => {
    const connected = status(engine, JSON.stringify({ status: 'Connected', agentVersion: '1.50' }));
    expect(connected.ok, connected.reason ?? '').toBe(true);
    expect(connected.reason).toMatch(/connected to Azure/);
    const disconnected = status(engine, JSON.stringify({ status: 'Disconnected' }));
    expect(disconnected.ok).toBe(false);
    expect(disconnected.reason).toMatch(/status is Disconnected/);
    const expired = status(engine, JSON.stringify({ status: 'Expired' }));
    expect(expired.ok).toBe(false);
    const garbage = status(engine, 'not json at all');
    expect(garbage.ok).toBe(false);
    expect(garbage.reason).toMatch(/status is unknown/);
    const empty = status(engine, '');
    expect(empty.ok).toBe(false);
  }, 130_000);
});
