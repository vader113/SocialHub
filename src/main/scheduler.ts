import { existsSync } from 'fs'
import { Notification } from 'electron'
import { scheduler, settings, type DueTarget } from './db'
import { publish, PublishError } from './publishers'
import { PLATFORM_LABELS } from '../shared/types'

const TICK_MS = 15_000
const LATE_AFTER_MS = 5 * 60_000
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000]
const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1

let timer: NodeJS.Timeout | null = null
let running = false
let onChange: () => void = () => {}

export function isDryRun(): boolean {
  return settings.get('dryRun') === '1'
}

export function startScheduler(changed: () => void): void {
  onChange = changed
  const interrupted = scheduler.failInterrupted()
  if (interrupted > 0) {
    notify('Some posts were interrupted', `${interrupted} post(s) were interrupted while publishing. Check them in the Queue.`)
  }
  void tick()
  timer = setInterval(() => void tick(), TICK_MS)
}

export function stopScheduler(): void {
  if (timer) clearInterval(timer)
  timer = null
}

export function runDueNow(): void {
  void tick()
}

async function tick(): Promise<void> {
  if (running) return
  running = true
  try {
    let due: DueTarget | null
    while ((due = scheduler.nextDue(Date.now()))) {
      await publishTarget(due)
      onChange()
    }
  } finally {
    running = false
  }
}

async function publishTarget(t: DueTarget): Promise<void> {
  const now = Date.now()
  const late = now - t.dueAt > LATE_AFTER_MS
  const dryRun = isDryRun()
  const label = PLATFORM_LABELS[t.platform]

  scheduler.markPublishing(t.postId, t.platform, late, dryRun)

  if (!dryRun && (!t.mediaPath || !existsSync(t.mediaPath))) {
    scheduler.markFailed(t.postId, t.platform, 'Video file is missing. Re-import it and reschedule.')
    notify(`${label} failed`, 'The video file is missing.')
    return
  }

  try {
    const result = await publish(
      { platform: t.platform, caption: t.caption, mediaPath: t.mediaPath ?? '' },
      dryRun
    )
    scheduler.markPublished(t.postId, t.platform, result.externalUrl)
    if (late) notify(`${label} posted late`, 'It was published after the PC was off.')
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const retryable = err instanceof PublishError ? err.retryable : true
    if (!retryable || t.attempts + 1 >= MAX_ATTEMPTS) {
      scheduler.markFailed(t.postId, t.platform, message)
      notify(`${label} failed`, message)
    } else {
      const delay = RETRY_DELAYS_MS[Math.min(t.attempts, RETRY_DELAYS_MS.length - 1)]
      scheduler.markRetry(t.postId, t.platform, message, Date.now() + delay)
    }
  }
}

function notify(title: string, body: string): void {
  if (Notification.isSupported()) new Notification({ title, body }).show()
}
