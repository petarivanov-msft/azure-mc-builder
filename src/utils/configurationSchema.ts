import { allSchemas } from '../schemas';

export const CONFIG_SCHEMA_URL = 'https://petarivanov-msft.github.io/azure-mc-builder/config.schema.json';

function propertyValueSchema(property: (typeof allSchemas)[number]['properties'][number]) {
  const valueSchema = property.type === 'string[]'
    ? { type: 'array', items: { type: 'string', ...(property.enumValues && { enum: property.enumValues }) } }
    : {
        type: property.type === 'integer' ? 'integer' : property.type,
        ...(property.enumValues && { enum: property.enumValues }),
        ...(property.type === 'integer' && { minimum: 0, maximum: 4294967295 }),
      };
  return { anyOf: [valueSchema, { type: 'null' }] };
}

const resourceVariants = allSchemas.map(schema => ({
  type: 'object',
  required: ['id', 'schemaName', 'instanceName', 'properties', 'dependsOn'],
  properties: {
    id: { type: 'string', minLength: 1 },
    schemaName: { const: schema.resourceName },
    instanceName: { type: 'string' },
    properties: {
      type: 'object',
      properties: {
        ...Object.fromEntries(schema.properties.map(property => [property.name, propertyValueSchema(property)])),
        ...(schema.resourceName === 'ScheduledTask' && {
          DisallowStartIfOnBatteries: { anyOf: [{ type: 'boolean' }, { type: 'null' }] },
        }),
      },
      additionalProperties: false,
    },
    dependsOn: { type: 'array', items: { type: 'string' } },
  },
  additionalProperties: false,
}));

export const configurationJsonSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: CONFIG_SCHEMA_URL,
  title: 'Azure Machine Configuration Builder configuration',
  description: 'Editable and generated config.json files for Azure MC Builder.',
  type: 'object',
  required: ['configName', 'platform', 'mode', 'version', 'resources'],
  properties: {
    $schema: { const: CONFIG_SCHEMA_URL },
    generatorVersion: { type: 'string', minLength: 1 },
    configName: { type: 'string' },
    platform: { type: 'string', enum: ['Windows', 'Linux'] },
    mode: { type: 'string', enum: ['Audit', 'AuditAndSet'] },
    version: { type: 'string' },
    description: { type: 'string' },
    project: {
      type: 'object',
      required: ['schemaVersion', 'policyId', 'definitionName', 'includeArc'],
      properties: {
        schemaVersion: { const: 2 },
        policyId: {
          type: 'string',
          pattern: '^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$',
        },
        definitionName: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$' },
        includeArc: { type: 'boolean' },
        workflow: { type: 'string', enum: ['legacy', 'official'] },
      },
      additionalProperties: false,
    },
    resources: { type: 'array', items: { oneOf: resourceVariants } },
    dependencies: {
      type: 'array',
      items: {
        type: 'object',
        required: ['name', 'version'],
        properties: {
          name: { type: 'string', minLength: 1 },
          version: { type: 'string', minLength: 1 },
        },
        additionalProperties: false,
      },
    },
  },
  additionalProperties: false,
};
