import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { linuxScriptBasedAudit, linuxScriptRemediation } from '../../templates';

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
  const resources = linuxScriptBasedAudit.resources;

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
    const pick = (n: string) => resources.find(r => r.instanceName === n)!.properties;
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
});

describe('Linux sysctl remediation template persists settings', () => {
  const settings = linuxScriptRemediation.resources.map(r => {
    const m = /sysctl -w (\S+?)=(\S+?);/.exec(String(r.properties.SetScript));
    return { key: m![1], value: m![2], script: String(r.properties.SetScript) };
  });
  const stock = ['# /etc/sysctl.conf - stock Ubuntu style', '#net.ipv4.conf.default.rp_filter=1', '#net.ipv4.conf.all.rp_filter=1',
    '#net.ipv4.tcp_syncookies=1', '#net.ipv4.ip_forward=1', '#net.ipv4.conf.all.accept_redirects = 0'];

  it('covers all five parameters', () => {
    expect(settings.map(s => s.key)).toEqual(['net.ipv4.ip_forward', 'net.ipv4.tcp_syncookies',
      'net.ipv4.conf.all.accept_redirects', 'net.ipv4.conf.all.rp_filter', 'fs.suid_dumpable']);
  });

  it('writes an active line even when the stock entry is commented out, and is idempotent', () => {
    const payload = {
      settings, stock,
      scenarios: {
        active: ['net.ipv4.ip_forward = 1', 'vm.swappiness = 10'],
        collision: ['net.ipv4.ip_forward_use_pmtu = 1'],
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

    expect(out.active).toEqual(['net.ipv4.ip_forward = 0', 'vm.swappiness = 10']);
    expect(out.collision).toEqual(['net.ipv4.ip_forward_use_pmtu = 1', 'net.ipv4.ip_forward = 0']);
    expect(out.noFile).toEqual(['net.ipv4.tcp_syncookies = 1']);
  }, 130_000);
});
