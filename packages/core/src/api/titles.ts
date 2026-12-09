/** Loose key used to match the same show across titles ("SPY×FAMILY" === "Spy x Family"). */
export function normalizeTitle(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/×/g, ' x ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}
