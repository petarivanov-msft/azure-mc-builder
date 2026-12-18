import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { allSchemas } from '../../schemas';
import { templates } from '../../templates';

const scriptProperties = ['TestScript', 'GetScript', 'SetScript'] as const;
const scriptResources = new Set(['Script', 'nxScript']);

it('parses all catalog PowerShell scripts', () => {
  const scripts: { label: string; text: string }[] = [];
  const add = (label: string, value: unknown) => {
    if (typeof value === 'string' && value.trim()) scripts.push({ label, text: value });
  };

  for (const template of templates) {
    for (const resource of template.config.resources) {
      if (!scriptResources.has(resource.schemaName)) continue;
      for (const property of scriptProperties) {
        add(`template ${template.name} / ${resource.schemaName} ${resource.instanceName} / ${property}`, resource.properties[property]);
      }
    }
  }

  for (const schema of allSchemas) {
    if (!scriptResources.has(schema.resourceName)) continue;
    for (const property of schema.properties) {
      if (!scriptProperties.some(name => name === property.name)) continue;
      add(`schema ${schema.resourceName} / ${property.name} / defaultValue`, property.defaultValue);
      add(`schema ${schema.resourceName} / ${property.name} / placeholder`, property.placeholder);
    }
  }

  expect(scripts.length).toBeGreaterThan(0);
  const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', `
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
$items = [Console]::In.ReadToEnd() | ConvertFrom-Json
$failed = $false
foreach ($item in $items) {
    $tokens = $null; $errors = $null
    [void][System.Management.Automation.Language.Parser]::ParseInput($item.text, [ref]$tokens, [ref]$errors)
    foreach ($diagnostic in $errors) {
        [Console]::Out.WriteLine("$($item.label):$($diagnostic.Extent.StartLineNumber):$($diagnostic.Extent.StartColumnNumber): $($diagnostic.Message)")
        $failed = $true
    }
}
if ($failed) { exit 1 }
`], { input: JSON.stringify(scripts), encoding: 'utf8', timeout: 90_000, windowsHide: true });

  expect(result.error).toBeUndefined();
  expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
}, 100_000);
