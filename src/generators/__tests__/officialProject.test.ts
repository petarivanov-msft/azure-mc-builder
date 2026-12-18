import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { getOfficialProjectFiles, generateOfficialProject, validateOfficialConfig } from '../officialProjectGenerator';
import { createProjectSettings, parseConfiguration } from '../../utils/configuration';
import { useConfigStore } from '../../store/configStore';
import type { ConfigurationState } from '../../types';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generatePs1 } from '../ps1Generator';
import { schemaConfig } from './fixtures';
import type { PolicyParameter } from '../../types';

function fixture(): ConfigurationState {
  return { configName: 'OfficialTest', platform: 'Windows', mode: 'Audit', version: '1.2.3',
    description: '', project: createProjectSettings(),
    resources: [{ id: '1', schemaName: 'Registry', instanceName: 'Marker',
      properties: { Key: 'HKLM:\\SOFTWARE\\MCBuilderVerification', ValueName: 'Marker', ValueData: ['verified'], ValueType: 'String' }, dependsOn: [] }] };
}

function registryParameter(overrides: Partial<PolicyParameter> = {}): PolicyParameter {
  return {
    name: 'RegistryValueType', displayName: 'Registry value type',
    description: 'Registry value type for this assignment', resourceType: 'Registry',
    resourceId: 'Marker', targetResourceId: '1', resourcePropertyName: 'ValueType', defaultValue: 'String',
    allowedValues: ['String', 'Binary', 'Dword', 'Qword', 'MultiString', 'ExpandString'],
    ...overrides,
  };
}

function parameterizedFixture(): ConfigurationState {
  const config = fixture();
  config.resources.push({ id: '2', schemaName: 'Service', instanceName: 'Svc', dependsOn: [],
    properties: { Name: 'test', StartupTimeout: 42, TerminateTimeout: 4294967295 } });
  config.parameters = [
    registryParameter(),
    registryParameter({ name: 'Force', resourcePropertyName: 'Force', defaultValue: false, allowedValues: undefined }),
    ...(['StartupTimeout', 'TerminateTimeout'] as const).map((property, index) => ({
      name: property, displayName: property, description: 'Timeout',
      resourceType: 'Service', resourceId: 'Svc', targetResourceId: '2',
      resourcePropertyName: property, defaultValue: index === 0 ? 42 : 4294967295,
    })),
  ];
  return config;
}

