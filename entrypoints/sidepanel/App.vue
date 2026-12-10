<script setup lang="ts">
import type { PromptInputMessage } from '@/components/ai-elements/prompt-input'
import type { MynaBirdState } from './MynaBird.vue'
import { BrainIcon, GlobeIcon, Maximize2Icon, Minimize2Icon, MoreHorizontalIcon } from '@lucide/vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { InputGroupAddon } from '@/components/ui/input-group'
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from '@/components/ai-elements/conversation'
import {
  Message,
  MessageContent,
  MessageResponse,
} from '@/components/ai-elements/message'
import { Shimmer } from '@/components/ai-elements/shimmer'
import {
  PromptInput,
  PromptInputActionAddAttachments,
  PromptInputActionMenu,
  PromptInputActionMenuContent,
  PromptInputActionMenuTrigger,
  PromptInputBody,
  PromptInputSpeechButton,
  PromptInputSubmit,
  PromptInputTextarea,
} from '@/components/ai-elements/prompt-input'
import { createChromeHubTransport } from '../../shared/adapters/chrome-hub-transport'
import { createChromeTabContextSource } from '../../shared/adapters/chrome-tab-context'
import { useChatStore } from '../../shared/stores/chat'
import { displayError, languageOverride, setLanguageOverride, t } from '../../shared/i18n'
import { usePluginStore } from '../../shared/stores/plugins'
import MynaBird from './MynaBird.vue'
import TurnSteps from './TurnSteps.vue'
import HistoryPanel from './HistoryPanel.vue'
import BackendPicker from './BackendPicker.vue'
import PluginStore from './PluginStore.vue'
import SettingsPanel from './SettingsPanel.vue'

const chat = useChatStore()
const plugins = usePluginStore()
const transport = createChromeHubTransport()
const tabContext = createChromeTabContextSource()
const pluginsOpen = ref(false)
const settingsOpen = ref(false)
const historyOpen = ref(false)

onMounted(() => {
  plugins.attach(transport)
  void chat.connect(transport).then(() => plugins.refresh())
  void chat.connectTabContext(tabContext)
})

onBeforeUnmount(() => {
  transport.close()
  chat.disconnectTabContext()
  clearTimeout(doneTimer)
  clearTimeout(hintTimer)
})

function attachmentBase64(url: string | undefined) {
  const index = url?.indexOf(',') ?? -1
  return index >= 0 ? url!.slice(index + 1) : ''
}

function handleSubmit(message: PromptInputMessage) {
  const attachments = message.files.map((file) => ({
    name: file.filename || 'attachment',
    mimeType: file.mediaType || 'application/octet-stream',
    base64: attachmentBase64(file.url),
  }))
  const invalid = attachments.filter(file => !file.base64)
  if (invalid.length) {
    console.warn('[myna] attachment data unavailable', invalid.map(file => file.name))
  }
  const usable = attachments.filter(file => file.base64)
  const text = message.text.trim() || (usable.length ? t('panel.sentWithAttachments') : '')
  if (!text) return
  composerExpanded.value = false
  composerLong.value = false
  chat.send(text, usable)
}

function handlePromptError(error: { code: string, message: string }) {
  console.warn('[myna] prompt input rejected', error)
}

// ---- composer expansion: long input earns a full-height editor ----
const composerExpanded = ref(false)
const composerLong = ref(false)

function handleComposerInput(event: Event) {
  const target = event.target
  if (!(target instanceof HTMLTextAreaElement)) return
  composerLong.value = target.scrollHeight > 104
}

function toggleComposerExpanded() {
  composerExpanded.value = !composerExpanded.value
}

function handleComposerEscape() {
  if (composerExpanded.value) composerExpanded.value = false
}

// ---- 小八 state machine: product state is bird behavior ----
const doneFlash = ref(false)
let doneTimer: ReturnType<typeof setTimeout> | undefined

watch(() => chat.streaming, (streaming, was) => {
  if (was && !streaming) {
    doneFlash.value = true
    clearTimeout(doneTimer)
    doneTimer = setTimeout(() => { doneFlash.value = false }, 900)
  }
})

