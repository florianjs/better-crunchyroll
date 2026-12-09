<script setup lang="ts">
import { AI_CHATS, buildPicksPrompt, buildTaste, parsePicksAnswer, pickCandidates, type PicksRequest } from '../../ai/picks'
import { CR_LIST_LIMIT, crSeriesUrl, type CrSeries } from '../../api/crunchyrollApi'
import { PEPITES_LIST } from '../../api/crTools'
import { normalizeTitle } from '../../api/titles'
import { computed, onMounted, ref, shallowRef } from 'vue'
import { copyTo, createList, crStore, fetchCatalogue, knownIds, toast } from '../../lists/crStore'
import { audio, audioLabel, audioShort, subtitle } from '../prefs'
import CrIcon from './CrIcon.vue'
import RatingBadges from './RatingBadges.vue'

/**
 * "Pépites IA": the user's AI picks shows for them. A browser agent (Claude in Chrome, Gemini in Chrome...) reads the
 * brief right here and writes its answer in the answer field; any chat works through copy and paste.
 */
const emit = defineEmits<{ close: []; openList: [listId: string] }>()

const { state } = crStore
const count = ref(10)
/** Japanese audio = every show: "dub only" would mean nothing. */
const audioMode = ref<'dub' | 'any'>(audio.value.startsWith('ja') ? 'any' : 'dub')
const listTitle = ref(PEPITES_LIST)
const wishes = ref('')
const preparing = ref(false)
const candidates = shallowRef<CrSeries[]>([])
const answer = ref('')
const PLACEHOLDER = 'Colle ici la réponse de ton IA (le bloc {"picks": …})'
const copied = ref(false)
const adding = ref(false)

const canPrepare = computed(() => state.loaded && state.historyLoaded && !preparing.value)
const favorites = computed(() => state.watchlist.filter((w) => w.isFavorite).map((w) => w.seriesId))

function request(mode: 'agent' | 'chat'): PicksRequest {
  const planned = [
    ...state.watchlist.map((w) => ({ seriesId: w.seriesId, title: w.title })),
    ...Object.values(state.entries).flat().map((e) => ({ seriesId: e.seriesId, title: e.title })),
  ]
  const taste = buildTaste({
    audio: audio.value,
    audioMode: audioMode.value,
    subtitle: subtitle.value,
    history: state.history,
    favorites: favorites.value,
    planned,
    series: state.series,
    myRatings: Object.fromEntries(Object.entries(state.ratings).map(([id, r]) => [id, r.rating])),
  })
  const scores = Object.fromEntries(Object.entries(state.external).map(([id, r]) => [id, r?.score]))
  return { taste, candidates: candidates.value, scores, count: count.value, listTitle: listTitle.value.trim() || PEPITES_LIST, wishes: wishes.value, mode }
}
const brief = computed(() => (candidates.value.length ? buildPicksPrompt(request('agent')) : ''))

async function prepare() {
  preparing.value = true
  try {
    const catalogue = await fetchCatalogue(audioMode.value === 'dub')
    candidates.value = pickCandidates(catalogue, { audio: audio.value, audioMode: audioMode.value, subtitle: subtitle.value, knownIds: knownIds() })
    if (!candidates.value.length) toast('Aucun candidat : tout le catalogue dans cette langue est déjà vu ou listé.', true)
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), true)
  } finally {
    preparing.value = false
  }
}

async function copy() {
  await navigator.clipboard.writeText(buildPicksPrompt(request('chat')))
  copied.value = true
  setTimeout(() => (copied.value = false), 2500)
}

const parsed = computed(() => (answer.value.trim() && candidates.value.length ? parsePicksAnswer(answer.value, candidates.value.map((s) => s.id)) : null))
const target = computed(() => (parsed.value?.list || listTitle.value).trim() || PEPITES_LIST)
const targetList = computed(() => state.lists.find((l) => normalizeTitle(l.title) === normalizeTitle(target.value)) ?? null)

async function add() {
  const picks = parsed.value?.picks ?? []
  if (!picks.length) return
  adding.value = true
  try {
    let list = targetList.value
    if (!list) {
      if (state.lists.length >= CR_LIST_LIMIT) {
        toast(`Déjà ${CR_LIST_LIMIT} Crunchylists : indique le nom d'une liste existante.`, true)
        return
      }
      list = (await createList(target.value)) ?? null
    }
    if (!list) return
    await copyTo(list.id, picks.map((p) => p.id))
    answer.value = ''
    emit('openList', list.id)
  } finally {
    adding.value = false
  }
}

