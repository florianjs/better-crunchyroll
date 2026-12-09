<script setup lang="ts">
import { crEpisodeUrl, crSeriesUrl, type CrHistoryEpisode, type CrSeries } from '../../api/crunchyrollApi'
import { formatMinutes, relativeDays } from '../../lists/crLists'
import type { ExternalRating } from '../../ratings/anilist'
import { computed, ref } from 'vue'
import { crStore, setWatchlist, toggleInList } from '../../lists/crStore'
import CrIcon from './CrIcon.vue'
import ListPicker from './ListPicker.vue'
import RatingBadges from './RatingBadges.vue'

/** One episode of the watch history: as the site's history cards, in a row. */
const props = defineProps<{ episode: CrHistoryEpisode; series: CrSeries | null; external: ExternalRating | null | undefined; lists: string[]; inWatchlist: boolean }>()

const { state } = crStore
const pickerOpen = ref(false)
const watchUrl = computed(() => crEpisodeUrl(props.episode))
const seriesUrl = computed(() => crSeriesUrl({ id: props.episode.seriesId, slug: props.series?.slug ?? '' }))
const percent = computed(() => {
  const e = props.episode
  if (e.fullyWatched) return 100
  return e.durationMs ? Math.min(100, ((e.playhead * 1000) / e.durationMs) * 100) : 0
})
const left = computed(() => {
  const e = props.episode
  return !e.fullyWatched && e.durationMs ? formatMinutes(e.durationMs - e.playhead * 1000) : null
})
const time = computed(() => {
  const at = props.episode.playedAt
  if (!at) return null
  const d = new Date(at)
  return `${relativeDays(at)} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
})
const listCount = computed(() => props.lists.filter((id) => state.lists.some((l) => l.id === id)).length)
</script>

<template>
  <li class="group flex items-center gap-4 border-b-2 border-cr-line/70 py-3 pr-1 pl-2 transition-colors hover:bg-[#141414]">
    <a :href="watchUrl" class="group/thumb relative block w-44 shrink-0 overflow-hidden rounded-sm bg-cr-panel" :aria-label="`Regarder ${episode.seriesTitle} ${episode.label ?? ''}`">
      <img v-if="episode.thumbUrl" :src="episode.thumbUrl" alt="" class="aspect-video w-full object-cover transition-transform duration-300 group-hover/thumb:scale-105" loading="lazy">
      <span v-else class="block aspect-video w-full" />
      <span class="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover/thumb:opacity-100">
        <CrIcon name="play" filled class="size-8 text-white" />
      </span>
      <span v-if="episode.durationMs" class="absolute right-1.5 bottom-2.5 rounded-sm bg-black/80 px-1.5 text-xs font-bold text-white">{{ formatMinutes(episode.durationMs) }}</span>
      <span class="absolute inset-x-0 bottom-0 h-1 bg-white/25"><span class="block h-full bg-cr" :style="{ width: `${percent}%` }" /></span>
    </a>

    <div class="min-w-0 flex-1">
      <a :href="seriesUrl" class="line-clamp-1 text-xs font-bold tracking-wide text-cr-muted uppercase hover:text-white hover:underline">{{ series?.title || episode.seriesTitle }}</a>
      <a :href="watchUrl" class="mt-0.5 line-clamp-1 text-base leading-6 font-medium text-white hover:underline">
        <span v-if="episode.label" class="text-cr-soft">{{ episode.label }} · </span>{{ episode.title || 'Épisode' }}
      </a>
      <p class="mt-0.5 text-sm text-cr-muted">
        <span v-if="episode.fullyWatched" class="font-medium text-white">Vu</span>
        <span v-else-if="left" class="font-medium text-cr">Reste {{ left }}</span>
        <template v-if="time"> · {{ time }}</template>
      </p>
    </div>

    <div class="flex w-32 shrink-0 justify-end">
      <RatingBadges :series="series" :external="external" />
    </div>

    <div class="flex shrink-0 items-center">
      <a v-if="!episode.fullyWatched" :href="watchUrl" class="btn-cr mr-1 h-9 px-4 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"><CrIcon name="play" filled />Reprendre</a>
      <button type="button" class="icon-cr" :class="inWatchlist ? 'text-cr hover:text-cr' : 'opacity-60 group-hover:opacity-100'" :title="inWatchlist ? 'Retirer la série de la watchlist' : 'Ajouter la série à la watchlist'" @click="setWatchlist([episode.seriesId], !inWatchlist)">
        <CrIcon name="bookmark" :filled="inWatchlist" class="size-5" />
      </button>
      <div class="relative">
        <button type="button" class="icon-cr text-cr hover:text-[#ff8a47]" :title="listCount ? `Dans ${listCount} Crunchylist(s)` : 'Ajouter la série à une Crunchylist'" @click="pickerOpen = !pickerOpen">
          <CrIcon name="plus" class="size-5" />
        </button>
        <ListPicker v-if="pickerOpen" class="top-full right-0" mode="toggle" :member="lists" :seed-ids="[episode.seriesId]" title="Crunchylists" @toggle="toggleInList($event, episode.seriesId)" @close="pickerOpen = false" />
      </div>
    </div>
  </li>
</template>
