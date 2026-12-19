export type Platform = 'facebook' | 'instagram' | 'youtube'

export const PLATFORMS: Platform[] = ['facebook', 'instagram', 'youtube']

export const PLATFORM_LABELS: Record<Platform, string> = {
  facebook: 'Facebook Reels',
  instagram: 'Instagram Reels',
  youtube: 'YouTube Shorts'
}

export type TargetStatus = 'draft' | 'scheduled' | 'publishing' | 'published' | 'failed'

export type PostStatus = 'draft' | 'scheduled' | 'publishing' | 'published' | 'partial' | 'failed'

export interface MediaInfo {
  id: number
  path: string
  fileName: string
  durationSec: number
  width: number
  height: number
  sizeBytes: number
  codec: string
  createdAt: string
}

export interface MediaValidation {
  ok: boolean
  issues: string[]
  info?: Omit<MediaInfo, 'id' | 'createdAt'>
}

export interface PostInput {
  id?: number
  caption: string
  mediaId: number | null
  platforms: Platform[]
  scheduledAt: string | null
}

export interface PostTarget {
  platform: Platform
  status: TargetStatus
  dueAt: number | null
  attempts: number
  late: boolean
  dryRun: boolean
  lastError: string | null
  externalUrl: string | null
  publishedAt: string | null
}

export interface PostRecord {
  id: number
  caption: string
  mediaId: number | null
  status: PostStatus
  scheduledAt: string | null
  platforms: Platform[]
  targets: PostTarget[]
  createdAt: string
  updatedAt: string
}

export interface Account {
  id: number
  platform: Platform
  externalId: string
  name: string
  isDefault: boolean
  createdAt: string
}

export interface FacebookAppConfig {
  appId: string
  hasSecret: boolean
}

export interface InstagramAppConfig {
  appId: string
  hasSecret: boolean
}

export interface YoutubeAppConfig {
  clientId: string
  hasSecret: boolean
}

export interface AppApi {
  accounts: {
    list: () => Promise<Account[]>
    getFacebookConfig: () => Promise<FacebookAppConfig>
    saveFacebookConfig: (appId: string, appSecret: string | null) => Promise<FacebookAppConfig>
    connectFacebook: () => Promise<Account[]>
    getInstagramConfig: () => Promise<InstagramAppConfig>
    saveInstagramConfig: (appId: string, appSecret: string | null) => Promise<InstagramAppConfig>
    connectInstagram: () => Promise<Account[]>
    getYoutubeConfig: () => Promise<YoutubeAppConfig>
    saveYoutubeConfig: (clientId: string, clientSecret: string | null) => Promise<YoutubeAppConfig>
    connectYouTube: () => Promise<Account[]>
    setDefault: (id: number) => Promise<void>
    remove: (id: number) => Promise<void>
  }
  media: {
    importVideo: () => Promise<MediaInfo | null>
    list: () => Promise<MediaInfo[]>
    validate: (mediaId: number, platforms: Platform[]) => Promise<MediaValidation>
  }
  posts: {
    list: () => Promise<PostRecord[]>
    save: (input: PostInput) => Promise<PostRecord>
    remove: (id: number) => Promise<void>
    runNow: (id: number) => Promise<void>
  }
  settings: {
    getAutostart: () => Promise<boolean>
    setAutostart: (enabled: boolean) => Promise<boolean>
    getDryRun: () => Promise<boolean>
    setDryRun: (enabled: boolean) => Promise<boolean>
  }
}
