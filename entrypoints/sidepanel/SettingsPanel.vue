<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { XIcon, LanguagesIcon, PaintbrushIcon, TextCursorInputIcon, BookOpenTextIcon, ShieldCheckIcon, ExternalLinkIcon } from '@lucide/vue'
import { browser } from 'wxt/browser'
import { languageOverride, setLanguageOverride, t } from '../../shared/i18n'

defineEmits<{ close: [] }>()

// ---- storage-backed toggles: read once on mount, write through on change ----
const floatTheme = ref('ink')
const floatingAsk = ref(true)
const autoSelection = ref(true)
const spaceTranslate = ref(false)
const yieldForeign = ref(true)
const edgeHandle = ref(false)

const direct = ref<{ enabled: boolean, provider: string, apiKey: string, model: string, baseUrl: string }>({
  enabled: false, provider: 'anthropic', apiKey: '', model: '', baseUrl: '',
})
const directSaved = ref(false)

function storageSet(patch: Record<string, unknown>) {
  try { browser.storage.local.set(patch) } catch (err) { console.warn('[myna] settings write failed', err) }
}

onMounted(() => {
  try {
    browser.storage.local.get({
      floatTheme: 'ink',
      floatingAskEnabled: true,
      autoSelectionEnabled: true,
      abSpaceTranslate: false,
      abYieldForeign: true,
      notesEdgeHandle: false,
    }, (res: Record<string, any>) => {
      floatTheme.value = ['frost', 'ink', 'paper'].includes(res.floatTheme) ? res.floatTheme : 'ink'
      floatingAsk.value = res.floatingAskEnabled !== false
      autoSelection.value = res.autoSelectionEnabled !== false
      spaceTranslate.value = res.abSpaceTranslate === true
      yieldForeign.value = res.abYieldForeign !== false
      edgeHandle.value = res.notesEdgeHandle === true
    })
    browser.storage.local.get('abDirect', (res) => {
      const d = res?.abDirect as Record<string, unknown> | undefined
      if (d && typeof d === 'object') {
        direct.value = {
          enabled: d.enabled === true,
          provider: typeof d.provider === 'string' ? d.provider : 'anthropic',
          apiKey: typeof d.apiKey === 'string' ? d.apiKey : '',
          model: typeof d.model === 'string' ? d.model : '',
          baseUrl: typeof d.baseUrl === 'string' ? d.baseUrl : '',
        }
      }
    })
  } catch (err) { console.warn('[myna] settings read failed', err) }
})

function pickTheme(theme: string) {
  floatTheme.value = theme
  storageSet({ floatTheme: theme })
}
function toggle(key: string, value: boolean) {
  storageSet({ [key]: value })
}
function saveDirect() {
  storageSet({
    abDirect: {
      enabled: direct.value.enabled,
      provider: direct.value.provider,
      apiKey: direct.value.apiKey.trim(),
      model: direct.value.model.trim(),
      baseUrl: direct.value.baseUrl.trim(),
    },
  })
  directSaved.value = true
  setTimeout(() => { directSaved.value = false }, 1600)
}

const themes = [
  { id: 'frost', colors: ['rgb(244,248,246)', 'rgb(214,228,221)', 'rgb(46,64,57)'] },
  { id: 'ink', colors: ['rgb(22,29,25)', 'rgb(48,60,53)', 'rgb(237,243,239)'] },
  { id: 'paper', colors: ['rgb(255,254,250)', 'rgb(233,228,214)', 'rgb(58,54,42)'] },
]
</script>

