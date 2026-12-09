<script setup lang="ts">
import { hasAudio, hasSubtitles, type CrSeries } from '../../api/crunchyrollApi'
import { languageLabel, languageShort } from '../../api/languages'
import { computed } from 'vue'
import { audio, subtitle } from '../prefs'
import CrIcon from './CrIcon.vue'

/** As on the site's cards: "FR 🎙" when dubbed in the chosen language, "FR ▭" when subtitled in it. */
const props = defineProps<{ series: CrSeries | null }>()

const dub = computed(() => (props.series ? hasAudio(props.series, audio.value) : false))
const sub = computed(() => (props.series ? hasSubtitles(props.series, subtitle.value) : false))
/** Dubs in other languages (the Japanese original aside). */
const others = computed(() => (props.series?.audioLocales ?? []).filter((l) => l !== audio.value && !l.startsWith('ja')).length)
</script>

<template>
  <span v-if="series" class="inline-flex items-center gap-2">
    <span v-if="dub" class="inline-flex items-center gap-0.5 font-medium text-white" :title="`Version doublée en ${languageLabel(audio).toLowerCase()}`">
      {{ languageShort(audio) }}<CrIcon name="mic" class="size-3.5" />
    </span>
    <span v-if="sub" class="inline-flex items-center gap-0.5" :title="`Sous-titres en ${languageLabel(subtitle).toLowerCase()}`">
      {{ languageShort(subtitle) }}<CrIcon name="subtitles" class="size-3.5" />
    </span>
    <span v-if="!dub && !sub" title="Ni doublage ni sous-titres dans tes langues">VO</span>
    <span v-if="!dub && others" class="text-xs" :title="series.audioLocales.map((l) => languageLabel(l)).join(', ')">+{{ others }} doublage{{ others > 1 ? 's' : '' }}</span>
  </span>
</template>
