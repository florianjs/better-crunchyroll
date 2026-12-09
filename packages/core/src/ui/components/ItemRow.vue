<script setup lang="ts">
import { crSeriesUrl, type CrList } from '../../api/crunchyrollApi'
import type { CrEntryState } from '../../integration'
import { progressOf, relativeDays, type CrItem } from '../../lists/crLists'
import type { ExternalRating } from '../../ratings/anilist'
import { computed, ref } from 'vue'
import { dnd, setDragGhost } from '../../lists/crDnd'
import { integrationRef, crStore, rate, reorder, setFavorite, setStatus, setWatchlist, toggleInList, type CrTab } from '../../lists/crStore'
import CrIcon from './CrIcon.vue'
import CrStars from './CrStars.vue'
import LangTags from './LangTags.vue'
import ListPicker from './ListPicker.vue'
import RatingBadges from './RatingBadges.vue'

const props = defineProps<{
  item: CrItem
  /** Position in the full list (reorder). */
  index: number
  total: number
  tab: CrTab
  selected: boolean
  /** Some row is selected: checkboxes stay visible. */
  selecting: boolean
  reorderable: boolean
  dragIds: () => string[]
  entry: CrEntryState | undefined
  external: ExternalRating | null | undefined
  layout: 'rows' | 'grid'
}>()
const emit = defineEmits<{ select: [event: MouseEvent]; remove: []; openList: [listId: string] }>()

const { state } = crStore
const integration = integrationRef
const pickerOpen = ref(false)
const moreOpen = ref(false)
const series = computed(() => props.item.series)
const progress = computed(() => progressOf(props.item))
const percent = computed(() => {
  const h = props.item.history
  if (!h) return 0
  return progress.value === 'finished' ? 100 : Math.min(100, (h.episodesCompleted / (series.value?.episodes || h.episodesSeen || 1)) * 100)
})
const lists = computed(() =>
  props.item.lists
    .map((id) => state.lists.find((l) => l.id === id))
    .filter((l): l is CrList => !!l && !(props.tab.kind === 'list' && l.id === props.tab.id)),
)
const url = computed(() => crSeriesUrl({ id: props.item.seriesId, slug: series.value?.slug ?? '' }))
const listId = computed(() => (props.tab.kind === 'list' ? props.tab.id : null))
const removeLabel = computed(() =>
  props.tab.kind === 'favorites' ? 'Retirer des favoris' : props.tab.kind === 'watchlist' ? 'Retirer de la watchlist' : 'Retirer de la Crunchylist',
)
const size = computed(() => {
  const s = series.value
  if (!s) return null
  return `${s.seasons > 1 ? `${s.seasons} saisons · ` : ''}${s.episodes} ép.`
})

function onDragStart(event: DragEvent) {
  const ids = props.dragIds()
  dnd.ids = ids
  dnd.from = props.tab
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'copyMove'
    event.dataTransfer.setData('text/plain', ids.join(','))
  }
  setDragGhost(event, ids.length, props.item.title)
}

function onDragOver(event: DragEvent) {
  if (!props.reorderable || !dnd.ids.length) return
  event.preventDefault()
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const after = props.layout === 'grid' ? event.clientX > rect.left + rect.width / 2 : event.clientY > rect.top + rect.height / 2
  dnd.overIndex = props.index + (after ? 1 : 0)
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
}

function toEdge(where: 'top' | 'bottom') {
  moreOpen.value = false
  if (listId.value) reorder(listId.value, props.dragIds(), where === 'top' ? 0 : props.total)
}

function onStatus(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  setStatus([props.item.seriesId], value || null)
}

const indicator = computed(() => (dnd.overIndex === props.index ? 'before' : dnd.overIndex === props.index + 1 && props.index === props.total - 1 ? 'after' : null))
</script>

