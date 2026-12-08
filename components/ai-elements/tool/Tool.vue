<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { Collapsible } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'

type ToolProps = InstanceType<typeof Collapsible>['$props']

interface Props extends /* @vue-ignore */ ToolProps {
  class?: HTMLAttributes['class']
}

const props = defineProps<Props>()
</script>

<template>
  <!-- quiet GPT-style line: no card chrome, the row itself is the affordance -->
  <Collapsible
    :class="cn('group not-prose w-full', props.class)"
    v-bind="$attrs"
  >
    <slot />
  </Collapsible>
</template>
