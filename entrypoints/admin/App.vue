<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import {
  Activity, Cpu, Database, FileJson, Globe, KeyRound, LayoutGrid, Monitor,
  NotebookText, Puzzle, Settings, Languages,
} from '@lucide/vue';
import { t, languageOverride, setLanguageOverride, localizedData } from '../../shared/i18n';

type AnyObj = Record<string, any>;

const VIEWS: Record<string, AnyObj> = {
  overview: { g: 'monitor', t: 'adm.view.overview', icon: LayoutGrid },
  browsers: { g: 'monitor', t: 'adm.view.browsers', s: 'adm.sub.browsers', icon: Monitor },
  backend: { g: 'configure', t: 'adm.view.backend', s: 'adm.sub.backend', icon: Cpu },
  keys: { g: 'configure', t: 'adm.view.keys', s: 'adm.sub.keys', icon: KeyRound },
  plugins: { g: 'configure', t: 'adm.view.plugins', s: 'adm.sub.plugins', icon: Puzzle },
  translation: { g: 'configure', t: 'adm.view.translation', s: 'adm.sub.translation', icon: Languages },
  remote: { g: 'configure', t: 'adm.view.remote', s: 'adm.sub.remote', icon: Globe },
  notes: { g: 'data', t: 'adm.view.notes', s: 'adm.sub.notes', icon: NotebookText },
  config: { g: 'data', t: 'adm.view.config', s: 'adm.sub.config', icon: FileJson },
};
const GROUPS = [
  { id: 'monitor', label: 'adm.monitor', first: 'overview', icon: Activity },
  { id: 'configure', label: 'adm.configure', first: 'backend', icon: Settings },
  { id: 'data', label: 'adm.data', first: 'notes', icon: Database },
];
const MARK_COLORS: AnyObj = { yellow: '#ffdb3c', green: '#8ce99a', blue: '#74c0fc', pink: '#faa2c1', purple: '#b197fc' };

const state = ref<AnyObj | null>(null);
const view = ref('overview');
const toastText = ref('');
const notes = ref<AnyObj>({ notes: [], tags: [], stats: {}, marks: [] });
const nq = ref('');
const nTagFilter = ref('');
const openNoteId = ref('');
const openNote = ref<AnyObj | null>(null);
const promptOpen = reactive<Record<string, boolean>>({});
const keyInputs = reactive<Record<string, string>>({});
const backend = reactive({ adapter: '', model: '' });
const tr = reactive({ provider: 'auto', model: '', targetLang: 'zh', mode: 'bilingual', wordHover: false });
const remote = reactive({ enabled: false, port: 9011, host: '', allowTools: '', allowPlugins: '' });
const rawConfig = ref('');
let toastTimer: ReturnType<typeof setTimeout> | undefined;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let timer: ReturnType<typeof setInterval> | undefined;

