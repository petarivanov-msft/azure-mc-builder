import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useConfigStore } from '../configStore';
import { generatePs1 } from '../../generators/ps1Generator';
import { parseConfiguration } from '../../utils/configuration';
import type { ConfigurationState, PolicyParameter } from '../../types';

const storageKey = 'azure-mc-builder-config';
const config: ConfigurationState = {
  configName: 'StoreTest', platform: 'Windows', mode: 'Audit', version: '1.0.0',
  description: '', resources: [], parameters: [],
};

beforeEach(() => {
  vi.useFakeTimers();
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
  });
  useConfigStore.setState({ ...config, parameters: [], past: [], future: [], selectedResourceId: null });
  useConfigStore.getState().finishEditing();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('coalesced, typed history', () => {
  it('undoes 80 keystrokes in one step while persisting every edit', () => {
    for (let i = 1; i <= 80; i++) {
      useConfigStore.getState().setDescription('x'.repeat(i));
      vi.advanceTimersByTime(50);
    }
    expect(useConfigStore.getState().past).toHaveLength(1);
    expect(JSON.parse(localStorage.getItem(storageKey)!).description).toHaveLength(80);
    useConfigStore.getState().undo();
    expect(useConfigStore.getState().description).toBe('');
    useConfigStore.getState().redo();
    expect(useConfigStore.getState().description).toHaveLength(80);
  });

  it('separates different fields, pauses and focus boundaries', () => {
    const store = useConfigStore.getState();
    store.setConfigName('Name1');
    store.setDescription('first');
    vi.advanceTimersByTime(751);
    store.setDescription('second');
    store.finishEditing();
    store.setDescription('third');
    expect(useConfigStore.getState().past).toHaveLength(4);
    store.undo();
    expect(useConfigStore.getState().description).toBe('second');
  });

  it('invalidates redo on editing after undo', () => {
    const store = useConfigStore.getState();
    store.setDescription('old');
    store.undo();
    store.setDescription('new');
    expect(useConfigStore.getState().future).toHaveLength(0);
    store.undo();
    expect(useConfigStore.getState().description).toBe('');
  });

  it('coalesces resource text but keeps checkboxes and dependency changes separate', () => {
    const store = useConfigStore.getState();
    store.addResource('Registry', 'R1');
    const id = useConfigStore.getState().resources[0].id;
    store.updateResourceProperty(id, 'ValueName', 'a');
    store.updateResourceProperty(id, 'ValueName', 'ab');
    store.updateResourceProperty(id, 'Force', true);
    store.updateResourceProperty(id, 'Force', false);
    expect(useConfigStore.getState().past).toHaveLength(4);
    store.undo();
    expect(useConfigStore.getState().resources[0].properties.Force).toBe(true);
    store.undo();
    store.undo();
    expect(useConfigStore.getState().resources[0].properties.ValueName).toBeUndefined();
  });

  it('bounds distinct actions to 50 and ignores unchanged scalar values', () => {
    const store = useConfigStore.getState();
    store.setConfigName(config.configName);
    expect(useConfigStore.getState().past).toHaveLength(0);
    for (let i = 0; i < 60; i++) {
      store.finishEditing();
      store.setDescription(String(i));
    }
    expect(useConfigStore.getState().past).toHaveLength(50);
    expect(store).not.toHaveProperty('_pushHistory');
  });
});

