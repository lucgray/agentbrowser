// Extension-side translation coordinator (PROTOCOL v2.14). Owns the page
// engine lifecycle per tab: injects translate-core + translate-engine through
// CDP, bridges the engine's __abTranslateBus binding onto hub
// translate_request messages, and relays progress to the panel.

import * as cdp from './cdp.js';

const BINDING = '__abTranslateBus';
const I18N_URL = 'content/i18n.js';
const CORE_URL = 'page/translate-core.js';
const ENGINE_URL = 'page/translate-engine.js';
const STORAGE_KEY = 'abTranslate';

const sessions = new Map(); // tabId -> {cfg, running, startPromise}
const pendingReqs = new Map(); // reqId -> tabId

let boundTabs = new Set(); // tabs with the CDP binding installed
let sources = null;

export function wireHub({ sendToHub, postToPanel }) {
  hubSend = sendToHub;
  panelPost = postToPanel;
}
let hubSend = null;
let panelPost = null;

const askWaits = new Map(); // ts reqId -> settle
const batchWaits = new Map(); // lc reqId -> settle
const analyzeWaits = new Map(); // an reqId -> settle
let askSeq = 0;
let batchSeq = 0;
let analyzeSeq = 0;

function settleLater(map, reqId, sendResponse, timeoutMs) {
  const timer = setTimeout(() => {
    if (map.delete(reqId)) sendResponse({ success: false, error: 'translate timeout' });
  }, timeoutMs);
  map.set(reqId, (res) => {
    clearTimeout(timer);
    sendResponse(res);
  });
}

// Dictionary/sentence analysis shares the hub's translation provider and
// therefore lives behind the same content-callable translation service.
export function analyze(tabId, args, sendResponse) {
  const mode = args && (args.mode === 'dict' || args.mode === 'parse') ? args.mode : null;
  const text = args && args.text;
  if (!mode || !text) {
    sendResponse({ success: false, error: 'bad analyze invocation' });
    return;
  }
  if (!hubSend) {
    sendResponse({ success: false, error: 'translation service is not connected' });
    return;
  }
  const reqId = `an-${tabId}-${++analyzeSeq}`;
  settleLater(analyzeWaits, reqId, sendResponse, 30000);
  hubSend({
    type: 'analyze_request',
    id: reqId,
    tabId,
    mode,
    text: String(text).slice(0, 4000),
  });
}

export function onAnalyzeResult(payload) {
  const id = String((payload && payload.id) || '');
  const settle = analyzeWaits.get(id);
  analyzeWaits.delete(id);
  if (!settle) return false;
  if (payload.error) settle({ success: false, error: String(payload.error) });
  else settle({ success: true, text: payload.text, segments: payload.segments });
  return true;
}

// One-shot selection translation, owned by the translation service rather
// than the service-worker router. Replies are consumed in onResult below.
export function ask(tabId, args, sendResponse) {
  const text = args && args.text;
  if (!text) {
    sendResponse({ success: false, error: 'missing text' });
    return;
  }
  if (!hubSend) {
    sendResponse({ success: false, error: 'translation service is not connected' });
    return;
  }
  const reqId = `ts-${tabId}-${++askSeq}`;
  settleLater(askWaits, reqId, sendResponse, 20000);
  hubSend({
    type: 'translate_request',
    id: reqId,
    tabId,
    items: [{ tid: '0', text: String(text).slice(0, 4000) }],
  });
}

// Small batch translation used by the video learning panel. Result keeps the
// tid map intact instead of collapsing to one string.
export function askBatch(tabId, args, sendResponse) {
  const items = Array.isArray(args && args.items) ? args.items.slice(0, 64) : [];
  if (!items.length) {
    sendResponse({ success: false, error: 'no items' });
    return;
  }
  if (!hubSend) {
    sendResponse({ success: false, error: 'translation service is not connected' });
    return;
  }
  const reqId = `lc-${tabId}-${++batchSeq}`;
  settleLater(batchWaits, reqId, sendResponse, 30000);
  hubSend({
    type: 'translate_request',
    id: reqId,
    tabId,
    items: items.map((t, i) => ({ tid: String(i), text: String(t).slice(0, 2000) })),
  });
}

async function loadSources() {
  if (sources) return sources;
  const [i18n, core, engine] = await Promise.all([
    fetch(chrome.runtime.getURL(I18N_URL)).then((r) => r.text()),
    fetch(chrome.runtime.getURL(CORE_URL)).then((r) => r.text()),
    fetch(chrome.runtime.getURL(ENGINE_URL)).then((r) => r.text()),
  ]);
  // The core ships ES exports for node --test; the page evaluate is a classic
  // script, so they are stripped here before concatenation.
  const coreClassic = core.replace(/^export\s+/gm, '');
  sources = i18n + '\n' + coreClassic + '\n' + engine;
  return sources;
}

