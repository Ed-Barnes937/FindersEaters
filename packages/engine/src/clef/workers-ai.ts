import { z } from 'zod'
import type { ClefClient, ClefRequest } from '../clef.ts'
import { createLimiter } from './limiter.ts'

/**
 * The Workers AI client for hosted Clef (docs/spec/engine-pipeline.md section
 * 4, docs/adr/0002). It POSTs the same systemone-shaped body Jev takes, with
 * `model` added (the id after its last slash, `clef` for `@cf/cloudflare/clef`), unwraps the `{result, success, errors, messages}`
 * envelope and returns the answers. It never reads the provider's `confidence`:
 * the engine computes its own from `probabilities`.
 */
export interface WorkersAiOptions {
  /** The full run URL, model id in the path. It holds the account ID, so it is never logged. */
  url: string
  /** The exact Workers AI model id, from engine configuration. */
  modelId: string
  /** The API token. Never logged. */
  token: string
  /** The account ID inside `url`, so it can be redacted from logs and errors. */
  accountId?: string
  /** Per attempt. About 5 s: hosted Clef p95 is up to 1.4 s from the UK. */
  timeoutMs?: number
  /** Retries after the first attempt, on 429, transient 5xx and network errors. */
  retries?: number
  /** The first backoff; it doubles on each retry. */
  backoffMs?: number
  /** Most requests in flight at once, across every caller of this client. */
  maxInFlight?: number
  /** One redacted line per attempt. */
  log?: (line: string) => void
  fetch?: typeof fetch
}

export interface WorkersAiClient extends ClefClient {
  readonly timeoutMs: number
}

export class ClefRequestError extends Error {
  override name = 'ClefRequestError'
}

const Envelope = z.object({
  success: z.boolean(),
  errors: z.array(z.unknown()).optional().default([]),
  result: z.object({ answers: z.record(z.string(), z.unknown()) }).nullish(),
})

/** HTTP statuses worth another try: rate limit and transient server errors. */
const transient = (status: number) => status === 429 || (status >= 500 && status <= 599)

export function createWorkersAiClient(options: WorkersAiOptions): WorkersAiClient {
  const timeoutMs = options.timeoutMs ?? 5000
  const retries = options.retries ?? 2
  const backoffMs = options.backoffMs ?? 250
  const limit = createLimiter(options.maxInFlight ?? 8)
  const doFetch = options.fetch ?? fetch
  const secrets = [options.token, options.accountId, encodeURIComponent(options.accountId ?? '')]
    .filter((s): s is string => !!s)
    .sort((a, b) => b.length - a.length)
  const redact = (text: string) =>
    secrets.reduce((out, secret) => out.split(secret).join('[redacted]'), text)
  const log = (line: string) => options.log?.(redact(line))

  /** One attempt. Throws `retryable` or final failures; messages are redacted. */
  async function attempt(body: string): Promise<Record<string, unknown>> {
    let response: Response
    try {
      response = await doFetch(options.url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${options.token}`,
          'content-type': 'application/json',
          connection: 'keep-alive',
        },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError'
      throw new Retryable(
        timedOut
          ? `Clef request timed out after ${timeoutMs} ms`
          : 'Clef request failed: network error',
      )
    }
    let text: string
    try {
      text = await response.text()
    } catch {
      throw new Retryable('Clef request failed: response cut short')
    }
    if (!response.ok) {
      const message = `Clef request failed: HTTP ${response.status}`
      if (transient(response.status)) throw new Retryable(message)
      throw new ClefRequestError(message)
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new ClefRequestError('Clef response was not JSON')
    }
    const envelope = Envelope.safeParse(parsed)
    if (!envelope.success) throw new ClefRequestError('Clef response was not a Workers AI envelope')
    if (!envelope.data.success) {
      const errors = envelope.data.errors.map(describeError).join('; ')
      throw new ClefRequestError(`Clef reported failure${errors ? `: ${redact(errors)}` : ''}`)
    }
    if (!envelope.data.result) throw new ClefRequestError('Clef response had no result')
    return envelope.data.result.answers
  }

  return {
    timeoutMs,
    ask(request: ClefRequest) {
      const body = JSON.stringify({
        ...request,
        model: options.modelId.slice(options.modelId.lastIndexOf('/') + 1),
      })
      return limit(async () => {
        for (let n = 0; ; n += 1) {
          try {
            const answers = await attempt(body)
            log(`clef request ok (attempt ${n + 1})`)
            return answers
          } catch (error) {
            const message = redact(error instanceof Error ? error.message : 'unknown error')
            const again = error instanceof Retryable && n < retries
            log(`clef request failed (attempt ${n + 1}): ${message}${again ? ', retrying' : ''}`)
            if (!again) throw new ClefRequestError(message)
            await new Promise((resolve) => setTimeout(resolve, backoffMs * 2 ** n))
          }
        }
      })
    },
  }
}

class Retryable extends Error {}

function describeError(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const { code, message } = error as { code?: unknown; message: unknown }
    return `${typeof code === 'string' || typeof code === 'number' ? `${code} ` : ''}${String(message)}`.trim()
  }
  return String(error)
}
