import { getDomain } from 'tldts'

const TRACKING = /^(utm_.*|fbclid|gclid|mc_cid|mc_eid)$/i

/** Absolute URL with the fragment and tracking parameters removed. */
export function normalizeUrl(href: string, base: string): string {
  const url = new URL(href, base)
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING.test(key)) url.searchParams.delete(key)
  }
  return url.href
}

/** Registrable domain without `www`, falling back to the bare hostname (localhost, IPs). */
export function sourceDomain(href: string): string {
  const { hostname } = new URL(href)
  return getDomain(hostname) ?? hostname.replace(/^www\./, '')
}

export function sameUrl(a: string, b: string): boolean {
  const trim = (u: string) => u.replace(/\/$/, '')
  return trim(a) === trim(b)
}