const birdState = computed<MynaBirdState>(() => {
  if (!chat.connected) return 'connecting'
  if (chat.streaming) return 'thinking'
  if (doneFlash.value) return 'done'
  return 'idle'
})

// ---- empty-stage rotating hints (typewriter) ----
const HINTS = computed(() => [t('panel.hint1'), t('panel.hint2'), t('panel.hint3')])
const hintText = ref('')
const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
let hintTimer: ReturnType<typeof setTimeout> | undefined

function typewriterRound(index: number, char: number, deleting: boolean) {
  const line = HINTS.value[index] ?? HINTS.value[0] ?? ''
  if (!deleting && char <= line.length) {
    hintText.value = line.slice(0, char)
    hintTimer = setTimeout(() => typewriterRound(index, char + 1, false), 42)
    return
  }
  if (!deleting) {
    hintTimer = setTimeout(() => typewriterRound(index, line.length, true), 2400)
    return
  }
  if (char > 0) {
    hintText.value = line.slice(0, char)
    hintTimer = setTimeout(() => typewriterRound(index, Math.max(0, char - 3), true), 26)
    return
  }
  const next = (index + 1) % HINTS.value.length
  hintTimer = setTimeout(() => typewriterRound(next, 1, false), 350)
}

if (reduceMotion) {
  hintText.value = HINTS.value[0] ?? ''
} else {
  typewriterRound(0, 1, false)
}
</script>

