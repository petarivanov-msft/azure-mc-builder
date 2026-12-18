import type { ConfigurationState, ResourceInstance, ValidationError } from '../types';
import { schemasByName } from '../schemas';
import {
  IDENTIFIER_PATTERN,
  VERSION_PATTERN,
  getConditionalRequiredProperties,
  getPropertyValue,
  isMissingProperty,
} from './configuration';

export const GC_UNSUPPORTED_CLASSES = new Set([
  'MSFT_WindowsOptionalFeature', 'MSFT_WindowsPackageCab', 'MSFT_ArchiveResource',
  'MSFT_RoleResource', 'MSFT_GroupResource',
]);

export interface ValidationOptions {
  requireProject?: boolean;
}

function hasCycle(resources: ResourceInstance[]): boolean {
  const visited = new Set<string>();
  const active = new Set<string>();
  const byId = new Map(resources.map(resource => [resource.id, resource]));

  const visit = (id: string): boolean => {
    if (active.has(id)) return true;
    if (visited.has(id)) return false;
    active.add(id);
    for (const dependency of byId.get(id)?.dependsOn ?? []) {
      if (byId.has(dependency) && visit(dependency)) return true;
    }
    active.delete(id);
    visited.add(id);
    return false;
  };

  return resources.some(resource => visit(resource.id));
}

