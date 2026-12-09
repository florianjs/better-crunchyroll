<script setup lang="ts">
import { CR_LIST_ITEM_LIMIT, hasAudio } from '../../api/crunchyrollApi'
import { audioLanguagesOf, languageLabel, languageShort } from '../../api/languages'
import { normalizeTitle } from '../../api/titles'
import {
  CR_MEMBERSHIP,
  CR_SORT_LABELS,
  CR_SORTS,
  dayBucket,
  filterCrItems,
  formatMinutes,
  genresOf,
  groupConsecutive,
  progressOf,
  sortCrItems,
  type CrMembership,
  type CrProgress,
} from '../../lists/crLists'
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { dnd, endDrag } from '../../lists/crDnd'
import {
  copyTo,
  externalRef,
  integrationRef,
  crStore,
  load,
  loadExternal,
  moveTo,
  removeFromTab,
  renameList,
  reorder,
  sameTab,
  setFavorite,
  setStatus,
  setWatchlist,
  tabIds,
  toItem,
  type CrTab,
} from '../../lists/crStore'
import type { CrCompanionLink } from '../start'
import { audio, audioLabel, audioShort, audioSource, loadPrefs, prefs } from '../prefs'
import CrIcon from './CrIcon.vue'
import EpisodeRow from './EpisodeRow.vue'
import ItemRow from './ItemRow.vue'
import ListPicker from './ListPicker.vue'
import ListRail from './ListRail.vue'
import PicksPanel from './PicksPanel.vue'

const props = defineProps<{ initialTab: CrTab; companion: CrCompanionLink | null }>()
const emit = defineEmits<{ native: [] }>()

const { state } = crStore
/** Companion extension: undecided → prompt; allowed → entry in OPTIONS. */
const companionState = ref<boolean | null>(props.companion?.approved ?? null)
async function answerCompanion(allow: boolean) {
  const link = props.companion
  if (!link) return
  optionsOpen.value = false
  await (allow ? link.allow() : link.deny())
  companionState.value = allow
}
const integration = integrationRef
const tab = ref<CrTab>(props.initialTab)
const filter = reactive({ q: '', genre: '', progress: 'all' as CrProgress, membership: 'any' as CrMembership })
const filtersOpen = ref(false)
const optionsOpen = ref(false)
const audioOpen = ref(false)
const picksOpen = ref(false)
const selected = ref<string[]>([])
const lastClicked = ref<string | null>(null)
const picker = ref<'copy' | 'move' | null>(null)
const renaming = ref(false)
const renameValue = ref('')
const search = ref<HTMLInputElement | null>(null)
const scroller = ref<HTMLElement | null>(null)
/** Rows rendered (long histories grow on demand). */
const PAGE = 80
const shown = ref(PAGE)
/** Last Crunchylist opened: the CRUNCHYLISTS tab comes back to it. */
const lastListId = ref<string | null>(props.initialTab.kind === 'list' ? props.initialTab.id : null)

const MEMBERSHIP_LABELS: Record<CrMembership, string> = { any: 'Toutes', none: 'Dans aucune liste', several: 'Dans 2 listes ou +' }
const QUICK_PROGRESS: { value: Exclude<CrProgress, 'all'>; label: string }[] = [
  { value: 'started', label: 'En cours' },
  { value: 'unseen', label: 'Pas commencées' },
  { value: 'finished', label: 'Terminées' },
]

