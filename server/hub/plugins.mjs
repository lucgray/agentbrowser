// Plugin registry (PROTOCOL v2.17): feature packs that inject prompt
// fragments and gate tool visibility without touching hub code. A plugin is a
// directory with a plugin.json — built-ins ship under server/plugins/, user
// plugins live in ~/.agentchat/plugins/ and override a built-in of the same id.
//
// plugin.json:
//   { "id": "translate", "name": "Translation assistant",
//     "version": "1.0.0", "description": "...",
//     "prompt": "<system-prompt fragment injected when enabled>",
//     "exposeTools": ["page_translate", ...],   // tool names hidden when off
//     "extraTools": [ <tool schema>, ... ],     // new tools added when on
//     "enabled": true }                          // default; config.plugins wins
//
// Enabled state persists in config.json under `plugins: {<id>: {enabled}}`.

import { agentchatHome } from '../compat.mjs';
import { readdirSync, readFileSync, existsSync, mkdirSync } from "fs";
import path from "path";
import os from "os";
import { fileURLToPath } from "url";
import { TOOLS } from "./tools.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUILTIN_DIR = path.join(__dirname, "..", "plugins");

// Resolved per call: agentchatHome() resolves the frozen compatibility root at call time and
// AGENTCHAT_PLUGINS_DIR lets a test (or a second hub instance) point the user
// plugin dir elsewhere.
function userDir() {
  return process.env.AGENTCHAT_PLUGINS_DIR || path.join(agentchatHome(), "plugins");
}

const KNOWN_TOOL_NAMES = new Set(TOOLS.map((t) => t.name));
const CAPABILITY_REGISTRY = JSON.parse(readFileSync(path.join(__dirname, "..", "..", "shared", "plugin-capabilities.json"), "utf8"));
const KNOWN_CAPABILITY_IDS = new Set(CAPABILITY_REGISTRY.capabilities.map((capability) => capability.id));

let logWarn = console.error;
export function wirePlugins({ warn } = {}) {
  if (typeof warn === "function") logWarn = warn;
}

function capabilityList(value, pluginId, field) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const raw of value) {
    const id = String(raw || "");
    if (!id) continue;
    if (!KNOWN_CAPABILITY_IDS.has(id)) {
      logWarn(`[plugins] ${pluginId} declares unknown ${field} capability "${id}" — skipped`);
      continue;
    }
    if (field === "provides" && !id.startsWith("service.")) {
      logWarn(`[plugins] ${pluginId} cannot provide host capability "${id}" — skipped`);
      continue;
    }
    out.push(id);
  }
  return [...new Set(out)];
}

function scanDir(dir, out, builtin) {
  if (!existsSync(dir)) return;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    logWarn(`[plugins] cannot read ${dir}:`, err.message);
    return;
  }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const manifestPath = path.join(dir, e.name, "plugin.json");
    if (!existsSync(manifestPath)) continue;
    try {
      const m = JSON.parse(readFileSync(manifestPath, "utf8"));
      const id = String(m.id || e.name);
      out.set(id, {
        id,
        name: String(m.name || id),
        version: String(m.version || "0.0.0"),
        description: String(m.description || ""),
        prompt: String(m.prompt || ""),
        exposeTools: Array.isArray(m.exposeTools) ? m.exposeTools.map(String) : [],
        extraTools: Array.isArray(m.extraTools) ? m.extraTools : [],
        ui: m.ui && typeof m.ui === "object" ? m.ui : {},
        zh: m.zh && typeof m.zh === "object" && !Array.isArray(m.zh) ? m.zh : undefined,
        category: typeof m.category === "string" && m.category ? m.category : "general",
        capabilities: {
          uses: capabilityList(m.capabilities && m.capabilities.uses, id, "uses"),
          provides: capabilityList(m.capabilities && m.capabilities.provides, id, "provides"),
        },
        enabled: m.enabled !== false, // manifest default: on
        builtin,
        dir: path.join(dir, e.name),
      });
    } catch (err) {
      logWarn(`[plugins] bad manifest ${manifestPath}:`, err.message);
    }
  }
}

