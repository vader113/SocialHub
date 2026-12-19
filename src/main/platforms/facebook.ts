import { randomBytes } from 'crypto'
import { readFile } from 'fs/promises'
import { shell } from 'electron'
import { accounts, settings, type StoredAccount } from '../db'
import type { FacebookAppConfig } from '../../shared/types'
import { decryptSecret, encryptSecret } from '../secrets'
import { listenForOAuthCode, OAUTH_REDIRECT_URI } from '../oauth'
import { PublishError, type PublishJob, type PublishResult } from '../publish-types'

const API_VERSION = 'v27.0'
const GRAPH = `https://graph.facebook.com/${API_VERSION}`
const RUPLOAD = `https://rupload.facebook.com/video-upload/${API_VERSION}`
const SCOPES = ['pages_show_list', 'pages_manage_posts', 'pages_read_engagement']

const RETRYABLE_CODES = new Set([1, 2, 4, 17, 32, 368, 613])
const RECONNECT_CODES = new Set([190])

export function getAppConfig(): FacebookAppConfig {
  const appId = settings.get('fbAppId') ?? ''
  return { appId, hasSecret: !!settings.get('fbAppSecret') }
}

export function saveAppConfig(appId: string, appSecret: string | null): FacebookAppConfig {
  const id = appId.trim()
  if (!/^\d+$/.test(id)) throw new Error('App ID should be all digits, from your Meta app dashboard.')
  settings.set('fbAppId', id)
  if (appSecret && appSecret.trim()) settings.set('fbAppSecret', encryptSecret(appSecret.trim()))
  return getAppConfig()
}

function readAppSecret(): { appId: string; appSecret: string } {
  const { appId } = getAppConfig()
  const enc = settings.get('fbAppSecret')
  if (!appId || !enc) {
    throw new PublishError('Add your Facebook App ID and App Secret in Accounts first.', false)
  }
  return { appId, appSecret: decryptSecret(enc) }
}

export async function graphRequest(url: string, init?: RequestInit): Promise<any> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch (err) {
    throw new PublishError(`Network error talking to Facebook: ${(err as Error).message}`, true)
  }
  const data: any = await res.json().catch(() => ({}))
  if (!res.ok || data.error) {
    const code: number | undefined = data.error?.code
    const message: string = data.error?.message ?? `HTTP ${res.status}`
    if (code !== undefined && RECONNECT_CODES.has(code)) {
      throw new PublishError('Session expired. Reconnect this account in Accounts.', false)
    }
    const retryable = res.status >= 500 || (code !== undefined && RETRYABLE_CODES.has(code))
    throw new PublishError(`Meta API: ${message}`, retryable)
  }
  return data
}

export function graphGet(path: string, params: Record<string, string>): Promise<any> {
  const qs = new URLSearchParams(params).toString()
  return graphRequest(`${GRAPH}${path}?${qs}`)
}

export function graphPost(path: string, params: Record<string, string>): Promise<any> {
  return graphRequest(`${GRAPH}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params)
  })
}

export async function connectFacebook(): Promise<StoredAccount[]> {
  const { appId, appSecret } = readAppSecret()
  const state = randomBytes(16).toString('hex')
  const listener = listenForOAuthCode(state)
  await listener.ready

  const authUrl = new URL(`https://www.facebook.com/${API_VERSION}/dialog/oauth`)
  authUrl.search = new URLSearchParams({
    client_id: appId,
    redirect_uri: OAUTH_REDIRECT_URI,
    state,
    scope: SCOPES.join(','),
    response_type: 'code'
  }).toString()
  await shell.openExternal(authUrl.toString())

  const code = await listener.code
  const shortLived = await graphGet('/oauth/access_token', {
    client_id: appId,
    client_secret: appSecret,
    redirect_uri: OAUTH_REDIRECT_URI,
    code
  })
  const longLived = await graphGet('/oauth/access_token', {
    grant_type: 'fb_exchange_token',
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: shortLived.access_token
  })
  const pages = await graphGet('/me/accounts', {
    access_token: longLived.access_token,
    fields: 'id,name,access_token',
    limit: '100'
  })

  const list: any[] = pages.data ?? []
  if (list.length === 0) {
    throw new PublishError(
      'No Facebook Pages found. Make sure you are an admin of the Page you want to post to.',
      false
    )
  }
  for (const page of list) {
    accounts.upsert('facebook', page.id, page.name, encryptSecret(page.access_token))
  }
  return accounts.list().filter((a) => a.platform === 'facebook')
}

export async function publishFacebookReel(job: PublishJob): Promise<PublishResult> {
  const account = accounts.getDefault('facebook')
  if (!account) {
    throw new PublishError('Facebook Reels is not connected. Connect Facebook in Accounts.', false)
  }
  const token = decryptSecret(account.tokenEnc)
  const pageId = account.externalId
  const file = await readFile(job.mediaPath)

  const start = await graphPost(`/${pageId}/video_reels`, {
    upload_phase: 'start',
    access_token: token
  })
  const videoId: string = start.video_id
  const uploadUrl: string = start.upload_url ?? `${RUPLOAD}/${videoId}`

  let upload: Response
  try {
    upload = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        Authorization: `OAuth ${token}`,
        offset: '0',
        file_size: String(file.length)
      },
      body: new Uint8Array(file)
    })
  } catch (err) {
    throw new PublishError(`Upload to Facebook failed: ${(err as Error).message}`, true)
  }
  const uploadBody: any = await upload.json().catch(() => ({}))
  if (!upload.ok || uploadBody.success === false) {
    const msg = uploadBody.error?.message ?? `HTTP ${upload.status}`
    throw new PublishError(`Facebook upload failed: ${msg}`, upload.status >= 500)
  }

  await graphPost(`/${pageId}/video_reels`, {
    upload_phase: 'finish',
    video_id: videoId,
    video_state: 'PUBLISHED',
    description: job.caption,
    access_token: token
  })

  return { externalUrl: `https://www.facebook.com/reel/${videoId}` }
}
