import type { ConfigMode, ConfigurationState } from '../../types';
import { schemasByName } from '../../schemas';
import { createProjectSettings, getConditionalRequiredProperties } from '../../utils/configuration';

function propertyFixtureValue(schemaName: string, propertyName: string, property: (typeof schemasByName)[string]['properties'][number]): unknown {
  if (property.enumValues?.length) return property.type === 'string[]' ? [property.enumValues[0]] : property.enumValues[0];
  if (property.type === 'boolean') return true;
  if (property.type === 'integer') return 1;
  if (property.type === 'string[]') return [property.placeholder ?? `Test${propertyName}`];
  if (schemaName === 'Script' && propertyName === 'GetScript') return '@{ Result = "ok" }';
  if (schemaName === 'Script' && propertyName === 'TestScript') return '$true';
  if (schemaName === 'Script' && propertyName === 'SetScript') return '$null';
  if (schemaName === 'nxScript' && propertyName === 'TestScript') return '$true';
  if (schemaName === 'nxScript' && propertyName === 'GetScript') return '@{ Reasons = @() }';
  if (schemaName === 'nxScript' && propertyName === 'SetScript') return '$null';
  const patternSamples: Record<string, string> = {
    'MsiPackage.ProductId': '{12345678-1234-1234-1234-123456789012}',
    'Registry.Key': 'HKEY_LOCAL_MACHINE\\SOFTWARE\\MCBuilderAllProperties',
    'ScheduledTask.RepeatInterval': '00:15:00',
    'ScheduledTask.RepetitionDuration': 'Indefinitely',
  };
  if (property.validationPattern) return patternSamples[`${schemaName}.${propertyName}`] ?? property.placeholder ?? `Test${propertyName}`;
  return property.placeholder ?? `Test${propertyName}`;
}

export function schemaConfig(schemaName: string, mode: ConfigMode = 'Audit'): ConfigurationState {
  const schema = schemasByName[schemaName];
  if (!schema) throw new Error(`Unknown schema: ${schemaName}`);
  const properties: Record<string, unknown> = {};
  for (const prop of schema.properties) {
    if (prop.defaultValue !== undefined) properties[prop.name] = structuredClone(prop.defaultValue);
    else if (prop.required || prop.isKey) {
      const value = prop.enumValues?.[0] ?? prop.placeholder ?? `Test${prop.name}`;
      properties[prop.name] = prop.type === 'string[]' ? [value] :
        prop.type === 'boolean' ? true : prop.type === 'integer' ? 1 : value;
    }
  }
  const resource = { id: schemaName, schemaName, instanceName: `Test${schemaName}`, properties, dependsOn: [] };
  for (const field of getConditionalRequiredProperties(resource, mode)) {
    properties[field] = field === 'Mode' ? '0644' : 'root';
  }
  return { configName: `Test_${schemaName}`, platform: schema.platform, mode, version: '1.0.0',
    description: '', project: createProjectSettings(), resources: [resource] };
}

export function allPropertiesConfig(schemaName: string): ConfigurationState {
  const config = schemaConfig(schemaName);
  const schema = schemasByName[schemaName];
  config.configName = `AllProperties_${schemaName}`;
  for (const property of schema.properties) {
    config.resources[0].properties[property.name] = propertyFixtureValue(schemaName, property.name, property);
  }
  return config;
}
