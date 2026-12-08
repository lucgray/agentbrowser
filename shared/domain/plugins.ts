import capabilityRegistryData from '../plugin-capabilities.json';

export type PluginCapabilityStatus = 'stable' | 'beta' | 'planned';

export interface PluginCapabilityDefinition {
  id: string;
  name: string;
  category: string;
  status: PluginCapabilityStatus;
  interface: string;
  description: string;
}

export const PLUGIN_CAPABILITY_REGISTRY = capabilityRegistryData.capabilities as PluginCapabilityDefinition[];

const capabilityById = new Map(PLUGIN_CAPABILITY_REGISTRY.map((capability) => [capability.id, capability]));

export function pluginCapability(id: string): PluginCapabilityDefinition | null {
  return capabilityById.get(id) || null;
}

export interface PluginCapabilityRefs {
  uses: string[];
  provides: string[];
}

export interface PluginDescriptor {
  id: string;
  name: string;
  version: string;
  description: string;
  enabled: boolean;
  builtin: boolean;
  tools: string[];
  ui: Record<string, unknown>;
  category: string;
  capabilities: PluginCapabilityRefs;
  zh?: { name?: string; description?: string; paletteNames?: Record<string, string> };
}

export type PluginActionKind =
  | 'toggle-notes-sidebar'
  | 'toggle-page-translate'
  | 'toggle-reader-mode';

export interface PluginActionDefinition {
  kind: PluginActionKind;
  pluginId: string;
  label: string;
  description: string;
  requiresTab: true;
}

export const PLUGIN_ACTIONS: PluginActionDefinition[] = [
  {
    kind: 'toggle-notes-sidebar',
    pluginId: 'notes',
    label: 'Page notes',
    description: 'Open the notes sidebar on the current page.',
    requiresTab: true,
  },
  {
    kind: 'toggle-page-translate',
    pluginId: 'translate',
    label: 'Translate page',
    description: 'Start or stop the bilingual page translation pipeline.',
    requiresTab: true,
  },
  {
    kind: 'toggle-reader-mode',
    pluginId: 'margin',
    label: 'Reading mode',
    description: 'Hide non-main page content and use the freed margin for reading cards.',
    requiresTab: true,
  },
];

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function normalizePlugins(value: unknown): PluginDescriptor[] {
  if (!Array.isArray(value)) return [];
  const out: PluginDescriptor[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (typeof item.id !== 'string' || !item.id) continue;
    out.push({
      id: item.id,
      name: typeof item.name === 'string' && item.name ? item.name : item.id,
      version: typeof item.version === 'string' ? item.version : '0.0.0',
      description: typeof item.description === 'string' ? item.description : '',
      enabled: item.enabled === true,
      builtin: item.builtin === true,
      tools: stringList(item.tools),
      ui: item.ui && typeof item.ui === 'object' && !Array.isArray(item.ui)
        ? item.ui as Record<string, unknown>
        : {},
      category: typeof item.category === 'string' && item.category ? item.category : 'general',
      capabilities: normalizeCapabilityRefs(item.capabilities),
      zh: item.zh && typeof item.zh === 'object' && !Array.isArray(item.zh)
        ? item.zh as PluginDescriptor['zh']
        : undefined,
    });
  }
  return out;
}

function normalizeCapabilityRefs(value: unknown): PluginCapabilityRefs {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { uses: [], provides: [] };
  const item = value as Record<string, unknown>;
  return {
    uses: stringList(item.uses),
    provides: stringList(item.provides),
  };
}

export function actionsForPlugins(plugins: PluginDescriptor[]): PluginActionDefinition[] {
  const enabled = new Set(plugins.filter((plugin) => plugin.enabled).map((plugin) => plugin.id));
  return PLUGIN_ACTIONS.filter((action) => enabled.has(action.pluginId));
}
