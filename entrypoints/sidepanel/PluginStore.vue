<script setup lang="ts">
import type { PluginActionKind, PluginCapabilityDefinition, PluginDescriptor } from '../../shared/domain/plugins'
import {
  ArrowLeftIcon,
  LanguagesIcon,
  NotebookPenIcon,
  PanelRightIcon,
  PuzzleIcon,
  SearchIcon,
  ShieldCheckIcon,
  XIcon,
} from '@lucide/vue'
import { computed, ref } from 'vue'
import { t, localizedData } from '../../shared/i18n'
import { createChromePluginPageBridge } from '../../shared/adapters/chrome-plugin-page-bridge'
import { PLUGIN_CAPABILITY_REGISTRY, pluginCapability } from '../../shared/domain/plugins'
import { useChatStore } from '../../shared/stores/chat'
import { usePluginStore } from '../../shared/stores/plugins'

defineEmits<{
  close: []
}>()

const chat = useChatStore()
const plugins = usePluginStore()
const pluginBridge = createChromePluginPageBridge()

const view = ref<'plugins' | 'apis'>('plugins')
const query = ref('')
const category = ref('all')
const selectedPluginId = ref<string | null>(null)

const CATEGORY_ORDER = ['all', 'reading', 'media', 'safety', 'general']

const activeCount = computed(() => plugins.plugins.filter(plugin => plugin.enabled).length)

const categories = computed(() => {
  const present = new Set(plugins.plugins.map(plugin => plugin.category || 'general'))
  const ordered = CATEGORY_ORDER.filter(id => id === 'all' || present.has(id))
  for (const id of present) {
    if (!ordered.includes(id)) ordered.push(id)
  }
  return ordered
})

const normalizedQuery = computed(() => query.value.trim().toLowerCase())

const filteredPlugins = computed(() => plugins.plugins.filter((plugin) => {
  if (category.value !== 'all' && (plugin.category || 'general') !== category.value) return false
  if (!normalizedQuery.value) return true
  const capabilityText = [...plugin.capabilities.uses, ...plugin.capabilities.provides]
    .map(id => capabilityDefinition(id)?.name || id)
    .join(' ')
  return `${plugin.name} ${plugin.description} ${plugin.tools.join(' ')} ${capabilityText}`
    .toLowerCase()
    .includes(normalizedQuery.value)
}))

const selectedPlugin = computed(() => {
  if (!selectedPluginId.value) return null
  return plugins.plugins.find(plugin => plugin.id === selectedPluginId.value) || null
})

const filteredCapabilities = computed(() => {
  const rows = [...PLUGIN_CAPABILITY_REGISTRY]
  const filtered = !normalizedQuery.value
    ? rows
    : rows.filter(capability => `${capability.id} ${capability.name} ${capability.description} ${capability.interface}`
      .toLowerCase()
      .includes(normalizedQuery.value))
  const statusOrder = { stable: 0, beta: 1, planned: 2 }
  return filtered.sort((a, b) => {
    const statusDelta = (statusOrder[a.status] ?? 3) - (statusOrder[b.status] ?? 3)
    if (statusDelta) return statusDelta
    if (a.category !== b.category) return a.category.localeCompare(b.category)
    return a.name.localeCompare(b.name)
  })
})

const capabilityGroups = computed(() => {
  const groups = new Map<string, PluginCapabilityDefinition[]>()
  for (const capability of filteredCapabilities.value) {
    const list = groups.get(capability.category) || []
    list.push(capability)
    groups.set(capability.category, list)
  }
  return [...groups.entries()].map(([id, items]) => ({ id, items }))
})

function categoryLabel(id: string) {
  const key = `plugins.cat.${id}`
  const translated = t(key)
  return translated === key ? id.replace(/-/g, ' ') : translated
}

function capabilityDefinition(id: string) {
  return pluginCapability(id)
}

function capabilityBadges(plugin: PluginDescriptor) {
  const ids = [...plugin.capabilities.provides, ...plugin.capabilities.uses]
  const names: string[] = []
  for (const id of ids) {
    const capability = capabilityDefinition(id)
    if (!capability) continue
    if (!names.includes(capability.name)) names.push(capability.name)
    if (names.length >= 3) break
  }
  return names
}

function pluginIcon(id: string) {
  if (id === 'notes') return NotebookPenIcon
  if (id === 'translate') return LanguagesIcon
  if (id === 'margin') return PanelRightIcon
  if (id === 'tab-safety') return ShieldCheckIcon
  return PuzzleIcon
}

function actionsForPlugin(pluginId: string) {
  return plugins.actions.filter(action => action.pluginId === pluginId)
}

