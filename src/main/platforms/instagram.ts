import { randomBytes } from 'crypto'
import { shell } from 'electron'
import { accounts, settings, type StoredAccount } from '../db'
import { decryptSecret, encryptSecret } from '../secrets'
import { listenForOAuthCode, OAUTH_REDIRECT_URI } from '../oauth'
import { publicMediaUrl } from '../media-host'
import { PublishError, type PublishJob, type PublishResult } from '../publish-types'
import { graphRequest } from './facebook'
import type { InstagramAppConfig } from '../../shared/types'

const API_VERSION = 'v27.0'
const IG_GRAPH = `https://graph.instagram.com/${API_VERSION}`
const IG_AUTH_URL = 'https://www.instagram.com/oauth/authorize'
const IG_TOKEN_URL = 'https://api.instagram.com/oauth/access_token'
const IG_SCOPES = ['instagram_business_basic', 'instagram_business_content_publish']
const POLL_INTERVAL_MS = 15_000
const POLL_TIMEOUT_MS = 10 * 60_000

export function getInstagramAppConfig(): InstagramAppConfig {
  return {
    appId: settings.get('igAppId') ?? '',
    hasSecret: !!settings.get('igAppSecret')
  }
}

export function saveInstagramAppConfig(appId: string, appSecret: string | null): InstagramAppConfig {
  const id = appId.trim()
  if (!/^\d+$/.test(id)) throw new Error('The Instagram App ID should be all digits, from the Instagram setup in your Meta app.')
  settings.set('igAppId', id)
  if (appSecret && appSecret.trim()) settings.set('igAppSecret', encryptSecret(appSecret.trim()))
  return getInstagramAppConfig()
}

function readIgAppSecret(): { appId: string; appSecret: string } {
  const appId = settings.get('igAppId') ?? ''
  const enc = settings.get('igAppSecret')
  if (!appId || !enc) throw new Error('Add your Instagram App ID and App Secret in Accounts first.')
  return { appId, appSecret: decryptSecret(enc) }
}

function igGet(path: string, params: Record<string, string>): Promise<any> {
  return graphRequest(`${IG_GRAPH}${path}?${new URLSearchParams(params)}`)
}

function igPost(path: string, params: Record<string, string>): Promise<any> {
  return graphRequest(`${IG_GRAPH}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params)
  })
}

export async function connectInstagram(): Promise<StoredAccount[]> {
  const { appId, appSecret } = readIgAppSecret()
  const state = randomBytes(16).toString('hex')
  const listener = listenForOAuthCode(state)
  await listener.ready

  const authUrl = new URL(IG_AUTH_URL)
  authUrl.search = new URLSearchParams({
    client_id: appId,
    redirect_uri: OAUTH_REDIRECT_URI,
    response_type: 'code',
    scope: IG_SCOPES.join(','),
    state,
    force_reauth: 'true'
  }).toString()
  await shell.openExternal(authUrl.toString())

  const code = await listener.code
  const short: any = await graphRequest(IG_TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      grant_type: 'authorization_code',
      redirect_uri: OAUTH_REDIRECT_URI,
      code
    })
  })
  const shortToken: string | undefined = short.data?.[0]?.access_token
  if (!shortToken) throw new PublishError('Instagram did not return a token. Try connecting again.', false)

  const long = await graphRequest(
    `https://graph.instagram.com/access_token?${new URLSearchParams({
      grant_type: 'ig_exchange_token',
      client_secret: appSecret,
      access_token: shortToken
    })}`
  )
  const me = await igGet('/me', { fields: 'user_id,username,account_type', access_token: long.access_token })
  const igId = String(me.user_id ?? me.id)
  accounts.upsert('instagram', igId, `@${me.username ?? igId}`, encryptSecret(long.access_token))
  return accounts.list().filter((a) => a.platform === 'instagram')
}

async function waitForContainer(containerId: string, token: string): Promise<void> {
  const deadline = Date.now() + POLL_TIMEOUT_MS
  for (;;) {
    const status = await igGet(`/${containerId}`, { fields: 'status_code,status', access_token: token })
    if (status.status_code === 'FINISHED') return
    if (status.status_code === 'ERROR' || status.status_code === 'EXPIRED') {
      const detail = status.status ? ` ${status.status}` : ''
      throw new PublishError(`Instagram could not process the video (${status.status_code}).${detail}`, false)
    }
    if (Date.now() > deadline) {
      throw new PublishError('Instagram is still processing the video. It will be retried.', true)
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))
  }
}

export async function publishInstagramReel(job: PublishJob): Promise<PublishResult> {
  const account = accounts.getDefault('instagram')
  if (!account) {
    throw new PublishError('Instagram Reels is not connected. Connect Instagram in Accounts.', false)
  }
  const token = decryptSecret(account.tokenEnc)
  const igId = account.externalId
  const videoUrl = await publicMediaUrl(job.mediaPath)

  const container = await igPost(`/${igId}/media`, {
    media_type: 'REELS',
    video_url: videoUrl,
    caption: job.caption,
    access_token: token
  })
  await waitForContainer(container.id, token)

  const published = await igPost(`/${igId}/media_publish`, {
    creation_id: container.id,
    access_token: token
  })
  const media = await igGet(`/${published.id}`, { fields: 'permalink', access_token: token }).catch(
    () => ({}) as any
  )
  return { externalUrl: media.permalink ?? null }
}
