import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allSchemas } from '../../schemas';
import { intentionalCatalogDifferences } from '../../schemas/conformance';
import { allPropertiesConfig } from './fixtures';
import { getOfficialProjectFiles } from '../officialProjectGenerator';

describe('pinned module catalog conformance manifest', () => {
  it('has unique, complete intentional-difference records', () => {
    const keys = intentionalCatalogDifferences.map(difference =>
      `${difference.resource}.${difference.property}:${difference.kind}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const difference of intentionalCatalogDifferences) {
      const schema = allSchemas.find(item => item.resourceName === difference.resource);
      expect(schema, difference.resource).toBeDefined();
      expect(schema!.properties.some(property => property.name === difference.property), difference.property).toBe(true);
      expect(difference.reason.length).toBeGreaterThan(10);
    }
  });

  it('can export the exact catalog for native module comparison', () => {
    const output = process.env.MC_CATALOG_OUT;
    if (output) {
      mkdirSync(dirname(output), { recursive: true });
      writeFileSync(output, JSON.stringify({
        schemas: allSchemas,
        intentionalDifferences: intentionalCatalogDifferences,
      }, null, 2));
    }
    expect(allSchemas).toHaveLength(24);
  });

  for (const schema of allSchemas) {
    it(`builds a valid all-properties fixture for ${schema.resourceName}`, () => {
      const config = allPropertiesConfig(schema.resourceName);
      expect(Object.keys(config.resources[0].properties)).toHaveLength(schema.properties.length);
      expect(() => getOfficialProjectFiles(config)).not.toThrow();
    });
  }
});

