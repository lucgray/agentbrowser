<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useChatStore, type AdapterCapability } from '../../shared/stores/chat'
import { t } from '../../shared/i18n'

const chat = useChatStore()

const open = ref(false)
// The adapter whose models the right pane shows. Follows hover like the
// classic two-pane picker, so nothing expands unless asked.
const menuAdapter = ref<string | null>(null)
const keyDraft = ref('')
const keyEditorOpen = ref(false)
const keyProvider = ref<string>('')
const root = ref<HTMLElement | null>(null)

const adapters = computed(() => chat.adapters.filter((a) => a && a.name))

function isReady(a: AdapterCapability) {
  return !a.status || a.status === 'ready'
}

// The picker only lists backends that can run right now. API providers whose
// key is not configured do not appear at all — they surface once the user
// adds a key through the dedicated entry below. CLIs missing their binary
// still fold into the unavailable tail.
function isMainList(a: AdapterCapability) {
  return isReady(a)
}

// Adapters with no models at all are hidden entirely: there is nothing to
// pick, and the default-model rows only add noise.
function hasModels(a: AdapterCapability) {
  return Array.isArray(a.models) && a.models.length > 0
}

const readyAdapters = computed(() => adapters.value.filter((a) => isMainList(a) && hasModels(a)))
const offAdapters = computed(() => adapters.value.filter((a) => !isMainList(a) && !a.provider && hasModels(a)))

// API providers still missing their key — the pool the key editor offers.
const unkeyedProviders = computed(() =>
  adapters.value.filter((a) => a.provider && !a.keyConfigured && hasModels(a))
)
const showOff = ref(false)

function entry(name: string | null): AdapterCapability | undefined {
  if (!name) return undefined
  return adapters.value.find((a) => a.name === name)
}

const selected = computed(() => entry(chat.selectedAdapter))

const buttonLabel = computed(() => {
  const a = selected.value
  if (!a) return 'Choose backend'
  if (chat.selectedModel) {
    const m = (a.models || []).find((mm) => mm.id === chat.selectedModel)
    return (m && (m.label || m.id)) || chat.selectedModel
  }
  return a.label || a.name || 'Choose backend'
})

const menuEntry = computed(() => entry(menuAdapter.value))
const menuModels = computed(() => {
  const a = menuEntry.value
  return a && Array.isArray(a.models) ? a.models : []
})

function toggle() {
  open.value = !open.value
  if (open.value) {
    menuAdapter.value = chat.selectedAdapter || readyAdapters.value[0]?.name || adapters.value[0]?.name || null
    keyEditorOpen.value = false
    keyDraft.value = ''
  }
}

function pickModel(adapterName: string, modelId: string | null) {
  chat.selectBackend(adapterName, modelId)
  open.value = false
}

function pickAdapter(a: AdapterCapability) {
  if (!a.name) return
  const models = a.models || []
  if (!models.length) {
    chat.selectBackend(a.name, null)
    open.value = false
    return
  }
  // Adapters with models need a model pick from the right pane.
  menuAdapter.value = a.name
}

function toggleKeyEditor() {
  keyEditorOpen.value = !keyEditorOpen.value
  keyDraft.value = ''
  if (keyEditorOpen.value && !keyProvider.value) {
    keyProvider.value = unkeyedProviders.value[0]?.provider || ''
  }
}

function saveKey() {
  if (!keyProvider.value || !keyDraft.value.trim()) return
  chat.setApiKey(keyProvider.value, keyDraft.value.trim())
  keyDraft.value = ''
  keyEditorOpen.value = false
}

function onDocumentClick(event: MouseEvent) {
  if (!open.value) return
  const el = root.value
  if (el && event.target instanceof Node && !el.contains(event.target)) open.value = false
}

function onEscape(event: KeyboardEvent) {
  if (event.key === 'Escape') open.value = false
}

onMounted(() => {
  document.addEventListener('mousedown', onDocumentClick)
  document.addEventListener('keydown', onEscape)
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocumentClick)
  document.removeEventListener('keydown', onEscape)
})
</script>

<template>
  <div ref="root" class="backend-picker">
    <button
      class="backend-picker-button"
      type="button"
      :aria-expanded="open"
      :aria-label="t('backend.choose')"
      @click="toggle"
    >
      <span class="backend-picker-dot" :class="{ on: selected && isReady(selected) }" />
      <span class="backend-picker-label">{{ buttonLabel }}</span>
      <svg class="backend-picker-chevron" :class="{ open }" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
      </svg>
    </button>

    <div v-if="open" class="backend-pop" role="menu">
      <div class="backend-col backend-col-adapters">
        <div
          v-for="a in readyAdapters"
          :key="a.name"
          class="backend-row"
          :class="{ active: a.name === chat.selectedAdapter, menu: a.name === menuAdapter }"
          role="menuitem"
          tabindex="0"
          @mouseenter="menuAdapter = a.name || null"
          @click="pickAdapter(a)"
          @keydown.enter="pickAdapter(a)"
        >
          <span class="backend-row-label">{{ a.label || a.name }}</span>
        </div>

        <button
          v-if="offAdapters.length"
          type="button"
          class="backend-row backend-off-toggle"
          @click="showOff = !showOff"
        >
          <span class="backend-row-label">{{ showOff ? t('backend.hideUnavailable') : t('backend.unavailable', { count: offAdapters.length }) }}</span>
        </button>
        <div
          v-for="a in showOff ? offAdapters : []"
          :key="a.name"
          class="backend-row off"
          role="menuitem"
          :title="a.detail || t('backend.notReady')"
          @mouseenter="menuAdapter = a.name || null"
          @click="pickAdapter(a)"
        >
          <span class="backend-row-label">{{ a.label || a.name }}</span>
        </div>
      </div>

      <div v-if="menuEntry" class="backend-col backend-col-models">
        <template v-if="menuModels.length">
          <button
            v-for="m in menuModels"
            :key="m.id"
            type="button"
            class="backend-row"
            :class="{ active: menuEntry.name === chat.selectedAdapter && m.id === chat.selectedModel }"
            role="menuitem"
            @click="pickModel(menuEntry.name!, m.id)"
          >
            <span class="backend-row-label">{{ m.label || m.id }}</span>
          </button>
        </template>
        <div v-else class="backend-models-empty">
          {{ t('backend.defaultModel') }}
        </div>
      </div>

      <div class="backend-key-footer">
        <button
          v-if="!keyEditorOpen"
          type="button"
          class="backend-key-toggle"
          @click="toggleKeyEditor"
        >
          + API key
        </button>
        <div v-else class="backend-key-form" @click.stop>
          <select v-model="keyProvider" class="backend-key-select" :aria-label="t('backend.provider')">
            <option v-for="a in unkeyedProviders" :key="a.provider || ''" :value="a.provider">
              {{ a.label || a.provider }}
            </option>
          </select>
          <input
            v-model="keyDraft"
            type="password"
            class="backend-key-input"
            placeholder="API key"
            autocomplete="off"
            @keydown.enter="saveKey"
          >
          <button type="button" class="backend-key-save" :disabled="!keyDraft.trim() || !keyProvider" @click="saveKey">
            {{ t('notes.save') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
