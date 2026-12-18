import { create } from 'zustand';
import { v4 as uuidv4 } from 'uuid';
import { AppState, ConfigurationState, ResourceInstance, ValidationError, Platform, ConfigMode } from '../types';
import { schemasByName } from '../schemas';
import { createProjectSettings, parseConfiguration, withResourceDefaults } from '../utils/configuration';
import { validateConfiguration } from '../utils/resourceValidation';

const STORAGE_KEY = 'azure-mc-builder-config';
const MAX_HISTORY = 50;
const EDIT_GROUP_MS = 750;

function getDefaultConfig(): ConfigurationState & { project: AppState['project'] } {
  return {
    project: createProjectSettings(),
    configName: 'MyConfiguration',
    platform: 'Windows',
    mode: 'Audit',
    version: '1.0.0',
    description: '',
    resources: [],
  };
}

function extractConfig(state: AppState): ConfigurationState {
  return {
    project: state.project,
    configName: state.configName,
    platform: state.platform,
    mode: state.mode,
    version: state.version,
    description: state.description,
    resources: state.resources,
  };
}

const initialMigrationWarnings: ValidationError[] = [];

function loadFromStorage(): ConfigurationState | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return null;
    return parseConfiguration(stored, warning => initialMigrationWarnings.push(warning));
  } catch (error) {
    console.warn('Could not restore saved configuration:', error);
    return null;
  }
}

function saveToStorage(config: ConfigurationState) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch (error) {
    console.warn('Could not save configuration:', error);
  }
}

const initial = loadFromStorage() || getDefaultConfig();

