import { describe, expect, it } from 'vitest';
import { schemasByName } from '../../schemas';
import { schemaConfig } from '../../generators/__tests__/fixtures';
import { getOfficialProjectFiles } from '../../generators/officialProjectGenerator';
import { parseConfiguration } from '../configuration';
import { validateConfiguration } from '../resourceValidation';
import { useConfigStore } from '../../store/configStore';
import type { ConfigurationState, ValidationError } from '../../types';

describe('shared configuration validation', () => {
  it('reports every invalid rule together with stable codes', () => {
    const config = schemaConfig('Registry');
    config.configName = 'bad-name';
    config.version = '1.2';
    config.resources.push({ ...config.resources[0], id: '2', instanceName: 'BAD NAME' });
    config.resources[0].instanceName = 'bad name';
    Object.assign(config.resources[0].properties, {
      Key: 'HKEY_LOCAL_MACHINE:\\SOFTWARE\\Bad',
      ValueName: 'Marker',
      Force: 'false',
      ValueType: 'UnsignedDword',
      UnknownProperty: 'value',
    });
    config.resources[0].dependsOn = ['missing'];
    const issues = validateConfiguration(config, { requireProject: true });
    const codes = issues.map(issue => issue.code);
    expect(codes).toEqual(expect.arrayContaining([
      'invalid-config-name',
      'invalid-version',
      'invalid-instance-name',
      'duplicate-instance-name',
      'invalid-format',
      'invalid-property-type',
      'invalid-enum',
      'unknown-property',
      'unknown-dependency',
    ]));
    expect(issues.filter(issue => issue.level === 'error').length).toBeGreaterThan(7);
  });

  it.each([
    ['1.5', 'invalid-property-type'],
    [-1, 'invalid-property-type'],
    [NaN, 'invalid-property-type'],
  ])('rejects invalid integer %j consistently', (value, code) => {
    const config = schemaConfig('ScheduledTask');
    config.resources[0].properties.Priority = value;
    expect(validateConfiguration(config).some(issue => issue.code === code)).toBe(true);
  });

  it.each([
    'HKLM:\\SOFTWARE\\Test',
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\Test',
    'HKU:\\.DEFAULT\\Software\\Test',
    'HKEY_USERS\\.DEFAULT\\Software\\Test',
    'HKCR:\\CLSID\\Test',
    'HKEY_CLASSES_ROOT\\CLSID\\Test',
  ])('accepts documented registry hive form %s', key => {
    const config = schemaConfig('Registry');
    config.resources[0].properties.Key = key;
    expect(validateConfiguration(config).some(issue => issue.code === 'invalid-format')).toBe(false);
  });

  it.each([
    'HKEY_LOCAL_MACHINE:\\SOFTWARE\\Test',
    'HKEY_CURRENT_USER:\\SOFTWARE\\Test',
    'SOFTWARE\\Test',
  ])('rejects invalid registry hive form %s', key => {
    const config = schemaConfig('Registry');
    config.resources[0].properties.Key = key;
    expect(validateConfiguration(config).some(issue => issue.code === 'invalid-format')).toBe(true);
  });

  it('warns that HKCU targets the SYSTEM profile', () => {
    const config = schemaConfig('Registry');
    config.resources[0].properties.Key = 'HKCU:\\Software\\Test';
    expect(validateConfiguration(config)).toContainEqual(expect.objectContaining({
      level: 'warning',
      code: 'registry-current-user',
      field: 'Key',
    }));
  });

  it('checks dangling and circular dependencies, duplicate keys and case-insensitive names', () => {
    const config = schemaConfig('Registry');
    config.resources.push(structuredClone(config.resources[0]));
    config.resources[1].id = 'other';
    config.resources[1].instanceName = config.resources[0].instanceName.toLowerCase();
    config.resources[0].dependsOn = ['other'];
    config.resources[1].dependsOn = [config.resources[0].id];
    const issues = validateConfiguration(config);
    expect(issues.map(issue => issue.code)).toEqual(expect.arrayContaining([
      'duplicate-instance-name',
      'duplicate-resource-key',
      'circular-dependency',
    ]));
  });

  it('does not report duplicate keys while key properties are still empty', () => {
    const config = schemaConfig('Registry');
    config.resources.push({ ...config.resources[0], id: 'other', instanceName: 'Other' });
    for (const resource of config.resources) {
      resource.properties.Key = undefined;
      resource.properties.ValueName = undefined;
    }
    expect(validateConfiguration(config).some(issue => issue.code === 'duplicate-resource-key')).toBe(false);
  });
});

describe('catalog migrations', () => {
  it('never exposes credential-typed catalog properties', () => {
    expect(schemasByName.User.properties.map(property => property.name)).not.toContain('Password');
    expect(schemasByName.WindowsProcess.properties.map(property => property.name)).not.toContain('Credential');
    expect(schemasByName.ScheduledTask.properties.map(property => property.name)).not.toContain('ExecuteAsCredential');
  });

  it.each([
    ['User', 'Password'],
    ['WindowsProcess', 'Credential'],
    ['ScheduledTask', 'ExecuteAsCredential'],
  ])('drops legacy %s.%s and surfaces a warning without blocking export', (schemaName, field) => {
    const config = schemaConfig(schemaName);
    config.resources[0].properties[field] = 'secret';
    const warnings: ValidationError[] = [];
    const imported = parseConfiguration(JSON.stringify(config), warning => warnings.push(warning));
    expect(imported.resources[0].properties).not.toHaveProperty(field);
    expect(warnings).toContainEqual(expect.objectContaining({
      code: 'migrated-property',
      field,
      level: 'warning',
    }));
    expect(() => getOfficialProjectFiles(config)).not.toThrow();
    expect(getOfficialProjectFiles(config)['Configuration.ps1']).not.toContain(`${field} =`);
  });

  it('migrates retired SecurityOption names and retains their values', () => {
    const config = schemaConfig('SecurityOption');
    config.resources[0].properties.Network_security_Minimum_session_security_for_NTLM_SSP_based_clients = 'Both options';
    const imported = parseConfiguration(JSON.stringify(config));
    expect(imported.resources[0].properties.Network_security_Minimum_session_security_for_NTLM_SSP_based_including_secure_RPC_clients)
      .toBe('Both options');
    expect(imported.resources[0].properties).not
      .toHaveProperty('Network_security_Minimum_session_security_for_NTLM_SSP_based_clients');
  });

  it('exposes migration warnings through the store validation contract', () => {
    const config: ConfigurationState = schemaConfig('User');
    config.resources[0].properties.Password = 'secret';
    useConfigStore.getState().importJSON(JSON.stringify(config));
    expect(useConfigStore.getState().validate()).toContainEqual(expect.objectContaining({
      code: 'migrated-property',
      level: 'warning',
      field: 'Password',
    }));
  });
});

