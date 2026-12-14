import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { getOfficialProjectFiles } from '../officialProjectGenerator';
import { createProjectSettings } from '../../utils/configuration';
import { allSchemas } from '../../schemas';
import { templates } from '../../templates';
import { schemaConfig } from './fixtures';
import type { ConfigMode, ConfigurationState } from '../../types';

/**
 * Exports every template, every resource type and a few variants as real downloadable source projects
 * (the same files the browser ZIP contains) so that e2e/matrix/run-matrix.ps1 can build, test and
 * generate policy for each of them on a real Windows or Linux host.
 *
 *   MC_MATRIX_OUT=./matrix-out npx vitest run src/generators/__tests__/exportMatrix.test.ts
 */
interface ManifestEntry {
  name: string;
  kind: 'template' | 'resource' | 'variant';
  platform: 'Windows' | 'Linux';
  mode: ConfigMode;
  resources: number;
  dependencies: string[];
  needs: string[];
}

function withProperties(schemaName: string, properties: Record<string, unknown>, mode: ConfigMode = 'Audit'): ConfigurationState {
  const config = schemaConfig(schemaName, mode);
  config.resources[0].properties = { ...config.resources[0].properties, ...properties };
  return config;
}

// Real values where the generic placeholders would make the resource itself fail (a fake command, a missing file).
const realistic: Record<string, (c: ConfigurationState) => ConfigurationState> = {
  Script: () => withProperties('Script', { GetScript: '@{ Result = "ok" }', TestScript: '$true', SetScript: '$null' }),
  WindowsProcess: () => {
    // As the editor creates it: only Path is set, Arguments keeps its (empty) default.
    const config = withProperties('WindowsProcess', { Path: 'C:\\Windows\\System32\\notepad.exe', Ensure: 'Absent' });
    delete config.resources[0].properties.Arguments;
    return config;
  },
  nxService: () => withProperties('nxService', { Name: 'cron', Controller: 'systemd' }),
  nxUser: () => withProperties('nxUser', { UserName: 'root' }),
  nxGroup: () => withProperties('nxGroup', { GroupName: 'root' }),
  nxFile: () => withProperties('nxFile', { DestinationPath: '/etc/hostname', Type: 'File' }),
  nxFileLine: () => withProperties('nxFileLine', { FilePath: '/etc/hostname', ContainsLine: 'localhost' }),
  nxFileContentReplace: () => withProperties('nxFileContentReplace', { FilePath: '/etc/hostname', EnsureExpectedPattern: 'localhost', SearchPattern: 'localhost', ReplacementString: 'localhost' }),
  nxPackage: () => withProperties('nxPackage', { Name: 'coreutils' }),
};

it.skipIf(!process.env.MC_MATRIX_OUT)('exports the full authoring matrix', () => {
  const out = process.env.MC_MATRIX_OUT!;
  const manifest: ManifestEntry[] = [];

  const write = (name: string, kind: ManifestEntry['kind'], config: ConfigurationState) => {
    const dir = join(out, 'projects', name);
    mkdirSync(dir, { recursive: true });
    const files = getOfficialProjectFiles({ ...config, configName: name });
    for (const [file, content] of Object.entries(files)) writeFileSync(join(dir, file), content);
    const dependencies = (JSON.parse(files['config.json']).dependencies as { name: string }[]).map(d => d.name);
    const needs = config.resources.some(r => r.schemaName === 'nxService') ? ['systemd'] : [];
    manifest.push({ name, kind, platform: config.platform, mode: config.mode, resources: config.resources.length, dependencies, needs });
  };

  for (const template of templates) {
    write(template.config.configName, 'template', { ...structuredClone(template.config), project: createProjectSettings() });
  }
  for (const schema of allSchemas) {
    const config = realistic[schema.resourceName]?.(schemaConfig(schema.resourceName)) ?? schemaConfig(schema.resourceName);
    write(`R_${schema.resourceName}`, 'resource', config);
  }

  const baseline = templates.find(t => t.config.configName === 'WindowsSecurityBaseline')!.config;
  write('V_WindowsNoArc', 'variant', { ...structuredClone(baseline), project: { ...createProjectSettings(), includeArc: false } });
  write('V_WindowsAuditAndSet', 'variant', schemaConfig('Registry', 'AuditAndSet'));
  write('V_WindowsAllModules', 'variant', {
    configName: 'V_WindowsAllModules', platform: 'Windows', mode: 'Audit', version: '2.3.4', description: 'One resource per Windows module',
    project: createProjectSettings(),
    resources: ['Registry', 'AccountPolicy', 'AuditPolicySubcategory', 'Firewall', 'TimeZone'].map((n, i) => ({ ...schemaConfig(n).resources[0], id: `r${i}` })),
  });
  write('V_LinuxAuditAndSet', 'variant', withProperties('nxFile', {
    DestinationPath: '/var/tmp/mc-matrix-marker', Contents: 'verified', Type: 'File', Ensure: 'Present', Mode: '0644', Owner: 'root', Group: 'root',
  }, 'AuditAndSet'));

  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
});
