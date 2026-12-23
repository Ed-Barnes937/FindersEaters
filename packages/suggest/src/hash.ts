/** FNV-1a over UTF-16 code units: a small pure hash for deterministic tie-breaks. */
export function tieHash(planId: string, recipeId: string): number {
  const text = `${planId}\u0000${recipeId}`
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h
}