export const useConfigStore = create<AppState>((set, get) => {
  let lastEdit: { key: string; at: number } | null = null;
  const finishEditing = () => { lastEdit = null; };
  const pushHistory = (editKey?: string) => {
    const now = Date.now();
    const state = get();
    const coalesce = editKey !== undefined && lastEdit?.key === editKey &&
      now - lastEdit.at < EDIT_GROUP_MS && state.future.length === 0;
    lastEdit = editKey === undefined ? null : { key: editKey, at: now };
    if (coalesce) return;
    set({
      past: [...state.past.slice(-(MAX_HISTORY - 1)), extractConfig(state)],
      future: [],
    });
  };

  return {
  ...initial,
  project: initial.project ?? createProjectSettings(`MC-${initial.configName}`),
  selectedResourceId: null,
  migrationWarnings: initialMigrationWarnings,
  past: [],
  future: [],

  finishEditing,

  setIncludeArc: includeArc => {
    pushHistory();
    set(s => ({ project: { ...s.project, includeArc } }));
    saveToStorage(extractConfig(get()));
  },

  setConfigName: (name: string) => {
    if (name === get().configName) return;
    pushHistory('configName');
    set({ configName: name });
    saveToStorage(extractConfig(get()));
  },

  setPlatform: (platform: Platform) => {
    if (platform === get().platform) return;
    pushHistory();
    // Remove resources that don't match the new platform
    const resources = get().resources.filter(r => {
      const schema = schemasByName[r.schemaName];
      return schema && schema.platform === platform;
    });
    set({ platform, resources, selectedResourceId: null });
    saveToStorage(extractConfig(get()));
  },

  setMode: (mode: ConfigMode) => {
    if (mode === get().mode) return;
    pushHistory();
    set({ mode });
    saveToStorage(extractConfig(get()));
  },

  setVersion: (version: string) => {
    if (version === get().version) return;
    pushHistory('version');
    set({ version });
    saveToStorage(extractConfig(get()));
  },

  setDescription: (desc: string) => {
    if (desc === get().description) return;
    pushHistory('description');
    set({ description: desc });
    saveToStorage(extractConfig(get()));
  },

  addResource: (schemaName: string, instanceName: string) => {
    const schema = schemasByName[schemaName];
    if (!schema) return;
    pushHistory();

    // Initialize with default values
    const properties: Record<string, unknown> = {};
    for (const prop of schema.properties) {
      if (prop.defaultValue !== undefined) {
        properties[prop.name] = prop.defaultValue;
      }
    }

    const resource: ResourceInstance = {
      id: uuidv4(),
      schemaName,
      instanceName,
      properties,
      dependsOn: [],
    };

    set(s => ({ resources: [...s.resources, resource] }));
    saveToStorage(extractConfig(get()));
  },

  removeResource: (id: string) => {
    pushHistory();
    set(s => ({
      resources: s.resources
        .filter(r => r.id !== id)
        .map(r => ({
          ...r,
          dependsOn: r.dependsOn.filter(depId => depId !== id),
        })),
      selectedResourceId: s.selectedResourceId === id ? null : s.selectedResourceId,
    }));
    saveToStorage(extractConfig(get()));
  },

  updateResourceProperty: (id: string, property: string, value: unknown) => {
    pushHistory(typeof value === 'boolean' ? undefined : `property:${id}:${property}`);
    set(s => ({
      resources: s.resources.map(r =>
        r.id === id ? { ...r, properties: { ...r.properties, [property]: value } } : r
      ),
    }));
    saveToStorage(extractConfig(get()));
  },

  updateResourceInstanceName: (id: string, name: string) => {
    pushHistory(`instanceName:${id}`);
    set(s => ({
      resources: s.resources.map(r =>
        r.id === id ? { ...r, instanceName: name } : r
      ),
    }));
    saveToStorage(extractConfig(get()));
  },

  updateResourceDependsOn: (id: string, deps: string[]) => {
    pushHistory();
    set(s => ({
      resources: s.resources.map(r =>
        r.id === id ? { ...r, dependsOn: deps } : r
      ),
    }));
    saveToStorage(extractConfig(get()));
  },

  reorderResource: (fromIndex: number, toIndex: number) => {
    pushHistory();
    set(s => {
      const resources = [...s.resources];
      const [moved] = resources.splice(fromIndex, 1);
      resources.splice(toIndex, 0, moved);
      return { resources };
    });
    saveToStorage(extractConfig(get()));
  },

  selectResource: (id: string | null) => {
    finishEditing();
    set({ selectedResourceId: id });
  },

  cloneResource: (id: string) => {
    pushHistory();
    const resource = get().resources.find(r => r.id === id);
    if (!resource) return;

    const clone: ResourceInstance = {
      id: uuidv4(),
      schemaName: resource.schemaName,
      instanceName: `${resource.instanceName}_Copy`,
      properties: { ...resource.properties },
      dependsOn: [...resource.dependsOn],
    };

    set(s => {
      const index = s.resources.findIndex(r => r.id === id);
      const resources = [...s.resources];
      resources.splice(index + 1, 0, clone);
      return { resources };
    });
    saveToStorage(extractConfig(get()));
  },

  resetConfig: () => {
    pushHistory();
    const fresh = getDefaultConfig();
    set({ ...fresh, selectedResourceId: null, migrationWarnings: [] });
    saveToStorage(fresh);
  },

  loadTemplate: (state: ConfigurationState) => {
    pushHistory();
    const config = { ...state, project: createProjectSettings(),
      resources: state.resources.map(resource => withResourceDefaults(resource)) };
    set({
      ...config,
      selectedResourceId: null,
      migrationWarnings: [],
    });
    saveToStorage(config);
  },

  undo: () => {
    finishEditing();
    const { past } = get();
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    const current = extractConfig(get());
    set({
      ...previous,
      past: past.slice(0, -1),
      future: [current, ...get().future].slice(0, MAX_HISTORY),
      selectedResourceId: null,
    });
    saveToStorage(previous);
  },

  redo: () => {
    finishEditing();
    const { future } = get();
    if (future.length === 0) return;
    const next = future[0];
    const current = extractConfig(get());
    set({
      ...next,
      past: [...get().past, current].slice(-MAX_HISTORY),
      future: future.slice(1),
      selectedResourceId: null,
    });
    saveToStorage(next);
  },

  exportJSON: () => {
    return JSON.stringify(extractConfig(get()), null, 2);
  },

  importJSON: (json: string) => {
    try {
      const migrationWarnings: ValidationError[] = [];
      const config = parseConfiguration(json, warning => migrationWarnings.push(warning));
      pushHistory();
      set({ ...config, project: config.project!, selectedResourceId: null, migrationWarnings });
      saveToStorage(config);
    } catch (e) {
      throw new Error(`Invalid configuration file: ${e instanceof Error ? e.message : e}`);
    }
  },

  validate: (): ValidationError[] => {
    const state = get();
    return [
      ...state.migrationWarnings,
      ...validateConfiguration(state, { requireProject: state.resources.length > 0 }),
    ];
  },

  getSnapshot: () => extractConfig(get()),
  };
});