<template>
  <section class="plugin-overlay settings-overlay" :aria-label="t('settings.title')">
    <header class="plugin-header">
      <div>
        <strong>{{ t('settings.title') }}</strong>
      </div>
      <button class="icon-button" type="button" :aria-label="t('plugins.closeStore')" @click="$emit('close')">
        <XIcon :size="16" />
      </button>
    </header>

    <div class="settings-scroll">
      <!-- interface -->
      <section class="settings-section">
        <h3><LanguagesIcon :size="14" />{{ t('settings.interface') }}</h3>

        <div class="settings-row">
          <div class="settings-copy">
            <span class="settings-label">{{ t('panel.language') }}</span>
          </div>
          <div class="settings-segment">
            <button
              v-for="opt in [['auto', t('panel.languageAuto')], ['en', 'English'], ['zh', '中文']]"
              :key="opt[0]"
              type="button"
              :class="{ active: languageOverride() === opt[0] || (opt[0] === 'auto' && !['en', 'zh'].includes(languageOverride())) }"
              @click="setLanguageOverride(opt[0])"
            >
              {{ opt[1] }}
            </button>
          </div>
        </div>

        <div class="settings-row is-stacked">
          <div class="settings-copy">
            <span class="settings-label"><PaintbrushIcon :size="13" />{{ t('settings.floatTheme') }}</span>
            <span class="settings-note">{{ t('settings.floatThemeNote') }}</span>
          </div>
          <div class="settings-themes">
            <button
              v-for="theme in themes"
              :key="theme.id"
              type="button"
              class="theme-card"
              :class="{ active: floatTheme === theme.id }"
              @click="pickTheme(theme.id)"
            >
              <span class="theme-preview" :style="{ background: theme.colors[0], borderColor: theme.colors[1] }">
                <span class="theme-pill" :style="{ background: theme.colors[2] }" />
                <span class="theme-pill is-short" :style="{ background: theme.colors[2], opacity: 0.55 }" />
              </span>
              <span class="theme-name">{{ t(`settings.theme.${theme.id}`) }}</span>
            </button>
          </div>
        </div>

        <div class="settings-row">
          <div class="settings-copy">
            <span class="settings-label">{{ t('settings.floatingAsk') }}</span>
            <span class="settings-note">{{ t('settings.floatingAskNote') }}</span>
          </div>
          <button
            class="plugin-switch" :class="{ on: floatingAsk }" type="button" role="switch"
            :aria-checked="floatingAsk" @click="floatingAsk = !floatingAsk; toggle('floatingAskEnabled', floatingAsk)"
          ><span /></button>
        </div>
      </section>

      <!-- reading -->
      <section class="settings-section">
        <h3><BookOpenTextIcon :size="14" />{{ t('settings.reading') }}</h3>

        <div class="settings-row">
          <div class="settings-copy">
            <span class="settings-label"><TextCursorInputIcon :size="13" />{{ t('settings.autoSelection') }}</span>
            <span class="settings-note">{{ t('settings.autoSelectionNote') }}</span>
          </div>
          <button
            class="plugin-switch" :class="{ on: autoSelection }" type="button" role="switch"
            :aria-checked="autoSelection" @click="autoSelection = !autoSelection; toggle('autoSelectionEnabled', autoSelection)"
          ><span /></button>
        </div>

        <div class="settings-row">
          <div class="settings-copy">
            <span class="settings-label">{{ t('settings.spaceTranslate') }}</span>
            <span class="settings-note">{{ t('settings.spaceTranslateNote') }}</span>
          </div>
          <button
            class="plugin-switch" :class="{ on: spaceTranslate }" type="button" role="switch"
            :aria-checked="spaceTranslate" @click="spaceTranslate = !spaceTranslate; toggle('abSpaceTranslate', spaceTranslate)"
          ><span /></button>
        </div>

        <div class="settings-row">
          <div class="settings-copy">
            <span class="settings-label">{{ t('settings.yieldForeign') }}</span>
            <span class="settings-note">{{ t('settings.yieldForeignNote') }}</span>
          </div>
          <button
            class="plugin-switch" :class="{ on: yieldForeign }" type="button" role="switch"
            :aria-checked="yieldForeign" @click="yieldForeign = !yieldForeign; toggle('abYieldForeign', yieldForeign)"
          ><span /></button>
        </div>

        <div class="settings-row">
          <div class="settings-copy">
            <span class="settings-label">{{ t('settings.edgeHandle') }}</span>
            <span class="settings-note">{{ t('settings.edgeHandleNote') }}</span>
          </div>
          <button
            class="plugin-switch" :class="{ on: edgeHandle }" type="button" role="switch"
            :aria-checked="edgeHandle" @click="edgeHandle = !edgeHandle; toggle('notesEdgeHandle', edgeHandle)"
          ><span /></button>
        </div>
      </section>

      <!-- advanced -->
      <section class="settings-section">
        <h3><ShieldCheckIcon :size="14" />{{ t('settings.advanced') }}</h3>

        <div class="settings-row">
          <div class="settings-copy">
            <span class="settings-label">{{ t('settings.direct') }}</span>
            <span class="settings-note">{{ t('settings.directNote') }}</span>
          </div>
          <button
            class="plugin-switch" :class="{ on: direct.enabled }" type="button" role="switch"
            :aria-checked="direct.enabled" @click="direct.enabled = !direct.enabled; saveDirect()"
          ><span /></button>
        </div>

        <div v-if="direct.enabled" class="settings-direct">
          <label class="settings-field">
            <span>{{ t('backend.provider') }}</span>
            <select v-model="direct.provider" @change="saveDirect">
              <option value="anthropic">Anthropic</option>
              <option value="openai">OpenAI</option>
            </select>
          </label>
          <label class="settings-field">
            <span>{{ t('backend.apiKey') }}</span>
            <input v-model="direct.apiKey" type="password" autocomplete="off" @change="saveDirect">
          </label>
          <label class="settings-field">
            <span>{{ t('settings.directModel') }}</span>
            <input v-model="direct.model" type="text" :placeholder="t('settings.directModelPh')" @change="saveDirect">
          </label>
          <label class="settings-field">
            <span>{{ t('settings.directBaseUrl') }}</span>
            <input v-model="direct.baseUrl" type="text" :placeholder="t('settings.directBaseUrlPh')" @change="saveDirect">
          </label>
          <p v-if="directSaved" class="settings-saved">{{ t('notes.saved') }}</p>
        </div>

        <div class="settings-row">
          <div class="settings-copy">
            <span class="settings-label">{{ t('settings.admin') }}</span>
            <span class="settings-note">{{ t('settings.adminNote') }}</span>
          </div>
          <a class="settings-link" href="http://127.0.0.1:9010/admin" target="_blank" rel="noreferrer">
            <ExternalLinkIcon :size="13" />{{ t('settings.openAdmin') }}
          </a>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.settings-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 12px 14px 22px;
}
.settings-section {
  margin-bottom: 18px;
}
.settings-section h3 {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 8px;
  color: var(--ac-text-muted);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}
.settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--ac-border-soft);
  border-radius: 12px;
  background: var(--ac-bg-0);
  margin-bottom: 7px;
}
.settings-row.is-stacked {
  flex-direction: column;
  align-items: stretch;
}
.settings-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.settings-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ac-text);
}
.settings-note {
  font-size: 11px;
  line-height: 1.45;
  color: var(--ac-text-muted);
}
.settings-segment {
  display: inline-flex;
  padding: 2px;
  border: 1px solid var(--ac-border-soft);
  border-radius: 9px;
  background: var(--ac-bg-2);
}
.settings-segment button {
  padding: 4px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--ac-text-muted);
  font-size: 11.5px;
  cursor: pointer;
}
.settings-segment button.active {
  background: var(--ac-bg-0);
  color: var(--ac-text);
  font-weight: 650;
  box-shadow: 0 1px 3px rgba(16, 26, 21, 0.14);
}
.settings-themes {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}
.theme-card {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 6px;
  border: 1.5px solid var(--ac-border-soft);
  border-radius: 10px;
  background: transparent;
  cursor: pointer;
}
.theme-card.active {
  border-color: var(--ac-accent);
}
.theme-preview {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 7px 8px;
  border: 1px solid;
  border-radius: 7px;
}
.theme-pill {
  display: block;
  height: 5px;
  border-radius: 99px;
  width: 82%;
}
.theme-pill.is-short {
  width: 55%;
}
.theme-name {
  font-size: 11px;
  color: var(--ac-text-muted);
  text-align: center;
}
.theme-card.active .theme-name {
  color: var(--ac-text);
  font-weight: 650;
}
.settings-direct {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px;
  border: 1px solid var(--ac-border-soft);
  border-radius: 12px;
  background: var(--ac-bg-0);
  margin: -2px 0 7px;
}
.settings-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.settings-field span {
  font-size: 11px;
  font-weight: 600;
  color: var(--ac-text-muted);
}
.settings-field input,
.settings-field select {
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--ac-border-soft);
  border-radius: 8px;
  background: var(--ac-bg-1);
  color: var(--ac-text);
  font-size: 12px;
}
.settings-saved {
  margin: 0;
  color: var(--ac-accent);
  font-size: 11px;
  font-weight: 650;
}
.settings-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 5px 10px;
  border: 1px solid var(--ac-border-soft);
  border-radius: 8px;
  color: var(--ac-text);
  font-size: 11.5px;
  text-decoration: none;
  white-space: nowrap;
}
.settings-link:hover {
  background: var(--ac-bg-2);
}
</style>