<template>
  <div
    class="shell"
    :class="{ 'composer-expanded': composerExpanded }"
    @input="handleComposerInput"
    @keydown.escape="handleComposerEscape"
  >
    <section class="browser-status" :class="{ offline: !chat.connected, bare: !chat.messages.length }">
      <span class="status-dot" />
      <span class="status-copy">{{ chat.connected ? t('panel.statusOnline') : t('panel.statusOffline') }}</span>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <button class="icon-button status-menu-button" type="button" :aria-label="t('panel.moreActions')">
            <MoreHorizontalIcon :size="16" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem @select="chat.newChat">
            {{ t('panel.newChat') }}
          </DropdownMenuItem>
          <DropdownMenuItem @select="historyOpen = true">
            {{ t('panel.history') }}
          </DropdownMenuItem>
          <DropdownMenuItem :disabled="!chat.currentTab" @select="chat.toggleCurrentTabIncluded">
            {{ chat.currentTabIncluded ? t('panel.excludeTab') : t('panel.includeTab') }}
          </DropdownMenuItem>
          <DropdownMenuItem @select="pluginsOpen = true">
            {{ t('panel.pluginStore') }}
          </DropdownMenuItem>
          <DropdownMenuItem @select="settingsOpen = true">
            {{ t('settings.title') }}
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              {{ t('panel.language') }}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup
                :model-value="languageOverride()"
                @update:model-value="(v) => setLanguageOverride(String(v))"
              >
                <DropdownMenuRadioItem value="auto">
                  {{ t('panel.languageAuto') }}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="en">
                  English
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="zh">
                  中文
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
    </section>

    <div v-if="chat.messages.length" class="session-row">
      <button class="new-chat" type="button" @click="chat.newChat">
        {{ t('panel.newChat') }}
      </button>
    </div>

    <Conversation v-if="chat.messages.length" class="conversation-region">
      <ConversationContent class="conversation-content">
        <template v-for="message in chat.messages" :key="message.id">
        <div v-if="message.role === 'system'" class="sys-chip" :class="{ 'sys-error': message.error }">
          {{ message.error ? displayError(message.text) : message.text }}
          <button
            v-if="message.error && !chat.streaming"
            type="button"
            class="retry-btn"
            @click="chat.retryLast()"
          >{{ t('panel.retry') }}</button>
        </div>
        <Message
          v-else
          :from="message.role"
        >
          <span v-if="message.role === 'assistant'" class="message-bird">
            <MynaBird state="idle" :size="20" still />
          </span>
          <MessageContent>
            <TurnSteps
              :steps="message.steps"
              :legacy-thinking="message.thinking"
              :legacy-tool-calls="message.toolCalls"
              :active="message.streaming === true"
            />
            <div
              v-if="!message.steps?.length && !message.thinking && message.streaming && !message.text"
              class="reasoning-waiting"
            >
              <BrainIcon class="size-4" />
              <Shimmer :duration="1">
                {{ t('panel.thinking') }}
              </Shimmer>
            </div>
            <MessageResponse :content="message.text" />
          </MessageContent>
        </Message>
        </template>
      </ConversationContent>
      <ConversationScrollButton />
    </Conversation>

    <main v-else class="empty-stage">
      <div class="stage-scene">
        <div class="stage-bird">
          <MynaBird :state="birdState" :size="92" />
          <svg v-if="chat.connected" class="stage-branch" viewBox="0 0 120 14" aria-hidden="true">
            <path
              class="branch-ink" d="M5 8 C 32 3, 88 13, 115 6" fill="none" stroke-width="2.4"
              stroke-linecap="round"
            />
            <path class="branch-leaf" d="M86 5 C 90 -1, 98 0, 96 6 C 92 8, 87 8, 86 5 Z" />
          </svg>
          <span v-if="!chat.connected" class="flight-line fl1" />
          <span v-if="!chat.connected" class="flight-line fl2" />
          <span v-if="!chat.connected" class="flight-line fl3" />
        </div>
        <template v-if="chat.connected">
          <h3 class="stage-title">
            {{ t('panel.stageTitle') }}
          </h3>
          <p class="stage-hint">
            {{ hintText }}<span class="hint-caret" />
          </p>
        </template>
        <template v-else>
          <h3 class="stage-title">
            <Shimmer as="span" :duration="1.6">
              {{ t('panel.stageConnecting') }}
            </Shimmer>
          </h3>
          <p class="stage-hint static">
            {{ t('panel.stageHubHint') }}
          </p>
        </template>
      </div>
    </main>

    <footer class="bottom-dock">
      <div class="composer-perch" :class="{ active: chat.connected && chat.streaming }" aria-hidden="true">
        <MynaBird state="thinking" :size="24" />
      </div>
      <BackendPicker />
      <button
        v-if="chat.currentTab"
        class="tab-context-card"
        :class="{ excluded: !chat.currentTabIncluded }"
        type="button"
        @click="chat.toggleCurrentTabIncluded"
      >
        <GlobeIcon class="tab-icon" :size="14" />
        <span class="tab-title">{{ chat.currentTab.title }}</span>
        <span class="tab-action">
          {{ chat.currentTabIncluded ? t('panel.controllingTab') : t('panel.controlTab') }}
        </span>
      </button>

      <PromptInput
        class="myna-prompt"
        multiple
        @submit="handleSubmit"
        @error="handlePromptError"
      >
        <PromptInputBody>
          <InputGroupAddon align="inline-start" class="composer-start">
            <PromptInputActionMenu>
              <PromptInputActionMenuTrigger class="composer-icon" />
              <PromptInputActionMenuContent>
                <PromptInputActionAddAttachments />
              </PromptInputActionMenuContent>
            </PromptInputActionMenu>
          </InputGroupAddon>
          <PromptInputTextarea
            class="myna-textarea"
            :placeholder="t('panel.messagePlaceholder')"
            :disabled="!chat.connected"
          />
          <InputGroupAddon align="inline-end" class="composer-end">
            <button
              v-if="composerLong || composerExpanded"
              class="composer-icon composer-expand"
              type="button"
              :aria-label="composerExpanded ? t('panel.collapseEditor') : t('panel.expandEditor')"
              :aria-pressed="composerExpanded"
              @click="toggleComposerExpanded"
            >
              <Minimize2Icon v-if="composerExpanded" :size="15" />
              <Maximize2Icon v-else :size="15" />
            </button>
            <PromptInputSpeechButton class="composer-icon" />
            <PromptInputSubmit
              :class="['submit-button', chat.streaming ? 'streaming' : 'idle']"
              :disabled="!chat.connected"
              :status="chat.streaming ? 'streaming' : 'ready'"
            />
          </InputGroupAddon>
        </PromptInputBody>
      </PromptInput>
    </footer>

    <HistoryPanel v-if="historyOpen" @close="historyOpen = false" />
    <PluginStore v-if="pluginsOpen" @close="pluginsOpen = false" />
    <SettingsPanel v-if="settingsOpen" @close="settingsOpen = false" />
  </div>
</template>
