import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generatePs1 } from '../ps1Generator';
import { getOfficialProjectFiles } from '../officialProjectGenerator';
import { schemaConfig } from './fixtures';

describe('source boundaries, defaults and escaping', () => {
  const generators = [generatePs1, getOfficialProjectFiles];
  it.each(['bad"name', 'bad\nname', '../escape', "bad'name", '123name', ''])('rejects invalid identifier %j', configName => {
    for (const generate of generators) expect(() => generate({ ...schemaConfig('Service'), configName })).toThrow('valid identifier');
  });
  it.each(['bad', "1.0.0';bad", '', '1.0'])('rejects invalid version %j', version => {
    for (const generate of generators) expect(() => generate({ ...schemaConfig('Service'), version })).toThrow('Version');
  });
  it('rejects invalid instance names and unknown resource types', () => {
    const config = schemaConfig('Service');
    config.resources[0].instanceName = 'bad";';
    for (const generate of generators) expect(() => generate(config)).toThrow('Invalid instance name');
    config.resources[0].instanceName = 'Valid';
    config.resources[0].schemaName = 'Group';
    for (const generate of generators) expect(() => generate(config)).toThrow('Unknown schema');
  });
  it.each(['TimeZone', 'PowerPlan'])('materializes %s defaults without mutating the input', name => {
    const config = schemaConfig(name);
    delete config.resources[0].properties.IsSingleInstance;
    expect(generatePs1(config)).toContain("IsSingleInstance = 'Yes'");
    expect(getOfficialProjectFiles(config)['Configuration.ps1']).toContain("IsSingleInstance = 'Yes'");
    expect(config.resources[0].properties).not.toHaveProperty('IsSingleInstance');
  });
  it.each([null, ''])('does not hide an invalid required value %j with a default', value => {
    const config = schemaConfig('TimeZone');
    config.resources[0].properties.IsSingleInstance = value;
    for (const generate of generators) expect(() => generate(config)).toThrow('Required property');
  });
  it('preserves empty Registry default-value names', () => {
    const config = schemaConfig('Registry');
    config.resources[0].properties.ValueName = '';
    expect(generatePs1(config)).toContain("ValueName = ''");
  });
  it('preserves underscore identifiers and skips unset optional source properties', () => {
    const config = schemaConfig('Registry');
    config.configName = 'My_Config_Name';
    config.resources[0].properties.ValueData = [];
    const source = generatePs1(config);
    expect(source).toContain('Configuration My_Config_Name');
    expect(source).not.toContain('ValueData =');
  });
  it('escapes single quotes but preserves paths, dollar signs, double quotes, Unicode and multiline text', () => {
    const config = schemaConfig('Registry');
    config.resources[0].properties.ValueData = ['C:\\Program Files\\test', 'résumé "café"', "O'Brien", '$env:PATH', 'first\nsecond'];
    const source = generatePs1(config);
    expect(source).toContain("'C:\\Program Files\\test'");
    expect(source).toContain("'résumé \"café\"'");
    expect(source).toContain("'O''Brien'");
    expect(source).toContain("'$env:PATH'");
    expect(source).toContain("'first\nsecond'");
  });
  it('escapes every PowerShell single-quote character, including curly quotes pasted from documents', () => {
    const config = schemaConfig('Registry');
    config.resources[0].properties.ValueData = ['Don\u2019t', '\u2018quoted\u2019', 'low\u201Aand\u201Bhigh'];
    const source = generatePs1(config);
    expect(source).toContain("'Don\u2019\u2019t'");
    expect(source).toContain("'\u2018\u2018quoted\u2019\u2019'");
    expect(source).toContain("'low\u201A\u201Aand\u201B\u201Bhigh'");
  });
  it('generates string literals that the PowerShell parser reads back to the original text without injected commands', () => {
    const values = ["O'Brien", 'Don\u2019t panic', '\u2018x\u2019; Remove-Item C:\\ -Recurse; \u2018'];
    const config = schemaConfig('Registry');
    config.resources[0].properties.ValueData = values;
    // Parse only the escaped array expression: parsing a whole Configuration block needs the DSC compiler loaded.
    const expression = /^\s*ValueData = (.+)$/m.exec(generatePs1(config))?.[1]?.trim();
    expect(expression).toBeTruthy();
    const dir = mkdtempSync(join(tmpdir(), 'mc-quote-'));
    try {
      const file = join(dir, 'expression.ps1');
      writeFileSync(file, expression!);
      const script = `$e=$null;$t=$null;$ast=[System.Management.Automation.Language.Parser]::ParseFile('${file.replaceAll("'", "''")}',[ref]$t,[ref]$e);` +
        `if($e.Count){ $e|ForEach-Object{$_.Message}; exit 2 };` +
        `if($ast.FindAll({param($n) $n -is [System.Management.Automation.Language.CommandAst]},$true).Count){ 'injected command'; exit 3 };` +
        `$strings=$ast.FindAll({param($n) $n -is [System.Management.Automation.Language.StringConstantExpressionAst]},$true)|ForEach-Object{$_.Value};` +
        `$json=ConvertTo-Json -Compress -InputObject @($strings);[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json))`;
      const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 60_000, windowsHide: true });
      expect(result.error).toBeUndefined();
      expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
      const parsed = JSON.parse(Buffer.from(result.stdout.trim(), 'base64').toString('utf8')) as string[];
      expect(parsed).toEqual(values);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 70_000);
  it('accepts an empty WindowsProcess Arguments value, matching the resource, while still requiring the key', () => {
    const config = schemaConfig('WindowsProcess');
    config.resources[0].properties.Path = 'C:\\Windows\\System32\\notepad.exe';
    delete config.resources[0].properties.Arguments;
    for (const generate of generators) {
      expect(() => generate(config)).not.toThrow();
    }
    expect(generatePs1(config)).toContain("Arguments = ''");
    config.resources[0].properties.Arguments = '';
    expect(getOfficialProjectFiles(config)['Configuration.ps1']).toContain("Arguments = ''");
    config.resources[0].properties.Arguments = null;
    for (const generate of generators) expect(() => generate(config)).toThrow('Required property');
    config.resources[0].properties.Arguments = '--flag';
    expect(generatePs1(config)).toContain("Arguments = '--flag'");
    config.resources[0].properties.Path = '';
    for (const generate of generators) expect(() => generate(config)).toThrow('Required property');
  });
  it('strips null bytes from source strings and rejects malformed enum combinations', () => {
    const config = schemaConfig('Service');
    config.resources[0].properties.Name = 'test\0service';
    expect(generatePs1(config)).toContain("'testservice'");
    config.resources[0].properties.State = 'Running,Stopped';
    expect(() => getOfficialProjectFiles(config)).toThrow('Invalid value');
  });
  it.each([NaN, Infinity, 1.5, -1, '3'])('rejects an invalid integer %j at the source-project boundary', value => {
    const config = schemaConfig('ScheduledTask');
    config.resources[0].properties.Priority = value;
    expect(() => getOfficialProjectFiles(config)).toThrow('Invalid integer');
  });
});
