// Multi-provider preset registry for the OpenAI-compatible API adapter.
//
// Almost every provider now speaks the OpenAI /v1/chat/completions shape, so
// one engine (api-openai.mjs) serves them all; what differs per provider is
// only the base URL, the key name in the keystore, and the default model
// list. This table is that difference, following the same preset pattern as
// LiteLLM/one-api — but natively, with no external gateway dependency.
//
// Adapter naming: preset `deepseek` becomes adapter `deepseek-api`. `openai`
// maps to the pre-existing `openai-api`, so nothing downstream renames.
//
// Deployments extend or override presets in server/hub/config.json:
//   {"providers": [{"id":"my-gateway","label":"My Gateway",
//                   "baseUrl":"http://127.0.0.1:4000/v1",
//                   "models":["llama3.1", {"id":"gpt-x","label":"GPT X"}],
//                   "needsKey":false}]}
// An entry whose id matches a built-in replaces that preset field-by-field.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.resolve(__dirname, '..', 'hub', 'config.json');

function logWarn(context, err) {
  console.error('[providers]', context + ':', (err && err.message) || err);
}

export const PROVIDER_PRESETS = [
  // -- international --
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    models: [
      { id: 'gpt-5.6', label: 'GPT-5.6' },
      { id: 'gpt-5.6-mini', label: 'GPT-5.6 mini' },
      { id: 'o4', label: 'o4' }
    ]
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: [
      { id: 'openai/gpt-5.6', label: 'GPT-5.6' },
      { id: 'anthropic/claude-opus-5', label: 'Claude Opus 5' },
      { id: 'google/gemini-3-pro', label: 'Gemini 3 Pro' }
    ]
  },
  {
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    models: [
      { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B' },
      { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B' }
    ]
  },
  {
    id: 'mistral',
    label: 'Mistral',
    baseUrl: 'https://api.mistral.ai/v1',
    models: [
      { id: 'mistral-large-latest', label: 'Mistral Large' },
      { id: 'mistral-small-latest', label: 'Mistral Small' }
    ]
  },
  {
    id: 'xai',
    label: 'xAI',
    baseUrl: 'https://api.x.ai/v1',
    models: [
      { id: 'grok-4', label: 'Grok 4' },
      { id: 'grok-3-mini', label: 'Grok 3 mini' }
    ]
  },
  {
    id: 'together',
    label: 'Together',
    baseUrl: 'https://api.together.xyz/v1',
    models: [
      { id: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', label: 'Llama 3.3 70B' },
      { id: 'deepseek-ai/DeepSeek-V3', label: 'DeepSeek V3' }
    ]
  },
  // -- chinese --
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    models: [
      { id: 'deepseek-chat', label: 'DeepSeek Chat' },
      { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner' }
    ]
  },
  {
    id: 'kimi',
    label: 'Kimi（月之暗面）',
    baseUrl: 'https://api.moonshot.cn/v1',
    models: [
      { id: 'kimi-k2-0711-preview', label: 'Kimi K2' },
      { id: 'moonshot-v1-128k', label: 'Moonshot v1 128k' }
    ]
  },
  {
    id: 'qwen',
    label: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: [
      { id: 'qwen-max', label: 'Qwen Max' },
      { id: 'qwen-plus', label: 'Qwen Plus' },
      { id: 'qwen-turbo', label: 'Qwen Turbo' }
    ]
  },
  {
    id: 'glm',
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    models: [
      { id: 'glm-4-plus', label: 'GLM-4 Plus' },
      { id: 'glm-4-flash', label: 'GLM-4 Flash' }
    ]
  },
  {
    id: 'siliconflow',
    label: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    models: [
      { id: 'deepseek-ai/DeepSeek-V3', label: 'DeepSeek V3' },
      { id: 'Qwen/Qwen2.5-72B-Instruct', label: 'Qwen 2.5 72B' }
    ]
  },
  {
    id: 'doubao',
    label: '豆包',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    models: [
      { id: 'doubao-1.5-pro-32k', label: 'Doubao 1.5 Pro' },
      { id: 'doubao-1.5-lite-32k', label: 'Doubao 1.5 Lite' }
    ]
  }
];

function normalizeModels(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const out = [];
  for (const entry of list) {
    if (typeof entry === 'string' && entry) out.push({ id: entry, label: entry });
    else if (entry && typeof entry.id === 'string' && entry.id) {
      out.push({ id: entry.id, label: entry.label || entry.id });
    }
  }
  return out.length ? out : null;
}

function loadFileConfig() {
  try {
    const parsed = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    logWarn('config.json unreadable, using built-in presets only', err);
    return {};
  }
}

// The merged registry: built-ins overridden field-by-field by config entries
// with the same id, plus config-only custom providers appended in order.
// Read once at import — the hub reads config.json the same way.
export function loadProviders(fileConfig = loadFileConfig()) {
  const overrides = Array.isArray(fileConfig.providers) ? fileConfig.providers : [];
  const byId = new Map();
  for (const preset of PROVIDER_PRESETS) byId.set(preset.id, { ...preset });
  for (const entry of overrides) {
    if (!entry || typeof entry.id !== 'string' || !entry.id) continue;
    const base = byId.get(entry.id) || { id: entry.id, models: [] };
    const merged = { ...base };
    if (typeof entry.label === 'string' && entry.label) merged.label = entry.label;
    if (typeof entry.baseUrl === 'string' && entry.baseUrl) merged.baseUrl = entry.baseUrl;
    const models = normalizeModels(entry.models);
    if (models) merged.models = models;
    if (typeof entry.needsKey === 'boolean') merged.needsKey = entry.needsKey;
    byId.set(entry.id, merged);
  }
  const out = [];
  for (const preset of byId.values()) {
    if (typeof preset.baseUrl !== 'string' || !preset.baseUrl) continue;
    out.push({
      id: preset.id,
      label: preset.label || preset.id,
      baseUrl: preset.baseUrl.replace(/\/+$/, ''),
      models: normalizeModels(preset.models) || [],
      needsKey: preset.needsKey !== false
    });
  }
  return out;
}

export const PROVIDERS = loadProviders();

// Adapter name <-> provider id. `openai` keeps the historical `openai-api`
// name; every other preset is `<id>-api`, so the mapping is uniform.
export function adapterNameFor(providerId) {
  return `${providerId}-api`;
}

export function providerIdFor(adapterName) {
  if (typeof adapterName !== 'string' || !adapterName.endsWith('-api')) return null;
  const id = adapterName.slice(0, -4);
  return PROVIDERS.some((p) => p.id === id) ? id : null;
}

export function providerFor(adapterName) {
  const id = providerIdFor(adapterName);
  return id ? PROVIDERS.find((p) => p.id === id) || null : null;
}
