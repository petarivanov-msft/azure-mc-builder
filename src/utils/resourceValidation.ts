import type { ConfigurationState, PropertySchema, ValidationError } from '../types';
import { schemasByName } from '../schemas';
import { assertValidIdentifiers, getConditionalRequiredProperties, getPropertyValue, IDENTIFIER_PATTERN, isMissingProperty } from './configuration';

export const GC_UNSUPPORTED_CLASSES = new Set([
  'MSFT_WindowsOptionalFeature', 'MSFT_WindowsPackageCab', 'MSFT_ArchiveResource',
  'MSFT_RoleResource', 'MSFT_GroupResource',
]);

const POLICY_PARAMETER_EXCLUDED_PROPERTIES: Record<string, Set<string>> = {
  Script: new Set(['GetScript', 'TestScript', 'SetScript']),
  nxScript: new Set(['GetScript', 'TestScript', 'SetScript']),
  User: new Set(['Password']),
  nxUser: new Set(['Password']),
};

export function isPolicyParameterSupportedProperty(resourceType: string, property: PropertySchema): boolean {
  return (property.type === 'string' || property.type === 'boolean' || property.type === 'integer') &&
    !POLICY_PARAMETER_EXCLUDED_PROPERTIES[resourceType]?.has(property.name);
}

export function getPolicyParameterValidationErrors(config: ConfigurationState): ValidationError[] {
  const errors: ValidationError[] = [];
  const names = new Set<string>(), targets = new Set<string>();
  for (const parameter of config.parameters ?? []) {
    const target = `${parameter.resourceType}:${parameter.resourceId}:${parameter.resourcePropertyName}`;
    const field = parameter.resourcePropertyName;
    const resource = parameter.targetResourceId !== undefined
      ? config.resources.find(candidate => candidate.id === parameter.targetResourceId)
      : config.resources.find(candidate =>
        candidate.schemaName === parameter.resourceType && candidate.instanceName === parameter.resourceId);
    if (!IDENTIFIER_PATTERN.test(parameter.name)) {
      errors.push({ level: 'error', resourceId: resource?.id, field,
        message: `Policy parameter name "${parameter.name}" must be a valid identifier.` });
    }
    const normalizedName = parameter.name.toLowerCase();
    if (names.has(normalizedName)) {
      errors.push({ level: 'error', resourceId: resource?.id, field,
        message: `Duplicate policy parameter name "${parameter.name}" (names are case-insensitive).` });
    }
    if ((config.project?.includeArc && normalizedName === 'includearcmachines') ||
        (config.mode === 'AuditAndSet' && normalizedName === 'enableautoremediation')) {
      errors.push({ level: 'error', resourceId: resource?.id, field,
        message: `Policy parameter name "${parameter.name}" conflicts with an enabled built-in policy parameter.` });
    }
    names.add(normalizedName);
    if (!parameter.displayName.trim()) {
      errors.push({ level: 'error', resourceId: resource?.id, field,
        message: `Policy parameter "${parameter.name}" requires a display name.` });
    }
    if (!parameter.description.trim()) {
      errors.push({ level: 'error', resourceId: resource?.id, field,
        message: `Policy parameter "${parameter.name}" requires a description.` });
    }
    if (targets.has(target)) {
      errors.push({ level: 'error', resourceId: resource?.id, field,
        message: `Resource property "${target}" is exposed by more than one policy parameter.` });
    }
    targets.add(target);
    if (!resource) {
      errors.push({ level: 'error', field,
        message: `Policy parameter "${parameter.name}" targets unknown resource "${parameter.resourceType}:${parameter.resourceId}".` });
      continue;
    }
    if (resource.schemaName !== parameter.resourceType || resource.instanceName !== parameter.resourceId) {
      errors.push({ level: 'error', resourceId: resource.id, field,
        message: `Policy parameter "${parameter.name}" target metadata does not match resource "${resource.instanceName}".` });
      continue;
    }
    const schema = schemasByName[resource.schemaName];
    const property = schema?.properties.find(candidate => candidate.name === parameter.resourcePropertyName);
    if (!property) {
      errors.push({ level: 'error', resourceId: resource.id, field,
        message: `Policy parameter "${parameter.name}" targets unknown property "${parameter.resourcePropertyName}".` });
      continue;
    }
    if (!isPolicyParameterSupportedProperty(resource.schemaName, property)) {
      errors.push({ level: 'error', resourceId: resource.id, field,
        message: `Property "${parameter.resourcePropertyName}" is an unsupported policy parameter property with type "${property.type}".` });
      continue;
    }
    const valueValid = property.type === 'string' ? typeof parameter.defaultValue === 'string' :
      property.type === 'boolean' ? typeof parameter.defaultValue === 'boolean' :
      typeof parameter.defaultValue === 'number' && Number.isSafeInteger(parameter.defaultValue) &&
        parameter.defaultValue >= 0 && parameter.defaultValue <= 4294967295;
    if (!valueValid || isMissingProperty(parameter.defaultValue, property)) {
      errors.push({ level: 'error', resourceId: resource.id, field,
        message: `Policy parameter "${parameter.name}" has an invalid ${property.type} default value.` });
    }
    if (typeof parameter.defaultValue === 'string' &&
        (parameter.defaultValue.includes('\0') || /\r(?!\n)/.test(parameter.defaultValue))) {
      errors.push({ level: 'error', resourceId: resource.id, field,
        message: `Policy parameter "${parameter.name}" default cannot contain NUL or standalone carriage return characters.` });
    }
    if (!Object.is(parameter.defaultValue, getPropertyValue(resource, property))) {
      errors.push({ level: 'error', resourceId: resource.id, field,
        message: `Policy parameter "${parameter.name}" default does not match the compiled ${parameter.resourcePropertyName} value.` });
    }
    if (property.enumValues) {
      if (!parameter.allowedValues ||
          parameter.allowedValues.length !== property.enumValues.length ||
          parameter.allowedValues.some((value, index) => value !== property.enumValues![index])) {
        errors.push({ level: 'error', resourceId: resource.id, field,
          message: `Policy parameter "${parameter.name}" allowed values must match ${property.enumValues.join(', ')}.` });
      }
      if (!property.enumValues.includes(String(parameter.defaultValue))) {
        errors.push({ level: 'error', resourceId: resource.id, field,
          message: `Policy parameter "${parameter.name}" default is not an allowed value.` });
      }
    } else if (parameter.allowedValues !== undefined) {
      errors.push({ level: 'error', resourceId: resource.id, field,
        message: `Policy parameter "${parameter.name}" cannot define allowed values for a non-enum property.` });
    }
  }
  return errors;
}

