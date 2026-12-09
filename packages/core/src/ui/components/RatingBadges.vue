<script setup lang="ts">
import type { CrSeries } from '../../api/crunchyrollApi'
import { computed } from 'vue'
import { ratingTone, TONE_COLORS, type ExternalRating } from '../../ratings/anilist'
import { externalRef } from '../../lists/crStore'

/** Crunchyroll average and AniList score, coloured from red to green. */
const props = defineProps<{ series: CrSeries | null; external: ExternalRating | null | undefined; size?: 'sm' | 'md' }>()

const cr = computed(() => {
  const r = props.series?.rating
  return r != null && r > 0 ? { text: r.toFixed(1), color: TONE_COLORS[ratingTone(r, 'crunchyroll')], votes: props.series?.votes ?? 0 } : null
})
const al = computed(() => {
  const s = props.external?.score
  return s != null ? { text: `${s}%`, color: TONE_COLORS[ratingTone(s, 'anilist')], url: props.external?.url ?? '' } : null
})
const pending = computed(() => !!externalRef.value && props.series != null && props.external === undefined)
const pill = computed(() => (props.size === 'sm' ? 'h-5 gap-1 px-1.5 text-xs' : 'h-6 gap-1 px-2 text-[13px]'))
</script>

<template>
  <span class="inline-flex items-center gap-1.5">
    <span
      v-if="cr"
      class="inline-flex items-center rounded font-bold tabular-nums"
      :class="pill"
      :style="{ color: cr.color, backgroundColor: `${cr.color}1f` }"
      :title="`Note Crunchyroll : ${cr.text}/5 (${cr.votes.toLocaleString('fr-FR')} votes)`"
    >
      <svg viewBox="0 0 24 24" class="size-[0.95em] shrink-0" fill="currentColor" aria-hidden="true"><path d="M12 2.5l2.94 6.06 6.56.9-4.78 4.6 1.18 6.54L12 17.5l-5.9 3.1 1.18-6.54-4.78-4.6 6.56-.9z" /></svg>{{ cr.text }}
    </span>
    <a
      v-if="al"
      :href="al.url"
      target="_blank"
      rel="noopener noreferrer"
      class="inline-flex items-center rounded font-bold tabular-nums hover:brightness-125"
      :class="pill"
      :style="{ color: al.color, backgroundColor: `${al.color}1f` }"
      title="Note AniList (communauté), ouvre la fiche AniList"
      draggable="false"
      @click.stop
    >
      <span class="text-[10px] font-black tracking-tight opacity-80">AL</span>{{ al.text }}
    </a>
    <span v-else-if="pending" class="inline-block h-5 w-11 animate-pulse rounded bg-cr-panel" title="Note AniList en cours de chargement" />
  </span>
</template>

