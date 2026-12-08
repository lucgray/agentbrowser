// Regression specs distilled from bugs that actually shipped. Each test names
// the incident it prevents; do not weaken them without replacing the coverage.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const I18N = readFileSync(path.join(root, 'extension/content/i18n.js'), 'utf8');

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

function dictKeys(section) {
  const start = I18N.indexOf(`const ${section} = {`);
  assert.notEqual(start, -1, `const ${section} = { must exist in i18n.js`);
  const rest = I18N.slice(start);
  const end = rest.indexOf('\n  };');
  assert.notEqual(end, -1, `${section} block must close with '  };'`);
  const body = rest.slice(0, end);
  const keys = new Set();
  for (const m of body.matchAll(/^ {4}'([^']+)':/gm)) keys.add(m[1]);
  return keys;
}

const enKeys = dictKeys('EN');
const zhKeys = dictKeys('ZH');

test('en/zh dictionaries are perfectly symmetric — a missing key renders raw key text', () => {
  const onlyEn = [...enKeys].filter((k) => !zhKeys.has(k));
  const onlyZh = [...zhKeys].filter((k) => !enKeys.has(k));
  assert.deepEqual(onlyEn, [], `keys missing from zh: ${onlyEn.join(', ')}`);
  assert.deepEqual(onlyZh, [], `keys missing from en: ${onlyZh.join(', ')}`);
  assert.ok(enKeys.size > 100, 'dictionary sanity: should hold well over 100 keys');
});

test('every literal t() key used in UI sources exists in the dictionary', () => {
  const uiDirs = ['entrypoints', 'extension/content', 'extension/background', 'extension/page', 'shared'];
  const files = uiDirs.map((d) => path.join(root, d)).flatMap((dir) => walk(dir))
    .filter((f) => /\.(?:vue|ts|js)$/.test(f) && !f.includes('i18n'));
  const missing = [];
  for (const file of files) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/\bt\('([a-z][a-zA-Z0-9._]+)'/g)) {
      if (!enKeys.has(m[1])) missing.push(`${path.relative(root, file)}: '${m[1]}'`);
    }
  }
  assert.deepEqual(missing, [], `t() keys with no dictionary entry:\n${missing.join('\n')}`);
});

test('no bare void-read dependency tricks — minification strips them (shipped bug: computeds frozen in first-render language)', () => {
  for (const file of walk(path.join(root, 'shared')).concat(walk(path.join(root, 'entrypoints')))) {
    if (!/\.(?:ts|vue)$/.test(file)) continue;
    const src = readFileSync(file, 'utf8');
    assert.ok(
      !/void\s+ui(?:Lang|Override)\.value/.test(src),
      `${path.relative(root, file)}: 'void uiLang.value' is dead code after minification — pass the language as a real argument instead`,
    );
  }
});

test('the i18n wrapper passes language as a genuine argument via tIn', () => {
  const wrapper = readFileSync(path.join(root, 'shared/i18n.ts'), 'utf8');
  assert.ok(wrapper.includes('tIn'), 'shared/i18n.ts must use the runtime tIn(lang, …) path');
  assert.ok(/tIn\(uiLang\.value/.test(wrapper), 'uiLang.value must be a real call argument so minifiers cannot drop the dependency');
  const runtime = readFileSync(path.join(root, 'extension/content/i18n.js'), 'utf8');
  assert.ok(runtime.includes('tIn,'), 'runtime must export tIn');
});

test('wrapper hooks the runtime lazily — module evaluation order is not guaranteed', () => {
  const wrapper = readFileSync(path.join(root, 'shared/i18n.ts'), 'utf8');
  assert.ok(/function ensure\(/.test(wrapper), 'lazy ensure() hook required (shipped bug: listener never registered when wrapper loads first)');
});

test('admin navigation spec: hash is the single source of truth', () => {
  const app = readFileSync(path.join(root, 'entrypoints/admin/App.vue'), 'utf8');
  assert.ok(!app.includes('showView'), 'no imperative view switching — navigation writes the hash');
  // replaceState is allowed exactly once: seeding the default '#/overview' on first load
  const replaceCount = (app.match(/replaceState/g) || []).length;
  assert.ok(replaceCount <= 1, `replaceState may only seed the initial hash, found ${replaceCount}`);
  assert.ok(!/class="rail"/.test(app), 'the duplicate icon rail must not return — single sidebar navigation');
  assert.ok(!/@click\.prevent/.test(app), 'nav links are plain hash anchors — no click.prevent reimplementation');
  assert.ok(app.includes("'#/'+id"), 'menu items must build #/-prefixed hash links');
});

test('admin sidebar deep links — recent notes link into the note, not just the list (dead-click regression)', () => {
  const app = readFileSync(path.join(root, 'entrypoints/admin/App.vue'), 'utf8');
  assert.ok(
    app.includes("'#/notes/'+encodeURIComponent(n.id)"),
    'recent-notes items must deep-link to #/notes/<id>',
  );
});

test('keys view never returns to crammed table-cell layout', () => {
  const app = readFileSync(path.join(root, 'entrypoints/admin/App.vue'), 'utf8');
  assert.ok(app.includes('class="keyrow"'), 'provider rows must use the keyrow grid');
  assert.ok(!/width:170px/.test(app), 'no fixed-width input hacks in table cells');
});

test('language sync plumbing stays wired across the extension/hub/admin chain', () => {
  const sw = readFileSync(path.join(root, 'extension/background/sw.js'), 'utf8');
  assert.ok(sw.includes('uiLanguage'), 'sw.js hello must carry uiLanguage');
  assert.ok(sw.includes("'ui_language'") || sw.includes('type: \'ui_language\''), 'sw.js must push live ui_language messages');
  const hub = readFileSync(path.join(root, 'server/hub/hub.mjs'), 'utf8');
  assert.ok(hub.includes('lastUiLanguage'), 'hub must track uiLanguage');
  assert.ok(/uiLanguage:\s*lastUiLanguage/.test(hub), 'admin state must expose uiLanguage');
  const admin = readFileSync(path.join(root, 'entrypoints/admin/App.vue'), 'utf8');
  assert.ok(admin.includes('langSynced'), 'admin must adopt the extension language on first load');
});
