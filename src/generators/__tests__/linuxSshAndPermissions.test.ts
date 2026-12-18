import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { linuxFilePermissions, linuxSshHardening, linuxUserSecurity } from '../../templates';

function runPwsh(script: string, payload: unknown): { stdout: string; stderr: string; json: unknown } {
  const dir = mkdtempSync(join(tmpdir(), 'mc-linux-tpl-'));
  try {
    writeFileSync(join(dir, 'payload.json'), JSON.stringify(payload));
    writeFileSync(join(dir, 'run.ps1'), script);
    const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', join(dir, 'run.ps1'), '-Dir', dir],
      { encoding: 'utf8', timeout: 60_000, windowsHide: true });
    const line = result.stdout.split(/\r?\n/).find(l => l.startsWith('@@JSON@@'));
    return {
      stdout: result.stdout, stderr: result.stderr,
      json: line ? JSON.parse(Buffer.from(line.slice('@@JSON@@'.length), 'base64').toString('utf8')) : undefined,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const harness = `
param($Dir)
$ErrorActionPreference = 'Stop'
function Emit($value) { '@@JSON@@' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($value | ConvertTo-Json -Depth 6 -Compress))) }
class Reason { [string]$Code; [string]$Phrase }
$p = Get-Content -Raw (Join-Path $Dir 'payload.json') | ConvertFrom-Json
function Run($script) { & ([scriptblock]::Create($script)) }
`;

interface Verdict { name: string; test: boolean | null; phrase: string }

describe.skipIf(process.platform === 'win32')('Linux effective SSH settings', () => {
  it('uses the same verdict and reason and fails closed on failed or malformed output', () => {
    const properties = linuxSshHardening.resources.filter(r =>
      ['DisableRootLogin', 'DisablePasswordAuth', 'LimitAuthTries'].includes(r.instanceName));
    const { stdout, stderr, json } = runPwsh(`${harness}
function sshd {
    $global:LASTEXITCODE = [int]$env:MC_EXIT
    if ($env:MC_DIAGNOSTICS -eq 'yes') { 'debug2: parse_server_config_depth: config /etc/ssh/sshd_config len 100' }
    if ($env:MC_MATCH -eq 'yes') { "debug3: checking syntax for 'Match User admin'" }
    if ($env:MC_OUTPUT) { $env:MC_OUTPUT -split "\`n" }
}
$rows = foreach ($item in $p.items) {
    foreach ($case in $p.cases) {
        $env:MC_OUTPUT = $case.output; $env:MC_EXIT = $case.exit
        $env:MC_DIAGNOSTICS = $case.diagnostics; $env:MC_MATCH = $case.match
        [ordered]@{ test = (Run $item.test); phrase = [string](Run $item.get).Reasons[0].Phrase }
    }
}
Emit @($rows)
`, {
      items: properties.map(r => ({ test: r.properties.TestScript, get: r.properties.GetScript })),
      cases: [
        { output: 'permitrootlogin no\npasswordauthentication no\nmaxauthtries 4', exit: 0, diagnostics: 'yes' },
        { output: 'permitrootlogin yes\npasswordauthentication yes\nmaxauthtries 10', exit: 0, diagnostics: 'yes' },
        { output: 'permitrootlogin no\npasswordauthentication no\nmaxauthtries 4', exit: 1, diagnostics: 'yes' },
        { output: '', exit: 0, diagnostics: 'yes' },
        { output: 'permitrootlogin no\npermitrootlogin no\npasswordauthentication no\npasswordauthentication no\nmaxauthtries 4\nmaxauthtries 4', exit: 0, diagnostics: 'yes' },
        { output: 'permitrootlogin no\npasswordauthentication no\nmaxauthtries 4', exit: 0, diagnostics: 'yes', match: 'yes' },
        { output: 'permitrootlogin no\npasswordauthentication no\nmaxauthtries 4', exit: 0 },
      ],
    });
    expect(json, `${stdout}\n${stderr}`).toBeDefined();
    const rows = json as Verdict[];
    expect(rows).toHaveLength(21);
    rows.forEach((row, i) => {
      expect(row.test).toBe(i % 7 === 0);
      expect(row.phrase).toMatch(i % 7 === 2 ? /failed/ : i % 7 === 5 ? /contains Match/ :
        i % 7 === 6 ? /diagnostics/ : i % 7 >= 3 ? /did not return/ : /expected/);
    });
  }, 130_000);

  it('reports a missing daemon', () => {
    const props = linuxSshHardening.resources.find(r => r.instanceName === 'DisableRootLogin')!.properties;
    const { stdout, stderr, json } = runPwsh(`${harness}
$env:PATH = ''
Emit ([ordered]@{ test = (Run $p.test); phrase = [string](Run $p.get).Reasons[0].Phrase })
`, { test: props.TestScript, get: props.GetScript });
    expect(json, `${stdout}\n${stderr}`).toEqual({ test: false, phrase: 'sshd is not available' });
  }, 130_000);
});

// The scripts redirect to /dev/null, which Windows PowerShell cannot resolve; these run on the Linux CI job.
describe.skipIf(process.platform === 'win32')('Linux SSH hardening service check', () => {
  const props = linuxSshHardening.resources.find(r => r.instanceName === 'SSHService')!.properties;
  const units = (state: Record<string, { active?: string; enabled?: string }>) => state;

  const scenarios: { name: string; state: Record<string, { active?: string; enabled?: string }>; compliant: boolean; why: RegExp }[] = [
    { name: 'Debian or Ubuntu: ssh.service enabled and running, sshd is only an alias',
      state: units({ ssh: { active: 'active', enabled: 'enabled' }, sshd: { active: 'active', enabled: 'alias' } }), compliant: true, why: /running and enabled/ },
    { name: 'Debian or Ubuntu: ssh.service running but disabled (the alias must not count as enabled)',
      state: units({ ssh: { active: 'active', enabled: 'disabled' }, sshd: { active: 'active', enabled: 'alias' } }), compliant: false, why: /not enabled at boot/ },
    { name: 'RHEL, Azure Linux or SUSE: sshd.service enabled and running',
      state: units({ sshd: { active: 'active', enabled: 'enabled' } }), compliant: true, why: /running and enabled/ },
    { name: 'Ubuntu 24.04: started from an enabled ssh.socket',
      state: units({ 'ssh.socket': { active: 'active', enabled: 'enabled' }, ssh: { active: 'inactive', enabled: 'disabled' } }), compliant: true, why: /running and enabled/ },
    { name: 'Ubuntu 24.04: socket running but disabled at boot',
      state: units({ 'ssh.socket': { active: 'active', enabled: 'disabled' }, ssh: { active: 'inactive', enabled: 'disabled' } }), compliant: false, why: /not enabled at boot/ },
    { name: 'enabled but stopped',
      state: units({ ssh: { active: 'inactive', enabled: 'enabled' } }), compliant: false, why: /not running/ },
    { name: 'no SSH daemon installed',
      state: units({}), compliant: false, why: /not running/ },
  ];

  it('reports the right verdict and reason on every distribution layout', () => {
    const { stdout, stderr, json } = runPwsh(`${harness}
function systemctl {
    $state = $env:MC_UNITS | ConvertFrom-Json -AsHashtable
    $entry = $state[[string]$args[1]]
    if ($args[0] -eq 'is-active') { if ($entry -and $entry.active) { $entry.active } else { 'inactive' } }
    elseif ($args[0] -eq 'is-enabled') { if ($entry -and $entry.enabled) { $entry.enabled } }
}
$rows = foreach ($s in $p.scenarios) {
    $env:MC_UNITS = ($s.state | ConvertTo-Json -Depth 4 -Compress)
    [ordered]@{ name = $s.name; test = (Run $p.test); phrase = [string](Run $p.get).Reasons[0].Phrase }
}
Emit @($rows)
`, { test: props.TestScript, get: props.GetScript, scenarios: scenarios.map(s => ({ name: s.name, state: s.state })) });

    expect(json, `${stdout}\n${stderr}`).toBeDefined();
    const rows = json as Verdict[];
    expect(rows).toHaveLength(scenarios.length);
    scenarios.forEach((s, i) => {
      expect(rows[i].test, s.name).toBe(s.compliant);
      expect(rows[i].phrase, s.name).toMatch(s.why);
    });
  }, 130_000);

  it('is non-compliant with a clear reason when systemctl is not available', () => {
    const { stdout, stderr, json } = runPwsh(`${harness}
$env:PATH = ''
Emit ([ordered]@{ test = (Run $p.test); phrase = [string](Run $p.get).Reasons[0].Phrase })
`, { test: props.TestScript, get: props.GetScript });
    expect(json, `${stdout}\n${stderr}`).toEqual({ test: false, phrase: 'systemctl is not available' });
  }, 130_000);
});

describe.skipIf(process.platform === 'win32')('Linux file permissions: shadow files', () => {
  const find = (name: string) => [...linuxFilePermissions.resources, ...linuxUserSecurity.resources].find(r => r.instanceName === name)!.properties;
  const cases: { stat: string; compliant: boolean }[] = [
    { stat: '640 root shadow', compliant: true },
    { stat: '0 root root', compliant: true },
    { stat: '640 root root', compliant: true },
    { stat: '600 root root', compliant: true },
    { stat: '644 root shadow', compliant: false },
    { stat: '660 root shadow', compliant: false },
    { stat: '641 root shadow', compliant: false },
    { stat: '640 nobody shadow', compliant: false },
    { stat: '640 root staff', compliant: false },
    { stat: '', compliant: false },
  ];

  it.each(['EtcShadow', 'EtcGshadow', 'EtcShadowPerms'])('%s accepts Debian and RHEL layouts and rejects loose or foreign ownership', name => {
    const properties = find(name);
    const { stdout, stderr, json } = runPwsh(`${harness}
function stat { if ($env:MC_STAT) { $env:MC_STAT } }
$rows = foreach ($c in $p.cases) {
    $env:MC_STAT = $c.stat
    [ordered]@{ name = $c.stat; test = (Run $p.test); phrase = [string](Run $p.get).Reasons[0].Phrase }
}
Emit @($rows)
`, { test: properties.TestScript, get: properties.GetScript, cases });

    expect(json, `${stdout}\n${stderr}`).toBeDefined();
    const rows = json as Verdict[];
    cases.forEach((c, i) => {
      expect(rows[i].test, `${name}: '${c.stat}'`).toBe(c.compliant);
      expect(rows[i].phrase, `${name}: '${c.stat}'`).toMatch(c.stat ? /expected owner root/ : /was not found/);
    });
  }, 130_000);

  it('is non-compliant with a clear reason when stat is not available', () => {
    const properties = find('EtcShadow');
    const { stdout, stderr, json } = runPwsh(`${harness}
$env:PATH = ''
Emit ([ordered]@{ test = (Run $p.test); phrase = [string](Run $p.get).Reasons[0].Phrase })
`, { test: properties.TestScript, get: properties.GetScript });
    expect(json, `${stdout}\n${stderr}`).toEqual({ test: false, phrase: 'stat is not available' });
  }, 130_000);

  it('keeps /etc/passwd and /etc/group as exact nxFile checks and never remediates the shadow files', () => {
    expect(find('EtcPasswd')).toMatchObject({ DestinationPath: '/etc/passwd', Mode: '0644', Owner: 'root', Group: 'root' });
    expect(find('EtcGroup')).toMatchObject({ DestinationPath: '/etc/group', Mode: '0644', Owner: 'root', Group: 'root' });
    for (const name of ['EtcShadow', 'EtcGshadow', 'EtcShadowPerms']) expect(String(find(name).SetScript)).toMatch(/^throw /);
  });
});