async function api(path: string, body?: AnyObj) {
  const r = await fetch('/admin/api/' + path, body === undefined ? {} : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  return r.json();
}
function toast(m: string) {
  toastText.value = m;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastText.value = ''; }, 1800);
}
// navigation spec: the URL hash is the single source of truth.
// every menu click writes the hash (a real history entry, so back/forward work),
// rendering is driven purely by hashchange, and deep links restore full state.
function parseHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  const v = parts[0] || 'overview';
  return { view: VIEWS[v] ? v : 'overview', param: parts.slice(1).join('/') };
}
function applyHash() {
  const r = parseHash();
  view.value = r.view;
  if (r.view === 'notes' && r.param) void openNoteDeep(decodeURIComponent(r.param));
  else { openNoteId.value = ''; openNote.value = null; }
}
function csv(s: string) { return s.split(',').map((x) => x.trim()).filter(Boolean); }
function modelValue(m: any) { return typeof m === 'string' ? m : (m.id ?? m.name ?? ''); }
function modelLabel(m: any) { return typeof m === 'string' ? m : (m.label ?? m.id ?? m.name ?? ''); }
function pluginCustom(p: AnyObj) { return !!((state.value?.config?.plugins || {})[p.id] || {}).ui; }
function enabledPlugins() { return (state.value?.plugins || []).filter((p: AnyObj) => p.enabled).length; }
function heroText() {
  if (!state.value) return t('adm.connecting');
  return t('adm.hero', { adapter: state.value.config?.adapter || '?', on: enabledPlugins(), total: (state.value.plugins || []).length });
}
const currentView = computed(() => VIEWS[view.value] || VIEWS.overview);
const viewTitle = computed(() => t(currentView.value!.t));
const viewSub = computed(() => view.value === 'overview' ? heroText() : t(currentView.value!.s));
const pageHost = location.host;
const browserStatus = computed(() => {
  const n = (state.value?.browsers || []).length;
  if (!n) return t('adm.hubNoBrowsers');
  return t(n === 1 ? 'adm.browsersOne' : 'adm.browsersMany', { n });
});
const overviewTiles = computed(() => state.value ? [
  [(state.value.browsers || []).length, t('adm.tileBrowsers')],
  [state.value.config?.adapter || '—', t('adm.tileAdapter'), true],
  [state.value.config?.model || 'default', t('adm.tileModel'), true],
  [`${enabledPlugins()}/${(state.value.plugins || []).length}`, t('adm.tilePlugins')],
  [state.value.translateProvider || '—', t('adm.tileTranslate'), true],
  [state.value.remote?.running ? t('adm.running') : t('adm.off'), t('adm.tileRemote'), true],
] : []);
const runtimeRows = computed(() => {
  if (!state.value) return [];
  const r = state.value.remote || {};
  return [
    [t('adm.r.hubEndpoint'), 'ws://' + location.host],
    [t('adm.r.protocol'), 'v' + (state.value.version || '?')],
    [t('adm.r.defaultAdapter'), `${state.value.config?.adapter || '?'} · ${state.value.config?.model || 'default'}`],
    [t('adm.r.remoteRelay'), r.running ? `ws://${r.host}:${r.port}` : (r.enabled ? t('adm.enabledNotRunning') : t('adm.off'))],
  ];
});
const models = computed(() => {
  const a = (state.value?.adapters || []).find((x: AnyObj) => x.name === backend.adapter);
  return a?.models || [];
});
const noteStats = computed(() => notes.value.stats || {});
const colorBars = computed(() => {
  const s = noteStats.value;
  if (!s.colorCounts || !s.marks) return [];
  return Object.entries(MARK_COLORS)
    .map(([color, hex]) => ({ color, hex, width: ((s.colorCounts[color] || 0) / s.marks) * 100 }))
    .filter((x) => x.width > 0);
});