onMounted(() => {
  if (canPrepare.value) prepare()
})
</script>

<template>
  <div class="fixed inset-0 top-[60px] z-40 bg-black/60" @click="emit('close')" />
  <aside class="fixed top-[60px] right-0 bottom-0 z-50 flex w-[540px] max-w-full flex-col border-l-2 border-cr-line bg-[#141414] text-white shadow-[0_0_40px_rgba(0,0,0,0.7)]" aria-label="Pépites IA">
    <header class="flex items-center gap-3 border-b-2 border-cr-line px-6 py-4">
      <CrIcon name="sparkles" class="size-6 text-cr" />
      <div class="min-w-0 flex-1">
        <h2 class="text-xl leading-[26px] font-bold tracking-[-0.6px]">Pépites IA</h2>
        <p class="text-sm text-cr-muted">Ton IA choisit pour toi, d'après ce que tu as vu et aimé.</p>
      </div>
      <button type="button" class="icon-cr" aria-label="Fermer" @click="emit('close')"><CrIcon name="close" class="size-5" /></button>
    </header>

    <div class="flex-1 space-y-7 overflow-y-auto px-6 py-5">
      <!-- 1. settings -->
      <section>
        <h3 class="text-xs font-bold tracking-wide text-cr-muted uppercase">1. Ce que tu veux</h3>
        <div class="mt-3 grid grid-cols-2 gap-3">
          <label class="text-sm text-cr-soft">
            Combien
            <select v-model.number="count" class="mt-1 block w-full bg-cr-panel px-3 py-2 text-white">
              <option v-for="n in [5, 10, 15, 20]" :key="n" :value="n">{{ n }} séries</option>
            </select>
          </label>
          <label class="text-sm text-cr-soft">
            Dans la liste
            <input v-model="listTitle" list="bcr-lists" maxlength="60" class="mt-1 block w-full bg-cr-panel px-3 py-2 text-white" placeholder="Pépites IA">
            <datalist id="bcr-lists"><option v-for="l in state.lists" :key="l.id" :value="l.title" /></datalist>
          </label>
        </div>
        <div class="mt-3 flex rounded-full bg-cr-panel p-1 text-sm" role="radiogroup" aria-label="Langue">
          <button type="button" role="radio" :aria-checked="audioMode === 'dub'" class="flex-1 rounded-full px-3 py-1.5 transition-colors" :class="audioMode === 'dub' ? 'bg-white font-bold text-black' : 'text-cr-soft hover:text-white'" @click="audioMode = 'dub'; candidates = []">
            Uniquement en {{ audioShort }} <CrIcon name="mic" class="inline size-3.5" />
          </button>
          <button type="button" role="radio" :aria-checked="audioMode === 'any'" class="flex-1 rounded-full px-3 py-1.5 transition-colors" :class="audioMode === 'any' ? 'bg-white font-bold text-black' : 'text-cr-soft hover:text-white'" @click="audioMode = 'any'; candidates = []">
            VOST acceptée
          </button>
        </div>
        <label class="mt-3 block text-sm text-cr-soft">
          Envies du moment <span class="text-cr-muted">(facultatif)</span>
          <textarea v-model="wishes" rows="2" class="mt-1 block w-full resize-none bg-cr-panel px-3 py-2 text-white placeholder:text-cr-muted" placeholder="Ex. : plutôt court, pas d'horreur, du isekai mais original…" />
        </label>
        <button type="button" class="btn-cr mt-4 w-full justify-center" :disabled="!canPrepare" @click="prepare">
          <CrIcon name="refresh" :class="preparing ? 'animate-spin' : ''" />
          {{ preparing ? 'Analyse du catalogue…' : !state.historyLoaded ? 'Chargement de ton historique…' : candidates.length ? 'Mettre à jour le brief' : 'Préparer le brief' }}
        </button>
      </section>

      <!-- 2. brief -->
      <section v-if="candidates.length">
        <h3 class="text-xs font-bold tracking-wide text-cr-muted uppercase">2. Donne le brief à ton IA</h3>
        <p class="mt-2 text-sm text-cr-soft">
          {{ state.history.length }} séries vues, {{ favorites.length }} favoris et {{ candidates.length }} candidats {{ audioMode === 'dub' ? `en ${audioLabel.toLowerCase()}` : '' }} pas encore vus.
        </p>
        <div class="mt-3 rounded-sm border-l-4 border-cr bg-cr-panel px-4 py-3 text-sm text-cr-soft">
          <p class="font-bold text-white">Avec un agent dans ton navigateur</p>
          <p class="mt-1">Claude in Chrome, Gemini dans Chrome, l'agent ChatGPT… ouvre-le sur cet onglet et demande :</p>
          <p class="mt-2 bg-black/40 px-3 py-2 text-white">« Lis le brief du panneau Pépites IA et ajoute-moi tes pépites. »</p>
        </div>
        <p class="mt-4 text-sm font-bold text-white">Ou dans un chat</p>
        <div class="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" class="btn-cr h-9 px-4" @click="copy"><CrIcon :name="copied ? 'check' : 'copy'" />{{ copied ? 'Copié' : 'Copier le brief' }}</button>
          <a v-for="ai in AI_CHATS" :key="ai.name" :href="ai.url" target="_blank" rel="noopener noreferrer" class="cta rounded-full border-2 border-cr-line px-3 py-1.5 hover:border-white">
            {{ ai.name }}<CrIcon name="external" class="size-3.5" />
          </a>
        </div>
        <details class="mt-3">
          <summary class="cursor-pointer text-sm text-cr-muted hover:text-white">Voir le brief</summary>
          <textarea :value="brief" readonly rows="10" aria-label="Brief pour l'IA" class="mt-2 block w-full resize-y bg-black px-3 py-2 font-mono text-xs leading-5 text-cr-soft" />
        </details>
      </section>

      <!-- 3. answer -->
      <section v-if="candidates.length">
        <h3 class="text-xs font-bold tracking-wide text-cr-muted uppercase">3. Sa réponse</h3>
        <textarea
          v-model="answer"
          rows="5"
          aria-label="Réponse de l'IA"
          class="mt-3 block w-full resize-y bg-cr-panel px-3 py-2 font-mono text-xs leading-5 text-white placeholder:text-cr-muted"
          :placeholder="PLACEHOLDER"
        />
        <template v-if="parsed">
          <p v-if="!parsed.picks.length" class="mt-2 text-sm text-cr">Aucune série du catalogue reconnue dans cette réponse.</p>
          <ul v-else class="mt-3 space-y-2">
            <li v-for="p in parsed.picks" :key="p.id" class="flex gap-3 bg-cr-panel p-2">
              <img v-if="state.series[p.id]?.posterUrl" :src="state.series[p.id]?.posterUrl ?? ''" alt="" class="aspect-[2/3] w-12 shrink-0 rounded-sm object-cover">
              <div class="min-w-0 flex-1">
                <a :href="crSeriesUrl({ id: p.id, slug: state.series[p.id]?.slug ?? '' })" target="_blank" class="line-clamp-1 text-sm font-bold text-white hover:underline">{{ state.series[p.id]?.title ?? p.id }}</a>
                <RatingBadges class="mt-1" :series="state.series[p.id] ?? null" :external="state.external[p.id]" size="sm" />
                <p v-if="p.why" class="mt-1 text-xs leading-4 text-cr-soft">{{ p.why }}</p>
              </div>
            </li>
          </ul>
          <p v-if="parsed.unknown.length" class="mt-2 text-xs text-cr-muted">{{ parsed.unknown.length }} id(s) hors catalogue ignoré(s) : {{ parsed.unknown.join(', ') }}</p>
          <button v-if="parsed.picks.length" type="button" class="btn-cr mt-4 w-full justify-center" :disabled="adding" @click="add">
            <CrIcon name="plus" />Ajouter à {{ target }} ({{ parsed.picks.length }})
          </button>
          <p v-if="parsed.picks.length && !targetList" class="mt-2 text-center text-xs text-cr-muted">La Crunchylist « {{ target }} » sera créée.</p>
        </template>
      </section>
    </div>
  </aside>
</template>
