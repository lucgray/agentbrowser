import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOOLS } from '../../server/hub/tools.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const file = path.join(dir, name);
    const st = statSync(file);
    if (st.isDirectory()) walk(file, out);
    else out.push(file);
  }
  return out;
}

function blankStringsAndComments(source) {
  let out = '';
  let state = 'code';
  let quote = '';
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    const n = source[i + 1];
    if (state === 'line') {
      if (c === '\n') { out += '\n'; state = 'code'; }
      else out += ' ';
      continue;
    }
    if (state === 'block') {
      if (c === '*' && n === '/') { out += '  '; i++; state = 'code'; }
      else out += c === '\n' ? '\n' : ' ';
      continue;
    }
    if (state === 'string') {
      if (c === '\\') { out += '  '; i++; continue; }
      if (c === quote) state = 'code';
      out += c === '\n' ? '\n' : ' ';
      continue;
    }
    if (c === '/' && n === '/') { out += '  '; i++; state = 'line'; continue; }
    if (c === '/' && n === '*') { out += '  '; i++; state = 'block'; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; state = 'string'; out += ' '; continue; }
    out += c;
  }
  return out;
}

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length;
}

test('production JavaScript and TypeScript have no empty catch blocks', () => {
  const files = [path.join(root, 'extension'), path.join(root, 'server'), path.join(root, 'entrypoints'), path.join(root, 'shared'), path.join(root, 'components'), path.join(root, 'composables'), path.join(root, 'lib')]
    .flatMap((dir) => walk(dir))
    .filter((file) => /\.(?:js|mjs|ts)$/.test(file));
  const failures = [];
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    const stripped = blankStringsAndComments(source);
    const re = /catch\s*(?:\([^)]*\))?\s*\{([^}]*)\}/g;
    for (const match of stripped.matchAll(re)) {
      const body = match[1].trim();
      if (body === '' || body === ';') {
        failures.push(`${path.relative(root, file)}:${lineOf(stripped, match.index)}`);
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('hub protocol version matches the latest documented protocol section', () => {
  const hub = readFileSync(path.join(root, 'server/hub/hub.mjs'), 'utf8');
  const protocol = readFileSync(path.join(root, 'PROTOCOL.md'), 'utf8');
  const version = hub.match(/const PROTOCOL_VERSION = "([^"]+)"/)?.[1];
  assert.ok(version, 'PROTOCOL_VERSION constant missing');
  const documented = [...protocol.matchAll(/^## protocol v(\d+\.\d+)\s*$/gm)].map((m) => m[1]);
  assert.ok(documented.length, 'no ## protocol vX.Y sections found');
  assert.equal(version, documented.at(-1));
});

test('every browser tool schema is named in the protocol reference', () => {
  const protocol = readFileSync(path.join(root, 'PROTOCOL.md'), 'utf8');
  const missing = TOOLS.map((tool) => tool.name).filter((name) => !protocol.includes(name));
  assert.deepEqual(missing, []);
});

test('UI color literals stay inside the explicit semantic-palette allowance', () => {
  // hex colors are permitted only for user-chosen categorical palettes, the
  // deliberate ink subtitle/float variants, browser-chrome badge color APIs,
  // token definitions, and icon assets.
  const allowance = new Map([
    ['extension/background/sw.js', 1],
    ['extension/content/annotation.js', 2],
    ['extension/content/float-theme.css', 16],
    ['extension/content/margin.js', 9],
    ['extension/content/notes.js', 7],
    ['entrypoints/content-shared/SelectionIsland.vue', 8],
    ['entrypoints/content-shared/content-ui.css', 8],
    ['entrypoints/admin/App.vue', 6],
    ['extension/icons/make-icons.mjs', 1],
    ['extension/page/subtitle-engine.js', 2],
    ['extension/ui/ac-tokens.css', 16],
    ['server/plugins/margin/plugin.json', 6],
    ['server/plugins/notes/plugin.json', 5],
  ]);
  const files = [path.join(root, 'extension'), path.join(root, 'server'), path.join(root, 'entrypoints'), path.join(root, 'shared'), path.join(root, 'components'), path.join(root, 'composables'), path.join(root, 'lib')]
    .flatMap((dir) => walk(dir))
    .filter((file) => /\.(?:js|mjs|ts|css|html|json|vue)$/.test(file));
  const failures = [];
  const hex = /#[0-9a-fA-F]{3,8}\b/g;
  for (const file of files) {
    const rel = path.relative(root, file).replaceAll(path.sep, '/');
    const count = (readFileSync(file, 'utf8').match(hex) || []).length;
    const max = allowance.get(rel) || 0;
    if (count > max) failures.push(`${rel}: ${count} hex literals, allowance ${max}`);
  }
  assert.deepEqual(failures, []);
});

test('UI copy stays out of source — no hardcoded Han outside the dictionary', () => {
  // User-visible strings live in extension/content/i18n.js. Exemptions: the
  // dictionary itself, the legacy panel (its I18N table is the translation
  // source of truth), brand/mascot proper nouns, language names in the
  // picker, and CJK regex character classes.
  const exempt = new Set([
    'extension/content/i18n.js',
    'extension/content/brand.js',
    'extension/brand.js',
    'extension/panel/sidepanel.js',
    'extension/panel/panel.js',
    'extension/page/translate-core.js',
  ]);
  const files = [path.join(root, 'extension'), path.join(root, 'entrypoints'), path.join(root, 'shared'), path.join(root, 'components')]
    .flatMap((dir) => walk(dir))
    .filter((file) => /\.(?:js|mjs|ts|vue)$/.test(file));
  const han = /[一-鿿]/;
  const failures = [];
  for (const file of files) {
    const rel = path.relative(root, file).replaceAll(path.sep, '/');
    if (exempt.has(rel)) continue;
    const lines = readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;
      if (!han.test(line)) return;
      // proper-noun mascot name and native language labels are not copy
      const stripped = line.replace(/小八/g, '').replace(/中文/g, '');
      if (han.test(stripped)) failures.push(`${rel}:${i + 1}`);
    });
  }
  assert.deepEqual(failures, []);
});


test('service worker consumes translation through the background service registry', () => {
  const sw = readFileSync(path.join(root, 'extension/background/sw.js'), 'utf8');
  const registry = readFileSync(path.join(root, 'extension/background/plugin-services.js'), 'utf8');
  const translation = readFileSync(path.join(root, 'extension/background/translation-service.js'), 'utf8');
  assert.equal(/import \* as translate from ['"]\.\/translate\.js['"]/.test(sw), false);
  assert.equal(/translate\.(?:start|stop|status|translatePara|onResult|wireHub|ask|askBatch)/.test(sw), false);
  assert.ok(sw.includes("getService('translate')"));
  assert.ok(sw.includes("cmd === 'service_call'"));
  assert.equal(/cmd === 'translate_ask'/.test(sw), false);
  assert.equal(/cmd === 'note_op'/.test(sw), false);
  assert.equal(/cmd === 'notes_state'/.test(sw), false);
  assert.equal(/cmd === 'analyze_ask'/.test(sw), false);
  assert.equal(/cmd === 'video_download'/.test(sw), false);
  assert.equal(/cmd === 'subtitle_fetch'/.test(sw), false);
  assert.equal(/cmd === 'learn_ask'/.test(sw), false);
  assert.equal(/cmd === 'page_ask'/.test(sw), false);
  assert.equal(/cmd === 'annotation_comment'/.test(sw), false);
  assert.ok(sw.includes("getService('ai')"));
  assert.ok(sw.includes("getService('media')"));
  assert.ok(sw.includes("getService('notes')"));
  assert.ok(registry.includes('registerService'));
  assert.ok(translation.includes("registerService('translate'"));
  const routedCommands = [...sw.matchAll(/cmd === '([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual([...new Set(routedCommands)], [
    'plugin_state',
    'record_error',
    'record_result',
    'record_started',
    'selection_ask',
    'selection_auto',
    'selection_clear',
    'selection_context_cache',
    'service_call',
    'video_ask',
    'ws_message',
    'ws_status',
  ]);
});


test('content scripts invoke background features through service_call', () => {
  for (const rel of ['entrypoints/content-shared/SelectionIsland.vue', 'entrypoints/content-shared/VideoAskIsland.vue']) {
    const source = readFileSync(path.join(root, rel), 'utf8');
    assert.equal(source.includes('cmd: "translate_ask"'), false, rel);
    assert.equal(source.includes('cmd: "analyze_ask"'), false, rel);
    assert.equal(source.includes('cmd: "note_op"'), false, rel);
    assert.equal(source.includes('kind: "cues_translate"'), false, rel);
    assert.equal(source.includes('cmd: "video_download"'), false, rel);
    assert.equal(source.includes('cmd: "subtitle_fetch"'), false, rel);
    assert.equal(source.includes('cmd: "learn_ask"'), false, rel);
    assert.equal(source.includes('cmd: "page_ask"'), false, rel);
  }
  const selection = readFileSync(path.join(root, 'entrypoints/content-shared/SelectionIsland.vue'), 'utf8');
  const videoAsk = readFileSync(path.join(root, 'entrypoints/content-shared/VideoAskIsland.vue'), 'utf8');
  assert.ok(selection.includes("serviceCall('translate', 'analyze'"));
  assert.ok(selection.includes("serviceCall('translate', 'ask'"));
  assert.ok(videoAsk.includes("serviceCall('translate', 'askBatch'"));
  assert.ok(videoAsk.includes("serviceCall('media'"));
  assert.ok(videoAsk.includes('learnAnalyze'));
  const margin = readFileSync(path.join(root, 'extension/content/margin.js'), 'utf8');
  const pluginBus = readFileSync(path.join(root, 'extension/content/plugin-bus.js'), 'utf8');
  assert.equal(margin.includes('cmd: "page_ask"'), false);
  assert.equal(pluginBus.includes('cmd: "page_ask"'), false);
  assert.ok(margin.includes('service: "ai"'));
  assert.ok(pluginBus.includes('service: "ai"'));
  const annotation = readFileSync(path.join(root, 'extension/content/annotation.js'), 'utf8');
  assert.equal(annotation.includes('cmd: "annotation_comment"'), false);
  assert.ok(annotation.includes('service: "ai"'));
  assert.ok(annotation.includes('op: "comment"'));
  const notes = readFileSync(path.join(root, 'extension/content/notes.js'), 'utf8');
  assert.equal(notes.includes('cmd: "note_op"'), false);
  assert.equal(notes.includes('cmd: "notes_state"'), false);
  assert.ok(notes.includes('service: "notes"'));
});


test('hub core consumes notes through the hub service registry', () => {
  const hub = readFileSync(path.join(root, 'server/hub/hub.mjs'), 'utf8');
  const registry = readFileSync(path.join(root, 'server/hub/plugin-services.mjs'), 'utf8');
  const notesService = readFileSync(path.join(root, 'server/hub/notes-service.mjs'), 'utf8');
  assert.equal(/import \* as notes from ['"]\.\/notes\.mjs['"]/.test(hub), false);
  assert.equal(/notes\.(?:listNotes|getNote|saveNote|readAsset)/.test(hub), false);
  assert.ok(hub.includes('getHubService("notes")'));
  assert.ok(registry.includes('registerHubService'));
  assert.ok(notesService.includes('registerHubService("notes"'));
});


test('hub core consumes translation through the hub service registry', () => {
  const hub = readFileSync(path.join(root, 'server/hub/hub.mjs'), 'utf8');
  const translationService = readFileSync(path.join(root, 'server/hub/translate-service.mjs'), 'utf8');
  assert.equal(/import \{ createTranslator \} from ['"]\.\/translate\.mjs['"]/.test(hub), false);
  assert.ok(hub.includes('getHubService("translate")'));
  assert.ok(translationService.includes('registerHubService("translate"'));
});

test('legacy selection and video UI entrypoints stay deleted', () => {
  for (const rel of ['extension/content/selection.js', 'extension/content/video-ask.js', 'server/hub/admin.html', 'extension/manifest.json']) {
    assert.equal(existsSync(path.join(root, rel)), false, `${rel} must not return`);
  }
  const content = readFileSync(path.join(root, 'entrypoints/content.ts'), 'utf8');
  assert.equal(content.includes('content/selection.js'), false);
  assert.equal(content.includes('content/video-ask.js'), false);
  const sw = readFileSync(path.join(root, 'extension/background/sw.js'), 'utf8');
  assert.ok(sw.includes("'content-scripts/selection.js'"));
  assert.ok(sw.includes("'content-scripts/video-ask.js'"));
  assert.equal(sw.includes("'content/selection.js'"), false);
  assert.equal(sw.includes("'content/video-ask.js'"), false);
});

test('content UI islands use the Vue component framework rather than legacy float DOM', () => {
  const selection = readFileSync(path.join(root, 'entrypoints/content-shared/SelectionIsland.vue'), 'utf8');
  const video = readFileSync(path.join(root, 'entrypoints/content-shared/VideoAskIsland.vue'), 'utf8');
  for (const [rel, source] of [['selection', selection], ['video', video]]) {
    assert.ok(source.includes("@/components/ui/button"), `${rel} must use shadcn-vue buttons`);
    assert.ok(source.includes("@/components/ai-elements/message"), `${rel} must render AI output through ai-elements-vue`);
    for (const legacyClass of ['ab-item', 'ab-menu-item', 'ab-sp-act', 'ab-learn-tab']) {
      assert.equal(source.includes(legacyClass), false, `${rel} must not recreate .${legacyClass}`);
    }
  }
  for (const rel of ['entrypoints/selection.content.ts', 'entrypoints/video-ask.content.ts']) {
    const source = readFileSync(path.join(root, rel), 'utf8');
    assert.ok(source.includes('content-ui.css'), `${rel} must use the content design system`);
    assert.equal(source.includes('float-theme.css'), false, `${rel} must not import the legacy float theme`);
  }
});
