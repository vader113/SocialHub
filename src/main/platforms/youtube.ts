import { createHash, randomBytes } from 'crypto'
import { readFile } from 'fs/promises'
import { shell } from 'electron'
import { accounts, settings, type StoredAccount } from '../db'
import { decryptSecret, encryptSecret } from '../secrets'
import { listenForOAuthCode, OAUTH_PORT } from '../oauth'
import { PublishError, type PublishJob, type PublishResult } from '../publish-types'
import type { YoutubeAppConfig } from '../../shared/types'

const REDIRECT_URI = `http://127.0.0.1:${OAUTH_PORT}/callback`
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const API = 'https://www.googleapis.com/youtube/v3'
const UPLOAD_URL = 'https://www.googleapis.com/upload/youtube/v3/videos'
const SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly']
const MAX_TITLE = 100

export function getYoutubeAppConfig(): YoutubeAppConfig {
  return {
    clientId: settings.get('ytClientId') ?? '',
    hasSecret: !!settings.get('ytClientSecret')
  }
}

export function saveYoutubeAppConfig(clientId: string, clientSecret: string | null): YoutubeAppConfig {
  const id = clientId.trim()
  if (!id.endsWith('.apps.googleusercontent.com')) {
    throw new Error('The YouTube Client ID should end with .apps.googleusercontent.com (from the Google Cloud credentials page).')
  }
  settings.set('ytClientId', id)
  if (clientSecret && clientSecret.trim()) settings.set('ytClientSecret', encryptSecret(clientSecret.trim()))
  return getYoutubeAppConfig()
}

function readYoutubeClient(): { clientId: string; clientSecret: string } {
  const clientId = settings.get('ytClientId') ?? ''
  const enc = settings.get('ytClientSecret')
  if (!clientId || !enc) throw new Error('Add your YouTube Client ID and Client secret in Accounts first.')
  return { clientId, clientSecret: decryptSecret(enc) }
}

async function postForm(url: string, params: Record<string, string>): Promise<any> {
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params)
    })
  } catch (err) {
    throw new PublishError(`Network error talking to Google: ${(err as Error).message}`, true)
  }
  const data: any = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (data.error === 'invalid_grant') {
      throw new PublishError('YouTube access expired. Reconnect YouTube in Accounts.', false)
    }
    throw new PublishError(`Google: ${data.error_description ?? data.error ?? `HTTP ${res.status}`}`, res.status >= 500)
  }
  return data
}

async function accessTokenFor(refreshTokenEnc: string): Promise<string> {
  const { clientId, clientSecret } = readYoutubeClient()
  const data = await postForm(TOKEN_URL, {
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: decryptSecret(refreshTokenEnc),
    grant_type: 'refresh_token'
  })
  return data.access_token
}

export async function connectYouTube(): Promise<StoredAccount[]> {
  const { clientId, clientSecret } = readYoutubeClient()
  const state = randomBytes(16).toString('hex')
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')

  const listener = listenForOAuthCode(state)
  await listener.ready

  const authUrl = new URL(AUTH_URL)
  authUrl.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: SCOPES.join(' '),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'consent'
  }).toString()
  await shell.openExternal(authUrl.toString())

  const code = await listener.code
  const tokens = await postForm(TOKEN_URL, {
    client_id: clientId,
    client_secret: clientSecret,
    code,
    code_verifier: verifier,
    grant_type: 'authorization_code',
    redirect_uri: REDIRECT_URI
  })
  if (!tokens.refresh_token) {
    throw new PublishError('Google did not return a refresh token. Remove SocialHub from your Google account permissions and try again.', false)
  }

  const res = await fetch(`${API}/channels?part=snippet&mine=true`, {
    headers: { Authorization: `Bearer ${tokens.access_token}` }
  })
  const data: any = await res.json()
  const channel = data.items?.[0]
  if (!channel) throw new PublishError('No YouTube channel found on this Google account.', false)

  accounts.upsert('youtube', channel.id, channel.snippet?.title ?? channel.id, encryptSecret(tokens.refresh_token))
  return accounts.list().filter((a) => a.platform === 'youtube')
}

function buildTitle(caption: string): string {
  const firstLine = caption.split('\n').map((l) => l.trim()).find((l) => l.length > 0) ?? 'Short'
  return firstLine.slice(0, MAX_TITLE)
}

function buildDescription(caption: string): string {
  return /#shorts\b/i.test(caption) ? caption : `${caption}\n\n#Shorts`.trim()
}

export async function publishYouTubeShort(job: PublishJob): Promise<PublishResult> {
  const account = accounts.getDefault('youtube')
  if (!account) {
    throw new PublishError('YouTube Shorts is not connected. Connect YouTube in Accounts.', false)
  }
  const accessToken = await accessTokenFor(account.tokenEnc)
  const file = await readFile(job.mediaPath)
  const mimeType = job.mediaPath.toLowerCase().endsWith('.mov') ? 'video/quicktime' : 'video/mp4'

  let init: Response
  try {
    init = await fetch(`${UPLOAD_URL}?uploadType=resumable&part=snippet,status`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(file.length),
        'X-Upload-Content-Type': mimeType
      },
      body: JSON.stringify({
        snippet: {
          title: buildTitle(job.caption),
          description: buildDescription(job.caption),
          categoryId: '22'
        },
        status: {
          privacyStatus: 'public',
          selfDeclaredMadeForKids: false
        }
      })
    })
  } catch (err) {
    throw new PublishError(`Network error starting the YouTube upload: ${(err as Error).message}`, true)
  }
  if (!init.ok) {
    const body: any = await init.json().catch(() => ({}))
    const reason = body.error?.message ?? `HTTP ${init.status}`
    throw new PublishError(`YouTube: ${reason}`, init.status >= 500 || init.status === 429)
  }
  const uploadUrl = init.headers.get('location')
  if (!uploadUrl) throw new PublishError('YouTube did not return an upload location.', true)

  let upload: Response
  try {
    upload = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: new Uint8Array(file)
    })
  } catch (err) {
    throw new PublishError(`Upload to YouTube failed: ${(err as Error).message}`, true)
  }
  const result: any = await upload.json().catch(() => ({}))
  if (!upload.ok || !result.id) {
    const reason = result.error?.message ?? `HTTP ${upload.status}`
    throw new PublishError(`YouTube upload failed: ${reason}`, upload.status >= 500 || upload.status === 429)
  }
  return { externalUrl: `https://www.youtube.com/shorts/${result.id}` }
}
