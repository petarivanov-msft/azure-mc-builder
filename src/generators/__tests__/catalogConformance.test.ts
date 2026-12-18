import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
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

  it('accepts matching key-only native metadata as mandatory', () => {
    const schema = structuredClone(allSchemas.find(item => item.resourceName === 'Registry')!);
    const directory = mkdtempSync(join(tmpdir(), 'mc-catalog-'));
    try {
      const catalog = join(directory, 'catalog.json');
      const native = join(directory, 'native.json');
      writeFileSync(catalog, JSON.stringify({ schemas: [schema], intentionalDifferences: [] }));
      writeFileSync(native, JSON.stringify({
        resources: [{
          resourceName: schema.resourceName,
          properties: schema.properties.map(property => ({
            name: property.name,
            type: property.type === 'string[]' ? '[string[]]' :
              property.type === 'boolean' ? '[bool]' :
                property.type === 'integer' ? '[uint32]' : '[string]',
            values: property.enumValues ?? [],
            isKey: property.isKey,
            isMandatory: false,
          })),
        }],
      }));
      const result = spawnSync('pwsh', [
        '-NoProfile', '-NonInteractive', '-File', resolve('scripts', 'restore.ps1'),
        '-CachePath', directory, '-CatalogPath', catalog, '-NativeMetadataPath', native,
      ], { encoding: 'utf8', timeout: 60_000 });
      expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('fails conformance when a native key flag is swapped with a mandatory flag', () => {
    const schema = structuredClone(allSchemas.find(item => item.resourceName === 'Registry')!);
    schema.properties.find(property => property.name === 'Key')!.required = false;
    const directory = mkdtempSync(join(tmpdir(), 'mc-catalog-'));
    try {
      const catalog = join(directory, 'catalog.json');
      const native = join(directory, 'native.json');
      writeFileSync(catalog, JSON.stringify({ schemas: [schema], intentionalDifferences: [] }));
      writeFileSync(native, JSON.stringify({
        resources: [{
          resourceName: schema.resourceName,
          properties: schema.properties.map(property => ({
            name: property.name,
            type: property.type === 'string[]' ? '[string[]]' :
              property.type === 'boolean' ? '[bool]' :
                property.type === 'integer' ? '[uint32]' : '[string]',
            values: property.enumValues ?? [],
            isKey: property.name === 'Key' ? false : property.isKey,
            isMandatory: property.name === 'Key' ? true : property.required,
          })),
        }],
      }));
      const result = spawnSync('pwsh', [
        '-NoProfile', '-NonInteractive', '-File', resolve('scripts', 'restore.ps1'),
        '-CachePath', directory, '-CatalogPath', catalog, '-NativeMetadataPath', native,
      ], { encoding: 'utf8', timeout: 60_000 });
      expect(result.status).not.toBe(0);
      const output = `${result.stdout}\n${result.stderr}`;
      expect(output).toMatch(/KEY Registry.Key catalog=True[\s\S]*?module=False/);
      expect(output).toMatch(/MANDATORY Registry.Key catalog=False[\s\S]*?module=True/);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
