// Reads the web app's one token file, src/styles/tokens.css, for the build-time
// places that cannot use CSS custom properties: the web manifest and the
// theme-color meta tags. Components use the custom properties directly.
import { readFileSync } from 'node:fs'

const TOKENS = new URL('./src/styles/tokens.css', import.meta.url)

export interface Tokens {
  /** `:root` outside any media query. */
  light: Record<string, string>
  /** Overrides under `prefers-color-scheme: dark`. */
  dark: Record<string, string>
  /** Overrides under `prefers-reduced-motion: reduce`. */
  reducedMotion: Record<string, string>
}

const DARK = '@media (prefers-color-scheme: dark)'
const REDUCED_MOTION = '@media (prefers-reduced-motion: reduce)'

function declarations(css: string): Record<string, string> {
  const out: Record<string, string> = {}
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const [, name, value] of withoutComments.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) {
    out[name!] = value!.trim()
  }
  return out
}

/** The text of the `@media` block that starts at `query`, or '' if absent. */
function mediaBlock(css: string, query: string): string {
  const start = css.indexOf(query)
  if (start === -1) return ''
  let depth = 0
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1)
  }
  throw new Error(`unclosed block after ${query}`)
}

export function readTokens(css: string = readFileSync(TOKENS, 'utf8')): Tokens {
  const dark = mediaBlock(css, DARK)
  const reducedMotion = mediaBlock(css, REDUCED_MOTION)
  return {
    light: declarations(css.replace(dark, '').replace(reducedMotion, '')),
    dark: declarations(dark),
    reducedMotion: declarations(reducedMotion),
  }
}

/** The browser chrome and splash colour of each scheme: the app background. */
export function themeColours(tokens: Tokens = readTokens()): { light: string; dark: string } {
  const light = tokens.light['color-bg']
  const dark = tokens.dark['color-bg']
  if (!light || !dark) throw new Error('tokens.css lacks --color-bg for light and dark')
  return { light, dark }
}