export function validateConfig(config: ConfigurationState): string[] {
  assertValidIdentifiers(config);
  for (const resource of config.resources) {
    const schema = schemasByName[resource.schemaName];
    if (!schema) throw new Error(`Unknown schema "${resource.schemaName}" in resource "${resource.instanceName}"`);
    if (GC_UNSUPPORTED_CLASSES.has(schema.mofClassName)) {
      throw new Error(`Resource "${resource.instanceName}" uses ${schema.mofClassName} (${resource.schemaName}) which is NOT supported in the Azure Guest Configuration agent sandbox. Remove it or use an alternative resource.`);
    }
    for (const name of getConditionalRequiredProperties(resource, config.mode)) {
      const value = resource.properties[name];
      if (typeof value !== 'string' || value.trim() === '') {
        throw new Error(`[${resource.instanceName}] nxFile ${name} must be explicit for AuditAndSet with Ensure=Present; nxtools 1.6.0 requires it when creating an item.`);
      }
    }
    for (const prop of schema.properties) {
      const value = getPropertyValue(resource, prop);
      if ((prop.required || prop.isKey) && isMissingProperty(value, prop)) {
        throw new Error(`Required property "${prop.name}" is missing for resource "[${schema.resourceName}]${resource.instanceName}". This will cause a DSC runtime error on the target VM.`);
      }
      if (prop.enumValues && value !== undefined && value !== null && value !== '') {
        for (const part of Array.isArray(value) ? value.map(String) : [String(value)]) {
          if (!prop.enumValues.includes(part)) {
            throw new Error(`Invalid value "${part}" for property "${prop.name}" in resource "[${schema.resourceName}]${resource.instanceName}". Valid values: ${prop.enumValues.join(', ')}`);
          }
        }
      }
    }
  }
  const parameterError = getPolicyParameterValidationErrors(config)[0];
  if (parameterError) throw new Error(parameterError.message);
  return [];
}
