import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { linuxScriptBasedAudit, linuxScriptRemediation, linuxUserSecurity } from '../../templates';

interface PwshResult { status: number | null; stdout: string; stderr: string; error?: Error }

function runPwsh(script: string, payload: unknown): { result: PwshResult; json: unknown } {
  const dir = mkdtempSync(join(tmpdir(), 'mc-linux-tpl-'));
  try {
    writeFileSync(join(dir, 'payload.json'), JSON.stringify(payload));
    writeFileSync(join(dir, 'run.ps1'), script);
    const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', join(dir, 'run.ps1'), '-Dir', dir],
      { encoding: 'utf8', timeout: 60_000, windowsHide: true });
    const marker = '@@JSON@@';
    const line = result.stdout.split(/\r?\n/).find(l => l.startsWith(marker));
    return { result, json: line ? JSON.parse(Buffer.from(line.slice(marker.length), 'base64').toString('utf8')) : undefined };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const emit = `
function Emit($value) { '@@JSON@@' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($value | ConvertTo-Json -Depth 6 -Compress))) }
`;

describe('Linux Script-Based Audit template tolerates missing commands', () => {
  // CheckNoEmptyPasswords reads /etc/shadow itself and needs no external tool; it has its own tests below.
  const resources = linuxScriptBasedAudit.resources.filter(r => r.instanceName !== 'CheckNoEmptyPasswords');

  it('reports non-compliant with a clear reason instead of throwing when no external command exists', () => {
    const payload = resources.map(r => ({ name: r.instanceName, test: r.properties.TestScript, get: r.properties.GetScript }));
    const { result, json } = runPwsh(`
param($Dir)
$ErrorActionPreference = 'Stop'
${emit}
class Reason { [string]$Code; [string]$Phrase }
$items = Get-Content -Raw (Join-Path $Dir 'payload.json') | ConvertFrom-Json
$env:PATH = ''
$out = foreach ($i in $items) {
    $row = [ordered]@{ name = $i.name; test = $null; phrase = $null; error = $null }
    try {
        $row.test = & ([scriptblock]::Create($i.test))
        $got = & ([scriptblock]::Create($i.get))
        $row.phrase = [string]$got.Reasons[0].Phrase
    } catch { $row.error = $_.Exception.Message }
    $row
}
Emit @($out)
`, payload);
    expect(result.error).toBeUndefined();
    expect(json, `${result.stdout}\n${result.stderr}`).toBeDefined();
    const rows = json as { name: string; test: unknown; phrase: string | null; error: string | null }[];
    expect(rows).toHaveLength(resources.length);
    for (const row of rows) {
      expect(row.error, `${row.name} threw`).toBeNull();
      expect(row.test, `${row.name} must be non-compliant when its tool is missing`).toBe(false);
      expect(row.phrase, `${row.name} must explain why`).toMatch(/not installed|not available/);
    }
  }, 130_000);

  it.skipIf(process.platform === 'win32')('keeps the original behaviour when the tool is present', () => {
    const pick = (n: string) => linuxScriptBasedAudit.resources.find(r => r.instanceName === n)!.properties;
    const payload = {
      fw: pick('CheckFirewallActive'), ntp: pick('CheckTimeSyncConfigured'), swap: pick('CheckSwapDisabled'),
    };
    const { result, json } = runPwsh(`
param($Dir)
$ErrorActionPreference = 'Stop'
${emit}
class Reason { [string]$Code; [string]$Phrase }
$p = Get-Content -Raw (Join-Path $Dir 'payload.json') | ConvertFrom-Json
function Run($script) { & ([scriptblock]::Create($script)) }
function ufw { if ($env:UFW_STATE -eq 'on') { 'Status: active' } else { 'Status: inactive' } }
function timedatectl { 'NTP service: active' }
function swapon { 'NAME TYPE SIZE USED PRIO' }
$env:UFW_STATE = 'on';  $fwOn = Run $p.fw.TestScript
$env:UFW_STATE = 'off'; $fwOff = Run $p.fw.TestScript; $fwWhy = [string](Run $p.fw.GetScript).Reasons[0].Phrase
Emit ([ordered]@{ fwOn = $fwOn; fwOff = $fwOff; fwWhy = $fwWhy; ntp = (Run $p.ntp.TestScript); swap = (Run $p.swap.TestScript) })
`, payload);
    expect(result.error).toBeUndefined();
    expect(json, `${result.stdout}\n${result.stderr}`).toEqual({ fwOn: true, fwOff: false, fwWhy: 'UFW firewall is NOT active', ntp: true, swap: true });
  }, 130_000);

  it.skipIf(process.platform === 'win32')('keeps verdict and reason aligned for compliant and drifted checks', () => {
    const payload = linuxScriptBasedAudit.resources
      .filter(r => ['CheckFirewallActive', 'CheckNoWorldWritableFiles', 'CheckTimeSyncConfigured', 'CheckSwapDisabled'].includes(r.instanceName))
      .map(r => ({ test: r.properties.TestScript, get: r.properties.GetScript }));
    const { result, json } = runPwsh(`
param($Dir)
$ErrorActionPreference = 'Stop'
${emit}
class Reason { [string]$Code; [string]$Phrase }
function ufw { if ($env:MC_DRIFT -eq 'yes') { 'Status: inactive' } else { 'Status: active' } }
function find { if ($env:MC_DRIFT -eq 'yes') { '/usr/bad' } }
function timedatectl { if ($env:MC_DRIFT -eq 'yes') { 'NTP service: inactive' } else { 'NTP service: active' } }
function swapon { 'NAME TYPE SIZE USED PRIO'; if ($env:MC_DRIFT -eq 'yes') { '/swap file 1G 0 0' } }
$items = Get-Content -Raw (Join-Path $Dir 'payload.json') | ConvertFrom-Json
$rows = foreach ($item in $items) {
    foreach ($state in 'no', 'yes') {
        $env:MC_DRIFT = $state
        $test = & ([scriptblock]::Create($item.test))
        $get = & ([scriptblock]::Create($item.get))
        [ordered]@{ test = $test; phrase = [string]$get.Reasons[0].Phrase }
    }
}
Emit @($rows)
`, payload);
    const rows = json as { test: boolean; phrase: string }[];
    expect(rows, `${result.stdout}\n${result.stderr}`).toHaveLength(8);
    const reasons = [/firewall is active/, /NOT active/, /No world-writable/, /Found 1 world-writable/,
      /synchronization is active/, /NOT configured/, /Swap is disabled/, /Swap is enabled/];
    rows.forEach((row, i) => {
      expect(row.test).toBe(i % 2 === 0);
      expect(row.phrase).toMatch(reasons[i]);
    });
  }, 130_000);
});

describe('Linux sysctl remediation template persists settings', () => {
  const settings = linuxScriptRemediation.resources.map(r => {
    const m = /sysctl -w (\S+?)=(\S+?);/.exec(String(r.properties.SetScript));
    return { key: m![1], value: m![2], script: String(r.properties.SetScript) };
  });
  const stock = ['# /etc/sysctl.conf - stock Ubuntu style', '#net.ipv4.conf.default.rp_filter=1', '#net.ipv4.conf.all.rp_filter=1',
    '#net.ipv4.tcp_syncookies=1', '#net.ipv4.ip_forward=1', '#net.ipv4.conf.all.accept_redirects = 0'];

  it('does not remediate forwarding or strict reverse-path filtering by default', () => {
    expect(settings.map(s => s.key)).toEqual(['net.ipv4.tcp_syncookies',
      'net.ipv4.conf.all.accept_redirects', 'fs.suid_dumpable']);
    expect(JSON.stringify(linuxScriptRemediation.resources)).not.toMatch(/net\.ipv4\.(ip_forward|conf\.all\.rp_filter)/);
  });

  it('uses the same sysctl check for verdict and reason', () => {
    const payload = linuxScriptRemediation.resources.map(r => ({
      test: r.properties.TestScript, get: r.properties.GetScript,
      expected: /sysctl -w \S+?=(\S+?);/.exec(String(r.properties.SetScript))![1],
    }));
    const { result, json } = runPwsh(`
param($Dir)
$ErrorActionPreference = 'Stop'
${emit}
class Reason { [string]$Code; [string]$Phrase }
function sysctl { $global:LASTEXITCODE = 0; $env:MC_SYSCTL }
$items = Get-Content -Raw (Join-Path $Dir 'payload.json') | ConvertFrom-Json
$rows = foreach ($item in $items) {
    foreach ($value in @($item.expected, '99')) {
        $env:MC_SYSCTL = $value
        $test = & ([scriptblock]::Create($item.test))
        $get = & ([scriptblock]::Create($item.get))
        [ordered]@{ test = $test; phrase = [string]$get.Reasons[0].Phrase }
    }
}
Emit @($rows)
`, payload);
    expect(result.error).toBeUndefined();
    const rows = json as { test: boolean; phrase: string }[];
    expect(rows, `${result.stdout}\n${result.stderr}`).toHaveLength(6);
    rows.forEach((row, i) => {
      expect(row.test).toBe(i % 2 === 0);
      expect(row.phrase).toMatch(i % 2 === 0 ? /correctly set/ : /expected/);
    });
  }, 130_000);

  it('writes an active line even when the stock entry is commented out, and is idempotent', () => {
    const payload = {
      settings, stock,
      scenarios: {
        active: ['net.ipv4.tcp_syncookies = 0', 'vm.swappiness = 10'],
        collision: ['net.ipv4.tcp_syncookies_extra = 1'],
      },
    };
    const { result, json } = runPwsh(`
param($Dir)
$ErrorActionPreference = 'Stop'
${emit}
function sysctl { }
$p = Get-Content -Raw (Join-Path $Dir 'payload.json') | ConvertFrom-Json
$file = Join-Path $Dir 'sysctl.conf'
function Apply($setting) {
    $script = $setting.script.Replace('/etc/sysctl.conf', $file.Replace("'", "''"))
    Invoke-Expression $script
}
function Lines { if (Test-Path -LiteralPath $file) { @(Get-Content -LiteralPath $file) } else { @() } }
$out = [ordered]@{}
Set-Content -LiteralPath $file -Value $p.stock
foreach ($s in $p.settings) { Apply $s }
foreach ($s in $p.settings) { Apply $s }
$out.stockTwice = @(Lines)
Set-Content -LiteralPath $file -Value $p.scenarios.active; Apply $p.settings[0]; $out.active = @(Lines)
Set-Content -LiteralPath $file -Value $p.scenarios.collision; Apply $p.settings[0]; $out.collision = @(Lines)
Remove-Item -LiteralPath $file; Apply $p.settings[1]; $out.noFile = @(Lines)
Emit $out
`, payload);
    expect(result.error).toBeUndefined();
    expect(json, `${result.stdout}\n${result.stderr}`).toBeDefined();
    const out = json as Record<string, string[]>;
    const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const active = (lines: string[], key: string) => lines.filter(l => new RegExp(`^\\s*${escapeRegex(key)}\\s*=`).test(l));

    for (const s of settings) {
      expect(active(out.stockTwice, s.key), `${s.key} must have exactly one active line after two runs`).toEqual([`${s.key} = ${s.value}`]);
    }
    expect(out.stockTwice).toContain('#net.ipv4.ip_forward=1');
    expect(out.stockTwice).not.toContain('#net.ipv4.ip_forward = 0');

    expect(out.active).toEqual(['net.ipv4.tcp_syncookies = 1', 'vm.swappiness = 10']);
    expect(out.collision).toEqual(['net.ipv4.tcp_syncookies_extra = 1', 'net.ipv4.tcp_syncookies = 1']);
    expect(out.noFile).toEqual(['net.ipv4.conf.all.accept_redirects = 0']);
  }, 130_000);

  it('can restore the saved configuration and runtime values after remediation in a simulated host', () => {
    const { result, json } = runPwsh(`
param($Dir)
$ErrorActionPreference = 'Stop'
${emit}
$p = Get-Content -Raw (Join-Path $Dir 'payload.json') | ConvertFrom-Json
$file = Join-Path $Dir 'sysctl.conf'
$backup = Join-Path $Dir 'sysctl.conf.backup'
Set-Content -LiteralPath $file -Value $p.stock
Copy-Item -LiteralPath $file -Destination $backup
$global:values = @{}
foreach ($s in $p.settings) { $global:values[$s.key] = '7' }
$saved = @{}; foreach ($s in $p.settings) { $saved[$s.key] = $global:values[$s.key] }
function sysctl { if ($args[0] -eq '-w') { $parts = $args[1] -split '=', 2; $global:values[$parts[0]] = $parts[1] } }
foreach ($s in $p.settings) {
    & ([scriptblock]::Create($s.script.Replace('/etc/sysctl.conf', $file.Replace("'", "''"))))
}
$changed = @($p.settings | ForEach-Object { $global:values[$_.key] })
Copy-Item -LiteralPath $backup -Destination $file -Force
foreach ($s in $p.settings) { sysctl -w "$($s.key)=$($saved[$s.key])" }
Emit ([ordered]@{ changed = $changed; restored = @($p.settings | ForEach-Object { $global:values[$_.key] }); lines = @(Get-Content -LiteralPath $file) })
`, { settings, stock });
    expect(json, `${result.stdout}\n${result.stderr}`).toEqual({
      changed: settings.map(s => s.value), restored: settings.map(() => '7'), lines: stock,
    });
  }, 130_000);
});

describe('Linux account checks read the account files directly', () => {
  const emptyPasswords = linuxScriptBasedAudit.resources.find(r => r.instanceName === 'CheckNoEmptyPasswords')!.properties;
  const uidZero = linuxUserSecurity.resources.find(r => r.instanceName === 'NoUidZeroBesideRoot')!.properties;
  const harness = `
param($Dir)
$ErrorActionPreference = 'Stop'
${emit}
class Reason { [string]$Code; [string]$Phrase }
$p = Get-Content -Raw (Join-Path $Dir 'payload.json') | ConvertFrom-Json
function Run($script) { & ([scriptblock]::Create($script)) }
$env:PATH = ''
function Get-Content { param($LiteralPath, $ErrorAction) if ($env:MC_FILE -eq '@@unreadable') { throw 'Access to the path is denied.' }; $env:MC_FILE -split "\`n" }
$rows = foreach ($c in $p.cases) {
    $env:MC_FILE = $c.file
    [ordered]@{ name = $c.name; test = (Run $p.test); phrase = [string](Run $p.get).Reasons[0].Phrase }
}
Emit @($rows)
`;
  const lines = (...rows: string[]) => rows.join('\n');
  const evaluate = (script: Record<string, unknown>, items: { name: string; file: string }[]) => {
    const { result, json } = runPwsh(harness, { test: script.TestScript, get: script.GetScript, cases: items });
    expect(json, `${result.stdout}\n${result.stderr}`).toBeDefined();
    return json as { name: string; test: boolean; phrase: string }[];
  };

  it('finds accounts with an empty password and works without awk or any other tool', () => {
    const rows = evaluate(emptyPasswords, [
      { name: 'clean', file: lines('root:$6$salt$hash:19000:0:99999:7:::', 'daemon:*:19000:0:99999:7:::', 'svc:!:19000:0:99999:7:::', '') },
      { name: 'empty', file: lines('root:$6$salt$hash:19000:0:99999:7:::', 'guest::19000:0:99999:7:::', 'ops::19000:0:99999:7:::') },
      { name: 'unreadable', file: '@@unreadable' },
    ]);
    expect(rows.map(r => r.test)).toEqual([true, false, false]);
    expect(rows[0].phrase).toBe('No accounts with empty passwords found');
    expect(rows[1].phrase).toBe('Accounts with empty passwords: guest, ops');
    expect(rows[2].phrase).toMatch(/cannot be read/);
  }, 130_000);

  it('finds a second UID 0 account and treats an unreadable passwd as non-compliant', () => {
    const rows = evaluate(uidZero, [
      { name: 'only root', file: lines('root:x:0:0:root:/root:/bin/bash', 'daemon:x:1:1::/usr/sbin:/usr/sbin/nologin', '') },
      { name: 'second', file: lines('root:x:0:0:root:/root:/bin/bash', 'toor:x:0:0::/root:/bin/sh', 'nobody:x:65534:65534::/:/usr/sbin/nologin') },
      { name: 'uid 10 is not 0', file: lines('root:x:0:0:root:/root:/bin/bash', 'svc:x:10:10::/:/bin/false') },
      { name: 'unreadable', file: '@@unreadable' },
    ]);
    expect(rows.map(r => r.test)).toEqual([true, false, true, false]);
    expect(rows[0].phrase).toBe('Only root has UID 0');
    expect(rows[1].phrase).toBe('Non-root UID 0 accounts found: toor');
    expect(rows[3].phrase).toMatch(/cannot be read/);
  }, 130_000);
});