// Fresh scan every call — plugin dirs are tiny and edits should take effect
// without a hub restart (createPluginRegistry caches per call site).
export function listPlugins() {
  const out = new Map();
  scanDir(BUILTIN_DIR, out, true);
  scanDir(userDir(), out, false); // user copy wins on id collision
  return [...out.values()];
}

export function isEnabled(plugin, config) {
  const cfg = config && config.plugins && config.plugins[plugin.id];
  if (cfg && typeof cfg.enabled === "boolean") return cfg.enabled;
  return plugin.enabled;
}

// Plugin-owned UI config (v2.27): a plugin declares its own cosmetics in
// manifest `ui` (e.g. `palette` name->color map for marks/highlights).
// config.plugins.<id>.ui.<field> overrides per-field — for map fields like
// palette the user's map merges per-key over the plugin's, so picking own
// colors is an override, not a wholesale replacement.
export function pluginUi(p, config) {
  const over = (config && config.plugins && config.plugins[p.id] && config.plugins[p.id].ui) || {};
  const out = { ...p.ui, ...over };
  for (const k of Object.keys(out)) {
    if (p.ui[k] && typeof p.ui[k] === "object" && !Array.isArray(p.ui[k])
        && over[k] && typeof over[k] === "object" && !Array.isArray(over[k])) {
      out[k] = { ...p.ui[k], ...over[k] };
    }
  }
  return out;
}

// Public view for capabilities / admin surfaces.
export function describePlugins(config) {
  return listPlugins().map((p) => ({
    id: p.id,
    name: p.name,
    version: p.version,
    description: p.description,
    enabled: isEnabled(p, config),
    builtin: p.builtin,
    tools: [...p.exposeTools, ...p.extraTools.map((t) => t && t.name).filter(Boolean)],
    ui: pluginUi(p, config),
    zh: p.zh || undefined,
    category: p.category,
    capabilities: p.capabilities,
  }));
}

// Prompt fragments of every enabled plugin, joined for injection after the
// adapter's systemPromptExtra.
export function pluginPrompt(config) {
  return listPlugins()
    .filter((p) => isEnabled(p, config) && p.prompt.trim())
    .map((p) => `## Plugin: ${p.name}\n\n${p.prompt.trim()}`)
    .join("\n\n");
}

// Tool names a disabled plugin hides (only ones it actually exposes —
// unknown names in a manifest warn once and are skipped).
export function hiddenToolNames(config) {
  const hidden = new Set();
  for (const p of listPlugins()) {
    if (isEnabled(p, config)) continue;
    for (const name of p.exposeTools) {
      if (!KNOWN_TOOL_NAMES.has(name)) {
        logWarn(`[plugins] ${p.id} exposes unknown tool "${name}" — skipped`);
        continue;
      }
      hidden.add(name);
    }
  }
  return hidden;
}

// The tools adapters should see: core table minus disabled-plugin tools,
// plus enabled plugins' extraTools.
export function effectiveTools(config) {
  const hidden = hiddenToolNames(config);
  const extra = [];
  for (const p of listPlugins()) {
    if (!isEnabled(p, config)) continue;
    for (const t of p.extraTools) {
      if (!t || typeof t !== "object" || !t.name) continue;
      // A plugin must not shadow a core tool — drop the collision.
      if (KNOWN_TOOL_NAMES.has(t.name)) {
        logWarn(`[plugins] ${p.id} extraTool "${t.name}" collides with a core tool — skipped`);
        continue;
      }
      extra.push(t);
    }
  }
  return [...TOOLS.filter((t) => !hidden.has(t.name)), ...extra];
}

// Is this tool currently visible to agents? The hub-answered tools check it
// before intercepting so a disabled plugin's tools stop working everywhere.
export function toolVisible(name, config) {
  return !hiddenToolNames(config).has(String(name));
}