export function validateConfiguration(
  config: ConfigurationState,
  options: ValidationOptions = {},
): ValidationError[] {
  const issues: ValidationError[] = [];
  const add = (issue: ValidationError) => issues.push(issue);
  if (!IDENTIFIER_PATTERN.test(config.configName)) {
    add({
      level: 'error',
      code: 'invalid-config-name',
      message: 'Configuration name must be a valid identifier (letters, numbers, underscores; cannot start with a number)',
    });
  }
  if (!VERSION_PATTERN.test(config.version)) {
    add({
      level: 'error',
      code: 'invalid-version',
      message: 'Version must have the format major.minor.patch (e.g. 1.0.0)',
    });
  }
  if (options.requireProject) {
    if (!config.project || config.project.schemaVersion !== 2) {
      add({
        level: 'error',
        code: 'missing-project-identity',
        message: 'Save or import the project to create its persistent policy identity.',
      });
    }
    if (config.configName.length > 80 || config.description.length > 512) {
      add({
        level: 'error',
        code: 'official-text-limit',
        message: 'Official authoring allows a name up to 80 characters and description up to 512.',
      });
    }
    if (config.version.split('.').some(component => Number(component) > 2147483647) ||
        config.version.length > 30) {
      add({
        level: 'error',
        code: 'official-version-limit',
        message: 'Version components exceed the official tool limit.',
      });
    }
    if (config.resources.length === 0) {
      add({
        level: 'error',
        code: 'no-resources',
        message: 'Add at least one resource.',
      });
    }
  }

  const ids = new Map<string, number>();
  const names = new Map<string, number>();
  const knownIds = new Set(config.resources.map(resource => resource.id));
  const resourceKeys = new Map<string, ResourceInstance>();

  for (const resource of config.resources) {
    const idCount = (ids.get(resource.id) ?? 0) + 1;
    ids.set(resource.id, idCount);
    if (idCount > 1) {
      add({
        level: 'error',
        code: 'duplicate-resource-id',
        resourceId: resource.id,
        message: `Resource ID "${resource.id}" must be unique.`,
      });
    }
    if (!IDENTIFIER_PATTERN.test(resource.instanceName)) {
      add({
        level: 'error',
        code: 'invalid-instance-name',
        resourceId: resource.id,
        message: `Invalid instance name: ${resource.instanceName}. Use letters, numbers, underscores; cannot start with a number.`,
      });
    }
    const normalizedName = resource.instanceName.toLowerCase();
    const nameCount = (names.get(normalizedName) ?? 0) + 1;
    names.set(normalizedName, nameCount);
    if (nameCount > 1) {
      add({
        level: 'error',
        code: 'duplicate-instance-name',
        resourceId: resource.id,
        message: `Resource instance names must be unique (case-insensitive): ${resource.instanceName}.`,
      });
    }

    for (const dependency of resource.dependsOn) {
      if (!knownIds.has(dependency)) {
        add({
          level: 'error',
          code: 'unknown-dependency',
          resourceId: resource.id,
          message: `Unknown DependsOn resource: ${dependency}`,
        });
      }
    }

    const schema = schemasByName[resource.schemaName];
    if (!schema) {
      add({
        level: 'error',
        code: 'unknown-schema',
        resourceId: resource.id,
        message: `[${resource.instanceName}] Unknown resource type "${resource.schemaName}". Remove or re-add this resource.`,
      });
      continue;
    }
    if (GC_UNSUPPORTED_CLASSES.has(schema.mofClassName)) {
      add({
        level: 'error',
        code: 'unsupported-resource',
        resourceId: resource.id,
        message: `Resource "${resource.instanceName}" uses ${schema.mofClassName} (${resource.schemaName}) which is not supported in the Azure Guest Configuration agent sandbox.`,
      });
    }
    if (schema.platform !== config.platform) {
      add({
        level: 'error',
        code: 'wrong-platform',
        resourceId: resource.id,
        message: `[${resource.instanceName}] ${schema.resourceName} is a ${schema.platform} resource but platform is set to ${config.platform}`,
      });
    }

    for (const [name, value] of Object.entries(resource.properties)) {
      if (!schema.properties.some(property => property.name === name) && value !== undefined) {
        add({
          level: 'error',
          code: 'unknown-property',
          resourceId: resource.id,
          field: name,
          message: `Unknown property ${resource.instanceName}.${name}. Re-import to migrate older property names.`,
        });
      }
    }

    for (const field of getConditionalRequiredProperties(resource, config.mode)) {
      const value = resource.properties[field];
      if (typeof value !== 'string' || value.trim() === '') {
        add({
          level: 'error',
          code: 'conditional-required',
          resourceId: resource.id,
          field,
          message: `[${resource.instanceName}] nxFile ${field} must be explicit for AuditAndSet with Ensure=Present; nxtools 1.6.0 requires it when creating an item.`,
        });
      }
    }

    for (const property of schema.properties) {
      const value = getPropertyValue(resource, property);
      const missing = isMissingProperty(value, property);
      if ((property.required || property.isKey) && missing) {
        add({
          level: 'error',
          code: 'required-property',
          resourceId: resource.id,
          field: property.name,
          message: `Required property "${property.name}" is missing for resource "[${schema.resourceName}]${resource.instanceName}".`,
        });
        continue;
      }
      if (missing) continue;

      const validType = property.type === 'string' ? typeof value === 'string'
        : property.type === 'string[]' ? Array.isArray(value) && value.every(item => typeof item === 'string')
        : property.type === 'boolean' ? typeof value === 'boolean'
        : typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 4294967295;
      if (!validType) {
        add({
          level: 'error',
          code: 'invalid-property-type',
          resourceId: resource.id,
          field: property.name,
          message: `Invalid ${property.type} value for ${resource.instanceName}.${property.name}.`,
        });
        continue;
      }

      if (property.enumValues) {
        const values = Array.isArray(value) ? value : [value];
        for (const item of values) {
          if (!property.enumValues.includes(String(item))) {
            add({
              level: 'error',
              code: 'invalid-enum',
              resourceId: resource.id,
              field: property.name,
              message: `Invalid value "${item}" for ${resource.instanceName}.${property.name}. Allowed: ${property.enumValues.join(', ')}`,
            });
          }
        }
      }

      if (property.validationPattern) {
        let matches = false;
        try {
          matches = new RegExp(property.validationPattern).test(String(value));
        } catch {
          matches = false;
        }
        if (!matches) {
          add({
            level: 'error',
            code: 'invalid-format',
            resourceId: resource.id,
            field: property.name,
            message: `[${resource.instanceName}] ${property.validationMessage || `"${property.name}" has invalid format`}`,
          });
        }
      }
    }

    if (resource.schemaName === 'Registry') {
      const key = String(resource.properties.Key ?? '');
      if (/^(HKCU:|HKEY_CURRENT_USER)/.test(key)) {
        add({
          level: 'warning',
          code: 'registry-current-user',
          resourceId: resource.id,
          field: 'Key',
          message: `[${resource.instanceName}] Registry HKCU targets the SYSTEM profile because Machine Configuration runs as SYSTEM; use HKLM or HKU when that is not intended.`,
        });
      }
    }

    const keyProperties = schema.properties.filter(property => property.isKey);
    const keyValues = keyProperties.map(property => getPropertyValue(resource, property));
    if (keyProperties.every((property, index) => !isMissingProperty(keyValues[index], property))) {
      const key = `${schema.resourceName}:${JSON.stringify(keyValues)}`;
      if (resourceKeys.has(key)) {
        add({
          level: 'error',
          code: 'duplicate-resource-key',
          resourceId: resource.id,
          message: `Duplicate resource keys for ${schema.resourceName}.`,
        });
      } else {
        resourceKeys.set(key, resource);
      }
    }
  }

  if (hasCycle(config.resources)) {
    add({
      level: 'error',
      code: 'circular-dependency',
      message: 'Circular dependency detected in DependsOn chain',
    });
  }
  return issues;
}

export function assertValidConfiguration(config: ConfigurationState, options: ValidationOptions = {}): void {
  const errors = validateConfiguration(config, options).filter(issue => issue.level === 'error');
  if (errors.length > 0) throw new Error(errors.map(issue => issue.message).join('\n'));
}
