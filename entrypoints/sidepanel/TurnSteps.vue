<script setup lang="ts">
import type { ToolCallView, TurnStep } from '../../shared/domain/chat'
import { BrainIcon, ChevronDownIcon, HammerIcon, WrenchIcon, XCircleIcon } from '@lucide/vue'
import { computed } from 'vue'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Loader } from '@/components/ai-elements/loader'
import { Shimmer } from '@/components/ai-elements/shimmer'
import { CodeBlock } from '@/components/ai-elements/code-block'
import { t } from '../../shared/i18n'

// A turn's work as one chronological step sequence — the shape ChatGPT uses:
// thinking segments and tool calls interleave in production order, nested
// detail hangs off a left guide rail, and once the turn finishes the whole
// sequence folds into a single outermost "Worked for Ns" line.
const props = defineProps<{
  steps?: TurnStep[]
  legacyThinking?: string
  legacyToolCalls?: ToolCallView[]
  active?: boolean
}>()

interface NormalTool extends ToolCallView { kind: 'tool' }
type NormalStep = TurnStep | NormalTool

// Messages persisted before the steps field existed carry only the flat
// mirrors — approximate a sequence so they still render (thinking first,
// then tools; the true interleaving was never recorded for them).
const ordered = computed<NormalStep[]>(() => {
  if (props.steps?.length) return props.steps
  const out: NormalStep[] = []
  if (props.legacyThinking) {
    out.push({ kind: 'thinking', id: 'legacy-thinking', text: props.legacyThinking, startedAt: 0 })
  }
  for (const call of props.legacyToolCalls ?? []) out.push({ kind: 'tool', ...call })
  return out
})

const seconds = computed(() => {
  const starts: number[] = []
  const ends: number[] = []
  for (const step of ordered.value) {
    if (step.startedAt) starts.push(step.startedAt)
    if (step.kind === 'tool' && step.endedAt) ends.push(step.endedAt)
  }
  if (!starts.length) return null
  const span = (ends.length ? Math.max(...ends) : Date.now()) - Math.min(...starts)
  return Math.max(0, Math.round(span / 1000))
})

function isTrailingThinking(index: number): boolean {
  return props.active === true && index === ordered.value.length - 1
}

function toolTitle(call: ToolCallView) {
  const generic = !call.tool || call.tool === 'tool'
  if (generic) return call.label || call.tool
  return call.label ? `${call.tool} · ${call.label}` : call.tool
}

function formatJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? ''
  } catch {
    return String(value)
  }
}
</script>

<template>
  <div v-if="ordered.length" class="turn-steps" :class="{ active }">
    <Collapsible :default-open="false" class="work-rollup">
      <CollapsibleTrigger v-if="!active" class="step-line work-line group">
        <HammerIcon class="step-glyph" />
        <span class="step-label">
          {{ seconds != null ? t('panel.workedDuration', { seconds }) : t('panel.worked') }}
        </span>
        <ChevronDownIcon class="step-chevron" />
      </CollapsibleTrigger>

      <!-- while the turn is live the sequence streams openly; after completion
           it lives inside the rollup line above -->
      <component :is="active ? 'div' : CollapsibleContent" class="steps-rail">
        <div v-for="(step, index) in ordered" :key="step.id || index" class="step">
          <!-- thinking segment -->
          <Collapsible v-if="step.kind === 'thinking'" :default-open="isTrailingThinking(index)">
            <CollapsibleTrigger class="step-line group">
              <BrainIcon class="step-glyph" />
              <span class="step-label">
                <Shimmer v-if="isTrailingThinking(index)" as="span" :duration="1.2">
                  {{ t('panel.thinking') }}
                </Shimmer>
                <template v-else>
                  {{ t('panel.thoughtDone') }}
                </template>
              </span>
              <ChevronDownIcon class="step-chevron" />
            </CollapsibleTrigger>
            <CollapsibleContent class="step-body">
              <div class="step-text">
                {{ step.text }}
              </div>
            </CollapsibleContent>
          </Collapsible>

          <!-- tool call -->
          <Collapsible v-else>
            <CollapsibleTrigger class="step-line group">
              <WrenchIcon class="step-glyph" />
              <span class="step-label">
                <Shimmer v-if="step.status === 'running'" as="span" :duration="1.2">
                  {{ toolTitle(step) }}
                </Shimmer>
                <template v-else>
                  {{ toolTitle(step) }}
                </template>
              </span>
              <Loader v-if="step.status === 'running'" :size="13" class="step-state" />
              <XCircleIcon v-else-if="step.status === 'failed'" class="step-state step-failed" />
              <ChevronDownIcon class="step-chevron" />
            </CollapsibleTrigger>
            <CollapsibleContent class="step-body">
              <div v-if="step.args != null" class="step-detail">
                <div class="step-detail-label">
                  {{ t('panel.toolParams') }}
                </div>
                <CodeBlock :code="formatJson(step.args)" language="json" />
              </div>
              <div v-if="step.summary" class="step-detail">
                <div class="step-detail-label">
                  {{ step.status === 'failed' ? t('panel.toolError') : t('panel.toolResult') }}
                </div>
                <div class="step-text" :class="{ 'step-failed-text': step.status === 'failed' }">
                  {{ step.summary }}
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </div>
      </component>
    </Collapsible>
  </div>
</template>

<style scoped>
.turn-steps {
  display: flex;
  flex-direction: column;
}
.work-rollup {
  display: flex;
  flex-direction: column;
}

/* one quiet line per step; the row itself is the click target */
.step-line {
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
.step-line:hover {
  color: var(--ac-text);
  background: var(--ac-bg-2);
}
.step-glyph {
  width: 14px;
  height: 14px;
  flex: none;
  opacity: 0.7;
}
.step-label {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.step-chevron {
  width: 14px;
  height: 14px;
  flex: none;
  opacity: 0.55;
  transition: transform 0.16s ease;
}
.group[data-state='open'] > .step-chevron,
.step-line[data-state='open'] .step-chevron {
  transform: rotate(180deg);
}
.step-state {
  flex: none;
  opacity: 0.8;
}
.step-failed {
  width: 14px;
  height: 14px;
  color: var(--ac-error);
}

/* nested detail hangs off the left guide rail, aligned under the glyph */
.steps-rail {
  margin-left: 13px;
  padding-left: 10px;
  border-left: 1.5px solid var(--ac-border-soft, var(--ac-border));
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.step-body {
  margin-left: 13px;
  padding: 2px 0 8px 10px;
  border-left: 1.5px solid var(--ac-border-soft, var(--ac-border));
}
.step-text {
  color: var(--ac-text-muted);
  font-size: 12.5px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}
.step-detail {
  margin-bottom: 6px;
}
.step-detail-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--ac-text-muted);
  opacity: 0.75;
  margin-bottom: 3px;
}
.step-detail :deep(pre) {
  background: var(--ac-bg-1);
  border-radius: 8px;
  max-height: 180px;
  overflow: auto;
}
.step-failed-text {
  color: var(--ac-error);
}

/* while streaming the rail is the document flow — no rollup chrome */
.active .steps-rail {
  border-left: none;
  margin-left: 0;
  padding-left: 0;
}
.active .step-body {
  margin-left: 13px;
}
</style>
