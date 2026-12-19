import type { Platform } from '../shared/types'

export class PublishError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean
  ) {
    super(message)
  }
}

export interface PublishJob {
  platform: Platform
  caption: string
  mediaPath: string
}

export interface PublishResult {
  externalUrl: string | null
}