onMounted(async () => {
  await loadPrefs()
  if (!state.loaded) load()
  document.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => document.removeEventListener('keydown', onKey))
// a list opened from the native page that does not exist (any more): fall back to the watchlist
watch(
  () => state.lists,
  (lists) => {
    const t = tab.value
    if (t.kind === 'list' && state.loaded && !lists.some((l) => l.id === t.id)) tab.value = { kind: 'watchlist' }
  },
)
watch([tab, () => prefs.historyView, filter, () => prefs.audioOnly, () => prefs.sort], () => (shown.value = PAGE))

const currentList = computed(() => {
  const t = tab.value
  return t.kind === 'list' ? (state.lists.find((l) => l.id === t.id) ?? null) : null
})
const title = computed(() => {
  if (tab.value.kind === 'watchlist') return 'Watchlist'
  if (tab.value.kind === 'favorites') return 'Favoris'
  if (tab.value.kind === 'history') return prefs.historyView === 'episodes' ? 'Épisodes regardés' : 'Séries regardées'
  return currentList.value?.title ?? 'Crunchylist'
})
const episodeMode = computed(() => tab.value.kind === 'history' && prefs.historyView === 'episodes')

// ---------- items ----------
const baseItems = computed(() => tabIds(tab.value).map(toItem))
const audioFilter = computed(() => (prefs.audioOnly ? audio.value : null))
const filterCount = computed(() => [prefs.audioOnly, filter.genre, filter.progress !== 'all', filter.membership !== 'any'].filter(Boolean).length)
const filtersActive = computed(() => !!filter.q || filterCount.value > 0)
const items = computed(() =>
  sortCrItems(
    filterCrItems(baseItems.value, { q: filter.q, audio: audioFilter.value, genre: filter.genre || null, progress: filter.progress, membership: filter.membership }),
    prefs.sort,
  ),
)
const genres = computed(() => genresOf(baseItems.value))
const reorderable = computed(() => tab.value.kind === 'list' && prefs.sort === 'manual' && !filtersActive.value)
const indexOf = computed(() => new Map(tabIds(tab.value).map((id, i) => [id, i])))
const visibleItems = computed(() => items.value.slice(0, shown.value))

// ---------- episodes (history) ----------
const watchSet = computed(() => new Set(state.watchlist.map((w) => w.seriesId)))
const episodes = computed(() => {
  const q = normalizeTitle(filter.q)
  return state.episodes.filter((e) => {
    if (q && !normalizeTitle(`${e.seriesTitle} ${e.title}`).includes(q)) return false
    const s = state.series[e.seriesId]
    if (audioFilter.value && !(s && hasAudio(s, audioFilter.value))) return false
    if (filter.genre && !s?.categories.includes(filter.genre)) return false
    return true
  })
})
const episodeGroups = computed(() => groupConsecutive(episodes.value.slice(0, shown.value), (e) => dayBucket(e.playedAt)))
const total = computed(() => (episodeMode.value ? episodes.value.length : items.value.length))
// AniList scores: what is on screen first
watch(
  () => (episodeMode.value ? episodes.value.slice(0, shown.value).map((e) => e.seriesId) : visibleItems.value.map((i) => i.seriesId)).join(','),
  (ids) => {
    if (ids && externalRef.value) loadExternal(ids.split(','))
  },
  { immediate: true },
)

// ---------- header stats, as chips ----------
const stats = computed(() => {
  if (episodeMode.value) {
    const all = state.episodes
    const ms = all.reduce((n, e) => n + (e.fullyWatched && e.durationMs ? e.durationMs : Math.min(e.playhead * 1000, e.durationMs ?? Infinity)), 0)
    return [`${all.length} épisodes`, `${new Set(all.map((e) => e.seriesId)).size} séries`, ms ? `${formatMinutes(ms)} regardées` : null].filter((s): s is string => !!s)
  }
  const all = baseItems.value
  const loaded = all.filter((i) => i.series)
  const episodesCount = loaded.reduce((n, i) => n + (i.series?.episodes ?? 0), 0)
  return [
    currentList.value ? `${currentList.value.total}/${CR_LIST_ITEM_LIMIT}` : `${all.length} séries`,
    loaded.length ? `${loaded.filter((i) => i.series && hasAudio(i.series, audio.value)).length} en ${audioShort.value}` : null,
    `${all.filter((i) => progressOf(i) === 'started').length} en cours`,
    `${all.filter((i) => progressOf(i) === 'finished').length} terminées`,
    integration.value ? `${all.filter((i) => state.ratings[i.seriesId]?.rating).length} notées` : null,
    episodesCount ? `${episodesCount} ép. · ~${Math.round((episodesCount * 24) / 60)} h` : null,
  ].filter((s): s is string => !!s)
})

const mainTabs = computed(() => [
  { key: 'watchlist', label: 'Watchlist', n: state.watchlist.length, active: tab.value.kind === 'watchlist' },
  { key: 'favorites', label: 'Favoris', n: state.watchlist.filter((w) => w.isFavorite).length, active: tab.value.kind === 'favorites' },
  { key: 'lists', label: 'Crunchylists', n: state.lists.length, active: tab.value.kind === 'list' },
  { key: 'history', label: 'Historique', n: state.history.length, active: tab.value.kind === 'history' },
])

function openMain(key: string) {
  if (key === 'watchlist') openTab({ kind: 'watchlist' })
  else if (key === 'favorites') openTab({ kind: 'favorites' })
  else if (key === 'history') openTab({ kind: 'history' })
  else {
    const id = (lastListId.value && state.lists.some((l) => l.id === lastListId.value) ? lastListId.value : state.lists[0]?.id) ?? null
    if (id) openTab({ kind: 'list', id })
  }
}

function openTab(next: CrTab) {
  if (sameTab(next, tab.value)) return
  tab.value = next
  if (next.kind === 'list') lastListId.value = next.id
  selected.value = []
  renaming.value = false
  scroller.value?.scrollTo({ top: 0 })
}

// ---------- audio language ----------
const languages = computed(() => {
  const found = audioLanguagesOf(Object.values(state.series))
  return [...new Set([audio.value, ...found])]
})
function chooseAudio(locale: string | null) {
  prefs.audio = locale
  audioOpen.value = false
}

// ---------- selection ----------
const selectedSet = computed(() => new Set(selected.value))
function select(id: string, event: MouseEvent) {
  const visible = items.value.map((i) => i.seriesId)
  if (event.shiftKey && lastClicked.value) {
    const a = visible.indexOf(lastClicked.value)
    const b = visible.indexOf(id)
    if (a >= 0 && b >= 0) {
      selected.value = [...new Set([...selected.value, ...visible.slice(Math.min(a, b), Math.max(a, b) + 1)])]
      return
    }
  }
  selected.value = selectedSet.value.has(id) ? selected.value.filter((x) => x !== id) : [...selected.value, id]
  lastClicked.value = id
}
const allSelected = computed(() => items.value.length > 0 && items.value.every((i) => selectedSet.value.has(i.seriesId)))
function toggleAll() {
  if (episodeMode.value) return
  selected.value = allSelected.value ? [] : items.value.map((i) => i.seriesId)
}
/** Selection in list order (what gets dragged / moved). */
const orderedSelection = computed(() => items.value.map((i) => i.seriesId).filter((id) => selectedSet.value.has(id)))
const dragIdsFor = (id: string) => () => (selectedSet.value.has(id) ? orderedSelection.value : [id])

// ---------- bulk ----------
async function bulk(action: 'remove' | 'fav' | 'watch') {
  const ids = orderedSelection.value
  if (!ids.length) return
  if (action === 'remove') {
    await removeFromTab(tab.value, ids)
    selected.value = []
  }
  if (action === 'fav') await setFavorite(ids, true)
  if (action === 'watch') await setWatchlist(ids, true)
}
async function onPick(listId: string) {
  const ids = orderedSelection.value
  const t = tab.value
  if (picker.value === 'move' && t.kind === 'list') {
    await moveTo(t.id, listId, ids)
    selected.value = []
  } else await copyTo(listId, ids)
}
function onBulkStatus(event: Event) {
  const el = event.target as HTMLSelectElement
  if (!el.value) return
  setStatus(orderedSelection.value, el.value === 'none' ? null : el.value)
  el.value = ''
}
const removeLabel = computed(() =>
  tab.value.kind === 'favorites' ? 'Retirer des favoris' : tab.value.kind === 'watchlist' ? 'Retirer de la watchlist' : 'Retirer de la liste',
)

// ---------- drag and drop ----------
function onListDrop(event: DragEvent) {
  event.preventDefault()
  const t = tab.value
  if (reorderable.value && t.kind === 'list' && dnd.overIndex != null && dnd.from && sameTab(dnd.from, t)) reorder(t.id, dnd.ids, dnd.overIndex)
  endDrag()
}
function onListDragOver(event: DragEvent) {
  const el = scroller.value
  if (!el || !dnd.ids.length) return
  const rect = el.getBoundingClientRect()
  if (event.clientY < rect.top + 90) el.scrollBy({ top: -20 })
  else if (event.clientY > rect.bottom - 160) el.scrollBy({ top: 20 })
}
/** Past the last row: drop at the end. */
function onTailDragOver(event: DragEvent) {
  if (!reorderable.value || !dnd.ids.length) return
  event.preventDefault()
  dnd.overIndex = tabIds(tab.value).length
}

type DropTarget = 'watchlist' | 'favorites' | string
const dropTargets = computed(() => [
  { id: 'watchlist', label: 'Watchlist', icon: 'bookmark' as const },
  { id: 'favorites', label: 'Favoris', icon: 'heart' as const },
  ...state.lists.filter((l) => !(tab.value.kind === 'list' && l.id === tab.value.id)).map((l) => ({ id: l.id, label: l.title, icon: 'list' as const, full: l.total >= CR_LIST_ITEM_LIMIT })),
])
function onTargetOver(event: DragEvent, target: DropTarget) {
  if (!dnd.ids.length || (tab.value.kind === 'list' && target === tab.value.id)) return
  event.preventDefault()
  dnd.overTarget = target
  dnd.overIndex = null
  dnd.move = event.shiftKey && dnd.from?.kind === 'list'
  if (event.dataTransfer) event.dataTransfer.dropEffect = dnd.move ? 'move' : 'copy'
}
async function onTargetDrop(event: DragEvent, target: DropTarget) {
  event.preventDefault()
  const ids = [...dnd.ids]
  const from = dnd.from
  const move = event.shiftKey && from?.kind === 'list'
  endDrag()
  if (!ids.length || (from?.kind === 'list' && from.id === target)) return
  if (target === 'watchlist') await setWatchlist(ids, true)
  else if (target === 'favorites') await setFavorite(ids, true)
  else if (move && from?.kind === 'list') {
    await moveTo(from.id, target, ids)
    selected.value = []
  } else await copyTo(target, ids)
}

// ---------- keyboard ----------
function onKey(event: KeyboardEvent) {
  const target = event.composedPath()[0] as HTMLElement | undefined
  const typing = !!target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)
  if (event.key === 'Escape') {
    if (typing) target?.blur()
    else if (picksOpen.value) picksOpen.value = false
    else selected.value = []
    picker.value = null
    optionsOpen.value = false
    audioOpen.value = false
    return
  }
  if (typing || picksOpen.value) return
  const t = tab.value
  if (event.key === '/') {
    event.preventDefault()
    search.value?.focus()
  } else if ((event.metaKey || event.ctrlKey) && event.key === 'a') {
    event.preventDefault()
    toggleAll()
  } else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown') && reorderable.value && t.kind === 'list' && selected.value.length) {
    event.preventDefault()
    const positions = orderedSelection.value.map((id) => indexOf.value.get(id) ?? 0)
    const up = event.key === 'ArrowUp'
    const to = event.shiftKey ? (up ? 0 : tabIds(t).length) : up ? Math.max(0, Math.min(...positions) - 1) : Math.max(...positions) + 2
    reorder(t.id, orderedSelection.value, to)
  } else if (event.key === 'g') {
    prefs.layout = prefs.layout === 'rows' ? 'grid' : 'rows'
  } else if (event.key === 'v') {
    prefs.audioOnly = !prefs.audioOnly
  }
}

