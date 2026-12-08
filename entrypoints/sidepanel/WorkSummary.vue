<script setup lang="ts">
import type { ToolCallView } from '../../shared/domain/chat'
import { ChevronDownIcon, HammerIcon } from '@lucide/vue'
import { computed } from 'vue'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { t } from '../../shared/i18n'

// ChatGPT-style work rollup: while the turn is live the individual tool lines
// stream openly; once the turn ends they collapse into a single quiet
// "Worked for Ns" line that expands back into the steps on click.
const props = defineProps<{
  toolCalls: ToolCallView[]
  active?: boolean
}>()

const grouped = computed(() => !props.active)

const seconds = computed(() => {
  const starts = props.toolCalls.map((c) => c.startedAt).filter((v): v is number => typeof v === 'number')
  const ends = props.toolCalls.map((c) => c.endedAt).filter((v): v is number => typeof v === 'number')
  if (!starts.length) return null
  const span = (ends.length ? Math.max(...ends) : Date.now()) - Math.min(...starts)
  return Math.max(0, Math.round(span / 1000))
})
</script>

<template>
  <!-- live turn: steps stream openly -->
  <div v-if="!grouped" class="work-lines">
    <slot />
  </div>

  <!-- finished turn: one quiet summary line, expandable back into the steps -->
  <Collapsible v-else class="work-summary">
    <CollapsibleTrigger class="work-summary-trigger group">
      <HammerIcon class="size-3.5 shrink-0 opacity-70" />
      <span class="min-w-0 flex-1 truncate">
        {{ seconds != null ? t('panel.workedDuration', { seconds }) : t('panel.worked') }}
      </span>
      <ChevronDownIcon class="size-3.5 shrink-0 opacity-60 transition-transform group-data-[state=open]:rotate-180" />
    </CollapsibleTrigger>
    <CollapsibleContent class="work-lines work-summary-steps">
      <slot />
    </CollapsibleContent>
  </Collapsible>
</template>

<style scoped>
.work-lines {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.work-summary-trigger {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 8px;
  border-radius: 6px;
  padding: 4px 6px;
  text-align: left;
  font-size: 13px;
  color: var(--ac-text-muted);
  cursor: pointer;
  transition: color 0.15s ease, background-color 0.15s ease;
}
.work-summary-trigger:hover {
  color: var(--ac-text);
  background: var(--ac-bg-2);
}
.work-summary-steps {
  margin-left: 12px;
  padding-left: 8px;
  border-left: 1px solid var(--ac-border-soft, var(--ac-border));
}
</style>
