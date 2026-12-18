import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { allSchemas } from '../../schemas';
import { templates } from '../../templates';

const scriptProperties = new Set(['Script', 'TestScript', 'GetScript', 'SetScript']);
const scripts: { context: string; source: string }[] = [];

for (const template of templates) {
  for (const resource of template.config.resources) {
    for (const [property, value] of Object.entries(resource.properties)) {
      if (scriptProperties.has(property) && typeof value === 'string') {
        scripts.push({ context: `${template.name}/${resource.instanceName}/${property}`, source: value });
      }
    }
  }
}

for (const schema of allSchemas) {
  for (const property of schema.properties) {
    if (!scriptProperties.has(property.name)) continue;
    for (const [kind, value] of [['defaultValue', property.defaultValue], ['placeholder', property.placeholder]] as const) {
      if (typeof value === 'string') scripts.push({ context: `${schema.resourceName}/${property.name}/${kind}`, source: value });
    }
  }
}

describe('embedded PowerShell', () => {
  it('parses every catalog and template script with the PowerShell parser', () => {
    const directory = mkdtempSync(join(tmpdir(), 'mc-embedded-powershell-'));
    try {
      const file = join(directory, 'scripts.json');
      writeFileSync(file, JSON.stringify(scripts));
      const command = String.raw`$items = Get-Content -LiteralPath $args[0] -Raw | ConvertFrom-Json
$failed = $false
foreach ($item in $items) {
  $tokens = $null
  $errors = $null
  [void][System.Management.Automation.Language.Parser]::ParseInput($item.source, [ref]$tokens, [ref]$errors)
  foreach ($errorRecord in $errors) {
    Write-Error "$($item.context): $($errorRecord.Message)" -ErrorAction Continue
    $failed = $true
  }
}
if ($failed) { exit 1 }`;
      const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', command, file], {
        encoding: 'utf8',
        timeout: 30_000,
        windowsHide: true,
      });
      expect(result.error).toBeUndefined();
      expect(scripts.length).toBeGreaterThan(0);
      expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }, 30_000);
});
