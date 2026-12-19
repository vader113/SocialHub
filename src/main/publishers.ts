import type { Platform } from '../shared/types'
import { PLATFORM_LABELS } from '../shared/types'
import { PublishError, type PublishJob, type PublishResult } from './publish-types'
import { publishFacebookReel } from './platforms/facebook'
import { publishInstagramReel } from './platforms/instagram'
import { publishYouTubeShort } from './platforms/youtube'

export { PublishError }
export type { PublishJob, PublishResult }

function notConnected(platform: Platform): never {
  throw new PublishError(
    `${PLATFORM_LABELS[platform]} is not connected. Connect the account first.`,
    false
  )
}

const adapters: Partial<Record<Platform, (job: PublishJob) => Promise<PublishResult>>> = {
  facebook: publishFacebookReel,
  instagram: publishInstagramReel,
  youtube: publishYouTubeShort
}

export async function publish(job: PublishJob, dryRun: boolean): Promise<PublishResult> {
  if (dryRun) {
    return { externalUrl: null }
  }
  const adapter = adapters[job.platform]
  if (!adapter) notConnected(job.platform)
  return adapter(job)
}
