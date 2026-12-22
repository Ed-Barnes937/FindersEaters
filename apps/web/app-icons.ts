// The app icons, drawn from the tokens (decision D4). The mark is deliberately
// plain and replaceable: a paper-coloured plate with an accent rim, on the
// accent colour. No letters and no wordmark; the name's visual identity is the
// owner's to set. One design for light and dark home screens: the light
// scheme's `--color-accent` field and `--color-bg` plate.
//
// `pnpm icons` (scripts/generate-icons.ts) writes the SVG sources below and
// renders the bitmaps from them; app-icons.test.ts fails when they are stale.
import type { Tokens } from './design-tokens.ts'

/** The grid the SVGs are drawn on; bitmaps scale it. */
const GRID = 512
const C = GRID / 2

// Whole grid units, so the SVG text never carries float noise.
/** Plate radius, 30 percent: well inside the maskable safe zone's 40. */
const PLATE = 154
/** The rim inside the plate. */
const RIM = 87
const RIM_WIDTH = 18

/** Corner radius of the `any` icon and favicon; maskable and Apple ones are square. */
const CORNER = 112

export const SVG_ICON = 'icons/icon.svg'
export const SVG_MASKABLE = 'icons/icon-maskable.svg'

function colours(tokens: Tokens): { field: string; plate: string } {
  const field = tokens.light['color-accent']
  const plate = tokens.light['color-bg']
  if (!field || !plate) throw new Error('tokens.css lacks --color-accent or --color-bg')
  return { field, plate }
}

function svg(tokens: Tokens, corner: number): string {
  const { field, plate } = colours(tokens)
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GRID} ${GRID}">`,
    `  <rect width="${GRID}" height="${GRID}" rx="${corner}" fill="${field}"/>`,
    `  <circle cx="${C}" cy="${C}" r="${PLATE}" fill="${plate}"/>`,
    `  <circle cx="${C}" cy="${C}" r="${RIM}" fill="none" stroke="${field}" stroke-width="${RIM_WIDTH}"/>`,
    `</svg>`,
    '',
  ].join('\n')
}

/** The SVG sources by path under `public`: the rounded icon and the full-bleed one. */
export function iconSources(tokens: Tokens): Record<string, string> {
  return {
    [SVG_ICON]: svg(tokens, CORNER),
    // Edge to edge, so launcher masks and iOS's own rounding never show a gap.
    [SVG_MASKABLE]: svg(tokens, 0),
  }
}

export interface Bitmap {
  /** Path under `public`. */
  path: string
  /** The SVG source it is rendered from. */
  source: string
  size: number
  format: 'png' | 'ico'
}

/** Every bitmap rendered from the SVG sources. */
export const BITMAPS: Bitmap[] = [
  { path: 'icons/icon-192.png', source: SVG_ICON, size: 192, format: 'png' },
  { path: 'icons/icon-512.png', source: SVG_ICON, size: 512, format: 'png' },
  { path: 'icons/icon-maskable-512.png', source: SVG_MASKABLE, size: 512, format: 'png' },
  { path: 'icons/apple-touch-icon-180.png', source: SVG_MASKABLE, size: 180, format: 'png' },
  { path: 'favicon.ico', source: SVG_ICON, size: 32, format: 'ico' },
]
