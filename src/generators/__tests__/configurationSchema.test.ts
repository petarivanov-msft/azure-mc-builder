import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { allSchemas } from '../../schemas';
import { templates } from '../../templates';
import { configurationJsonSchema } from '../../utils/configurationSchema';
import { getOfficialProjectFiles } from '../officialProjectGenerator';
import { schemaConfig } from './fixtures';

type JsonSchema = {
  $schema?: string;
  $id?: string;
  type?: string;
  const?: unknown;
  enum?: unknown[];
  pattern?: string;
  minLength?: number;
  minimum?: number;
  maximum?: number;
  required?: string[];
  properties?: Record<string, JsonSchema>;
  additionalProperties?: boolean;
  items?: JsonSchema;
  oneOf?: JsonSchema[];
  anyOf?: JsonSchema[];
};

function conforms(schema: JsonSchema, value: unknown): boolean {
  if (schema.const !== undefined && value !== schema.const) return false;
  if (schema.enum && !schema.enum.includes(value)) return false;
  if (schema.anyOf && !schema.anyOf.some(option => conforms(option, value))) return false;
  if (schema.oneOf && schema.oneOf.filter(option => conforms(option, value)).length !== 1) return false;
  if (schema.type === 'null' && value !== null) return false;
  if (schema.type === 'object') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const object = value as Record<string, unknown>;
    if (schema.required?.some(key => !Object.hasOwn(object, key))) return false;
    if (schema.additionalProperties === false &&
        Object.keys(object).some(key => !Object.hasOwn(schema.properties ?? {}, key))) return false;
    return Object.entries(schema.properties ?? {}).every(([key, child]) =>
      !Object.hasOwn(object, key) || conforms(child, object[key]));
  }
  if (schema.type === 'array') {
    return Array.isArray(value) && (!schema.items || value.every(item => conforms(schema.items!, item)));
  }
  if (schema.type === 'string') {
    return typeof value === 'string' &&
      (schema.minLength === undefined || value.length >= schema.minLength) &&
    (schema.pattern === undefined || new RegExp(schema.pattern, 'i').test(value));
  }
  if (schema.type === 'boolean') return typeof value === 'boolean';
  if (schema.type === 'integer') {
    return typeof value === 'number' && Number.isInteger(value) &&
      (schema.minimum === undefined || value >= schema.minimum) &&
      (schema.maximum === undefined || value <= schema.maximum);
  }
  return true;
}

describe('published config JSON Schema', () => {
  const published = JSON.parse(readFileSync('public/config.schema.json', 'utf8')) as JsonSchema;

  it('is the catalog-derived schema published with the deployed site', () => {
    expect(published).toEqual(configurationJsonSchema);
    expect(published.$schema).toBe('http://json-schema.org/draft-07/schema#');
    for (const resource of allSchemas) {
      expect(published.properties?.resources?.items?.oneOf).toContainEqual(
        expect.objectContaining({ properties: expect.objectContaining({ schemaName: { const: resource.resourceName } }) }),
      );
    }
  });

  it('accepts all templates and generated editable configuration shapes', () => {
    for (const template of templates) expect(conforms(published, template.config)).toBe(true);
    expect(conforms(published, schemaConfig('Registry'))).toBe(true);
    const generated = JSON.parse(getOfficialProjectFiles(schemaConfig('Registry'))['config.json']);
    expect(conforms(published, generated)).toBe(true);
  });

  it('accepts supported legacy workflow and ScheduledTask property migrations', () => {
    const legacy = JSON.parse(JSON.stringify(schemaConfig('ScheduledTask'))) as Record<string, unknown>;
    const project = legacy.project as Record<string, unknown>;
    project.workflow = 'legacy';
    const resource = (legacy.resources as Record<string, unknown>[])[0];
    const properties = resource.properties as Record<string, unknown>;
    properties.DisallowStartIfOnBatteries = true;
    delete properties.AllowStartIfOnBatteries;
    expect(conforms(published, legacy)).toBe(true);
  });

  it.each([
    ['top-level values', { ...schemaConfig('Registry'), platform: 'macOS' }],
    ['project metadata', { ...schemaConfig('Registry'), project: { ...schemaConfig('Registry').project, schemaVersion: 3 } }],
    ['resource unions', { ...schemaConfig('Registry'), resources: [{ ...schemaConfig('Registry').resources[0], schemaName: 'Unknown' }] }],
    ['dependencies', { ...schemaConfig('Registry'), dependencies: [{ name: 'PSDscResources', version: 3 }] }],
    ['property values', { ...schemaConfig('Registry'), resources: [{ ...schemaConfig('Registry').resources[0], properties: { ...schemaConfig('Registry').resources[0].properties, ValueData: [42] } }] }],
  ])('rejects malformed %s', (_label, config) => {
    expect(conforms(published, config)).toBe(false);
  });

  it('matches catalog property types and enum values', () => {
    const variants = published.properties?.resources?.items?.oneOf ?? [];
    for (const resource of allSchemas) {
      const variant = variants.find(candidate => candidate.properties?.schemaName?.const === resource.resourceName);
      expect(variant).toBeDefined();
      const properties = variant!.properties?.properties?.properties ?? {};
      for (const property of resource.properties) {
        expect(properties[property.name]).toEqual(expect.objectContaining({ anyOf: expect.any(Array) }));
        const valueSchema = properties[property.name].anyOf![0];
        expect(valueSchema.type).toBe(property.type === 'string[]' ? 'array' : property.type);
        if (property.enumValues) {
          const enumSchema = property.type === 'string[]' ? valueSchema.items : valueSchema;
          expect(enumSchema?.enum).toEqual(property.enumValues);
        }
      }
    }
  });
});