describe('import, defaults and validation', () => {
  const serviceConfig = (): ConfigurationState => ({
    ...config, resources: [{
      id: '1', schemaName: 'Service', instanceName: 'Svc',
      properties: { Name: 'Spooler', State: 'Running' }, dependsOn: [],
    }],
  });
  const serviceParameter = (): PolicyParameter => ({
    name: 'DesiredState', displayName: 'Desired service state', description: 'State used for this assignment',
    resourceType: 'Service', resourceId: 'Svc', targetResourceId: '1', resourcePropertyName: 'State',
    defaultValue: 'Running', allowedValues: ['Running', 'Stopped', 'Ignore'],
  });

  it('normalizes missing defaults on import and round-trips persisted state', () => {
    useConfigStore.getState().importJSON(JSON.stringify({ ...config, resources: [{
      id: '1', schemaName: 'TimeZone', instanceName: 'TZ', properties: { TimeZone: 'UTC' }, dependsOn: [],
    }] }));
    const state = useConfigStore.getState();
    expect(state.resources[0].properties.IsSingleInstance).toBe('Yes');
    expect(state.validate()).toEqual([]);
    expect(generatePs1(state.getSnapshot())).toContain("IsSingleInstance = 'Yes'");
    expect(parseConfiguration(localStorage.getItem(storageKey)!)).toEqual(state.getSnapshot());
  });

  it('defaults old JSON to no parameters and preserves valid parameters through persistence', () => {
    const old = parseConfiguration(JSON.stringify({ ...serviceConfig(), parameters: undefined }));
    expect(old.parameters).toEqual([]);

    const parameter = serviceParameter();
    useConfigStore.getState().importJSON(JSON.stringify({ ...serviceConfig(), parameters: [parameter] }));
    expect(useConfigStore.getState().parameters).toEqual([parameter]);
    expect(JSON.parse(useConfigStore.getState().exportJSON()).parameters).toEqual([parameter]);
    expect(parseConfiguration(localStorage.getItem(storageKey)!).parameters).toEqual([parameter]);
  });

  it('keeps parameter defaults, resource values and history synchronized', () => {
    useConfigStore.getState().importJSON(JSON.stringify(serviceConfig()));
    const parameter = { ...serviceParameter(), defaultValue: 'Stopped' };
    useConfigStore.getState().upsertParameter(parameter);
    expect(useConfigStore.getState().resources[0].properties.State).toBe('Stopped');
    expect(useConfigStore.getState().parameters).toEqual([parameter]);

    useConfigStore.getState().updateResourceProperty('1', 'State', 'Running');
    expect(useConfigStore.getState().parameters[0].defaultValue).toBe('Running');
    useConfigStore.getState().undo();
    expect(useConfigStore.getState().parameters[0].defaultValue).toBe('Stopped');
    expect(useConfigStore.getState().resources[0].properties.State).toBe('Stopped');
    useConfigStore.getState().redo();
    expect(useConfigStore.getState().parameters[0].defaultValue).toBe('Running');
    useConfigStore.getState().removeParameter('1', 'State');
    expect(useConfigStore.getState().parameters).toEqual([]);
    useConfigStore.getState().undo();
    expect(useConfigStore.getState().parameters[0].defaultValue).toBe('Running');
  });

  it('coalesces metadata edits and round-trips all edited parameter fields', () => {
    const store = useConfigStore.getState();
    store.importJSON(JSON.stringify(serviceConfig()));
    store.upsertParameter(serviceParameter());
    store.finishEditing();
    store.upsertParameter({ ...useConfigStore.getState().parameters[0], name: 'S' });
    store.upsertParameter({ ...useConfigStore.getState().parameters[0], name: 'ServiceState' });
    store.undo();
    expect(useConfigStore.getState().parameters[0].name).toBe('DesiredState');
    store.redo();
    store.finishEditing();
    store.upsertParameter({ ...useConfigStore.getState().parameters[0],
      displayName: 'Service state', description: 'Override the service state', defaultValue: 'Stopped' });
    const edited = useConfigStore.getState().parameters;
    expect(parseConfiguration(store.exportJSON()).parameters).toEqual(edited);
    expect(parseConfiguration(localStorage.getItem(storageKey)!).parameters).toEqual(edited);
    store.removeParameter('1', 'State');
    expect(parseConfiguration(localStorage.getItem(storageKey)!).parameters).toEqual([]);
    store.undo();
    expect(parseConfiguration(localStorage.getItem(storageKey)!).parameters).toEqual(edited);
    store.removeResource('1');
    expect(parseConfiguration(localStorage.getItem(storageKey)!).parameters).toEqual([]);
    store.undo();
    expect(parseConfiguration(localStorage.getItem(storageKey)!).parameters).toEqual(edited);
  });

  it('keeps cleared parameter defaults serializable and reports invalid selections', () => {
    const store = useConfigStore.getState();
    store.importJSON(JSON.stringify({ ...serviceConfig(), parameters: [serviceParameter()] }));
    store.updateResourceProperty('1', 'State', undefined);
    const restored = parseConfiguration(localStorage.getItem(storageKey)!);
    expect(restored.parameters![0].defaultValue).toBe(
      useConfigStore.getState().parameters[0].defaultValue);
    expect(restored.parameters![0].defaultValue).toBe('Running');
    store.upsertParameter({ ...serviceParameter(), name: 'Startup', resourcePropertyName: 'StartupType',
      defaultValue: 'Manual', allowedValues: ['Automatic', 'Manual', 'Disabled'] });
    store.updateResourceProperty('1', 'StartupType', undefined);
    expect(parseConfiguration(localStorage.getItem(storageKey)!).parameters![1].defaultValue).toBeNull();
    expect(store.validate().some(error => error.field === 'StartupType' && error.message.includes('default'))).toBe(true);
    store.updateResourceProperty('1', 'State', 'NotAState');
    expect(store.validate().some(error => error.message.includes('not an allowed value'))).toBe(true);
  });

  it('edits and removes legacy template parameters without duplicating them', () => {
    const store = useConfigStore.getState();
    const legacy = serviceParameter();
    delete legacy.targetResourceId;
    store.loadTemplate({ ...serviceConfig(), parameters: [legacy] });
    store.upsertParameter({ ...legacy, targetResourceId: '1', displayName: 'Edited' });
    expect(useConfigStore.getState().parameters).toHaveLength(1);
    expect(useConfigStore.getState().parameters[0].displayName).toBe('Edited');
    store.undo();
    store.removeParameter('1', 'State');
    expect(useConfigStore.getState().parameters).toEqual([]);
    store.undo();
    expect(useConfigStore.getState().parameters).toEqual([legacy]);
  });

  it('updates parameter targets on rename and cleans them up with resource removal', () => {
    useConfigStore.getState().importJSON(JSON.stringify({
      ...serviceConfig(), parameters: [serviceParameter()],
    }));
    useConfigStore.getState().updateResourceInstanceName('1', 'RenamedSvc');
    expect(useConfigStore.getState().parameters[0].resourceId).toBe('RenamedSvc');

    useConfigStore.getState().cloneResource('1');
    expect(useConfigStore.getState().resources).toHaveLength(2);
    expect(useConfigStore.getState().parameters).toHaveLength(1);
    expect(useConfigStore.getState().validate().filter(e => e.message.includes('policy parameter'))).toEqual([]);

    useConfigStore.getState().removeResource('1');
    expect(useConfigStore.getState().parameters).toEqual([]);
    useConfigStore.getState().undo();
    expect(useConfigStore.getState().parameters[0].resourceId).toBe('RenamedSvc');
  });

  it('keeps parameter targets stable through temporary duplicate resource names', () => {
    useConfigStore.getState().importJSON(JSON.stringify({
      ...config, resources: [
        { id: '1', schemaName: 'Service', instanceName: 'Svc1',
          properties: { Name: 'Spooler', State: 'Running' }, dependsOn: [] },
        { id: '2', schemaName: 'Service', instanceName: 'Svc2',
          properties: { Name: 'WinRM', State: 'Stopped' }, dependsOn: [] },
      ],
      parameters: [
        { ...serviceParameter(), resourceId: 'Svc1' },
        { ...serviceParameter(), name: 'SecondState', resourceId: 'Svc2', targetResourceId: '2',
          defaultValue: 'Stopped' },
      ],
    }));
    useConfigStore.getState().updateResourceInstanceName('1', 'Svc2');
    useConfigStore.getState().updateResourceInstanceName('2', 'RenamedSvc2');
    expect(useConfigStore.getState().parameters.map(parameter => parameter.resourceId))
      .toEqual(['Svc2', 'RenamedSvc2']);
    expect(useConfigStore.getState().parameters.map(parameter => parameter.targetResourceId))
      .toEqual(['1', '2']);
  });

  it('reports semantic parameter errors for interactive validation', () => {
    useConfigStore.getState().importJSON(JSON.stringify({
      ...serviceConfig(), parameters: [{ ...serviceParameter(), defaultValue: 'Stopped' }],
    }));
    expect(useConfigStore.getState().validate().some(error =>
      error.message.includes('default does not match the compiled'))).toBe(true);
  });

  it('preserves imported mismatches when editing metadata until the property is changed', () => {
    const store = useConfigStore.getState();
    store.importJSON(JSON.stringify({
      ...serviceConfig(), parameters: [{ ...serviceParameter(), defaultValue: 'Stopped' }],
    }));
    store.upsertParameter({ ...useConfigStore.getState().parameters[0], displayName: 'Edited' },
      { updateResource: false });
    expect(useConfigStore.getState().resources[0].properties.State).toBe('Running');
    expect(useConfigStore.getState().parameters[0].defaultValue).toBe('Stopped');
    expect(store.validate().some(error => error.message.includes('default does not match the compiled'))).toBe(true);
    expect(parseConfiguration(localStorage.getItem(storageKey)!).parameters![0].displayName).toBe('Edited');
    store.undo();
    expect(useConfigStore.getState().parameters[0].displayName).toBe(serviceParameter().displayName);
    store.redo();
    store.updateResourceProperty('1', 'State', 'Stopped');
    expect(store.validate().some(error => error.message.includes('default does not match the compiled'))).toBe(false);
  });

  it('allows explicitly empty Registry default-value names but not missing names', () => {
    const state = useConfigStore.getState();
    state.addResource('Registry', 'DefaultValue');
    const id = useConfigStore.getState().resources[0].id;
    state.updateResourceProperty(id, 'Key', 'HKLM:\\SOFTWARE\\Test');
    state.updateResourceProperty(id, 'ValueName', '');
    expect(state.validate()).toEqual([]);
    state.updateResourceProperty(id, 'ValueName', undefined);
    expect(state.validate().some(e => e.field === 'ValueName')).toBe(true);
  });

  it('reports invalid package versions before download', () => {
    useConfigStore.getState().setVersion('2.x');
    expect(useConfigStore.getState().validate().some(e => e.message.includes('Version'))).toBe(true);
  });

  it.each([
    { id: '1', schemaName: 'Service', instanceName: 'Svc', properties: [], dependsOn: [] },
    { id: '1', schemaName: 'toString', instanceName: 'Svc', properties: {}, dependsOn: [] },
    { id: '1', schemaName: 'Service', instanceName: 'Svc', properties: {}, dependsOn: [{}] },
  ])('rejects malformed imported resources without changing state', resource => {
    const before = useConfigStore.getState().getSnapshot();
    expect(() => useConfigStore.getState().importJSON(JSON.stringify({ ...config, resources: [resource] }))).toThrow();
    expect(useConfigStore.getState().getSnapshot()).toEqual(before);
    expect(useConfigStore.getState().past).toHaveLength(0);
  });

  it.each([
    null,
    {},
    { name: 1, displayName: 'State', description: 'State', resourceType: 'Service',
      resourceId: 'Svc', resourcePropertyName: 'State', defaultValue: 'Running' },
    { name: 'State', displayName: 'State', description: 'State', resourceType: 'Service',
      resourceId: 'Svc', resourcePropertyName: 'State', defaultValue: 'Running', allowedValues: ['Running', 1] },
    { name: 'State', displayName: 'State', description: 'State', resourceType: 'Service',
      resourceId: 'Svc', targetResourceId: 1, resourcePropertyName: 'State', defaultValue: 'Running' },
    { name: 'State', displayName: 'State', description: 'State', resourceType: 'Service',
      resourceId: 'Svc', targetResourceId: '', resourcePropertyName: 'State', defaultValue: 'Running' },
  ])('rejects malformed imported parameters without changing state', parameter => {
    const before = useConfigStore.getState().getSnapshot();
    expect(() => useConfigStore.getState().importJSON(JSON.stringify({
      ...serviceConfig(), parameters: [parameter],
    }))).toThrow('parameter');
    expect(useConfigStore.getState().getSnapshot()).toEqual(before);
    expect(useConfigStore.getState().past).toHaveLength(0);
  });
});
