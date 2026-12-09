import { computed, reactive, watch } from 'vue'
import { languageLabel, languageShort, resolveAudio } from '../api/languages'
import { crStore, setExternalEnabled } from '../lists/crStore'
import { CR_VIEW_FALLBACK, crViewItem, type CrViewPrefs } from '../lists/crView'

/** Display preferences of the view, shared by its components and saved in the extension storage. */
export const prefs = reactive<CrViewPrefs>({ ...CR_VIEW_FALLBACK })

let loaded: Promise<void> | null = null
export function loadPrefs(): Promise<void> {
  loaded ??= crViewItem.getValue().then((p) => {
    Object.assign(prefs, p)
    watch(prefs, (next) => crViewItem.setValue({ ...next }))
    watch(() => prefs.anilist, (on) => setExternalEnabled(on), { immediate: true })
  })
  return loaded
}

const { state } = crStore

/** Audio language in use: the user's choice, else the profile's, else the country of the site version. */
export const audio = computed(() => resolveAudio(prefs.audio, state.profile?.audio, location.pathname))
/** Subtitle language of the profile (the audio language when unknown). */
export const subtitle = computed(() => state.profile?.subtitle || audio.value)
export const audioShort = computed(() => languageShort(audio.value))
export const audioLabel = computed(() => languageLabel(audio.value))
/** Where the language comes from, for the menu. */
export const audioSource = computed(() => (prefs.audio ? 'choisie' : state.profile?.audio ? 'profil Crunchyroll' : 'pays du site'))