// ---------- rename ----------
function startRename() {
  if (!currentList.value) return
  renameValue.value = currentList.value.title
  renaming.value = true
}
async function commitRename() {
  const value = renameValue.value.trim()
  renaming.value = false
  if (currentList.value && value && value !== currentList.value.title) await renameList(currentList.value.id, value)
}
function resetFilters() {
  Object.assign(filter, { q: '', genre: '', progress: 'all', membership: 'any' })
  prefs.audioOnly = false
}
function quickProgress(value: Exclude<CrProgress, 'all'>) {
  filter.progress = filter.progress === value ? 'all' : value
}
</script>

<template>
  <div ref="scroller" class="h-full overflow-y-auto bg-black font-sans text-white antialiased" @dragover="onListDragOver" @drop="onListDrop" @dragend="endDrag">
    <div class="mx-auto max-w-[1100px] px-6 pb-40">
      <!-- "Mes listes" header and tabs, as on the native pages -->
      <header class="pt-10">
        <h1 class="flex items-center justify-center gap-3 pb-6 text-[28px] leading-[34px] font-bold tracking-[-0.84px]">
          <CrIcon name="bookmark" class="size-7" />Mes listes
        </h1>
        <nav class="relative flex justify-center before:absolute before:inset-x-0 before:bottom-0 before:h-0.5 before:bg-cr-line" aria-label="Listes">
          <button
            v-for="t in mainTabs"
            :key="t.key"
            type="button"
            class="relative px-8 py-6 text-sm leading-5 font-bold uppercase transition-colors"
            :class="t.active ? 'text-white after:absolute after:inset-x-0 after:bottom-0 after:z-10 after:h-1 after:bg-cr' : 'text-cr-muted hover:text-white'"
            :aria-current="t.active ? 'page' : undefined"
            @click="openMain(t.key)"
          >
            {{ t.label }}<span v-if="t.n" class="ml-1.5 font-normal text-cr-muted">{{ t.n }}</span>
          </button>
        </nav>

        <!-- Crunchylists: one line of pills, also drop targets -->
        <ListRail
          v-if="tab.kind === 'list'"
          :active-id="tab.id"
          @open="openTab({ kind: 'list', id: $event })"
          @over="onTargetOver"
          @drop="onTargetDrop"
        />
        <!-- history: per episode or per show -->
        <div v-if="tab.kind === 'history'" class="mt-5 flex justify-center">
          <div class="flex rounded-full bg-cr-panel p-1 text-sm" role="radiogroup" aria-label="Vue de l'historique">
            <button
              v-for="v in [{ value: 'episodes', label: 'Épisodes', icon: 'tv' }, { value: 'series', label: 'Séries', icon: 'layers' }] as const"
              :key="v.value"
              type="button"
              role="radio"
              :aria-checked="prefs.historyView === v.value"
              class="flex items-center gap-2 rounded-full px-5 py-1.5 transition-colors"
              :class="prefs.historyView === v.value ? 'bg-white font-bold text-black' : 'text-cr-soft hover:text-white'"
              @click="prefs.historyView = v.value; selected = []"
            >
              <CrIcon :name="v.icon" />{{ v.label }}
            </button>
          </div>
        </div>
      </header>

      <!-- a companion extension asks to show its ratings here -->
      <div v-if="companion && companionState === null" class="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 bg-cr-panel px-5 py-4">
        <p class="min-w-0 flex-1 text-sm text-cr-soft">
          L'extension <strong class="text-white">{{ companion.name }}</strong> propose d'afficher ses notes et statuts ici. Elle recevra les
          identifiants et les titres des séries affichées.
        </p>
        <button type="button" class="btn-cr" @click="answerCompanion(true)">Autoriser</button>
        <button type="button" class="cta" @click="answerCompanion(false)">Refuser</button>
      </div>

      <!-- section title, stats and the AI picks -->
      <div class="mt-8 flex items-start gap-6">
        <div class="min-w-0 flex-1">
          <form v-if="renaming" @submit.prevent="commitRename">
            <input v-model="renameValue" class="input-cr w-full text-2xl font-bold" maxlength="60" aria-label="Nom de la liste" @blur="commitRename">
          </form>
          <h2 v-else class="flex items-center gap-2 text-2xl leading-[30px] font-bold tracking-[-0.7px]">
            <span class="truncate">{{ title }}</span>
            <button v-if="currentList" type="button" class="icon-cr size-8" title="Renommer la liste" @click="startRename"><CrIcon name="edit" /></button>
          </h2>
          <ul class="mt-2 flex flex-wrap gap-1.5 text-xs text-cr-soft" aria-label="Statistiques">
            <li v-for="s in stats" :key="s" class="rounded-full bg-cr-panel px-2.5 py-1 tabular-nums">{{ s }}</li>
            <li v-if="state.busy" class="flex items-center gap-1.5 px-2.5 py-1 text-cr"><CrIcon name="refresh" class="size-3 animate-spin" />Synchronisation…</li>
          </ul>
        </div>
        <button type="button" class="btn-cr shrink-0" title="Ton IA te trouve des séries à voir" @click="picksOpen = true">
          <CrIcon name="sparkles" />Pépites IA
        </button>
      </div>

      <!-- toolbar: stays on top while scrolling -->
      <div class="sticky top-0 z-20 -mx-6 mt-5 border-b-2 border-cr-line bg-black/95 px-6 py-3 backdrop-blur">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-2">
          <label class="relative mr-1" title="Chercher ( / )">
            <CrIcon name="search" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-cr-muted" />
            <input
              ref="search"
              v-model="filter.q"
              type="search"
              :placeholder="episodeMode ? 'Série ou épisode' : 'Chercher'"
              class="h-9 w-48 rounded-full border-2 border-cr-line bg-transparent pr-3 pl-9 text-sm text-white transition-[width,border-color] placeholder:text-cr-muted focus:w-64 focus:border-cr focus:outline-none"
            >
          </label>

          <!-- audio: chip toggles the filter, the caret chooses the language -->
          <div class="relative flex h-9 items-center rounded-full border-2 text-sm transition-colors" :class="prefs.audioOnly ? 'border-cr bg-cr/15 text-white' : 'border-cr-line text-cr-soft'">
            <button type="button" class="flex h-full items-center gap-1.5 pr-1.5 pl-3 hover:text-white" :aria-pressed="prefs.audioOnly" :title="`Seulement les séries doublées en ${audioLabel.toLowerCase()} ( V )`" @click="prefs.audioOnly = !prefs.audioOnly">
              <CrIcon name="mic" />{{ audioShort }}
            </button>
            <button type="button" class="flex h-full items-center border-l border-current/30 pr-2 pl-1 hover:text-white" :aria-expanded="audioOpen" aria-label="Choisir la langue audio" @click="audioOpen = !audioOpen">
              <CrIcon name="chevron-down" />
            </button>
            <template v-if="audioOpen">
              <div class="fixed inset-0 z-40" @click="audioOpen = false" />
              <div class="menu-cr top-full left-0 mt-2 max-h-96 w-72 overflow-y-auto" role="menu">
                <p class="px-5 pt-1 pb-2 text-xs font-bold tracking-wide text-cr-muted uppercase">Langue audio</p>
                <button type="button" class="menu-item-cr" role="menuitemradio" :aria-checked="!prefs.audio" @click="chooseAudio(null)">
                  <span :class="!prefs.audio ? 'check-cr-on' : 'check-cr'"><CrIcon name="check" class="size-3" /></span>
                  <span class="min-w-0 flex-1">Celle de mon profil<span v-if="state.profile?.audio" class="block text-xs text-cr-muted">{{ languageLabel(state.profile.audio) }}</span></span>
                </button>
                <button v-for="l in languages" :key="l" type="button" class="menu-item-cr" role="menuitemradio" :aria-checked="prefs.audio === l" @click="chooseAudio(l)">
                  <span :class="prefs.audio === l ? 'check-cr-on' : 'check-cr'"><CrIcon name="check" class="size-3" /></span>
                  <span class="flex-1">{{ languageLabel(l) }}</span><span class="text-xs text-cr-muted">{{ languageShort(l) }}</span>
                </button>
                <p class="mt-1 border-t border-cr-line px-5 pt-2 pb-1 text-xs text-cr-muted">Actuelle : {{ audioLabel }} ({{ audioSource }})</p>
              </div>
            </template>
          </div>

          <template v-if="!episodeMode">
            <button
              v-for="p in QUICK_PROGRESS"
              :key="p.value"
              type="button"
              class="h-9 rounded-full border-2 px-3.5 text-sm transition-colors"
              :class="filter.progress === p.value ? 'border-white bg-white font-bold text-black' : 'border-cr-line text-cr-soft hover:border-cr-muted hover:text-white'"
              :aria-pressed="filter.progress === p.value"
              @click="quickProgress(p.value)"
            >
              {{ p.label }}
            </button>
          </template>

          <div class="ml-auto flex items-center gap-1">
            <label v-if="!episodeMode" class="relative">
              <CrIcon name="sort" class="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-cr-muted" />
              <select v-model="prefs.sort" class="trigger-cr pl-8" aria-label="Trier">
                <option v-for="s in CR_SORTS" :key="s" :value="s">{{ s === 'manual' && tab.kind === 'history' ? 'Vu récemment' : CR_SORT_LABELS[s] }}</option>
              </select>
            </label>
            <button type="button" class="cta px-3 py-2" :class="filtersOpen || filter.genre || filter.membership !== 'any' ? 'text-white' : ''" :aria-expanded="filtersOpen" @click="filtersOpen = !filtersOpen">
              <CrIcon name="filter" />Filtres<span v-if="filterCount" class="text-cr">({{ filterCount }})</span>
            </button>
            <div v-if="!episodeMode" class="flex rounded-full bg-cr-panel p-0.5" role="radiogroup" aria-label="Affichage ( G )">
              <button type="button" role="radio" :aria-checked="prefs.layout === 'rows'" class="flex size-8 items-center justify-center rounded-full transition-colors" :class="prefs.layout === 'rows' ? 'bg-cr-hover text-white' : 'text-cr-muted hover:text-white'" title="Liste" @click="prefs.layout = 'rows'">
                <CrIcon name="rows" />
              </button>
              <button type="button" role="radio" :aria-checked="prefs.layout === 'grid'" class="flex size-8 items-center justify-center rounded-full transition-colors" :class="prefs.layout === 'grid' ? 'bg-cr-hover text-white' : 'text-cr-muted hover:text-white'" title="Grille" @click="prefs.layout = 'grid'">
                <CrIcon name="grid" />
              </button>
            </div>
            <div class="relative">
              <button type="button" class="icon-cr" :class="optionsOpen ? 'text-white' : ''" :aria-expanded="optionsOpen" aria-label="Options" title="Options" @click="optionsOpen = !optionsOpen">
                <CrIcon name="more" class="size-5" />
              </button>
              <template v-if="optionsOpen">
                <div class="fixed inset-0 z-40" @click="optionsOpen = false" />
                <div class="menu-cr top-full right-0 w-80" role="menu">
                  <button type="button" class="menu-item-cr" role="menuitemcheckbox" :aria-checked="prefs.anilist" @click="prefs.anilist = !prefs.anilist">
                    <span :class="prefs.anilist ? 'check-cr-on' : 'check-cr'"><CrIcon name="check" class="size-3" /></span>
                    <span class="flex-1">Notes AniList<span class="block text-xs text-cr-muted">Envoie titres et années des séries à AniList</span></span>
                  </button>
                  <button type="button" class="menu-item-cr" :disabled="state.loading" @click="load(); optionsOpen = false">
                    <CrIcon name="refresh" :class="state.loading ? 'animate-spin' : ''" />Recharger depuis Crunchyroll
                  </button>
                  <button type="button" class="menu-item-cr" @click="emit('native')"><CrIcon name="external" />Page Crunchyroll d'origine</button>
                  <button v-if="companion && companionState === true" type="button" class="menu-item-cr" @click="answerCompanion(false)">
                    <CrIcon name="close" />Déconnecter {{ companion.name }}
                  </button>
                  <button v-else-if="companion && companionState === false" type="button" class="menu-item-cr" @click="answerCompanion(true)">
                    <CrIcon name="plus" />Connecter {{ companion.name }}
                  </button>
                  <div class="mt-1 border-t border-cr-line px-5 pt-2 pb-1 text-xs leading-5 text-cr-muted">
                    <p>/ chercher · V audio {{ audioShort }} · G grille</p>
                    <p>Maj+clic plage · ⌘A tout · Échap désélectionner</p>
                    <p>Alt+↑↓ déplacer la sélection, + Maj : en haut ou en bas</p>
                    <p>Glisser sur une liste : copier, + Maj : déplacer</p>
                  </div>
                </div>
              </template>
            </div>
          </div>
        </div>

        <!-- more filters -->
        <div v-if="filtersOpen" class="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-sm bg-[#141414] px-3 py-2">
          <select v-model="filter.genre" class="trigger-cr" :class="filter.genre ? 'text-white' : ''" aria-label="Genre">
            <option value="">Tous les genres</option>
            <option v-for="g in genres" :key="g" :value="g">{{ g }}</option>
          </select>
          <select v-if="!episodeMode" v-model="filter.membership" class="trigger-cr" :class="filter.membership !== 'any' ? 'text-white' : ''" aria-label="Crunchylists">
            <option v-for="m in CR_MEMBERSHIP" :key="m" :value="m">{{ m === 'any' ? 'Crunchylists : toutes' : MEMBERSHIP_LABELS[m] }}</option>
          </select>
          <button v-if="filtersActive" type="button" class="cta-brand ml-auto px-2" @click="resetFilters">Effacer les filtres</button>
        </div>

        <!-- select all + notices -->
        <div v-if="state.loaded && !episodeMode && items.length" class="mt-3 flex items-center gap-3 pl-2 text-sm text-cr-muted">
          <button type="button" class="flex items-center gap-3 hover:text-white" @click="toggleAll">
            <span :class="allSelected ? 'check-cr-on' : 'check-cr'"><CrIcon name="check" class="size-3" /></span>
            {{ allSelected ? 'Tout désélectionner' : 'Tout sélectionner' }}
          </button>
          <span v-if="filtersActive" class="text-cr-soft">{{ total }} sur {{ baseItems.length }}</span>
          <span v-if="tab.kind === 'list' && !reorderable" class="ml-auto text-xs">Tri ou filtres actifs : réordonner est en pause.</span>
        </div>
      </div>

      <p v-if="tab.kind === 'history' && state.historyError" class="mt-3 text-sm text-cr">Historique indisponible : {{ state.historyError }}</p>
      <p v-if="state.integrationError" class="mt-3 text-sm text-cr-muted">Notes et statuts {{ integration?.name }} indisponibles ({{ state.integrationError }}).</p>

      <!-- content -->
      <div v-if="state.error" class="mt-10 text-center">
        <p class="text-cr-soft">{{ state.error }}</p>
        <button type="button" class="btn-cr mt-4" @click="load()">Réessayer</button>
      </div>
      <ul v-else-if="!state.loaded || (episodeMode && !state.historyLoaded)" class="mt-2" aria-busy="true">
        <li v-for="n in 6" :key="n" class="flex items-center gap-4 border-b-2 border-cr-line/70 py-3 pl-11">
          <span class="aspect-video w-44 animate-pulse rounded-sm bg-cr-panel" />
          <span class="flex-1 space-y-2"><span class="block h-4 w-1/3 animate-pulse bg-cr-panel" /><span class="block h-3 w-1/2 animate-pulse bg-cr-panel" /></span>
        </li>
      </ul>
      <div v-else-if="!total" class="py-20 text-center text-cr-muted">
        <p class="text-lg text-cr-soft">{{ (episodeMode ? state.episodes.length : baseItems.length) ? 'Aucun résultat avec ces filtres.' : 'Rien ici pour le moment.' }}</p>
        <button v-if="filtersActive" type="button" class="cta-brand mt-3" @click="resetFilters">Effacer les filtres</button>
        <button v-else-if="tab.kind === 'list'" type="button" class="btn-cr mt-5" @click="picksOpen = true"><CrIcon name="sparkles" />Remplir avec des pépites IA</button>
      </div>

      <!-- episode history, by day -->
      <div v-else-if="episodeMode">
        <section v-for="g in episodeGroups" :key="g.key + g.items[0]?.key">
          <h3 class="sticky top-[62px] z-10 bg-black/95 pt-5 pb-2 text-sm font-bold tracking-wide text-cr-muted uppercase backdrop-blur">{{ g.key }}</h3>
          <ul>
            <EpisodeRow
              v-for="e in g.items"
              :key="e.key"
              :episode="e"
              :series="state.series[e.seriesId] ?? null"
              :external="externalRef ? state.external[e.seriesId] : null"
              :lists="crStore.membership.value.get(e.seriesId) ?? []"
              :in-watchlist="watchSet.has(e.seriesId)"
            />
          </ul>
        </section>
      </div>

      <!-- shows -->
      <ul v-else :class="prefs.layout === 'grid' ? 'mt-6 grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-x-5 gap-y-8' : ''">
        <ItemRow
          v-for="item in visibleItems"
          :key="item.seriesId"
          :item="item"
          :index="indexOf.get(item.seriesId) ?? 0"
          :total="baseItems.length"
          :tab="tab"
          :selected="selectedSet.has(item.seriesId)"
          :selecting="selected.length > 0"
          :reorderable="reorderable"
          :drag-ids="dragIdsFor(item.seriesId)"
          :entry="state.ratings[item.seriesId]"
          :external="externalRef ? state.external[item.seriesId] : null"
          :layout="prefs.layout"
          @select="select(item.seriesId, $event)"
          @remove="removeFromTab(tab, [item.seriesId])"
          @open-list="openTab({ kind: 'list', id: $event })"
        />
        <li v-if="reorderable" class="h-20" @dragover="onTailDragOver" />
      </ul>
      <div v-if="state.loaded && total > shown" class="mt-8 text-center">
        <button type="button" class="cta rounded-full border-2 border-cr-line px-6 py-2.5 hover:border-white" @click="shown += PAGE * 2">
          Afficher plus ({{ total - shown }} restant{{ total - shown > 1 ? 's' : '' }})
        </button>
      </div>
    </div>

    <!-- while dragging: every list as a drop target -->
    <div v-if="dnd.ids.length" class="fixed inset-x-0 bottom-0 z-30 border-t-2 border-cr-line bg-cr-panel/95 px-6 py-4 backdrop-blur">
      <p class="mx-auto mb-3 max-w-[1100px] text-sm text-cr-soft">
        Dépose {{ dnd.ids.length > 1 ? `les ${dnd.ids.length} séries` : 'la série' }} sur une liste pour la copier<template v-if="dnd.from?.kind === 'list'">, Maj enfoncée pour la déplacer</template>.
      </p>
      <div class="mx-auto flex max-w-[1100px] flex-wrap gap-2">
        <div
          v-for="t in dropTargets"
          :key="t.id"
          class="flex items-center gap-2 rounded-full border-2 px-4 py-2 text-sm font-bold transition-colors"
          :class="[dnd.overTarget === t.id ? 'border-cr bg-cr text-black' : 'border-cr-line text-white', 'full' in t && t.full ? 'opacity-40' : '']"
          @dragover="onTargetOver($event, t.id)"
          @dragleave="dnd.overTarget = null"
          @drop="onTargetDrop($event, t.id)"
        >
          <CrIcon :name="t.icon" />{{ t.label }}
          <span v-if="dnd.overTarget === t.id" class="font-normal">{{ t.id === 'watchlist' || t.id === 'favorites' ? '' : dnd.move ? '(déplacer)' : '(copier)' }}</span>
        </div>
      </div>
    </div>

    <!-- selection bar -->
    <div v-else-if="selected.length" class="fixed inset-x-0 bottom-0 z-30 border-t-2 border-cr-line bg-cr-panel">
      <div class="mx-auto flex max-w-[1100px] flex-wrap items-center gap-x-5 gap-y-2 px-6 py-3">
        <span class="text-sm font-bold">{{ selected.length }} sélectionnée{{ selected.length > 1 ? 's' : '' }}</span>
        <div class="relative">
          <button type="button" class="btn-cr" @click="picker = picker === 'copy' ? null : 'copy'"><CrIcon name="plus" />Ajouter à une liste</button>
          <ListPicker v-if="picker === 'copy'" class="bottom-full left-0 mb-2" mode="pick" :exclude="tab.kind === 'list' ? tab.id : undefined" :seed-ids="orderedSelection" title="Copier dans" @pick="onPick" @close="picker = null" />
        </div>
        <div v-if="tab.kind === 'list'" class="relative">
          <button type="button" class="cta-brand" @click="picker = picker === 'move' ? null : 'move'">Déplacer vers…</button>
          <ListPicker v-if="picker === 'move'" class="bottom-full left-0 mb-2" mode="pick" :exclude="tab.id" title="Déplacer dans" @pick="onPick" @close="picker = null" />
        </div>
        <template v-if="tab.kind === 'list'">
          <button type="button" class="cta" title="Alt+Maj+↑" @click="reorder(tab.id, orderedSelection, 0)"><CrIcon name="top" />En haut</button>
          <button type="button" class="cta" title="Alt+Maj+↓" @click="reorder(tab.id, orderedSelection, tabIds(tab).length)"><CrIcon name="bottom" />En bas</button>
        </template>
        <button type="button" class="cta" @click="bulk('fav')"><CrIcon name="heart" />Favoris</button>
        <button v-if="tab.kind !== 'watchlist' && tab.kind !== 'favorites'" type="button" class="cta" @click="bulk('watch')"><CrIcon name="bookmark" />Watchlist</button>
        <select v-if="integration" class="trigger-cr" aria-label="Statut" @change="onBulkStatus">
          <option value="">Statut</option>
          <option v-for="s in integration.statuses" :key="s.value" :value="s.value">{{ s.label }}</option>
          <option value="none">Aucun</option>
        </select>
        <button v-if="tab.kind !== 'history'" type="button" class="cta" @click="bulk('remove')"><CrIcon name="trash" />{{ removeLabel }}</button>
        <button type="button" class="cta ml-auto" @click="selected = []">Annuler</button>
      </div>
    </div>

    <PicksPanel v-if="picksOpen" @close="picksOpen = false" @open-list="picksOpen = false; openTab({ kind: 'list', id: $event })" />

    <!-- toasts -->
    <div class="pointer-events-none fixed bottom-24 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2">
      <p v-for="t in state.toasts" :key="t.id" class="rounded-sm border-l-4 bg-cr-panel px-4 py-3 text-sm text-white shadow-[0_8px_24px_rgba(0,0,0,0.6)]" :class="t.error ? 'border-red-500' : 'border-cr'">
        {{ t.text }}
      </p>
    </div>
  </div>
</template>
