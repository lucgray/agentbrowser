<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from '@/lib/utils'

// Lightweight CodeBlock: the upstream ai-elements code-block pulls in shiki
// for syntax highlighting, which is heavy for an extension bundle. This
// implementation keeps the same props API (code, language) and renders clean
// preformatted mono text — adequate for tool input/output JSON payloads.
interface Props {
  code: string
  language?: string
  class?: HTMLAttributes['class']
}

const props = defineProps<Props>()
</script>

<template>
  <pre
    :data-language="props.language"
    :class="cn('overflow-x-auto p-3 text-xs leading-relaxed font-mono whitespace-pre-wrap break-all', props.class)"
  ><code>{{ props.code }}</code></pre>
</template>
