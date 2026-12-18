import type { ConfigMode, ConfigurationState, ResourceSchema } from '../types';
import { allSchemas } from '../schemas';
import { templates } from '../templates';
import { createProjectSettings, getConditionalRequiredProperties } from '../utils/configuration';

export interface MatrixEntry {
  name: string;
  kind: 'template' | 'resource' | 'variant';
  config: ConfigurationState;
}

function schemaConfig(schema: ResourceSchema, mode: ConfigMode = 'Audit'): ConfigurationState {
  const properties: Record<string, unknown> = {};
  for (const prop of schema.properties) {
    if (prop.defaultValue !== undefined) properties[prop.name] = structuredClone(prop.defaultValue);
    else if (prop.required || prop.isKey) {
      const value = prop.enumValues?.[0] ?? prop.placeholder ?? `Test${prop.name}`;
      properties[prop.name] = prop.type === 'string[]' ? [value] :
        prop.type === 'boolean' ? true : prop.type === 'integer' ? 1 : value;
    }
  }
  const resource = { id: schema.resourceName, schemaName: schema.resourceName, instanceName: `Test${schema.resourceName}`, properties, dependsOn: [] };
  for (const field of getConditionalRequiredProperties(resource, mode)) {
    properties[field] = field === 'Mode' ? '0644' : 'root';
  }
  return {
    configName: `Test_${schema.resourceName}`,
    platform: schema.platform,
    mode,
    version: '1.0.0',
    description: '',
    project: createProjectSettings(),
    resources: [resource],
  };
}

function withProperties(schemaName: string, properties: Record<string, unknown>, mode: ConfigMode = 'Audit'): ConfigurationState {
  const schema = allSchemas.find(item => item.resourceName === schemaName);
  if (!schema) throw new Error(`Unknown schema: ${schemaName}`);
  const config = schemaConfig(schema, mode);
  config.resources[0].properties = { ...config.resources[0].properties, ...properties };
  return config;
}

const realistic: Record<string, (mode?: ConfigMode) => ConfigurationState> = {
  Script: () => withProperties('Script', { GetScript: '@{ Result = "ok" }', TestScript: '$true', SetScript: '$null' }),
  WindowsProcess: () => {
    const config = withProperties('WindowsProcess', { Path: 'C:\\Windows\\System32\\notepad.exe', Ensure: 'Absent' });
    delete config.resources[0].properties.Arguments;
    return config;
  },
  nxService: () => withProperties('nxService', { Name: 'cron', Controller: 'systemd' }),
  nxUser: () => withProperties('nxUser', { UserName: 'root' }),
  nxGroup: () => withProperties('nxGroup', { GroupName: 'root' }),
  nxFile: (mode = 'Audit') => withProperties('nxFile', { DestinationPath: '/etc/hostname', Type: 'File' }, mode),
  nxFileLine: () => withProperties('nxFileLine', { FilePath: '/etc/hostname', ContainsLine: 'localhost' }),
  nxFileContentReplace: () => withProperties('nxFileContentReplace', {
    FilePath: '/etc/hostname', EnsureExpectedPattern: 'localhost', SearchPattern: 'localhost', ReplacementString: 'localhost',
  }),
  nxPackage: () => withProperties('nxPackage', { Name: 'coreutils' }),
};

function project(name: string, kind: MatrixEntry['kind'], config: ConfigurationState): MatrixEntry {
  return { name, kind, config: { ...config, configName: name } };
}

export function createMatrixEntries(): MatrixEntry[] {
  const entries = templates.map(template => project(template.config.configName, 'template', {
    ...structuredClone(template.config),
    project: createProjectSettings(),
  }));
  for (const schema of allSchemas) {
    const config = realistic[schema.resourceName]?.() ?? schemaConfig(schema);
    entries.push(project(`R_${schema.resourceName}`, 'resource', config));
  }

  const baseline = templates.find(template => template.config.configName === 'WindowsSecurityBaseline')!.config;
  entries.push(project('V_WindowsNoArc', 'variant', {
    ...structuredClone(baseline),
    project: { ...createProjectSettings(), includeArc: false },
  }));
  entries.push(project('V_WindowsAuditAndSet', 'variant', schemaConfig(allSchemas.find(s => s.resourceName === 'Registry')!, 'AuditAndSet')));
  entries.push(project('V_WindowsAllModules', 'variant', {
    configName: 'V_WindowsAllModules',
    platform: 'Windows',
    mode: 'Audit',
    version: '2.3.4',
    description: 'One resource per Windows module',
    project: createProjectSettings(),
    resources: ['Registry', 'AccountPolicy', 'AuditPolicySubcategory', 'Firewall', 'TimeZone'].map((name, index) => {
      const schema = allSchemas.find(item => item.resourceName === name)!;
      return { ...schemaConfig(schema).resources[0], id: `r${index}` };
    }),
  }));
  entries.push(project('V_LinuxAuditAndSet', 'variant', withProperties('nxFile', {
    DestinationPath: '/var/tmp/mc-matrix-marker',
    Contents: 'verified',
    Type: 'File',
    Ensure: 'Present',
    Mode: '0644',
    Owner: 'root',
    Group: 'root',
  }, 'AuditAndSet')));
  return entries;
}
