<script setup lang="ts">
import { CR_LIST_ITEM_LIMIT, CR_LIST_LIMIT } from '../../api/crunchyrollApi'
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { dnd } from '../../lists/crDnd'
import { createList, crStore } from '../../lists/crStore'
import CrIcon from './CrIcon.vue'

/**
 * The Crunchylists as one line of pills (Crunchyroll's genre chips), scrolling sideways instead of wrapping; each pill is
 * also a drop target while dragging.
 */
const props = defineProps<{ activeId: string | null }>()
const emit = defineEmits<{ open: [listId: string]; drop: [event: DragEvent, listId: string]; over: [event: DragEvent, listId: string] }>()

const { state } = crStore
const rail = ref<HTMLElement | null>(null)
const canLeft = ref(false)
const canRight = ref(false)
const creating = ref(false)
const newTitle = ref('')
const input = ref<HTMLInputElement | null>(null)

function measure() {
  const el = rail.value
  if (!el) return
  canLeft.value = el.scrollLeft > 4
  canRight.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
}
function scrollBy(dir: 1 | -1) {
  rail.value?.scrollBy({ left: dir * (rail.value.clientWidth * 0.7), behavior: 'smooth' })
}
const observer = new ResizeObserver(measure)
onMounted(() => {
  if (rail.value) observer.observe(rail.value)
  measure()
})
onBeforeUnmount(() => observer.disconnect())
watch(() => state.lists.length, () => nextTick(measure))
// keep the active pill in view (opened from a row, from the native page...)
watch(
  () => props.activeId,
  (id) =>
    nextTick(() => {
      const pill = rail.value?.querySelector<HTMLElement>(`[data-list="${id}"]`)
      pill?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
    }),
  { immediate: true },
)

async function startCreate() {
  creating.value = true
  await nextTick()
  input.value?.focus()
}
async function create() {
  const title = newTitle.value.trim()
  creating.value = false
  newTitle.value = ''
  if (!title) return
  const list = await createList(title)
  if (list) emit('open', list.id)
}
</script>

<template>
  <div class="relative mt-5 flex items-center gap-2">
    <div class="relative min-w-0 flex-1">
      <div ref="rail" class="no-scrollbar flex gap-2 overflow-x-auto scroll-smooth py-1" role="tablist" aria-label="Crunchylists" @scroll="measure">
        <button
          v-for="list in state.lists"
          :key="list.id"
          :data-list="list.id"
          type="button"
          role="tab"
          :aria-selected="activeId === list.id"
          class="flex h-9 shrink-0 items-center gap-2 rounded-full border-2 px-4 text-sm whitespace-nowrap transition-colors"
          :class="[
            dnd.overTarget === list.id
              ? 'border-cr bg-cr text-black'
              : activeId === list.id
                ? 'border-white bg-white font-bold text-black'
                : 'border-cr-line text-cr-soft hover:border-cr-muted hover:text-white',
            dnd.ids.length && activeId !== list.id ? 'border-dashed' : '',
          ]"
          @click="emit('open', list.id)"
          @dragover="emit('over', $event, list.id)"
          @dragleave="dnd.overTarget = null"
          @drop="emit('drop', $event, list.id)"
        >
          {{ list.title }}
          <span class="tabular-nums" :class="list.total >= CR_LIST_ITEM_LIMIT ? 'text-cr' : activeId === list.id ? 'text-black/60' : 'text-cr-muted'">{{ list.total }}</span>
        </button>
        <form v-if="creating" class="flex shrink-0 items-center" @submit.prevent="create">
          <input ref="input" v-model="newTitle" class="h-9 w-48 rounded-full border-2 border-cr bg-transparent px-4 text-sm text-white placeholder:text-cr-muted focus:outline-none" placeholder="Nom de la liste" maxlength="60" aria-label="Nom de la nouvelle liste" @blur="create" @keydown.esc="creating = false; newTitle = ''">
        </form>
        <button
          v-else-if="state.lists.length < CR_LIST_LIMIT"
          type="button"
          class="flex h-9 shrink-0 items-center gap-1.5 rounded-full border-2 border-dashed border-cr-line px-4 text-sm text-cr-muted transition-colors hover:border-cr hover:text-cr"
          @click="startCreate"
        >
          <CrIcon name="plus" />Nouvelle liste
        </button>
      </div>
      <!-- fades + arrows when the pills overflow -->
      <template v-if="canLeft">
        <span class="pointer-events-none absolute inset-y-0 left-0 w-16 bg-gradient-to-r from-black to-transparent" />
        <button type="button" class="absolute top-1/2 left-0 flex size-8 -translate-y-1/2 items-center justify-center rounded-full bg-cr-panel text-white shadow-lg hover:bg-cr-hover" aria-label="Listes précédentes" @click="scrollBy(-1)">
          <CrIcon name="chevron-left" />
        </button>
      </template>
      <template v-if="canRight">
        <span class="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-black to-transparent" />
        <button type="button" class="absolute top-1/2 right-0 flex size-8 -translate-y-1/2 items-center justify-center rounded-full bg-cr-panel text-white shadow-lg hover:bg-cr-hover" aria-label="Listes suivantes" @click="scrollBy(1)">
          <CrIcon name="chevron-right" />
        </button>
      </template>
    </div>
    <span class="shrink-0 text-xs text-cr-muted tabular-nums" :title="`Crunchyroll limite à ${CR_LIST_LIMIT} Crunchylists`">{{ state.lists.length }}/{{ CR_LIST_LIMIT }}</span>
  </div>
</template>