// Runtime.evaluate without the action overlay flash — applyBatch runs on every
// provider reply and flashing per paragraph is noise, not signal.
async function evalRaw(tabId, expression) {
  const res = await cdp.sendCommand(tabId, 'Runtime.evaluate', {
    expression: String(expression),
    returnByValue: true,
    awaitPromise: true,
  });
  if (res.exceptionDetails) {
    const d = res.exceptionDetails;
    throw new Error(
      (d.exception && (d.exception.description || d.exception.value)) || d.text || 'evaluate failed'
    );
  }
  return res.result ? res.result.value : undefined;
}

async function ensureEngine(tabId) {
  if (!boundTabs.has(tabId)) {
    await cdp.sendCommand(tabId, 'Runtime.enable').catch((err) => {
      console.warn('[agentbrowser] Runtime.enable for translate failed', err);
    });
    await cdp.sendCommand(tabId, 'Runtime.addBinding', { name: BINDING }).catch((err) => {
      console.warn('[agentbrowser] addBinding failed', err);
      throw new Error('translate binding failed: ' + ((err && err.message) || err));
    });
    boundTabs.add(tabId);
  }
  // The core file's top-level consts persist for the document's lifetime, so a
  // second evaluate throws "already declared" — probe before re-injecting.
  const probe = await evalRaw(tabId, '!!window.__abTranslate');
  if (probe === true) return;
  const src = await loadSources();
  await evalRaw(tabId, src + '\nwindow.__abTranslate && __abTranslate.status()');
}

function session(tabId) {
  let s = sessions.get(tabId);
  if (!s) {
    s = { cfg: null, running: false, startPromise: null };
    sessions.set(tabId, s);
  }
  return s;
}

export async function loadPrefs() {
  try {
    const got = await chrome.storage.local.get(STORAGE_KEY);
    return (got && got[STORAGE_KEY]) || {};
  } catch (err) {
    console.warn('[agentbrowser] translate prefs load failed', err);
    return {};
  }
}

// tool_call: page_translate — start (or reconfigure+resume) the pipeline.
export async function start(tabId, cfg) {
  const s = session(tabId);
  s.cfg = { ...(s.cfg || {}), ...(await loadPrefs()), ...(cfg || {}) };
  if (s.startPromise) return s.startPromise;
  s.startPromise = (async () => {
    await ensureEngine(tabId);
    const r = await evalRaw(
      tabId,
      `__abTranslate && __abTranslate.start(${JSON.stringify(s.cfg)})`
    );
    s.running = true;
    return r || { paragraphs: 0 };
  })();
  try {
    return await s.startPromise;
  } finally {
    s.startPromise = null;
  }
}

// tool_call: page_translate_stop.
export async function stop(tabId) {
  const s = sessions.get(tabId);
  if (!s || !s.running) return { stopped: false };
  s.running = false;
  try {
    await evalRaw(tabId, '__abTranslate && __abTranslate.stop()');
  } catch (err) {
    console.warn('[agentbrowser] translate stop eval failed', err);
  }
  sessions.delete(tabId);
  return { stopped: true };
}

// tool_call: translate_para — force one paragraph through the pipeline.
export async function translatePara(tabId, tid) {
  const s = sessions.get(tabId);
  if (!s || !s.running) {
    throw new Error('translation engine not running on this tab — call page_translate first');
  }
  return evalRaw(tabId, `__abTranslate.translatePara(${Number(tid)})`);
}

// tool_call: translate_status.
export async function status(tabId) {
  const s = sessions.get(tabId);
  if (!s || !s.running) return { active: false };
  try {
    return await evalRaw(tabId, '__abTranslate.status()');
  } catch (err) {
    console.warn('[agentbrowser] translate status eval failed', err);
    return { active: false };
  }
}

