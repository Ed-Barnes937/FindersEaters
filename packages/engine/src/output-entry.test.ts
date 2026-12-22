import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(readFileSync(resolve(packageRoot, 'package.json'), 'utf8')) as {
  exports: Record<string, string>
}

/** Every module specifier a file imports or re-exports, statically. */
function specifiersOf(file: string): string[] {
  const source = readFileSync(file, 'utf8')
  return [...source.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s+['"]([^'"]+)['"]/gm)].map(
    (match) => match[1] as string,
  )
}

/** The bare (package or built-in) imports reachable from an entry file. */
function externalImportsOf(entry: string): Set<string> {
  const seen = new Set<string>()
  const external = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    for (const specifier of specifiersOf(file)) {
      if (specifier.startsWith('.')) visit(resolve(dirname(file), specifier))
      else external.add(specifier)
    }
  }
  visit(resolve(packageRoot, entry))
  return external
}

describe('the browser-safe output entry', () => {
  it('reaches no Node built-in, so the web app can import the output types', () => {
    const entry = manifest.exports['./output']
    expect(entry).toBeDefined()
    expect([...externalImportsOf(entry as string)]).toEqual(['zod'])
  })

  it('exposes the engine output type', async () => {
    const entry: unknown = await import(
      resolve(packageRoot, manifest.exports['./output'] as string)
    )
    expect(entry).toHaveProperty('EngineOutput')
  })

  it('is a check that would catch a Node built-in on the root entry', () => {
    expect(externalImportsOf(manifest.exports['.'] as string)).toContain('node:crypto')
  })
})
