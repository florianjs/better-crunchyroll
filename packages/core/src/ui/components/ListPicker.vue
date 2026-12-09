<script setup lang="ts">
import { CR_LIST_ITEM_LIMIT, CR_LIST_LIMIT } from '../../api/crunchyrollApi'
import { ref } from 'vue'
import { createList, crStore } from '../../lists/crStore'
import CrIcon from './CrIcon.vue'

/**
 * Crunchyroll-style menu of the Crunchylists.
 * toggle: one show, a checkbox per list (membership). pick: choose the target list of a bulk action.
 */
const props = defineProps<{ mode: 'toggle' | 'pick'; member?: string[]; exclude?: string; title?: string; seedIds?: string[] }>()
const emit = defineEmits<{ toggle: [listId: string]; pick: [listId: string]; close: [] }>()

const { state } = crStore
const newTitle = ref('')

async function create() {
  const title = newTitle.value.trim()
  if (!title) return
  const list = await createList(title, props.seedIds ?? [])
  newTitle.value = ''
  if (list) emit('close')
}
</script>

<template>
  <div class="fixed inset-0 z-40" @click="emit('close')" @contextmenu.prevent="emit('close')" />
  <div class="menu-cr w-80" role="menu" @click.stop>
    <p v-if="title" class="px-5 pt-1 pb-2 text-xs font-bold tracking-wide text-cr-muted uppercase">{{ title }}</p>
    <button
      v-for="list in state.lists.filter((l) => l.id !== exclude)"
      :key="list.id"
      type="button"
      :role="mode === 'toggle' ? 'menuitemcheckbox' : 'menuitem'"
      :aria-checked="mode === 'toggle' ? (member?.includes(list.id) ?? false) : undefined"
      class="menu-item-cr"
      :disabled="mode === 'pick' && list.total >= CR_LIST_ITEM_LIMIT"
      @click="mode === 'toggle' ? emit('toggle', list.id) : (emit('pick', list.id), emit('close'))"
    >
      <span v-if="mode === 'toggle'" :class="member?.includes(list.id) ? 'check-cr-on' : 'check-cr'">
        <CrIcon name="check" class="size-3" />
      </span>
      <span class="min-w-0 flex-1 truncate">{{ list.title }}</span>
      <span class="text-sm tabular-nums text-cr-muted">{{ list.total }}/{{ CR_LIST_ITEM_LIMIT }}</span>
    </button>
    <form v-if="state.lists.length < CR_LIST_LIMIT" class="mt-1 flex items-center gap-2 border-t border-cr-line px-5 pt-2" @submit.prevent="create">
      <CrIcon name="plus" class="text-cr" />
      <input v-model="newTitle" class="input-cr min-w-0 flex-1 border-b text-sm" placeholder="Créer une Crunchylist" maxlength="60">
    </form>
    <p v-else class="mt-1 border-t border-cr-line px-5 pt-2 text-sm text-cr-muted">{{ CR_LIST_LIMIT }} Crunchylists maximum.</p>
  </div>
</template>