function syncForms() {
  const s = state.value;
  if (!s) return;
  backend.adapter = s.config?.adapter || '';
  const a = (s.adapters || []).find((x: AnyObj) => x.name === backend.adapter);
  backend.model = s.config?.model || a?.defaultModel || '';
  const t = s.translate || {};
  Object.assign(tr, {
    provider: t.provider || 'auto', model: t.model || '', targetLang: t.targetLang || 'zh',
    mode: t.mode || 'bilingual', wordHover: !!t.wordHover,
  });
  const r = s.remote || {};
  const cfg = s.config?.remote || {};
  Object.assign(remote, {
    enabled: !!r.enabled, port: cfg.port || r.port || 9011, host: cfg.host || '',
    allowTools: (r.allowTools || []).join(', '), allowPlugins: (r.allowPlugins || []).join(', '),
  });
  rawConfig.value = JSON.stringify(s.config, null, 2);
}
async function loadNotes() {
  const q = new URLSearchParams();
  q.set('marks', '1');
  if (nTagFilter.value) q.set('tag', nTagFilter.value);
  if (nq.value) q.set('q', nq.value);
  const r = await api('notes?' + q.toString());
  if (!r.error) notes.value = r;
}
let langSynced = false;
async function refresh() {
  state.value = await api('state');
  if (!langSynced && state.value?.uiLanguage && !localStorage.getItem('uiLanguage')) {
    langSynced = true;
    setLanguageOverride(state.value.uiLanguage);
    // following the extension must not pin the console: only an explicit
    // click on the segment control may persist a console-local override
    localStorage.removeItem('uiLanguage');
  }
  syncForms();
  await loadNotes();
}
async function openNoteDeep(id: string) {
  if (openNoteId.value === id && openNote.value) return;
  const r = await api('notes?id=' + encodeURIComponent(id));
  if (r.error) { toast(r.error); location.hash = '#/notes'; return; }
  openNoteId.value = id;
  openNote.value = r.note;
}
function noteLink(id: string) {
  return openNoteId.value === id ? '#/notes' : '#/notes/' + encodeURIComponent(id);
}
async function deleteNote(id: string) {
  const r = await api('notes', { op: 'delete', id });
  toast(r.error || t('adm.deleted'));
  location.hash = '#/notes';
  await loadNotes();
}
async function saveBackend() {
  const r = await api('config', { adapter: backend.adapter, model: backend.model });
  toast(r.error || t('adm.saved')); await refresh();
}
async function saveKey(provider: string) {
  const r = await api('key', { provider, key: keyInputs[provider] || '' });
  toast(r.error || t('adm.saved')); keyInputs[provider] = ''; await refresh();
}
async function clearKey(provider: string) {
  const r = await api('key', { provider, key: null });
  toast(r.error || t('adm.cleared')); await refresh();
}
async function togglePlugin(p: AnyObj, enabled: boolean) {
  const r = await api('plugin', { id: p.id, enabled });
  toast(r.error || t(enabled ? 'adm.enabledToast' : 'adm.disabledToast')); await refresh();
}
async function savePalette(p: AnyObj, name: string, value: string) {
  const r = await api('plugin_ui', { id: p.id, ui: { palette: { [name]: value } } });
  toast(r.error || 'saved'); await refresh();
}
async function resetPalette(p: AnyObj) {
  const r = await api('plugin_ui', { id: p.id, uiReset: true });
  toast(r.error || t('adm.resetDone')); await refresh();
}
async function saveTranslate() {
  const r = await api('translate', {
    provider: tr.provider, model: tr.model || undefined, targetLang: tr.targetLang,
    mode: tr.mode, wordHover: tr.wordHover,
  });
  toast(r.error || t('adm.saved')); await refresh();
}
async function saveRemote() {
  const r = await api('remote', {
    enabled: remote.enabled, port: Number(remote.port) || 9011, host: remote.host.trim() || 'auto',
    allowTools: csv(remote.allowTools), allowPlugins: csv(remote.allowPlugins),
  });
  toast(r.error || t(r.remote?.running ? 'adm.relayRunning' : 'adm.saved')); await refresh();
}
async function rotateToken() {
  const r = await api('remote', { regenerateToken: true });
  toast(r.error || t('adm.tokenRotated')); await refresh();
}
async function saveRawConfig() {
  let parsed;
  try { parsed = JSON.parse(rawConfig.value); } catch { toast(t('adm.invalidJson')); return; }
  const r = await api('config', parsed);
  toast(r.error || t('adm.saved')); await refresh();
}
function toggleTag(tag: string) {
  nTagFilter.value = nTagFilter.value === tag ? '' : tag;
  loadNotes();
}
function noteText(n: AnyObj) {
  return `# ${n.title}\n${n.url}\ntags: ${(n.tags || []).join(', ')}\n\n${n.content || '(empty)'}` +
    ((n.quotes || []).length ? `\n\n## quotes\n${n.quotes.map((q: AnyObj) => `> ${q.text}`).join('\n')}` : '');
}

watch(nq, () => { clearTimeout(searchTimer); searchTimer = setTimeout(loadNotes, 300); });
watch(() => backend.adapter, () => {
  if (!models.value.length) backend.model = '';
});
onMounted(() => {
  if (!location.hash) history.replaceState(null, '', '#/overview');
  applyHash();
  window.addEventListener('hashchange', applyHash);
  refresh();
  timer = setInterval(refresh, 15000);
});
onUnmounted(() => { window.removeEventListener('hashchange', applyHash); clearInterval(timer); });
</script>

