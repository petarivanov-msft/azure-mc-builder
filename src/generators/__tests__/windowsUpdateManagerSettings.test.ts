import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { templates } from '../../templates';
import { AU_KEY, windowsUpdateManagerSettingsAudit, windowsUpdateManagerSettingsAuditAndCorrect } from '../../templates/windowsUpdateManagerSettings';
import { getOfficialProjectFiles, validateOfficialConfig } from '../officialProjectGenerator';
import { createProjectSettings, IDENTIFIER_PATTERN } from '../../utils/configuration';
import type { ConfigurationState, ResourceInstance } from '../../types';

// The Machine Configuration agent runs Script resources in Windows PowerShell 5.1, so check that on Windows too.
const engines = ['pwsh', ...(process.platform === 'win32' ? ['powershell.exe'] : [])];

const both = [windowsUpdateManagerSettingsAudit, windowsUpdateManagerSettingsAuditAndCorrect];
const find = (config: ConfigurationState, name: string): ResourceInstance => config.resources.find(r => r.instanceName === name)!;
const script = (config: ConfigurationState) => find(config, 'MicrosoftUpdateEnabled').properties as { TestScript: string; GetScript: string; SetScript: string };

describe('Azure Update Manager settings templates: structure', () => {
  it('is offered in the template gallery as an audit and an audit-and-correct Windows template', () => {
    const names = templates.map(t => t.name);
    expect(names).toContain('Azure Update Manager Settings - Windows (Audit)');
    expect(names).toContain('Azure Update Manager Settings - Windows (Audit and Correct)');
    expect(windowsUpdateManagerSettingsAudit.mode).toBe('Audit');
    expect(windowsUpdateManagerSettingsAuditAndCorrect.mode).toBe('AuditAndSet');
    for (const config of both) {
      expect(config.platform).toBe('Windows');
      expect(IDENTIFIER_PATTERN.test(config.configName)).toBe(true);
    }
  });

  it('checks the same four things in both templates, the same way for Azure VMs and Arc servers', () => {
    for (const config of both) {
      expect(config.resources.map(r => r.instanceName)).toEqual([
        'WindowsAutomaticUpdatesOff', 'NoAutoRebootWithLoggedOnUsersNotSet', 'AlwaysAutoRebootAtScheduledTimeNotSet', 'MicrosoftUpdateEnabled',
      ]);
      expect(find(config, 'WindowsAutomaticUpdatesOff').properties).toEqual({
        Key: AU_KEY, ValueName: 'NoAutoUpdate', ValueType: 'Dword', ValueData: ['1'], Ensure: 'Present', Force: true,
      });
      for (const name of ['NoAutoRebootWithLoggedOnUsersNotSet', 'AlwaysAutoRebootAtScheduledTimeNotSet']) {
        expect(find(config, name).properties).toMatchObject({ Key: AU_KEY, Ensure: 'Absent' });
      }
    }
  });

  it('never reads or writes AUOptions, which the platform sets on Azure VMs', () => {
    for (const config of both) expect(JSON.stringify(config.resources)).not.toContain('AUOptions');
  });

  it('applies to Azure VMs and Arc servers, and only the correcting template can change the machine', () => {
    const load = (config: ConfigurationState) => ({ ...config, project: createProjectSettings() });
    for (const config of both) expect(load(config).project.includeArc).toBe(true);
    expect(script(windowsUpdateManagerSettingsAudit).SetScript).toMatch(/^throw 'Audit only/);
    expect(script(windowsUpdateManagerSettingsAuditAndCorrect).SetScript).toMatch(/AddService2/);
    expect(script(windowsUpdateManagerSettingsAuditAndCorrect).SetScript).toMatch(/AllowMUUpdateService/);
  });

  it('exports as a valid authoring project in both modes', () => {
    for (const config of both) {
      const input = { ...structuredClone(config), project: createProjectSettings() };
      expect(() => validateOfficialConfig(input)).not.toThrow();
      const files = getOfficialProjectFiles(input);
      expect(files['Configuration.ps1']).toContain('NoAutoUpdate');
    }
  });

  it('uses only syntax Windows PowerShell 5.1 understands', () => {
    for (const config of both) {
      const { TestScript, GetScript, SetScript } = script(config);
      for (const text of [TestScript, GetScript, SetScript]) {
        expect(text).not.toMatch(/\?\?|\?\.|&&|\|\|| \? .* : /);
        expect(text).not.toMatch(/`/);
      }
      expect(TestScript.trim()).toMatch(/return \[bool\]\$ok$/);
      // The agent rejects a Script resource whose GetScript returns anything but a Result string.
      expect(GetScript.trim()).toMatch(/return @\{ Result = \[string\]\$why \}$/);
    }
  });
});

interface Scenario {
  name: string;
  arc?: boolean;
  registry?: Record<string, unknown>;
  registered?: 'yes' | 'no' | 'noAu' | 'throws';
  ok?: boolean;
  reason?: RegExp;
}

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

// Fakes for everything the script touches: registry, the himds service and the Microsoft Update COM object.
const harness = `
param($Dir)
$ErrorActionPreference = 'Stop'
function Emit($value) { '@@JSON@@' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $value -Depth 6 -Compress))) }
$p = Get-Content -Raw (Join-Path $Dir 'payload.json') | ConvertFrom-Json
$global:Calls = @()
function Get-ItemProperty {
    param($Path, $Name, $ErrorAction)
    $k = $Path + '|' + $Name
    if (-not $global:McRegistry.ContainsKey($k)) { throw 'Property does not exist' }
    $o = New-Object psobject
    $o | Add-Member -NotePropertyName $Name -NotePropertyValue $global:McRegistry[$k]
    $o
}
function Get-Service { param($Name, $ErrorAction); if ($global:McArc -and $Name -eq 'himds') { [pscustomobject]@{ Name = 'himds' } } }
function Test-Path { param($LiteralPath) $true }
function New-Item { param($Path, [switch]$Force) $global:Calls += ('New-Item ' + $Path) }
function New-ItemProperty { param($Path, $Name, $PropertyType, $Value, [switch]$Force) $global:Calls += ('New-ItemProperty ' + $Name + '=' + $Value + ' ' + $PropertyType) }
function New-Object {
    param($ComObject)
    if ($global:McRegistered -eq 'throws') { throw 'COM class not registered' }
    $services = @()
    if ($global:McRegistered -eq 'yes') { $services = @([pscustomobject]@{ ServiceID = '7971f918-a847-4430-9279-4a52d1efe18d'; IsRegisteredWithAU = $true }) }
    if ($global:McRegistered -eq 'noAu') { $services = @([pscustomobject]@{ ServiceID = '7971f918-a847-4430-9279-4a52d1efe18d'; IsRegisteredWithAU = $false }) }
    $o = [pscustomobject]@{ Services = $services }
    $o | Add-Member -MemberType ScriptMethod -Name AddService2 -Value { param($id, $flags, $url) $global:Calls += ('AddService2 ' + $id + ' ' + $flags) }
    $o
}
$rows = foreach ($s in $p.scenarios) {
    $global:McRegistry = @{}
    if ($s.registry) { foreach ($property in $s.registry.PSObject.Properties) { $global:McRegistry[$property.Name] = $property.Value } }
    $global:McArc = [bool]$s.arc
    $global:McRegistered = $s.registered
    $global:Calls = @()
    $row = [ordered]@{ name = $s.name; ok = $null; reason = $null; getKeys = $null; calls = $null; error = $null }
    try {
        if ($p.mode -eq 'set') { & ([scriptblock]::Create($p.set)) | Out-Null; $row.calls = @($global:Calls) }
        else {
            $row.ok = & ([scriptblock]::Create($p.test))
            $got = & ([scriptblock]::Create($p.get))
            $row.getKeys = @($got.Keys)
            $row.reason = [string]$got.Result
        }
    } catch { $row.error = $_.Exception.Message }
    $row
}
Emit @($rows)
`;

interface Row { name: string; ok: boolean | null; reason: string | null; getKeys: string[] | null; calls: string[] | null; error: string | null }

function evaluate(engine: string, config: ConfigurationState, scenarios: Scenario[], mode: 'check' | 'set' = 'check'): Row[] {
  const properties = script(config);
  const { json, output } = runEngine(engine, harness, {
    mode, test: properties.TestScript, get: properties.GetScript, set: properties.SetScript,
    scenarios: scenarios.map(s => ({ name: s.name, arc: s.arc, registry: s.registry, registered: s.registered })),
  });
  expect(json, output).toBeDefined();
  return json as Row[];
}

describe.each(engines)('Microsoft Update check (%s)', engine => {
  const allow = `${AU_KEY}|AllowMUUpdateService`;

  it('parses without errors', () => {
    const scripts = both.flatMap(config => Object.entries(script(config)).map(([id, text]) => ({ id: `${config.configName}/${id}`, text })));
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

  it('Azure VM: compliant only when the Microsoft Update service is registered with Automatic Updates', () => {
    const scenarios: Scenario[] = [
      { name: 'registered', registered: 'yes', ok: true, reason: /service is registered/ },
      { name: 'not registered', registered: 'no', ok: false, reason: /not enabled.*AddService2/ },
      { name: 'registered but not with Automatic Updates', registered: 'noAu', ok: false, reason: /not enabled/ },
      { name: 'the policy value alone is not enough', registered: 'no', registry: { [allow]: 1 }, ok: false, reason: /not enabled/ },
      { name: 'service manager unavailable', registered: 'throws', ok: false, reason: /not enabled/ },
    ];
    for (const config of both) {
      const rows = evaluate(engine, config, scenarios);
      scenarios.forEach((s, i) => {
        expect(rows[i].error, s.name).toBeNull();
        expect(rows[i].ok, `${s.name} (${rows[i].reason})`).toBe(s.ok);
        expect(rows[i].reason, s.name).toMatch(s.reason!);
        expect(rows[i].getKeys, s.name).toEqual(['Result']);
      });
    }
  }, 130_000);

  it('Arc server: compliant only when AllowMUUpdateService is 1, whatever the service says', () => {
    const scenarios: Scenario[] = [
      { name: 'policy on', arc: true, registry: { [allow]: 1 }, registered: 'no', ok: true, reason: /AllowMUUpdateService is 1/ },
      { name: 'policy 0', arc: true, registry: { [allow]: 0 }, registered: 'yes', ok: false, reason: /Group Policy/ },
      { name: 'policy not set', arc: true, registered: 'yes', ok: false, reason: /Install updates for other Microsoft products/ },
    ];
    for (const config of both) {
      const rows = evaluate(engine, config, scenarios);
      scenarios.forEach((s, i) => {
        expect(rows[i].error, s.name).toBeNull();
        expect(rows[i].ok, `${s.name} (${rows[i].reason})`).toBe(s.ok);
        expect(rows[i].reason, s.name).toMatch(s.reason!);
        expect(rows[i].getKeys, s.name).toEqual(['Result']);
      });
    }
  }, 130_000);

  it('the correcting template registers the service on Azure VMs and writes the policy value on Arc servers; the audit one refuses', () => {
    const fix = evaluate(engine, windowsUpdateManagerSettingsAuditAndCorrect, [{ name: 'azure' }, { name: 'arc', arc: true }], 'set');
    expect(fix[0].error).toBeNull();
    expect(fix[0].calls).toEqual(['AddService2 7971f918-a847-4430-9279-4a52d1efe18d 7']);
    expect(fix[1].error).toBeNull();
    expect(fix[1].calls).toEqual(['New-ItemProperty AllowMUUpdateService=1 DWord']);
    const audit = evaluate(engine, windowsUpdateManagerSettingsAudit, [{ name: 'azure' }], 'set');
    expect(audit[0].error).toMatch(/Audit only/);
  }, 130_000);
});
