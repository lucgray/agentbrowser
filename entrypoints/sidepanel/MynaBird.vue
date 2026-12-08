<script lang="ts">
export type MynaBirdState = 'idle' | 'connecting' | 'thinking' | 'done' | 'offline'
</script>

<script setup lang="ts">
import type { PropType } from 'vue'

defineProps({
  state: {
    type: String as PropType<MynaBirdState>,
    default: 'idle',
  },
  size: {
    type: Number,
    default: 56,
  },
  // still strips all looping motion — for message avatars and other quiet spots
  still: {
    type: Boolean,
    default: false,
  },
})
</script>

<template>
  <svg
    class="myna-bird"
    :class="[`is-${state}`, { 'is-still': still }]"
    :width="size"
    :height="size"
    viewBox="0 0 64 64"
    aria-hidden="true"
  >
    <g class="mb-bob">
      <g class="mb-lean">
        <g class="mb-tail">
          <path class="mb-ink" d="M15 40 L4 48 L13.5 47 Z" />
          <path class="mb-ink" d="M17 44 L7 54 L16.5 51 Z" />
        </g>
        <g class="mb-body-g">
          <path
            class="mb-ink"
            d="M29 16 C40 16 49 25 49 36 C49 47 40 54 29 54 C19 54 11 47 11 37 C11 26 19 16 29 16 Z"
          />
          <g class="mb-wing-g">
            <path class="mb-wing" d="M23 29 L37 35 L30 39 L36 46 L20 38 L25 35 Z" />
          </g>
          <g class="mb-feet">
            <rect class="mb-ink" x="23.5" y="52.5" width="2.2" height="5.5" rx="1.1" />
            <rect class="mb-ink" x="30.5" y="52.5" width="2.2" height="5.5" rx="1.1" />
          </g>
        </g>
        <g class="mb-head">
          <circle class="mb-ink" cx="41" cy="23" r="10.5" />
          <path class="mb-beak" d="M50.5 25.5 L59 28.5 L50.5 31 Z" />
          <g class="mb-eye">
            <circle class="mb-eye-white" cx="43.5" cy="21.5" r="3.1" />
            <circle class="mb-pupil" cx="44.3" cy="21.5" r="1.6" />
          </g>
        </g>
      </g>
    </g>
  </svg>
</template>

<style scoped>
.myna-bird {
  display: inline-block;
  overflow: visible;
}

.mb-ink {
  fill: var(--ac-text);
}

.mb-wing {
  fill: var(--ac-accent);
}

.mb-beak {
  fill: var(--ac-warn);
}

.mb-eye-white {
  fill: var(--ac-bg-0);
}

.mb-pupil {
  fill: var(--ac-text);
}

.mb-bob,
.mb-lean,
.mb-head,
.mb-wing-g,
.mb-eye,
.mb-tail,
.mb-feet,
.mb-body-g {
  transform-box: fill-box;
}

/* ---- poses: static transforms per state, intentional even without motion ---- */
.is-connecting .mb-lean {
  transform: rotate(9deg);
  transform-origin: 50% 60%;
}

.is-connecting .mb-feet {
  opacity: 0;
}

.is-thinking .mb-lean {
  transform: rotate(3deg) translateY(1px);
  transform-origin: 50% 100%;
}

.is-thinking .mb-head {
  transform: rotate(11deg);
  transform-origin: 45% 80%;
}

.is-offline .mb-lean {
  transform: rotate(-2deg) translateY(1.5px);
  transform-origin: 50% 100%;
}

.is-offline .mb-head {
  transform: rotate(16deg) translateY(2px);
  transform-origin: 50% 85%;
}

.is-offline .mb-eye {
  transform: scaleY(0.12);
  transform-origin: 50% 50%;
}

.is-offline .mb-wing-g {
  transform: rotate(-6deg);
  transform-origin: 30% 20%;
}

/* ---- behavior loops: motion reports state ---- */
@keyframes mb-breathe {
  0%,
  100% {
    transform: scaleY(1) scaleX(1);
  }
  50% {
    transform: scaleY(1.022) scaleX(1.008);
  }
}

@keyframes mb-blink {
  0%,
  91%,
  100% {
    transform: scaleY(1);
  }
  94% {
    transform: scaleY(0.1);
  }
  97% {
    transform: scaleY(1);
  }
}

@keyframes mb-head-cock {
  0%,
  82%,
  100% {
    transform: rotate(0deg);
  }
  86%,
  92% {
    transform: rotate(6deg);
  }
}

@keyframes mb-flap {
  0%,
  100% {
    transform: rotate(18deg);
  }
  50% {
    transform: rotate(-38deg);
  }
}

@keyframes mb-hover {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-3.5px);
  }
}

@keyframes mb-read-sway {
  0%,
  100% {
    transform: rotate(11deg);
  }
  30% {
    transform: rotate(8deg);
  }
  65% {
    transform: rotate(13deg);
  }
}

@keyframes mb-sleep-breathe {
  0%,
  100% {
    transform: rotate(-2deg) translateY(1.5px) scaleY(1);
  }
  50% {
    transform: rotate(-2deg) translateY(1.5px) scaleY(1.035);
  }
}

@keyframes mb-hop {
  0% {
    transform: translateY(0);
  }
  35% {
    transform: translateY(-5px);
  }
  70% {
    transform: translateY(1px) scaleY(0.96);
  }
  100% {
    transform: translateY(0) scaleY(1);
  }
}

.is-idle .mb-body-g {
  transform-origin: 50% 100%;
  animation: mb-breathe 4.2s var(--ac-ease) infinite;
}

.is-idle .mb-eye {
  transform-origin: 50% 50%;
  animation: mb-blink 4.8s linear infinite;
}

.is-idle .mb-head {
  transform-origin: 45% 80%;
  animation: mb-head-cock 9s var(--ac-ease) infinite;
}

.is-connecting .mb-wing-g {
  transform-origin: 28% 18%;
  animation: mb-flap 0.46s ease-in-out infinite;
}

.is-connecting .mb-bob {
  animation: mb-hover 0.9s ease-in-out infinite;
}

.is-thinking .mb-head {
  transform-origin: 45% 80%;
  animation: mb-read-sway 2.6s ease-in-out infinite;
}

.is-thinking .mb-eye {
  transform-origin: 50% 50%;
  animation: mb-blink 3.6s linear infinite;
}

.is-offline .mb-lean {
  transform-origin: 50% 100%;
  animation: mb-sleep-breathe 6s ease-in-out infinite;
}

.is-done .mb-bob {
  animation: mb-hop 0.5s cubic-bezier(0.16, 1, 0.3, 1) 1;
}

/* quiet instances: presence without noise */
.is-still * {
  animation: none !important;
}

@media (prefers-reduced-motion: reduce) {
  .myna-bird * {
    animation: none !important;
  }
}
</style>