<template>
  <div class="shell">
    <aside class="side">
      <div class="brand"><img :src="'/admin/logo.png'" alt=""><div>Myna <span>Console</span></div></div>
      <nav class="nav">
        <div v-for="g in GROUPS" :key="g.id" class="ng">
          <div class="gh">{{ t(g.label) }}</div>
          <a v-for="(v,id) in Object.fromEntries(Object.entries(VIEWS).filter(([,x])=>x.g===g.id))" :key="id" class="ni" :class="{on: view===id}" :href="'#/'+id">
            <component :is="v.icon" :size="15" />{{ t(v.t) }}
          </a>
        </div>
      </nav>
      <div class="sidemid">
        <div class="sm-sec"><div class="gh">{{ t('adm.now') }}</div><div id="sm-now">
          <template v-if="state?.browsers?.length"><a v-for="b in state.browsers" :key="b.name" class="sm-item" href="#/browsers" :title="b.name"><span class="d"></span><span class="lbl">{{ b.name }}</span></a></template>
          <div class="sm-empty">{{ t('adm.noBrowsers') }}</div>
        </div></div>
        <div class="sm-sec"><div class="gh">{{ t('adm.recentNotes') }}</div><div id="sm-notes">
          <template v-if="notes.notes?.length"><a v-for="n in notes.notes.slice(0,4)" :key="n.id" class="sm-item" :href="'#/notes/'+encodeURIComponent(n.id)" :title="n.title"><span class="lbl">{{ n.title || t('adm.untitled') }}</span></a></template>
          <div v-else class="sm-empty">{{ t('adm.noNotes') }}</div>
        </div></div>
      </div>
      <div class="sidefoot">
        <div class="langseg" role="radiogroup" :aria-label="t('adm.language')">
          <button v-for="opt in [['auto', t('panel.languageAuto')], ['en', 'EN'], ['zh', '中文']]" :key="opt[0]" type="button"
            :class="{ active: languageOverride() === opt[0] || (opt[0] === 'auto' && !['en', 'zh'].includes(languageOverride())) }"
            @click="setLanguageOverride(opt[0])">{{ opt[1] }}</button>
        </div>
        <span class="sf-status" :class="{on: state?.browsers?.length}"><span class="d"></span><span>{{ browserStatus }}</span></span>
        <span class="sf-meta">{{ pageHost }}</span>
        <span class="sf-meta">{{ t('adm.protocolV', { v: state?.version || '?' }) }}<template v-if="state?.browsers?.find((b:any)=>b.version)"> · {{ t('adm.extV', { v: state.browsers.find((b:any)=>b.version).version }) }}</template></span>
      </div>
    </aside>

    <main class="main"><div class="mwrap" :key="view">
      <header class="pagehead"><h1>{{ viewTitle }}</h1><div class="sub">{{ viewSub }}</div></header>

      <section v-if="view==='overview'" class="view on" :key="view">
        <div class="tiles"><div v-for="t in overviewTiles" :key="String(t[1])" class="tile"><b :class="{long:t[2]}">{{ t[0] }}</b><span>{{ t[1] }}</span></div></div>
        <div class="card"><div class="chead"><div class="ic"><Activity :size="17" /></div><div class="t">{{ t('adm.runtime') }}</div></div><div class="cbody">
          <div v-for="r in runtimeRows" :key="String(r[0])" class="krow"><span class="k">{{ r[0] }}</span><span class="v">{{ r[1] }}</span></div>
        </div></div>
      </section>

      <section v-if="view==='browsers'" class="view on" :key="view"><div class="card">
        <div class="chead"><div class="ic"><Monitor :size="17" /></div><div class="t">{{ t('adm.view.browsers') }}</div><div class="h">{{ state?.browsers?.length ? t('adm.onlineCount', { n: state.browsers.length }) : t('adm.none') }}</div></div>
        <div class="cbody"><span v-if="!state?.browsers?.length" class="sub">{{ t('adm.browsersEmpty') }}</span>
          <span v-for="b in state?.browsers || []" :key="b.name" class="bchip" :class="{primary:b.default}"><span class="d"></span>{{ b.name }}<span v-if="b.default" class="prim">{{ t('adm.primary') }}</span></span>
        </div>
      </div></section>

      <section v-if="view==='backend'" class="view on" :key="view"><div class="card">
        <div class="chead"><div class="ic"><Cpu :size="17" /></div><div class="t">{{ t('adm.view.backend') }}</div><div class="h">{{ t('adm.nextSession') }}</div></div>
        <div class="cbody"><div class="row">
          <label>{{ t('adm.adapter') }}</label><select v-model="backend.adapter"><option v-for="a in state?.adapters || []" :key="a.name" :value="a.name">{{ a.label }}{{ a.ready===false ? ' (' + t('adm.notReady') + ')' : '' }}</option></select>
          <label>{{ t('adm.model') }}</label><select v-model="backend.model"><option v-for="m in models" :key="modelValue(m)" :value="modelValue(m)">{{ modelLabel(m) }}</option><option v-if="!models.length" value=""></option></select>
          <button @click="saveBackend">{{ t('adm.save') }}</button>
        </div><div style="margin-top:12px">
          <div v-for="a in state?.adapters || []" :key="a.name" class="adrow"><span class="n">{{ a.name }}</span><span class="l">{{ a.label }}</span><span class="st">{{ a.ready===false ? t('adm.notReady') : a.keyConfigured ? t('adm.keySet') : '' }}</span></div>
        </div></div>
      </div></section>

      <section v-if="view==='keys'" class="view on" :key="view"><div class="card">
        <div class="chead"><div class="ic"><KeyRound :size="17" /></div><div class="t">{{ t('adm.view.keys') }}</div><div class="h">{{ t('adm.keysHint') }}</div></div>
        <div class="cbody keylist">
          <div v-for="(configured,p) in state?.keys || {}" :key="p" class="keyrow">
            <span class="kname">{{ p }}</span>
            <span class="pill" :class="configured?'on':'bad'">{{ configured ? t('adm.configured') : t('adm.missing') }}</span>
            <input v-model="keyInputs[p]" type="password" :placeholder="configured ? t('adm.replaceKey') : t('adm.pasteKey')">
            <button @click="saveKey(String(p))">{{ t('adm.save') }}</button>
            <button class="ghost" @click="clearKey(String(p))">{{ t('adm.clear') }}</button>
          </div>
        </div>
      </div></section>

      <section v-if="view==='plugins'" class="view on" :key="view"><div class="card">
        <div class="chead"><div class="ic"><Puzzle :size="17" /></div><div class="t">{{ t('adm.view.plugins') }}</div><div class="h">{{ t('adm.enabledOf', { on: enabledPlugins(), total: state?.plugins?.length || 0 }) }}</div></div>
        <div class="cdesc">{{ t('adm.sub.plugins') }}</div><div class="cbody">
          <div v-for="p in state?.plugins || []" :key="p.id" class="plug"><div>
            <div class="pname">{{ localizedData(p.zh?.name, p.name) }} <span class="pmeta">v{{ p.version }}{{ p.builtin ? ' · ' + t('adm.builtin') : '' }}</span></div>
            <div class="pdesc">{{ localizedData(p.zh?.description, p.description) }}</div><div class="ptools">{{ (p.tools || []).join(', ') || t('adm.noTools') }}</div>
            <div v-if="p.ui?.palette && Object.keys(p.ui.palette).length" class="ppal">
              <label v-for="(hex,name) in p.ui.palette" :key="name" class="psw" :title="`${localizedData(p.zh?.paletteNames?.[name], p.ui.paletteNames?.[name] || name)} · ${hex}`"><input type="color" :value="/^#[0-9a-f]{6}$/i.test(hex)?hex:'#000000'" @change="savePalette(p,String(name),($event.target as HTMLInputElement).value)">{{ localizedData(p.zh?.paletteNames?.[name], p.ui.paletteNames?.[name] || name) }}</label>
              <template v-if="pluginCustom(p)"><span class="pcustom">{{ t('adm.custom') }}</span><button class="preset" @click="resetPalette(p)">{{ t('adm.reset') }}</button></template>
            </div>
            <pre v-if="promptOpen[p.id]" class="pview">{{ p.prompt || t('adm.noPrompt') }}</pre>
          </div><div class="ctl">
            <button class="link" @click="promptOpen[p.id]=!promptOpen[p.id]">{{ t('adm.prompt') }}</button>
            <label class="sw"><input type="checkbox" :checked="!!p.enabled" @change="togglePlugin(p,($event.target as HTMLInputElement).checked)"><span class="tr"></span></label>
          </div></div>
        </div>
      </div></section>

      <section v-if="view==='translation'" class="view on" :key="view"><div class="card">
        <div class="chead"><div class="ic"><Languages :size="17" /></div><div class="t">{{ t('adm.view.translation') }}</div><div class="h">{{ t('adm.activeProvider', { provider: state?.translateProvider || '?' }) }}</div></div>
        <div class="cbody"><div class="row">
          <label>{{ t('adm.provider') }}</label><select v-model="tr.provider"><option>auto</option><option>openai</option><option>anthropic</option><option>deepl</option><option>microsoft</option><option>free</option></select>
          <label>{{ t('adm.model') }}</label><input v-model="tr.model" type="text" :placeholder="t('adm.providerDefault')">
          <label>{{ t('adm.target') }}</label><input v-model="tr.targetLang" type="text" style="width:70px">
          <label>{{ t('adm.mode') }}</label><select v-model="tr.mode"><option>bilingual</option><option>card</option><option>dim</option><option>replace</option><option>ondemand</option></select>
          <label><input v-model="tr.wordHover" type="checkbox"> {{ t('adm.wordHover') }}</label><button @click="saveTranslate">{{ t('adm.save') }}</button>
        </div></div>
      </div></section>

      <section v-if="view==='remote'" class="view on" :key="view"><div class="card">
        <div class="chead"><div class="ic"><Globe :size="17" /></div><div class="t">{{ t('adm.view.remote') }}</div><div class="h">{{ state?.remote?.running ? `ws://${state.remote.host}:${state.remote.port}` : state?.remote?.enabled ? t('adm.enabledNotRunning') : t('adm.off') }}</div></div>
        <div class="cdesc">{{ t('adm.remoteDesc') }}</div>
        <div class="cbody"><div class="row">
          <label><input v-model="remote.enabled" type="checkbox"> {{ t('adm.enabled') }}</label><label>{{ t('adm.port') }}</label><input v-model="remote.port" type="text" style="width:60px"><label>{{ t('adm.host') }}</label><input v-model="remote.host" type="text" :placeholder="t('adm.autoHost')" style="width:150px"><button @click="saveRemote">{{ t('adm.save') }}</button><button class="ghost" @click="rotateToken">{{ t('adm.rotateToken') }}</button>
        </div><div class="kvrow"><label>allowTools</label><input v-model="remote.allowTools" type="text" :placeholder="t('adm.toolsPh')"></div>
        <div class="kvrow"><label>allowPlugins</label><input v-model="remote.allowPlugins" type="text" :placeholder="t('adm.pluginsPh')"></div>
        <div style="margin-top:10px;font-family:monospace;font-size:11.5px;word-break:break-all">{{ state?.remote?.tokenSet ? t('adm.clientsUse') + ` ws://${state.remote.host || '<tailscale ip>'}:${remote.port || 9011}/?token=${state.remote.token}` : t('adm.tokenGen') }}</div></div>
      </div></section>

      <section v-if="view==='notes'" class="view on" :key="view"><div class="card">
        <div class="chead"><div class="ic"><NotebookText :size="17" /></div><div class="t">{{ t('adm.view.notes') }}</div><div class="h">{{ t('adm.notesStats', { n: noteStats.notes||0, q: noteStats.quotes||0, t: noteStats.tags||0, m: noteStats.marks||0 }) }}</div></div>
        <div class="cdesc">{{ t('adm.sub.notes') }}</div><div class="cbody">
          <div class="row" style="margin-bottom:10px"><input v-model="nq" type="text" :placeholder="t('adm.searchNotes')" style="width:220px"><div><span v-for="t in notes.tags || []" :key="t.tag" class="ntag" :class="{on:nTagFilter===t.tag}" @click="toggleTag(t.tag)">#{{ t.tag }} {{ t.count }}</span></div></div>
          <div class="nstat"><div v-for="cell in [[noteStats.notes||0,'adm.statNotes'],[noteStats.marks||0,'adm.statMarks'],[noteStats.marksNoted||0,'adm.statAnnotated'],[noteStats.quotes||0,'adm.statQuotes'],[noteStats.tags||0,'adm.statTags'],[noteStats.assets||0,'adm.statAssets']]" :key="String(cell[1])" class="nsc"><b>{{ cell[0] }}</b><span>{{ t(String(cell[1])) }}</span></div><div v-if="colorBars.length" class="nbars" style="width:100%"><i v-for="b in colorBars" :key="b.color" :style="`width:${b.width}%;background:${b.hex}`"></i></div></div>
          <div v-if="notes.marks?.length"><table class="nmk"><tr><th>{{ t('adm.colColor') }}</th><th>{{ t('adm.colHighlight') }}</th><th>{{ t('adm.colPage') }}</th><th>{{ t('adm.colNote') }}</th><th>{{ t('adm.colTime') }}</th></tr><tr v-for="m in notes.marks.slice(0,200)" :key="m.id || m.ts+m.text"><td><span class="dot" :style="`background:${MARK_COLORS[m.color] || 'var(--ac-border)'}`"></span>{{ m.color }}</td><td><div class="mtxt">{{ m.text }}</div></td><td>{{ m.domain || '' }}</td><td :class="m.noted?'yes':'no'">{{ m.noted ? t('adm.annotated') : '—' }}</td><td>{{ new Date(m.ts).toLocaleDateString() }}</td></tr></table></div>
          <div class="ncards"><a v-for="n in notes.notes || []" :key="n.id" class="ncard" :class="{open: openNoteId===n.id}" :href="noteLink(n.id)"><div class="nt">{{ n.title || t('adm.untitled') }}</div><div class="ns">{{ n.domain || '' }} · {{ new Date(n.updated || n.created || 0).toLocaleDateString() }} · {{ t('adm.quotesCount', { n: n.quoteCount || 0 }) }}{{ n.markId ? ' · ' + t('adm.highlightedNote') : '' }}</div><div class="ns">{{ (n.tags || []).map((t:string)=>'#'+t).join(' ') }}</div></a><span v-if="!notes.notes?.length" class="sub">{{ t('adm.notesEmpty') }}</span></div>
          <div v-if="openNote"><div class="row" style="margin:10px 0"><a :href="'/admin/api/notes/export?id='+encodeURIComponent(openNoteId)"><button class="ghost">{{ t('adm.exportMd') }}</button></a><button class="ghost" @click="deleteNote(openNoteId)">{{ t('adm.delete') }}</button></div><pre>{{ noteText(openNote) }}</pre></div>
        </div>
      </div></section>

      <section v-if="view==='config'" class="view on" :key="view"><div class="card">
        <div class="chead"><div class="ic"><FileJson :size="17" /></div><div class="t">config.json</div><div class="h">{{ t('adm.configHint') }}</div></div>
        <div class="cbody"><textarea v-model="rawConfig" id="raw-config"></textarea><div class="row" style="margin-top:10px"><button @click="saveRawConfig">{{ t('adm.saveConfig') }}</button></div></div>
      </div></section>
    </div></main>
  </div>
  <div class="toast" :class="{show:!!toastText}">{{ toastText }}</div>
</template>