describe('official authoring project', () => {
  it('exports and imports the parameter model without changing the compiled default', async () => {
    const config = { ...fixture(), parameters: [registryParameter()] };
    const files = getOfficialProjectFiles(config);
    expect(JSON.parse(files['config.json']).parameters).toEqual(config.parameters);
    expect(files['Configuration.ps1']).toContain("ValueType = 'String'");
    const archive = await JSZip.loadAsync(await (await generateOfficialProject(config)).arrayBuffer());
    const imported = parseConfiguration(await archive.file('config.json')!.async('string'));
    expect(imported.parameters).toEqual(config.parameters);
  });

  it('validates parameter names, targets, supported types, defaults and enums', () => {
    const invalid: Array<[string, (config: ConfigurationState) => void]> = [
      ['valid identifier', config => { config.parameters = [registryParameter({ name: 'bad-name' })]; }],
      ['Duplicate policy parameter name', config => {
        config.parameters = [registryParameter(), registryParameter({ name: 'registryvaluetype', resourcePropertyName: 'Ensure', defaultValue: 'Present',
          allowedValues: ['Present', 'Absent'] })];
      }],
      ['more than one policy parameter', config => {
        config.parameters = [registryParameter(), registryParameter({ name: 'SecondType' })];
      }],
      ['targets unknown resource', config => {
        config.parameters = [registryParameter({ resourceId: 'Missing', targetResourceId: 'missing' })];
      }],
      ['targets unknown resource', config => {
        config.parameters = [registryParameter({ targetResourceId: 'deleted-id' })];
      }],
      ['targets unknown resource', config => {
        config.parameters = [registryParameter({ targetResourceId: '' })];
      }],
      ['targets unknown property', config => {
        config.parameters = [registryParameter({ resourcePropertyName: 'Missing', allowedValues: undefined })];
      }],
      ['unsupported policy parameter property', config => {
        config.parameters = [registryParameter({ resourcePropertyName: 'ValueData', defaultValue: ['verified'],
          allowedValues: undefined })];
      }],
      ['default does not match the compiled', config => {
        config.parameters = [registryParameter({ defaultValue: 'Binary' })];
      }],
      ['allowed values must match', config => {
        config.parameters = [registryParameter({ allowedValues: ['String'] })];
      }],
      ['cannot define allowed values for a non-enum', config => {
        config.parameters = [registryParameter({ resourcePropertyName: 'Force', defaultValue: false,
          allowedValues: ['false'] })];
      }],
      ['unsupported policy parameter property', config => {
        config.resources = schemaConfig('Script').resources;
        config.platform = 'Windows';
        const resource = config.resources[0];
        config.parameters = [{
          ...registryParameter({ resourcePropertyName: 'TestScript', defaultValue: resource.properties.TestScript,
            allowedValues: undefined }),
          resourceType: 'Script', resourceId: resource.instanceName, targetResourceId: resource.id,
        }];
      }],
      ['unsupported policy parameter property', config => {
        config.resources = schemaConfig('User').resources;
        config.platform = 'Windows';
        const resource = config.resources[0];
        resource.properties.Password = 'secret';
        config.parameters = [{
          ...registryParameter({ resourcePropertyName: 'Password', defaultValue: 'secret', allowedValues: undefined }),
          resourceType: 'User', resourceId: resource.instanceName, targetResourceId: resource.id,
        }];
      }],
    ];
    for (const [message, mutate] of invalid) {
      const config = fixture();
      mutate(config);
      expect(() => validateOfficialConfig(config), message).toThrow(message);
    }
  });

  it.each([
    ['includearcmachines', true, 'Audit', true],
    ['INCLUDEARCMACHINES', false, 'Audit', false],
    ['enableautoremediation', true, 'AuditAndSet', true],
    ['ENABLEAUTOREMEDIATION', true, 'Audit', false],
  ] as const)('checks built-in name %s with Arc=%s and mode=%s', (name, includeArc, mode, conflicts) => {
    const config = fixture();
    config.project!.includeArc = includeArc;
    config.mode = mode;
    config.parameters = [registryParameter({ name })];
    const store = useConfigStore.getState();
    store.importJSON(JSON.stringify(config));
    expect(store.validate().some(error => error.message.includes('conflicts with an enabled built-in')))
      .toBe(conflicts);
    if (conflicts) {
      expect(() => getOfficialProjectFiles(config)).toThrow('conflicts with an enabled built-in');
    } else {
      expect(() => getOfficialProjectFiles(config)).not.toThrow();
    }
  });

  it.each([
    ['NUL', 'a\0b', true],
    ['standalone CR', 'a\rb', true],
    ['trailing CR', 'a\r', true],
    ['CRLF', 'a\r\nb', false],
    ['LF', 'a\nb', false],
  ] as const)('checks %s in parameter defaults without changing fixed properties', (_label, value, invalid) => {
    const config = fixture();
    config.resources.push({ id: '2', schemaName: 'Service', instanceName: 'Svc', dependsOn: [],
      properties: { Name: 'test', Description: value } });
    expect(() => getOfficialProjectFiles(config)).not.toThrow();
    config.parameters = [{ name: 'ServiceDescription', displayName: 'Description', description: 'Description',
      resourceType: 'Service', resourceId: 'Svc', targetResourceId: '2', resourcePropertyName: 'Description',
      defaultValue: value }];
    const store = useConfigStore.getState();
    store.importJSON(JSON.stringify(config));
    expect(store.validate().some(error => error.message.includes('NUL or standalone carriage return')))
      .toBe(invalid);
    if (invalid) {
      expect(() => getOfficialProjectFiles(config)).toThrow('NUL or standalone carriage return');
    } else {
      const files = getOfficialProjectFiles(config);
      expect(files['Configuration.ps1']).toContain(`Description = '${value}'`);
      expect(JSON.parse(files['config.json']).parameters[0].defaultValue).toBe(value);
    }
  });

  it.each(['Mode', 'Owner', 'Group'])('requires explicit nxFile %s only for file-creation remediation', field => {
    const config = fixture();
    config.platform = 'Linux';
    config.mode = 'AuditAndSet';
    config.resources = [{ id: '1', schemaName: 'nxFile', instanceName: 'Marker', dependsOn: [],
      properties: { DestinationPath: '/var/tmp/mc-test', Ensure: 'Present', Mode: '0644', Owner: 'root', Group: 'root' } }];
    delete config.resources[0].properties[field];
    for (const generate of [getOfficialProjectFiles, generatePs1]) {
      expect(() => generate(config)).toThrow(`nxFile ${field} must be explicit`);
    }
    const store = useConfigStore.getState();
    store.importJSON(JSON.stringify(config));
    expect(store.validate().some(e => e.field === field && e.level === 'error')).toBe(true);
    expect(config.resources[0].properties).not.toHaveProperty(field);
    config.mode = 'Audit';
    expect(() => getOfficialProjectFiles(config)).not.toThrow();
    config.mode = 'AuditAndSet';
    config.resources[0].properties.Ensure = 'Absent';
    expect(() => getOfficialProjectFiles(config)).not.toThrow();
  });

  it('puts the repository and elevation hints inside the copy-paste command blocks of the generated README', () => {
    const readme = getOfficialProjectFiles(fixture())['README.md'];
    const blocks = [...readme.matchAll(/```powershell\n([\s\S]*?)```/g)].map(m => m[1]);
    const block = (script: string) => blocks.find(b => b.includes(`./${script}`)) ?? '';
    expect(block('package.ps1')).toContain("-Repository '<registered-repository-name>'");
    expect(block('test.ps1')).toContain("-Repository '<registered-repository-name>'");
    expect(block('test.ps1')).toMatch(/elevated shell/i);
    expect(block('deploy.ps1')).toContain("-Repository '<registered-repository-name>'");
  });

  it('renders safe, typed assignment values alongside Arc and remediation parameters', () => {
    const config = parameterizedFixture();
    config.mode = 'AuditAndSet';
    const unsafe = "test\u2019; $(throw 'unsafe')\n```\n";
    config.resources[1].properties.Description = unsafe;
    const quoted = "test\u2019; $(throw 'unsafe'); '";
    config.resources[1].properties.DisplayName = quoted;
    config.parameters!.push({ name: 'ServiceDescription', displayName: 'Description', description: 'Description',
      resourceType: 'Service', resourceId: 'Svc', targetResourceId: '2', resourcePropertyName: 'Description', defaultValue: unsafe },
    { name: 'ServiceDisplayName', displayName: 'Display name', description: 'Display name',
      resourceType: 'Service', resourceId: 'Svc', targetResourceId: '2', resourcePropertyName: 'DisplayName', defaultValue: quoted });
    const readme = getOfficialProjectFiles(config)['README.md'];
    const assignment = readme.match(/\$parameters = @\{[\s\S]*?\n \}/)?.[0];
    expect(assignment).toBeDefined();
    expect(assignment).not.toContain(unsafe);
    const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command',
      `${assignment}\n$parameters | ConvertTo-Json -Compress`], { encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      IncludeArcMachines: 'true', EnableAutoRemediation: 'false', RegistryValueType: 'String',
      Force: false, StartupTimeout: 42, TerminateTimeout: 4294967295, ServiceDescription: unsafe,
      ServiceDisplayName: quoted,
    });
  }, 15_000);

  it('does not replace empty ownership with a silent root default', () => {
    const config = fixture();
    config.platform = 'Linux'; config.mode = 'AuditAndSet';
    config.resources = [{ id: '1', schemaName: 'nxFile', instanceName: 'Marker', dependsOn: [],
      properties: { DestinationPath: '/var/tmp/mc-test', Mode: '0644', Owner: 'root', Group: ' ' } }];
    expect(() => getOfficialProjectFiles(config)).toThrow('Group must be explicit');
    expect(config.resources[0].properties.Group).toBe(' ');
  });

  it.each(['fixed', 'legacy', 'parameterized'])('executes %s runtime contracts without contacting Azure', kind => {
    const dir = mkdtempSync(join(tmpdir(), 'mc-contract-'));
    try {
      const files = getOfficialProjectFiles(kind === 'parameterized' ? parameterizedFixture() : fixture());
      if (kind === 'legacy') {
        const config = JSON.parse(files['config.json']);
        delete config.parameters;
        files['config.json'] = JSON.stringify(config);
      }
      for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
      const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-File',
        resolve('e2e', 'test-official-runtime.ps1'), '-ProjectPath', dir],
      { encoding: 'utf8', timeout: 120_000, windowsHide: true });
      expect(result.error).toBeUndefined();
      expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
      expect(result.stdout).toContain('Official runtime contract checks passed');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 130_000);
  it('exports source and shared runtime, not handwritten final artifacts', async () => {
    const config = fixture();
    const files = getOfficialProjectFiles(config);
    expect(files['Configuration.ps1']).toContain('Configuration OfficialTest_v1_2_3');
    expect(files['McBuilder.psm1']).toContain('New-GuestConfigurationPolicy @parameters');
    expect(files['McBuilder.psm1']).toContain('IncludeVMSS = $false');
    expect(files['McBuilder.psm1']).not.toContain('Remove-AzPolicyDefinition');
    expect(files['toolchain.lock.json']).toContain('4.12.0');
    expect(files).not.toHaveProperty('policy.json');
    expect(Object.keys(files).some(n => n.endsWith('.mof') || n.endsWith('.metaconfig.json'))).toBe(false);
    const archive = await JSZip.loadAsync(await (await generateOfficialProject(config)).arrayBuffer());
    expect(await archive.file('McBuilder.psm1')!.async('string')).toBe(files['McBuilder.psm1']);
    expect(JSON.parse(await archive.file('config.json')!.async('string')).project.policyId).toBe(config.project!.policyId);
    expect(JSON.parse(getOfficialProjectFiles(config)['config.json']).project.policyId).toBe(config.project!.policyId);
  });

  it('migrates old identity once and round-trips the identity across imports', () => {
    const old = fixture(); delete old.project;
    const imported = parseConfiguration(JSON.stringify(old));
    expect(imported.project!.definitionName).toBe('MC-OfficialTest');
    expect(parseConfiguration(JSON.stringify(imported)).project).toEqual(imported.project);
    expect(imported.project).not.toHaveProperty('workflow');
    expect(imported.parameters).toEqual([]);
  });

  it.each(['legacy', 'official'])('migrates saved %s projects without changing identity', workflow => {
    const config = fixture();
    const imported = parseConfiguration(JSON.stringify({ ...config, project: { ...config.project, workflow } }));
    expect(imported.project).toEqual(config.project);
    expect(imported.project).not.toHaveProperty('workflow');
    expect(getOfficialProjectFiles(imported)).toHaveProperty('Configuration.ps1');
  });

  it('keeps unfinished legacy names editable and reloadable after migration', () => {
    const old = fixture(); delete old.project; old.configName = 'unfinished name';
    const imported = parseConfiguration(JSON.stringify(old));
    expect(imported.project!.definitionName).toBe(imported.project!.policyId);
    expect(parseConfiguration(JSON.stringify(imported)).configName).toBe('unfinished name');
  });

  it('migrates the invalid battery property without reversing intent', () => {
    const config = fixture();
    config.resources = [{ id: '1', schemaName: 'ScheduledTask', instanceName: 'Task',
      properties: { TaskName: 'T', DisallowStartIfOnBatteries: true }, dependsOn: [] }];
    const imported = parseConfiguration(JSON.stringify(config));
    expect(imported.resources[0].properties.AllowStartIfOnBatteries).toBe(false);
    expect(imported.resources[0].properties).not.toHaveProperty('DisallowStartIfOnBatteries');
    expect(getOfficialProjectFiles(config)['Configuration.ps1']).toContain('AllowStartIfOnBatteries = $false');
  });

  it('preserves identity across settings changes and undo, but new projects get a new one', () => {
    const store = useConfigStore.getState();
    store.importJSON(JSON.stringify(fixture()));
    const id = useConfigStore.getState().project.policyId;
    store.setIncludeArc(false); store.undo();
    expect(useConfigStore.getState().project.policyId).toBe(id);
    expect(useConfigStore.getState().project.includeArc).toBe(true);
    store.resetConfig();
    expect(useConfigStore.getState().project.policyId).not.toBe(id);
  });

  it.each([['ValueData', 'not-an-array'], ['Force', 'false'], ['UnknownProperty', 'value']])('rejects invalid property %s', (name, value) => {
    const config = fixture(); config.resources[0].properties[name] = value;
    expect(() => validateOfficialConfig(config)).toThrow();
  });

  it('rejects dangling and circular dependencies and case-insensitive duplicate names', () => {
    const config = fixture();
    config.resources[0].dependsOn = ['unknown'];
    expect(() => validateOfficialConfig(config)).toThrow('Unknown DependsOn');
    config.resources[0].dependsOn = ['1'];
    expect(() => validateOfficialConfig(config)).toThrow('Circular');
    config.resources[0].dependsOn = [];
    config.resources.push({ ...config.resources[0], id: '2', instanceName: 'marker' });
    expect(() => validateOfficialConfig(config)).toThrow('unique');
  });
});
