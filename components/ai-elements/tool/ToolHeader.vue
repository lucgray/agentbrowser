<script setup lang="ts">
import type { DynamicToolUIPart, ToolUIPart } from 'ai'
import type { HTMLAttributes } from 'vue'
import { ChevronDownIcon, WrenchIcon, XCircleIcon } from '@lucide/vue'
import { CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'
import { computed } from 'vue'
import { Loader } from '../loader'
import { Shimmer } from '../shimmer'

type ToolHeaderProps = {
  title?: string
  class?: HTMLAttributes['class']
} & (
  | { type: ToolUIPart['type'], state: ToolUIPart['state'], toolName?: never }
  | { type: DynamicToolUIPart['type'], state: DynamicToolUIPart['state'], toolName: string }
)

const props = defineProps<ToolHeaderProps>()

const derivedName = computed(() =>
  props.type === 'dynamic-tool'
    ? props.toolName
    : props.type.split('-').slice(1).join('-'),
)

// quiet line semantics: active states shimmer and spin, failure goes red,
// completion is visually silent — the line itself is enough.
const isActive = computed(() =>
  props.state === 'input-streaming' || props.state === 'input-available'
  || props.state === 'approval-requested',
)
const isFailed = computed(() =>
  props.state === 'output-error' || props.state === 'output-denied',
)
</script>

<template>
  <CollapsibleTrigger
    :class="
      cn(
        'flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-muted-foreground text-[13px] transition-colors hover:bg-accent/60 hover:text-foreground',
        props.class,
      )
    "
    v-bind="$attrs"
  >
    <WrenchIcon class="size-3.5 shrink-0 opacity-70" />
    <span class="min-w-0 flex-1 truncate">
      <Shimmer v-if="isActive" as="span" :duration="1.2">
        {{ props.title ?? derivedName }}
      </Shimmer>
      <template v-else>
        {{ props.title ?? derivedName }}
      </template>
    </span>
    <Loader v-if="isActive" :size="13" class="shrink-0 opacity-80" />
    <XCircleIcon v-else-if="isFailed" class="size-3.5 shrink-0 text-red-600" />
    <ChevronDownIcon
      class="size-3.5 shrink-0 opacity-60 transition-transform group-data-[state=open]:rotate-180"
    />
  </CollapsibleTrigger>
</template>
