import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { getOfficialProjectFiles } from '../officialProjectGenerator';
import type { ConfigurationState } from '../../types';

const root = resolve('.');
const executable = join(root, 'bin/mc-builder.js');
let tempRoot: string;
let output: string;

beforeAll(() => {
  const build = spawnSync('npm', ['run', 'build:cli'], { cwd: root, encoding: 'utf8', shell: process.platform === 'win32' });
  if (build.status !== 0) throw new Error(`CLI build failed: ${build.stdout}\n${build.stderr}`);
  tempRoot = mkdtempSync(join(tmpdir(), 'mc-matrix-test-'));
  output = join(tempRoot, 'matrix');
  const result = spawnSync(process.execPath, [executable, 'export-matrix', '--output', output], { cwd: tempRoot, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`Matrix export failed: ${result.stdout}\n${result.stderr}`);
});

afterAll(() => {
  if (tempRoot) rmSync(tempRoot, { recursive: true, force: true });
});

describe('Node authoring matrix export', () => {
  it('preserves the native runner manifest and project directory contract', () => {
    const manifest = JSON.parse(readFileSync(join(output, 'manifest.json'), 'utf8')) as Array<{
      name: string;
      kind: string;
      platform: string;
      mode: string;
      resources: number;
      dependencies: string[];
      needs: string[];
    }>;
    const projectNames = readdirSync(join(output, 'projects')).sort();
    expect(manifest.map(entry => entry.name).sort()).toEqual(projectNames);
    expect(manifest.length).toBeGreaterThan(30);
    expect(manifest.every(entry =>
      ['template', 'resource', 'variant'].includes(entry.kind) &&
      ['Windows', 'Linux'].includes(entry.platform) &&
      ['Audit', 'AuditAndSet'].includes(entry.mode) &&
      Number.isInteger(entry.resources) && Array.isArray(entry.dependencies) && Array.isArray(entry.needs),
    )).toBe(true);
    expect(manifest.some(entry => entry.needs.includes('systemd'))).toBe(true);
    expect(manifest.some(entry => entry.kind === 'variant' && entry.mode === 'AuditAndSet')).toBe(true);
  });

  it('matches Vite file names and bytes for every exported configuration', () => {
    const manifest = JSON.parse(readFileSync(join(output, 'manifest.json'), 'utf8')) as Array<{ name: string }>;
    for (const { name } of manifest) {
      const directory = join(output, 'projects', name);
      const savedConfig = JSON.parse(readFileSync(join(directory, 'config.json'), 'utf8')) as Record<string, unknown>;
      delete savedConfig.$schema;
      delete savedConfig.generatorVersion;
      delete savedConfig.dependencies;
      const expected = getOfficialProjectFiles(savedConfig as unknown as ConfigurationState);
      const actualNames = readdirSync(directory).sort();
      expect(actualNames, `${name} file names`).toEqual(Object.keys(expected).sort());
      for (const [file, content] of Object.entries(expected)) {
        expect(readFileSync(join(directory, file)), `${name}/${file}`).toEqual(Buffer.from(content, 'utf8'));
      }
    }
  });
});