<template>
  <!-- rows: as the native Crunchylist rows, denser and with the ratings in their own column -->
  <li
    v-if="layout === 'rows'"
    class="group relative flex items-center gap-4 border-b-2 border-cr-line/70 py-3 pr-1 pl-2 transition-colors"
    :class="[selected ? 'bg-cr-panel' : 'hover:bg-[#141414]', dnd.ids.includes(item.seriesId) ? 'opacity-40' : '']"
    draggable="true"
    @dragstart="onDragStart"
    @dragover="onDragOver"
  >
    <span v-if="indicator === 'before'" class="pointer-events-none absolute inset-x-0 -top-0.5 h-1 bg-cr" />
    <span v-if="indicator === 'after'" class="pointer-events-none absolute inset-x-0 -bottom-0.5 h-1 bg-cr" />

    <div class="flex w-5 shrink-0 flex-col items-center gap-2">
      <button
        type="button"
        :class="selected ? 'check-cr-on' : ['check-cr', selecting ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100']"
        :aria-pressed="selected"
        :aria-label="`Sélectionner ${item.title}`"
        :title="selected ? 'Désélectionner' : 'Sélectionner (Maj = plage)'"
        @click="emit('select', $event)"
      >
        <CrIcon name="check" class="size-3" />
      </button>
      <span v-if="reorderable" class="cursor-grab text-cr-muted opacity-0 group-hover:opacity-100 hover:text-white active:cursor-grabbing" title="Glisser pour réordonner">
        <CrIcon name="grip" class="size-5" />
      </span>
    </div>

    <a :href="url" class="group/thumb relative block w-44 shrink-0 overflow-hidden rounded-sm bg-cr-panel" draggable="false" :aria-label="item.title" tabindex="-1">
      <img v-if="item.thumbUrl || item.posterUrl" :src="item.thumbUrl ?? item.posterUrl ?? ''" alt="" class="aspect-video w-full transition-transform duration-300 group-hover/thumb:scale-105" :class="item.thumbUrl ? 'object-cover' : 'object-contain'" loading="lazy" draggable="false">
      <span v-else class="block aspect-video w-full" />
      <span class="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover/thumb:opacity-100">
        <CrIcon name="play" filled class="size-8 text-white" />
      </span>
      <span v-if="progress === 'finished'" class="absolute top-1.5 right-1.5 rounded-sm bg-black/80 px-1.5 text-xs font-bold text-white">Vu</span>
      <span v-if="item.history" class="absolute inset-x-0 bottom-0 h-1 bg-white/25"><span class="block h-full bg-cr" :style="{ width: `${percent}%` }" /></span>
    </a>

    <div class="min-w-0 flex-1">
      <a :href="url" class="line-clamp-1 text-base leading-6 font-medium text-white hover:underline" draggable="false" :title="item.title">{{ item.title }}</a>
      <div class="mt-0.5 flex items-center gap-x-2 text-sm whitespace-nowrap text-cr-muted">
        <LangTags :series="series" />
        <template v-if="series?.year"><span aria-hidden="true">•</span><span>{{ series.year }}</span></template>
        <template v-if="size"><span aria-hidden="true">•</span><span>{{ size }}</span></template>
        <template v-if="series?.categories.length"><span aria-hidden="true">•</span><span class="truncate">{{ series.categories.slice(0, 3).join(', ') }}</span></template>
      </div>
      <p v-if="item.history" class="mt-0.5 text-sm text-cr-soft">
        <template v-if="progress === 'finished'">Terminé</template>
        <template v-else>{{ item.history.episodesCompleted }}/{{ series?.episodes ?? '?' }} épisodes vus</template>
        <template v-if="item.history.lastEpisode"> · dernier {{ item.history.lastEpisode }}</template>
        <template v-if="item.history.lastWatchedAt"> {{ relativeDays(item.history.lastWatchedAt) }}</template>
      </p>
      <div v-if="lists.length" class="mt-1.5 flex flex-wrap gap-1">
        <button
          v-for="l in lists"
          :key="l.id"
          type="button"
          class="rounded-full bg-cr-panel px-2 py-px text-xs text-cr-soft transition-colors hover:bg-cr-hover hover:text-white"
          :title="`Ouvrir ${l.title}`"
          @click="emit('openList', l.id)"
        >
          {{ l.title }}
        </button>
      </div>
    </div>

    <div class="flex w-32 shrink-0 flex-col items-end gap-1.5">
      <RatingBadges :series="series" :external="external" />
      <template v-if="integration">
        <CrStars :model-value="entry?.rating ?? null" @update:model-value="rate(item.seriesId, $event)" />
        <select class="trigger-cr py-0.5 text-xs" :value="entry?.status ?? ''" aria-label="Statut" @change="onStatus">
          <option value="">Statut</option>
          <option v-for="s in integration.statuses" :key="s.value" :value="s.value">{{ s.label }}</option>
        </select>
      </template>
    </div>

    <div class="relative flex shrink-0 items-center">
      <button type="button" class="icon-cr" :class="item.isFavorite ? 'text-cr hover:text-cr' : 'opacity-60 group-hover:opacity-100'" :title="item.isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'" @click="setFavorite([item.seriesId], !item.isFavorite)">
        <CrIcon name="heart" :filled="item.isFavorite" class="size-5" />
      </button>
      <button type="button" class="icon-cr" :class="item.inWatchlist ? 'text-cr hover:text-cr' : 'opacity-60 group-hover:opacity-100'" :title="item.inWatchlist ? 'Retirer de la watchlist' : 'Ajouter à la watchlist'" @click="setWatchlist([item.seriesId], !item.inWatchlist)">
        <CrIcon name="bookmark" :filled="item.inWatchlist" class="size-5" />
      </button>
      <div class="relative">
        <button type="button" class="icon-cr text-cr hover:text-[#ff8a47]" title="Ajouter à une Crunchylist" :aria-expanded="pickerOpen" @click="pickerOpen = !pickerOpen">
          <CrIcon name="plus" class="size-5" />
        </button>
        <ListPicker v-if="pickerOpen" class="top-full right-0" mode="toggle" :member="item.lists" :seed-ids="[item.seriesId]" title="Crunchylists" @toggle="toggleInList($event, item.seriesId)" @close="pickerOpen = false" />
      </div>
      <div class="relative">
        <button type="button" class="icon-cr opacity-60 group-hover:opacity-100" title="Plus d'actions" :aria-expanded="moreOpen" @click="moreOpen = !moreOpen">
          <CrIcon name="more" class="size-5" />
        </button>
        <template v-if="moreOpen">
          <div class="fixed inset-0 z-40" @click="moreOpen = false" />
          <div class="menu-cr top-full right-0 w-64" role="menu">
            <template v-if="listId">
              <button type="button" class="menu-item-cr" :disabled="index === 0" @click="toEdge('top')"><CrIcon name="top" />Tout en haut</button>
              <button type="button" class="menu-item-cr" :disabled="index === total - 1" @click="toEdge('bottom')"><CrIcon name="bottom" />Tout en bas</button>
            </template>
            <a :href="url" class="menu-item-cr"><CrIcon name="play" />Ouvrir la série</a>
            <a v-if="external?.url" :href="external.url" target="_blank" rel="noopener noreferrer" class="menu-item-cr" @click="moreOpen = false"><CrIcon name="external" />Fiche AniList</a>
            <button v-if="tab.kind !== 'history'" type="button" class="menu-item-cr text-[#ff8a8a]" @click="moreOpen = false; emit('remove')"><CrIcon name="trash" />{{ removeLabel }}</button>
          </div>
        </template>
      </div>
    </div>
  </li>

  <!-- grid: as the browse cards (tall poster, title, languages) with the ratings on the poster -->
  <li v-else class="group relative" :class="dnd.ids.includes(item.seriesId) ? 'opacity-40' : ''" draggable="true" @dragstart="onDragStart" @dragover="onDragOver">
    <span v-if="indicator === 'before'" class="pointer-events-none absolute inset-y-0 -left-2.5 w-1 bg-cr" />
    <span v-if="indicator === 'after'" class="pointer-events-none absolute inset-y-0 -right-2.5 w-1 bg-cr" />
    <a :href="url" class="relative block overflow-hidden rounded-sm bg-cr-panel" :class="selected ? 'outline-4 outline-cr' : ''" draggable="false">
      <img v-if="item.posterUrl" :src="item.posterUrl" alt="" class="aspect-[2/3] w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" loading="lazy" draggable="false">
      <span v-else class="block aspect-[2/3] w-full" />
      <span class="absolute inset-x-0 bottom-0 flex items-end bg-gradient-to-t from-black/85 to-transparent px-2 pt-8 pb-2">
        <RatingBadges :series="series" :external="external" size="sm" />
      </span>
      <span v-if="progress === 'finished'" class="absolute top-2 right-2 rounded-sm bg-black/80 px-1.5 text-xs font-bold text-white">Vu</span>
      <span v-if="item.history" class="absolute inset-x-0 bottom-0 h-1 bg-white/25"><span class="block h-full bg-cr" :style="{ width: `${percent}%` }" /></span>
    </a>
    <button type="button" class="absolute top-2 left-2 bg-black/60" :class="selected ? 'check-cr-on' : ['check-cr border-white', selecting ? '' : 'opacity-0 group-hover:opacity-100']" :aria-pressed="selected" :aria-label="`Sélectionner ${item.title}`" @click="emit('select', $event)">
      <CrIcon name="check" class="size-3" />
    </button>
    <div class="absolute top-1 right-1 flex flex-col" :class="progress === 'finished' ? 'top-9' : ''">
      <button type="button" class="icon-cr size-8 bg-black/60" :class="item.isFavorite ? 'text-cr hover:text-cr' : 'opacity-0 group-hover:opacity-100'" :title="item.isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'" @click="setFavorite([item.seriesId], !item.isFavorite)">
        <CrIcon name="heart" :filled="item.isFavorite" class="size-4" />
      </button>
      <div class="relative">
        <button type="button" class="icon-cr size-8 bg-black/60 text-cr opacity-0 group-hover:opacity-100" title="Ajouter à une Crunchylist" @click="pickerOpen = !pickerOpen">
          <CrIcon name="plus" class="size-4" />
        </button>
        <ListPicker v-if="pickerOpen" class="top-full right-0" mode="toggle" :member="item.lists" :seed-ids="[item.seriesId]" title="Crunchylists" @toggle="toggleInList($event, item.seriesId)" @close="pickerOpen = false" />
      </div>
    </div>
    <a :href="url" class="mt-2 line-clamp-2 text-sm leading-5 font-bold text-white hover:underline" draggable="false">{{ item.title }}</a>
    <p class="mt-1 text-sm text-cr-muted"><LangTags :series="series" /></p>
    <CrStars v-if="integration" class="mt-1" :model-value="entry?.rating ?? null" @update:model-value="rate(item.seriesId, $event)" />
  </li>
</template>
