import { createServer, type Server } from 'http'

export const OAUTH_PORT = 53682
export const OAUTH_REDIRECT_URI = `http://localhost:${OAUTH_PORT}/callback`

const TIMEOUT_MS = 5 * 60_000

const DONE_PAGE = `<!doctype html><html><body style="font-family:system-ui;padding:40px">
<h2>Connected to SocialHub</h2><p>You can close this window and return to the app.</p></body></html>`

const FAIL_PAGE = `<!doctype html><html><body style="font-family:system-ui;padding:40px">
<h2>Connection failed</h2><p>Return to SocialHub for details.</p></body></html>`

/**
 * Starts a one-shot local server on the OAuth redirect port and resolves with
 * the authorization code once the provider redirects back with a matching state.
 * The server is listening before the caller opens the browser.
 */
export function listenForOAuthCode(expectedState: string): {
  ready: Promise<void>
  code: Promise<string>
} {
  let server: Server
  let resolveCode: (code: string) => void
  let rejectCode: (err: Error) => void
  const code = new Promise<string>((res, rej) => {
    resolveCode = res
    rejectCode = rej
  })

  const ready = new Promise<void>((resolve, reject) => {
    server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', `http://localhost:${OAUTH_PORT}`)
      if (url.pathname !== '/callback') {
        res.writeHead(404).end()
        return
      }
      const error = url.searchParams.get('error_description') || url.searchParams.get('error')
      const returnedCode = url.searchParams.get('code')
      const state = url.searchParams.get('state')

      if (error || !returnedCode || state !== expectedState) {
        res.writeHead(400, { 'Content-Type': 'text/html' }).end(FAIL_PAGE)
        rejectCode(new Error(error ?? 'Sign-in was cancelled or the response did not match.'))
      } else {
        res.writeHead(200, { 'Content-Type': 'text/html' }).end(DONE_PAGE)
        resolveCode(returnedCode)
      }
      server.close()
    })
    server.once('error', reject)
    server.listen(OAUTH_PORT, () => resolve())
  })

  const timeout = setTimeout(() => {
    rejectCode(new Error('Sign-in timed out. Try connecting again.'))
    server?.close()
  }, TIMEOUT_MS)
  code.finally(() => clearTimeout(timeout)).catch(() => {})

  return { ready, code }
}
