<script setup lang="ts">
import { computed, ref } from 'vue'

/** Crunchyroll-like solid stars (as on a series page), for the rating of the integration. Click the current value to clear it. */
const props = defineProps<{ modelValue: number | null }>()
const emit = defineEmits<{ 'update:modelValue': [value: number | null] }>()

const hover = ref<number | null>(null)
const shown = computed(() => hover.value ?? props.modelValue ?? 0)
</script>

<template>
  <div role="radiogroup" aria-label="Ma note" class="inline-flex" @mouseleave="hover = null">
    <button
      v-for="n in 5"
      :key="n"
      type="button"
      role="radio"
      :aria-checked="modelValue === n"
      :aria-label="`${n} étoile${n > 1 ? 's' : ''}`"
      :title="modelValue === n ? 'Retirer ma note' : `Noter ${n}/5`"
      class="p-px"
      @mouseenter="hover = n"
      @focus="hover = n"
      @blur="hover = null"
      @click="emit('update:modelValue', modelValue === n ? null : n)"
    >
      <svg viewBox="0 0 24 24" class="size-[18px] transition-colors" :class="n <= shown ? (hover != null ? 'fill-cr' : 'fill-white') : 'fill-[#4a4a4a]'" aria-hidden="true">
        <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z" />
      </svg>
    </button>
  </div>
</template>
