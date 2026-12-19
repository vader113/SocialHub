import { createServer, type Server } from 'http'
import { spawn, type ChildProcess } from 'child_process'
import { randomBytes } from 'crypto'
import { createReadStream, existsSync, statSync } from 'fs'
import { extname } from 'path'
import { PublishError } from './publish-types'

const HOST_PORT = 53683
const TUNNEL_TIMEOUT_MS = 30_000
const TUNNEL_URL_RE = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/
const MAX_REGISTERED = 50

interface MediaEntry {
  path: string
  type: string
}

const files = new Map<string, MediaEntry>()
let server: Server | null = null
let tunnel: ChildProcess | null = null
let tunnelUrl: string | null = null
let starting: Promise<string> | null = null

function ensureServer(): Promise<void> {
  if (server) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const s = createServer((req, res) => {
      const match = /^\/m\/([a-f0-9]{32})$/.exec(req.url ?? '')
      const entry = match ? files.get(match[1]) : undefined
      if (!entry || !existsSync(entry.path) || (req.method !== 'GET' && req.method !== 'HEAD')) {
        res.writeHead(404).end()
        return
      }
      res.writeHead(200, {
        'Content-Type': entry.type,
        'Content-Length': statSync(entry.path).size
      })
      if (req.method === 'HEAD') return res.end()
      createReadStream(entry.path).pipe(res)
    })
    s.once('error', reject)
    s.listen(HOST_PORT, '127.0.0.1', () => {
      server = s
      resolve()
    })
  })
}

function ensureTunnel(): Promise<string> {
  if (tunnel && tunnelUrl) return Promise.resolve(tunnelUrl)
  if (starting) return starting

  starting = new Promise<string>((resolve, reject) => {
    const proc = spawn('cloudflared', [
      'tunnel',
      '--no-autoupdate',
      '--url',
      `http://127.0.0.1:${HOST_PORT}`
    ])
    tunnel = proc
    let buffer = ''

    const fail = (err: Error) => {
      clearTimeout(timer)
      tunnel = null
      tunnelUrl = null
      starting = null
      proc.kill()
      reject(err)
    }

    const timer = setTimeout(() => {
      fail(new PublishError('Could not start the media tunnel (cloudflared). Check that it is installed.', true))
    }, TUNNEL_TIMEOUT_MS)

    const onData = (chunk: Buffer) => {
      buffer += chunk.toString()
      const match = TUNNEL_URL_RE.exec(buffer)
      if (match) {
        clearTimeout(timer)
        tunnelUrl = match[0]
        starting = null
        resolve(match[0])
      }
    }
    proc.stdout.on('data', onData)
    proc.stderr.on('data', onData)
    proc.on('error', (e) => fail(new PublishError(`cloudflared not available: ${e.message}`, false)))
    proc.on('close', () => {
      tunnel = null
      tunnelUrl = null
    })
  })
  return starting
}

export async function publicMediaUrl(filePath: string): Promise<string> {
  if (!existsSync(filePath)) throw new PublishError('Video file is missing. Re-import it and reschedule.', false)
  await ensureServer()
  const base = await ensureTunnel()

  const token = randomBytes(16).toString('hex')
  const ext = extname(filePath).toLowerCase()
  files.set(token, { path: filePath, type: ext === '.mov' ? 'video/quicktime' : 'video/mp4' })
  if (files.size > MAX_REGISTERED) files.delete(files.keys().next().value as string)
  return `${base}/m/${token}`
}

export function stopMediaHost(): void {
  tunnel?.kill()
  tunnel = null
  tunnelUrl = null
  server?.close()
  server = null
}