// Runtime.bindingCalled: the engine's outbound channel. Payload is a JSON
// string — parse failures are logged and dropped, never fatal.
export function onBindingCalled(tabId, payload) {
  let msg;
  try {
    msg = JSON.parse(String(payload || ''));
  } catch (err) {
    console.warn('[agentbrowser] translate bus payload not JSON', err);
    return;
  }
  const s = sessions.get(tabId);
  if (!s) return;
  if (msg.kind === 'batch') {
    if (!hubSend) return;
    const reqId = `tr-${tabId}-${msg.req}`;
    pendingReqs.set(reqId, tabId);
    hubSend({
      type: 'translate_request',
      id: reqId,
      tabId,
      items: Array.isArray(msg.items) ? msg.items : [],
      targetLang: s.cfg && s.cfg.targetLang,
      context: msg.ctx || {},
    });
  } else if (msg.kind === 'word') {
    if (!hubSend) return;
    const reqId = `tw-${tabId}-${msg.tid}-${Date.now()}`;
    pendingReqs.set(reqId, tabId);
    hubSend({
      type: 'translate_request',
      id: reqId,
      tabId,
      word: true,
      items: [{ tid: msg.tid, text: String(msg.text || '') }],
      targetLang: s.cfg && s.cfg.targetLang,
    });
  } else if (msg.kind === 'progress') {
    if (panelPost) {
      panelPost({
        type: 'translate_progress',
        tabId,
        total: msg.total,
        done: msg.done,
        translating: msg.translating,
      });
    }
  } else if (msg.kind === 'error') {
    console.warn('[agentbrowser] translate engine error:', msg.error);
  }
}

// translate_result from the hub — apply into the page engine. Batch ids are
// "tr-<tab>-<engine-req>"; word lookups are "tw-<tab>-<tid>-<ts>".
export function onResult(msg) {
  const id = String((msg && msg.id) || '');
  if (id.startsWith('ts-')) {
    const settle = askWaits.get(id);
    askWaits.delete(id);
    if (!settle) return true;
    if (msg.error) {
      settle({ success: false, error: String(msg.error) });
      return true;
    }
    const results = msg.results || {};
    const text = results['0'] || Object.values(results)[0] || '';
    if (text === '{{NO_TRANSLATION_NEEDED}}') settle({ success: false, error: 'text is already in the target language' });
    else if (!text) settle({ success: false, error: 'provider returned nothing' });
    else settle({ success: true, text });
    return true;
  }
  if (id.startsWith('lc-')) {
    const settle = batchWaits.get(id);
    batchWaits.delete(id);
    if (settle) {
      if (msg.error) settle({ success: false, error: String(msg.error) });
      else settle({ success: true, results: msg.results || {} });
    }
    return true;
  }
  const tabId = pendingReqs.get(msg.id);
  pendingReqs.delete(msg.id);
  const s = sessions.get(tabId);
  if (tabId == null || !s || !s.running) return false;
  if (msg.error) {
    console.warn('[agentbrowser] translate request failed:', msg.error);
    if (panelPost) {
      panelPost({ type: 'translate_progress', tabId, error: String(msg.error) });
    }
    return true;
  }
  const results = msg.results || {};
  const expr = id.startsWith('tw-')
    ? (() => {
        const [tid, text] = Object.entries(results)[0] || [];
        return tid
          ? `__abTranslate && __abTranslate.applyWord(${Number(tid)}, ${JSON.stringify(text || '')})`
          : null;
      })()
    : `__abTranslate && __abTranslate.applyBatch(${Number(id.split('-').pop()) || 0}, ${JSON.stringify(results)})`;
  if (!expr) return true;
  evalRaw(tabId, expr).catch((err) => {
    console.warn('[agentbrowser] translate apply failed', err);
  });
  return true;
}

// Background lifecycle hook: disabling the translate plugin stops live page
// engines immediately instead of letting them fail whenever the next batch
// reaches the hub. Stored prefs remain intact for the next enable.
export function onPluginState(state) {
  if (!state || state.id !== 'translate' || state.enabled) return;
  for (const tabId of [...sessions.keys()]) {
    stop(tabId).catch((err) => {
      console.warn('[agentbrowser] translate disable cleanup failed', err);
    });
  }
  for (const [reqId, tabId] of [...pendingReqs.entries()]) {
    if (!sessions.has(tabId)) pendingReqs.delete(reqId);
  }
}

// The page engine dies on navigation; a running session re-arms itself.
export function onTabUpdated(tabId, info) {
  const s = sessions.get(tabId);
  if (!s || !s.running || !info || info.status !== 'complete') return;
  boundTabs.delete(tabId); // new document: binding must be re-installed
  start(tabId, s.cfg).catch((err) => {
    console.warn('[agentbrowser] translate re-start after navigation failed', err);
    s.running = false;
  });
}

export function onTabRemoved(tabId) {
  sessions.delete(tabId);
  boundTabs.delete(tabId);
}

chrome.debugger.onEvent.addListener((source, method, params) => {
  if (!source || source.tabId == null || !params) return;
  if (method !== 'Runtime.bindingCalled' || params.name !== BINDING) return;
  onBindingCalled(source.tabId, params.payload);
});

chrome.tabs.onUpdated.addListener((tabId, info) => onTabUpdated(tabId, info));
chrome.tabs.onRemoved.addListener((tabId) => onTabRemoved(tabId));
