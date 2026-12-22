import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const workspacePackages = resolve(packageRoot, '..')

interface Manifest {
  exports: Record<string, string>
}

const readManifest = (root: string) =>
  JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as Manifest

const manifest = readManifest(packageRoot)

/** The file a workspace package specifier (`@finders-eaters/<name>[/<subpath>]`) points at. */
function workspaceEntry(specifier: string): string {
  const [, name, subpath] = /^@finders-eaters\/([^/]+)(\/.+)?$/.exec(specifier) ?? []
  const root = resolve(workspacePackages, name as string)
  const entry = readManifest(root).exports[subpath ? `.${subpath}` : '.']
  if (!entry) throw new Error(`${specifier} is not an export of its package`)
  return resolve(root, entry)
}

/** Every module specifier a file imports or re-exports, statically. */
function specifiersOf(file: string): string[] {
  const source = readFileSync(file, 'utf8')
  return [...source.matchAll(/^\s*(?:import|export)\b[^'"]*?from\s+['"]([^'"]+)['"]/gm)].map(
    (match) => match[1] as string,
  )
}

/**
 * The bare (third-party or built-in) imports reachable from an entry file,
 * following relative imports and workspace packages.
 */
function externalImportsOf(entry: string): Set<string> {
  const seen = new Set<string>()
  const external = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    for (const specifier of specifiersOf(file)) {
      if (specifier.startsWith('.')) visit(resolve(dirname(file), specifier))
      else if (specifier.startsWith('@finders-eaters/')) visit(workspaceEntry(specifier))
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