function actionLabel(kind: PluginActionKind, fallback: string) {
  if (kind === 'toggle-page-translate') return t(plugins.translate.active ? 'plugins.stopTranslation' : 'plugins.translatePage')
  if (kind === 'toggle-reader-mode') return t(plugins.readerActive ? 'plugins.exitReader' : 'plugins.readerMode')
  return fallback
}

function runPluginAction(kind: PluginActionKind) {
  void plugins.runAction(kind, chat.currentTab?.tabId ?? null, pluginBridge)
}

function openPlugin(plugin: PluginDescriptor) {
  selectedPluginId.value = plugin.id
}

function closeDetail() {
  selectedPluginId.value = null
}
</script>

<template>
  <section class="plugin-overlay plugin-store" :aria-label="t('plugins.title')">
    <header class="plugin-header store-header">
      <div v-if="selectedPlugin" class="store-detail-title">
        <button class="icon-button" type="button" :aria-label="t('plugins.back')" @click="closeDetail">
          <ArrowLeftIcon :size="16" />
        </button>
        <div>
          <strong>{{ localizedData(selectedPlugin.zh?.name, selectedPlugin.name) }}</strong>
          <span>v{{ selectedPlugin.version }} · {{ categoryLabel(selectedPlugin.category) }}</span>
        </div>
      </div>
      <div v-else>
        <strong>{{ t('plugins.title') }}</strong>
        <span>{{ t('plugins.stats', { active: activeCount, total: plugins.plugins.length }) }}</span>
      </div>
      <button class="icon-button" type="button" :aria-label="t('plugins.closeStore')" @click="$emit('close')">
        <XIcon :size="16" />
      </button>
    </header>

    <template v-if="!selectedPlugin">
      <div class="store-tabs" role="tablist" :aria-label="t('plugins.sections')">
        <button type="button" :class="{ active: view === 'plugins' }" @click="view = 'plugins'">
          {{ t('plugins.plugins') }}
        </button>
        <button type="button" :class="{ active: view === 'apis' }" @click="view = 'apis'">
          {{ t('plugins.capabilityApis') }}
        </button>
      </div>

      <label class="store-search">
        <SearchIcon :size="14" />
        <input v-model="query" type="search" :placeholder="t('plugins.search')">
      </label>
    </template>

    <div v-if="view === 'plugins' && !selectedPlugin" class="category-row" :aria-label="t('plugins.categories')">
      <button
        v-for="item in categories"
        :key="item"
        type="button"
        :class="{ active: category === item }"
        @click="category = item"
      >
        {{ categoryLabel(item) }}
      </button>
    </div>

    <div class="plugin-scroll" :class="{ detail: !!selectedPlugin }">
      <p v-if="plugins.error" class="plugin-error">
        {{ plugins.error }}
      </p>
      <p v-if="!plugins.loaded" class="plugin-empty">
        {{ t('plugins.loading') }}
      </p>
      <p v-else-if="!plugins.plugins.length" class="plugin-empty">
        {{ t('plugins.hubRequired') }}
      </p>

      <template v-else-if="selectedPlugin">
        <section class="detail-hero">
          <div class="plugin-icon large">
            <component :is="pluginIcon(selectedPlugin.id)" :size="22" />
          </div>
          <div class="detail-copy">
            <div class="detail-status-row">
              <span class="plugin-state" :class="{ on: selectedPlugin.enabled }">
                {{ selectedPlugin.enabled ? t('plugins.enabled') : t('plugins.disabled') }}
              </span>
              <span v-if="selectedPlugin.builtin" class="built-in-pill">{{ t('plugins.builtIn') }}</span>
            </div>
            <p>{{ localizedData(selectedPlugin.zh?.description, selectedPlugin.description) }}</p>
          </div>
          <button
            class="plugin-switch"
            :class="{ on: selectedPlugin.enabled }"
            type="button"
            role="switch"
            :aria-checked="selectedPlugin.enabled"
            :aria-label="`${t(selectedPlugin.enabled ? 'plugins.disable' : 'plugins.enable')} ${selectedPlugin.name}`"
            @click="plugins.setEnabled(selectedPlugin.id, !selectedPlugin.enabled)"
          >
            <span />
          </button>
        </section>

        <section v-if="selectedPlugin.enabled && actionsForPlugin(selectedPlugin.id).length" class="detail-section">
          <h3>{{ t('plugins.actionsOnPage') }}</h3>
          <div class="plugin-actions detail-actions">
            <button
              v-for="action in actionsForPlugin(selectedPlugin.id)"
              :key="action.kind"
              type="button"
              :disabled="!chat.currentTab || plugins.actionBusy[action.kind]"
              :title="action.description"
              @click="runPluginAction(action.kind)"
            >
              {{ actionLabel(action.kind, action.label) }}
            </button>
          </div>
        </section>

        <section class="detail-section">
          <h3>{{ t('plugins.usesApis') }}</h3>
          <div v-if="selectedPlugin.capabilities.uses.length" class="capability-list">
            <article v-for="id in selectedPlugin.capabilities.uses" :key="id" class="capability-row">
              <span class="capability-status" :class="capabilityDefinition(id)?.status || t('plugins.unknown')">
                {{ capabilityDefinition(id)?.status || t('plugins.unknown') }}
              </span>
              <div>
                <strong>{{ capabilityDefinition(id)?.name || id }}</strong>
                <code>{{ capabilityDefinition(id)?.interface || t('plugins.undeclared') }}</code>
                <p>{{ capabilityDefinition(id)?.description }}</p>
              </div>
            </article>
          </div>
          <p v-else class="detail-empty">
            {{ t('plugins.noApiUsage') }}
          </p>
        </section>

        <section class="detail-section">
          <h3>{{ t('plugins.providesTo') }}</h3>
          <div v-if="selectedPlugin.capabilities.provides.length" class="capability-list">
            <article v-for="id in selectedPlugin.capabilities.provides" :key="id" class="capability-row">
              <span class="capability-status" :class="capabilityDefinition(id)?.status || t('plugins.unknown')">
                {{ capabilityDefinition(id)?.status || t('plugins.unknown') }}
              </span>
              <div>
                <strong>{{ capabilityDefinition(id)?.name || id }}</strong>
                <code>{{ capabilityDefinition(id)?.interface || t('plugins.undeclared') }}</code>
                <p>{{ capabilityDefinition(id)?.description }}</p>
              </div>
            </article>
          </div>
          <p v-else class="detail-empty">
            {{ t('plugins.noProvides') }}
          </p>
        </section>

        <section class="detail-section">
          <h3>{{ t('plugins.agentTools') }}</h3>
          <div v-if="selectedPlugin.tools.length" class="tool-token-list">
            <code v-for="tool in selectedPlugin.tools" :key="tool">{{ tool }}</code>
          </div>
          <p v-else class="detail-empty">
            {{ t('plugins.noToolsNote') }}
          </p>
        </section>
      </template>

      <template v-else-if="view === 'apis'">
        <section v-for="group in capabilityGroups" :key="group.id" class="api-group">
          <h3>{{ categoryLabel(group.id) }}</h3>
          <article v-for="capability in group.items" :key="capability.id" class="capability-row api-row">
            <span class="capability-status" :class="capability.status">
              {{ t(`plugins.status${capability.status.charAt(0).toUpperCase()}${capability.status.slice(1)}`) }}
            </span>
            <div>
              <strong>{{ capability.name }}</strong>
              <code>{{ capability.interface }}</code>
              <p>{{ capability.description }}</p>
            </div>
          </article>
        </section>
        <p v-if="!capabilityGroups.length" class="plugin-empty">
          {{ t('plugins.noCapabilityMatch') }}
        </p>
      </template>

      <template v-else>
        <article
          v-for="plugin in filteredPlugins"
          :key="plugin.id"
          class="plugin-card store-card"
          :class="{ off: !plugin.enabled }"
          tabindex="0"
          @click="openPlugin(plugin)"
          @keydown.enter="openPlugin(plugin)"
        >
          <div class="plugin-icon">
            <component :is="pluginIcon(plugin.id)" :size="17" />
          </div>
          <div class="plugin-main">
            <div class="plugin-title-row">
              <strong>{{ localizedData(plugin.zh?.name, plugin.name) }}</strong>
              <span v-if="plugin.builtin">{{ t('plugins.builtIn') }}</span>
            </div>
            <p>{{ localizedData(plugin.zh?.description, plugin.description) }}</p>
            <div v-if="capabilityBadges(plugin).length" class="capability-badges">
              <span v-for="badge in capabilityBadges(plugin)" :key="badge">{{ badge }}</span>
            </div>
            <div class="plugin-meta">
              <span>{{ categoryLabel(plugin.category) }}</span>
              <span>{{ t('plugins.toolCount', { count: plugin.tools.length }) }}</span>
              <span>{{ plugin.enabled ? t('plugins.enabled') : t('plugins.disabled') }}</span>
            </div>
          </div>
          <button
            class="plugin-switch"
            :class="{ on: plugin.enabled }"
            type="button"
            role="switch"
            :aria-checked="plugin.enabled"
            :aria-label="`${t(plugin.enabled ? 'plugins.disable' : 'plugins.enable')} ${plugin.name}`"
            @click.stop="plugins.setEnabled(plugin.id, !plugin.enabled)"
          >
            <span />
          </button>
        </article>
        <p v-if="!filteredPlugins.length" class="plugin-empty">
          {{ t('plugins.noPluginMatch') }}
        </p>
      </template>

      <p class="plugin-note">
        {{ t('plugins.stableNote') }}
      </p>
    </div>
  </section>
</template>
