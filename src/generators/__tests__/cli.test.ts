import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';
import { getOfficialProjectFiles, generateOfficialProject } from '../officialProjectGenerator';
import { templates } from '../../templates';
import { parseConfiguration } from '../../utils/configuration';

const root = resolve('.');
const executable = join(root, 'bin/mc-builder.js');
let dir: string;
let configPath: string;
const config = {
  configName: 'CliTest', platform: 'Windows', mode: 'Audit', version: '1.2.3', description: '',
  project: { schemaVersion: 2, policyId: '4c957ea8-694a-4c65-b9b0-6c8c0c299fa8', definitionName: 'CliTest', includeArc: true },
  resources: [{ id: '1', schemaName: 'Registry', instanceName: 'Marker',
    properties: { Key: 'HKLM:\\SOFTWARE\\MCBuilder', ValueName: 'Marker', ValueData: ['verified'], ValueType: 'String' }, dependsOn: [] }],
};

function run(...args: string[]) {
  return spawnSync(process.execPath, [executable, ...args], { cwd: dir, encoding: 'utf8' });
}

beforeAll(() => {
  const build = spawnSync('npm', ['run', 'build:cli'], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' });
  if (build.status !== 0) throw new Error(`CLI build failed: ${build.stdout}\n${build.stderr}`);
  dir = mkdtempSync(join(tmpdir(), 'mc-cli-test-'));
  configPath = join(dir, 'config.json');
  writeFileSync(configPath, JSON.stringify(config));
});

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('Node CLI', () => {
  it('validates ready input and reports structural and official errors', () => {
    expect(run('validate', '--config', configPath).status).toBe(0);
    for (const invalid of [{ ...config, resources: 'bad' }, { ...config, configName: 'not valid' }]) {
      writeFileSync(configPath, JSON.stringify(invalid));
      const result = run('validate', '--config', configPath);
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('mc-builder:');
      expect(run('export', '--config', configPath, '--output', join(dir, 'invalid')).status).not.toBe(0);
      expect(readdirSync(dir)).not.toContain('invalid');
    }
    writeFileSync(configPath, '{');
    expect(run('validate', '--config', configPath).status).not.toBe(0);
    writeFileSync(configPath, JSON.stringify(config));
    expect(run('validate', '--config').status).not.toBe(0);
  });

  it('exports matching directory, CLI ZIP, and browser ZIP bytes', async () => {
    const output = join(dir, 'project');
    const zipPath = join(dir, 'project.zip');
    expect(run('export', '--config', configPath, '--output', output).status).toBe(0);
    expect(run('export', '--config', configPath, '--output', zipPath, '--zip').status).toBe(0);
    const expected = getOfficialProjectFiles(parseConfiguration(JSON.stringify(config)));
    const cliZip = await JSZip.loadAsync(readFileSync(zipPath));
    const browserZip = await JSZip.loadAsync(await (await generateOfficialProject(parseConfiguration(JSON.stringify(config)))).arrayBuffer());
    const names = Object.keys(expected).sort();
    expect(readdirSync(output).sort()).toEqual(names);
    expect(Object.keys(cliZip.files).sort()).toEqual(names);
    expect(Object.keys(browserZip.files).sort()).toEqual(names);
    for (const name of names) {
      const bytes = Buffer.from(expected[name], 'utf8');
      expect(readFileSync(join(output, name))).toEqual(bytes);
      expect(await cliZip.file(name)!.async('nodebuffer')).toEqual(bytes);
      expect(await browserZip.file(name)!.async('nodebuffer')).toEqual(bytes);
    }
    expect(run('export', '--config', configPath, '--output', output).status).not.toBe(0);
    expect(run('export', '--config', configPath, '--output', zipPath, '--zip').status).not.toBe(0);
    expect(readFileSync(join(output, 'config.json'))).toEqual(Buffer.from(expected['config.json']));
    expect(readdirSync(dir).filter(name => name.startsWith('.project'))).toEqual([]);
  });

  it('lists the shared template catalog consistently without browser state', () => {
    const first = run('list-templates');
    expect(first.status).toBe(0);
    expect(first.stdout).toBe(run('list-templates').stdout);
    expect(first.stdout.trimEnd().split('\n')).toEqual(
      templates.map(t => `${t.name}\t${t.platform}\t${t.resourceCount}`),
    );
    expect(run('list-templates', '--unknown').status).not.toBe(0);
  });

  it('exports Linux projects with the same files as the browser', () => {
    const linux = {
      ...config, platform: 'Linux',
      resources: [{ id: 'linux', schemaName: 'nxFile', instanceName: 'Marker',
        properties: { DestinationPath: '/etc/hostname', Ensure: 'Present' }, dependsOn: [] }],
    };
    const input = join(dir, 'linux.json');
    const output = join(dir, 'linux');
    writeFileSync(input, JSON.stringify(linux));
    const result = run('export', '--config', input, '--output', output);
    expect(result.status, result.stderr).toBe(0);
    const expected = getOfficialProjectFiles(parseConfiguration(JSON.stringify(linux)));
    expect(readdirSync(output).sort()).toEqual(Object.keys(expected).sort());
    for (const [name, content] of Object.entries(expected)) {
      expect(readFileSync(join(output, name))).toEqual(Buffer.from(content));
    }
  });
});
