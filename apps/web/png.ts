// Just enough PNG and ICO to write the app icons and to check them: 8-bit RGB
// or RGBA, no interlace. The icon generator (scripts/generate-icons.ts) writes
// with it and the tests read with it.
import { crc32, deflateSync, inflateSync } from 'node:zlib'

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const RGB = 2
const RGBA = 6

export interface Icon {
  type: 'image/png' | 'image/x-icon'
  width: number
  height: number
  /** No alpha channel at all, so no pixel can show through. */
  opaque: boolean
  /** The `#RRGGBB` colour of a pixel, ignoring alpha. */
  colourAt(x: number, y: number): string
}

function chunk(type: string, data: Buffer): Buffer {
  const typeAndData = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const out = Buffer.alloc(4 + typeAndData.length + 4)
  out.writeUInt32BE(data.length, 0)
  typeAndData.copy(out, 4)
  out.writeUInt32BE(crc32(typeAndData), 4 + typeAndData.length)
  return out
}

/**
 * A PNG of `rgba` (4 bytes a pixel, rows top to bottom). Written as RGB, with
 * no alpha channel, when every pixel is fully opaque.
 */
export function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  let opaque = true
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) opaque = false
  const channels = opaque ? 3 : 4
  const raw = Buffer.alloc(height * (1 + width * channels))
  for (let y = 0, o = 0; y < height; y++) {
    raw[o++] = 0 // filter: none
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4
      for (let c = 0; c < channels; c++) raw[o++] = rgba[p + c]!
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, opaque ? RGB : RGBA, 0, 0, 0], 8)
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** An ICO holding one PNG image, as every current browser reads it. */
export function encodeIco(png: Buffer): Buffer {
  const { width, height } = readPng(png)
  const header = Buffer.alloc(6 + 16)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(1, 4) // one image
  header.writeUInt8(width % 256, 6)
  header.writeUInt8(height % 256, 7)
  header.writeUInt16LE(1, 10) // colour planes
  header.writeUInt16LE(32, 12) // bits per pixel
  header.writeUInt32LE(png.length, 14)
  header.writeUInt32LE(header.length, 18)
  return Buffer.concat([header, png])
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

function readPng(file: Buffer): Omit<Icon, 'type'> {
  if (!file.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG')
  let width = 0
  let height = 0
  let colourType = 0
  let transparency = false
  const data: Buffer[] = []
  for (let o = 8; o < file.length;) {
    const length = file.readUInt32BE(o)
    const type = file.toString('latin1', o + 4, o + 8)
    const body = file.subarray(o + 8, o + 8 + length)
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      if (body[8] !== 8 || body[12] !== 0) throw new Error('only 8-bit, non-interlaced PNGs')
      colourType = body[9]!
    } else if (type === 'tRNS') transparency = true
    else if (type === 'IDAT') data.push(body)
    o += 12 + length
  }
  if (colourType !== RGB && colourType !== RGBA) throw new Error('only RGB or RGBA PNGs')
  const channels = colourType === RGBA ? 4 : 3
  const stride = width * channels
  const raw = inflateSync(Buffer.concat(data))
  const pixels = Buffer.alloc(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    for (let i = 0; i < stride; i++) {
      const x = raw[y * (stride + 1) + 1 + i]!
      const a = i >= channels ? pixels[y * stride + i - channels]! : 0
      const b = y > 0 ? pixels[(y - 1) * stride + i]! : 0
      const c = y > 0 && i >= channels ? pixels[(y - 1) * stride + i - channels]! : 0
      const predictor = [0, a, b, (a + b) >> 1, paeth(a, b, c)][filter!]
      if (predictor === undefined) throw new Error(`unknown PNG filter ${filter}`)
      pixels[y * stride + i] = (x + predictor) & 0xff
    }
  }
  return {
    width,
    height,
    opaque: colourType === RGB && !transparency,
    colourAt: (x, y) => {
      const p = y * stride + x * channels
      const hex = [0, 1, 2].map((c) => pixels[p + c]!.toString(16).padStart(2, '0'))
      return `#${hex.join('')}`.toUpperCase()
    },
  }
}

/** Reads a PNG, or an ICO holding a PNG, as written by this module. */
export function readIcon(file: Buffer): Icon {
  if (file.subarray(0, 8).equals(SIGNATURE)) return { type: 'image/png', ...readPng(file) }
  if (file.readUInt16LE(0) !== 0 || file.readUInt16LE(2) !== 1) throw new Error('not a PNG or ICO')
  const size = file.readUInt32LE(14)
  const offset = file.readUInt32LE(18)
  return { type: 'image/x-icon', ...readPng(file.subarray(offset, offset + size)) }
}
