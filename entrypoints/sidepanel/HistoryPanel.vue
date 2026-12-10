<script setup lang="ts">
import { XIcon } from '@lucide/vue'
import { onMounted } from 'vue'
import { t } from '../../shared/i18n'
import { useChatStore } from '../../shared/stores/chat'

const emit = defineEmits<{ (e: 'close'): void }>()
const chat = useChatStore()

onMounted(() => {
  chat.refreshHistory()
})

function stamp(ts?: number): string {
  if (!ts) return ''
  const d = new Date(ts)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (sameDay) return hm
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`
}

function open(chatId?: string) {
  if (!chatId) return
  chat.resumeChat(chatId)
  emit('close')
}
</script>

<template>
  <div class="history-overlay" @click.self="emit('close')">
    <div class="history-card">
      <div class="history-head">
        <span class="history-title">{{ t('panel.history') }}</span>
        <button class="history-close" type="button" @click="emit('close')">
          <XIcon :size="15" />
        </button>
      </div>
      <div class="history-list">
        <div v-if="!chat.history.length" class="history-empty">
          {{ t('panel.historyEmpty') }}
        </div>
        <button
          v-for="item in chat.history"
          :key="item.chatId"
          class="history-row"
          type="button"
          @click="open(item.chatId)"
        >
          <span class="history-row-title">{{ item.title || t('panel.historyUntitled') }}</span>
          <span class="history-row-time">{{ stamp(item.updatedAt) }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.history-overlay {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 46px;
  background: color-mix(in srgb, var(--ac-text) 8%, transparent);
}
.history-card {
  width: calc(100% - 32px);
  max-height: 70vh;
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  background: var(--ac-bg-1);
  box-shadow: 0 12px 40px rgba(16, 26, 21, 0.18), inset 0 0 0 1px var(--ac-border-soft);
  overflow: hidden;
}
.history-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px 8px 14px;
  box-shadow: inset 0 -1px 0 var(--ac-border-soft);
}
.history-title {
  font-size: 13px;
  font-weight: 620;
  color: var(--ac-text);
}
.history-close {
  display: flex;
  padding: 4px;
  border-radius: 6px;
  color: var(--ac-text-muted);
  cursor: pointer;
}
.history-close:hover {
  background: var(--ac-bg-2);
  color: var(--ac-text);
}
.history-list {
  overflow-y: auto;
  padding: 4px;
}
.history-empty {
  padding: 22px 12px;
  text-align: center;
  font-size: 12.5px;
  color: var(--ac-text-muted);
}
.history-row {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  text-align: left;
  cursor: pointer;
}
.history-row:hover {
  background: var(--ac-bg-2);
}
.history-row-title {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  color: var(--ac-text);
}
.history-row-time {
  flex: none;
  font-size: 11px;
  color: var(--ac-text-muted);
}
</style>
