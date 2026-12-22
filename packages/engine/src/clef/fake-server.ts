// A local stand-in for the Workers AI endpoint, for tests only. Nothing here
// touches the network beyond 127.0.0.1.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface Seen {
  method: string | undefined
  url: string | undefined
  headers: IncomingMessage['headers']
  body: unknown
}

export type Handler = (req: Seen, res: ServerResponse, n: number) => void | Promise<void>

export interface FakeServer {
  origin: string
  requests: Seen[]
  /** Sockets opened so far: fewer than requests means connections were reused. */
  connections: () => number
  /** The most requests ever open at once. */
  maxInFlight: () => number
  close: () => Promise<void>
}

export async function startFakeServer(handler: Handler): Promise<FakeServer> {
  const requests: Seen[] = []
  let connections = 0
  let inFlight = 0
  let peak = 0
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      let body: unknown = text
      try {
        body = JSON.parse(text)
      } catch {
        // keep the raw text
      }
      const seen: Seen = { method: req.method, url: req.url, headers: req.headers, body }
      requests.push(seen)
      inFlight += 1
      peak = Math.max(peak, inFlight)
      res.on('close', () => {
        inFlight -= 1
      })
      void handler(seen, res, requests.length)
    })
  })
  server.on('connection', () => {
    connections += 1
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return {
    origin: `http://127.0.0.1:${port}`,
    requests,
    connections: () => connections,
    maxInFlight: () => peak,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

/** A Workers AI success envelope around a systemone body. */
export function envelope(answers: Record<string, unknown>): string {
  return JSON.stringify({
    result: { model: 'clef', answers, usage: { input_tokens: 1 } },
    success: true,
    errors: [],
    messages: [],
  })
}

export function json(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(body)
}
