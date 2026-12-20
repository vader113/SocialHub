import { useEffect, useState } from 'react'
import type {
  Account,
  FacebookAppConfig,
  InstagramAppConfig,
  MediaInfo,
  YoutubeAppConfig,
  MediaValidation,
  Platform,
  PostRecord,
  PostTarget
} from '../shared/types'
import { PLATFORMS, PLATFORM_LABELS } from '../shared/types'

const MAX_SCHEDULE_DAYS = 30
const QUEUE_REFRESH_MS = 5_000

function toDateInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function toLocalInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${toDateInputValue(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function ComposeView({ postId, onSaved }: { postId: number | null; onSaved: () => void }) {
  const [caption, setCaption] = useState('')
  const [mediaId, setMediaId] = useState<number | null>(null)
  // Facebook Reels is on by default for every new post; untick it to post elsewhere only.
  const [platforms, setPlatforms] = useState<Platform[]>(['facebook'])
  const [whenDate, setWhenDate] = useState('')
  const [whenTime, setWhenTime] = useState('')
  const [media, setMedia] = useState<MediaInfo[]>([])
  const [validation, setValidation] = useState<MediaValidation | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [id, setId] = useState<number | undefined>(undefined)
  const [accounts, setAccounts] = useState<Account[]>([])

  const now = new Date()
  const maxDate = new Date(now.getTime() + MAX_SCHEDULE_DAYS * 24 * 60 * 60 * 1000)

  useEffect(() => {
    window.api.media.list().then(setMedia)
    window.api.accounts.list().then(setAccounts)
    if (postId !== null) {
      window.api.posts.list().then((all: PostRecord[]) => {
        const p = all.find((x) => x.id === postId)
        if (!p) return
        setId(p.id)
        setCaption(p.caption)
        setMediaId(p.mediaId)
        setPlatforms(p.platforms)
        if (p.scheduledAt) {
          const d = new Date(p.scheduledAt)
          setWhenDate(toDateInputValue(d))
          setWhenTime(toLocalInputValue(d).split('T')[1])
        }
      })
    }
  }, [postId])

  useEffect(() => {
    if (mediaId === null || platforms.length === 0) {
      setValidation(null)
      return
    }
    window.api.media
      .validate(mediaId, platforms)
      .then(setValidation)
      .catch((e) => setError(String(e.message ?? e)))
  }, [mediaId, platforms])

  const togglePlatform = (p: Platform) =>
    setPlatforms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]))

  const changeDate = (date: string) => {
    setWhenDate(date)
    // First date pick: default to 5 PM if today and 5 AM has passed, otherwise 5 AM.
    if (date && !whenTime) {
      const now = new Date()
      const h = now.getHours()
      setWhenTime(date === toDateInputValue(now) && h >= 5 && h < 17 ? '17:00' : '05:00')
    }
  }

  const pickTime = (hour: number) => {
    // Apply 5 AM / 5 PM to the selected date, or roll to tomorrow if that time has passed.
    const base = whenDate ? new Date(`${whenDate}T00:00:00`) : new Date()
    const day = Number.isNaN(base.getTime()) ? new Date() : base
    const candidate = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, 0, 0, 0)
    if (candidate.getTime() <= Date.now()) candidate.setDate(candidate.getDate() + 1)
    setWhenDate(toDateInputValue(candidate))
    setWhenTime(`${String(hour).padStart(2, '0')}:00`)
  }

  const isQuickTime = (hour: number) => whenTime === `${String(hour).padStart(2, '0')}:00`

  const save = async (schedule: boolean) => {
    setError(null)
    try {
      let scheduledAt: string | null = null
      if (schedule) {
        if (!whenDate || !whenTime) throw new Error('Pick a date and time to schedule')
        const d = new Date(`${whenDate}T${whenTime}`)
        if (d.getTime() < Date.now()) throw new Error('Schedule time must be in the future')
        if (d.getTime() > maxDate.getTime()) throw new Error(`Max ${MAX_SCHEDULE_DAYS} days ahead`)
        scheduledAt = d.toISOString()
        if (mediaId === null) throw new Error('Choose a video (Reels and Shorts need video)')
        if (platforms.length === 0) throw new Error('Pick at least one platform')
        if (validation && !validation.ok) throw new Error('Fix the video issues first')
      }
      const saved = await window.api.posts.save({ id, caption, mediaId, platforms, scheduledAt })
      setId(saved.id)
      onSaved()
    } catch (e: any) {
      setError(e.message ?? String(e))
    }
  }

  return (
    <section>
      <h1>{id ? 'Edit post' : 'New post'}</h1>

      <label className="field">
        <span>Video</span>
        <div className="row">
          <select
            value={mediaId ?? ''}
            onChange={(e) => setMediaId(e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">Select a video from the library…</option>
            {media.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fileName} ({m.width}×{m.height}, {m.durationSec}s)
              </option>
            ))}
          </select>
          <button
            onClick={async () => {
              const m = await window.api.media.importVideo()
              if (m) {
                setMedia([m, ...media])
                setMediaId(m.id)
              }
            }}
          >
            Import…
          </button>
        </div>
      </label>

      <label className="field">
        <span>Caption / description</span>
        <textarea
          rows={5}
          maxLength={2200}
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
        />
        <small>{caption.length}/2200</small>
      </label>

      <fieldset className="field">
        <legend>Platforms</legend>
        {PLATFORMS.map((p) => {
          const connected = accounts.some((a) => a.platform === p && a.isDefault)
          return (
            <label key={p} className="check">
              <input type="checkbox" checked={platforms.includes(p)} onChange={() => togglePlatform(p)} />
              {PLATFORM_LABELS[p]}
              {!connected && <small className="warn">not connected</small>}
            </label>
          )
        })}
      </fieldset>

      <div className="field">
        <span>Schedule (within the next {MAX_SCHEDULE_DAYS} days)</span>
        <div className="row">
          <input
            type="date"
            aria-label="Schedule date"
            value={whenDate}
            min={toDateInputValue(now)}
            max={toDateInputValue(maxDate)}
            onChange={(e) => changeDate(e.target.value)}
          />
          <input
            type="time"
            aria-label="Schedule time"
            value={whenTime}
            onChange={(e) => setWhenTime(e.target.value)}
          />
        </div>
        <div className="row quick-times">
          <span>Quick time:</span>
          <button
            type="button"
            className={isQuickTime(5) ? 'quick active' : 'quick'}
            onClick={() => pickTime(5)}
          >
            5:00 AM
          </button>
          <button
            type="button"
            className={isQuickTime(17) ? 'quick active' : 'quick'}
            onClick={() => pickTime(17)}
          >
            5:00 PM
          </button>
          <small>Sets the time on the chosen date (tomorrow if already passed). Change the date above freely.</small>
        </div>
      </div>

      {validation && !validation.ok && (
        <ul className="issues">
          {validation.issues.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      )}
      {validation?.ok && validation.info && (
        <p className="ok">
          Video OK: {validation.info.width}×{validation.info.height}, {validation.info.durationSec}s
        </p>
      )}
      {error && <p className="error">{error}</p>}

      <div className="row">
        <button onClick={() => save(false)}>Save draft</button>
        <button className="primary" onClick={() => save(true)}>
          Schedule
        </button>
      </div>
    </section>
  )
}

function TargetBadge({ target }: { target: PostTarget }) {
  return (
    <div className="target">
      <span className={`badge ${target.status}`}>{target.status}</span>{' '}
      <strong>{PLATFORM_LABELS[target.platform]}</strong>
      {target.late && <span className="badge late">late</span>}
      {target.dryRun && target.status === 'published' && <span className="badge">dry run</span>}
      {target.externalUrl && (
        <div>
          <a href={target.externalUrl}>{target.externalUrl}</a>
        </div>
      )}
      {target.lastError && <div className="error small-text">{target.lastError}</div>}
      {target.status === 'scheduled' && target.attempts > 0 && (
        <small>retry {target.attempts} scheduled</small>
      )}
    </div>
  )
}

export function PostsView({ onEdit }: { onEdit: (id: number) => void }) {
  const [posts, setPosts] = useState<PostRecord[]>([])

  const load = () => window.api.posts.list().then(setPosts)
  useEffect(() => {
    load()
    const timer = setInterval(load, QUEUE_REFRESH_MS)
    return () => clearInterval(timer)
  }, [])

  return (
    <section>
      <h1>Queue</h1>
      {posts.length === 0 && <p>No posts yet.</p>}
      <table>
        <thead>
          <tr>
            <th>When</th>
            <th>Status</th>
            <th>Platforms</th>
            <th>Caption</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {posts.map((p) => {
            const editable = p.targets.every((t) => t.status !== 'publishing' && t.status !== 'published')
            const canRunNow = p.targets.some((t) => t.status === 'scheduled' || t.status === 'failed')
            return (
              <tr key={p.id}>
                <td>{p.scheduledAt ? new Date(p.scheduledAt).toLocaleString() : '—'}</td>
                <td>
                  <span className={`badge ${p.status}`}>{p.status}</span>
                </td>
                <td>{p.targets.length ? p.targets.map((t) => <TargetBadge key={t.platform} target={t} />) : '—'}</td>
                <td className="caption">{p.caption || '(no caption)'}</td>
                <td className="actions">
                  {editable && <button onClick={() => onEdit(p.id)}>Edit</button>}
                  {canRunNow && (
                    <button onClick={() => window.api.posts.runNow(p.id).then(load)}>Publish now</button>
                  )}
                  <button
                    onClick={() => {
                      if (confirm('Delete this post?')) window.api.posts.remove(p.id).then(load)
                    }}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}

export function MediaView() {
  const [media, setMedia] = useState<MediaInfo[]>([])
  useEffect(() => {
    window.api.media.list().then(setMedia)
  }, [])

  return (
    <section>
      <div className="row between">
        <h1>Media library</h1>
        <button onClick={() => window.api.media.importVideo().then((m) => m && setMedia([m, ...media]))}>
          Import video…
        </button>
      </div>
      {media.length === 0 && <p>No videos imported yet. Use MP4 or MOV, vertical 9:16.</p>}
      <table>
        <thead>
          <tr>
            <th>File</th>
            <th>Size</th>
            <th>Duration</th>
            <th>Codec</th>
          </tr>
        </thead>
        <tbody>
          {media.map((m) => (
            <tr key={m.id}>
              <td title={m.path}>{m.fileName}</td>
              <td>
                {m.width}×{m.height}
              </td>
              <td>{m.durationSec}s</td>
              <td>{m.codec}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  return msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
}

export function AccountsView() {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [config, setConfig] = useState<FacebookAppConfig | null>(null)
  const [appId, setAppId] = useState('')
  const [appSecret, setAppSecret] = useState('')
  const [igConfig, setIgConfig] = useState<InstagramAppConfig | null>(null)
  const [igAppId, setIgAppId] = useState('')
  const [igAppSecret, setIgAppSecret] = useState('')
  const [ytConfig, setYtConfig] = useState<YoutubeAppConfig | null>(null)
  const [ytClientId, setYtClientId] = useState('')
  const [ytClientSecret, setYtClientSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const load = () => window.api.accounts.list().then(setAccounts)

  useEffect(() => {
    load()
    window.api.accounts.getYoutubeConfig().then((c) => {
      setYtConfig(c)
      setYtClientId(c.clientId)
    })
    window.api.accounts.getInstagramConfig().then((c) => {
      setIgConfig(c)
      setIgAppId(c.appId)
    })
    window.api.accounts.getFacebookConfig().then((c) => {
      setConfig(c)
      setAppId(c.appId)
    })
  }, [])

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true)
    setMessage(null)
    try {
      await fn()
      if (ok) setMessage({ kind: 'ok', text: ok })
      await load()
    } catch (e) {
      setMessage({ kind: 'error', text: errorText(e) })
    } finally {
      setBusy(false)
    }
  }

  const fbAccounts = accounts.filter((a) => a.platform === 'facebook')
  const igAccounts = accounts.filter((a) => a.platform === 'instagram')
  const ytAccounts = accounts.filter((a) => a.platform === 'youtube')

  return (
    <section>
      <h1>Accounts</h1>
      {message && <p className={message.kind === 'ok' ? 'ok' : 'error'}>{message.text}</p>}

      <div className="card">
        <h2>Facebook Pages (Reels)</h2>
        <details className="help">
          <summary>How to set this up (one time)</summary>
          <ol>
            <li>
              At developers.facebook.com, create an app of type <em>Business</em> (free) and add the{' '}
              <em>Facebook Login</em> product.
            </li>
            <li>
              In Facebook Login → Settings, add <code>http://localhost:53682/callback</code> to Valid OAuth
              Redirect URIs.
            </li>
            <li>
              Copy the App ID and App Secret below. While the app is in Development mode, use an account
              that is an admin of the Page.
            </li>
          </ol>
        </details>
        <label className="field">
          <span>App ID</span>
          <input value={appId} onChange={(e) => setAppId(e.target.value)} placeholder="e.g. 1234567890123456" />
        </label>
        <label className="field">
          <span>App secret {config?.hasSecret && <small>(saved; leave blank to keep)</small>}</span>
          <input
            type="password"
            value={appSecret}
            onChange={(e) => setAppSecret(e.target.value)}
            placeholder={config?.hasSecret ? '••••••••' : ''}
          />
        </label>
        <div className="row">
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                const c = await window.api.accounts.saveFacebookConfig(appId, appSecret || null)
                setConfig(c)
                setAppSecret('')
              }, 'Facebook app settings saved.')
            }
          >
            Save app settings
          </button>
          <button
            className="primary"
            disabled={busy || !config?.appId || !config?.hasSecret}
            onClick={() =>
              run(
                () => window.api.accounts.connectFacebook(),
                'Facebook connected. Choose which Page to use for Reels below.'
              )
            }
          >
            {busy ? 'Waiting for browser…' : fbAccounts.length ? 'Reconnect Facebook' : 'Connect Facebook'}
          </button>
        </div>

        {fbAccounts.length > 0 && (
          <table className="inner">
            <thead>
              <tr>
                <th>Page</th>
                <th>Page ID</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {fbAccounts.map((a) => (
                <tr key={a.id}>
                  <td>{a.name}</td>
                  <td>{a.externalId}</td>
                  <td className="actions">
                    {a.isDefault ? (
                      <span className="badge published">Used for Reels</span>
                    ) : (
                      <button disabled={busy} onClick={() => run(() => window.api.accounts.setDefault(a.id))}>
                        Use for Reels
                      </button>
                    )}
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (confirm(`Disconnect ${a.name}?`)) run(() => window.api.accounts.remove(a.id))
                      }}
                    >
                      Disconnect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2>Instagram Reels</h2>
        <details className="help">
          <summary>How to set this up (one time)</summary>
          <ol>
            <li>
              In your Meta app, add the <em>Instagram</em> product, then open{' '}
              <em>Instagram → API setup with Instagram login → Set up Instagram business login</em>.
            </li>
            <li>
              Under <em>Business login settings</em>, add <code>http://localhost:53682/callback</code> to
              OAuth redirect URIs, and enable the <em>instagram_business_basic</em> and{' '}
              <em>instagram_business_content_publish</em> permissions.
            </li>
            <li>
              Copy the <em>Instagram App ID</em> and <em>Instagram app secret</em> below. These are different
              from the Facebook App ID.
            </li>
            <li>
              Add your Instagram account as a tester under the app's roles, and accept the invitation in
              Instagram (Settings → Website permissions → Tester invitations).
            </li>
          </ol>
        </details>
        <label className="field">
          <span>Instagram App ID</span>
          <input value={igAppId} onChange={(e) => setIgAppId(e.target.value)} placeholder="e.g. 1234567890123456" />
        </label>
        <label className="field">
          <span>Instagram app secret {igConfig?.hasSecret && <small>(saved; leave blank to keep)</small>}</span>
          <input
            type="password"
            value={igAppSecret}
            onChange={(e) => setIgAppSecret(e.target.value)}
            placeholder={igConfig?.hasSecret ? '••••••••' : ''}
          />
        </label>
        <div className="row">
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                const c = await window.api.accounts.saveInstagramConfig(igAppId, igAppSecret || null)
                setIgConfig(c)
                setIgAppSecret('')
              }, 'Instagram app settings saved.')
            }
          >
            Save app settings
          </button>
          <button
            className="primary"
            disabled={busy || !igConfig?.appId || !igConfig?.hasSecret}
            onClick={() =>
              run(() => window.api.accounts.connectInstagram(), 'Instagram connected.')
            }
          >
            {busy ? 'Waiting for browser…' : igAccounts.length ? 'Reconnect Instagram' : 'Connect Instagram'}
          </button>
        </div>
        {igAccounts.length > 0 && (
          <table className="inner">
            <thead>
              <tr>
                <th>Account</th>
                <th>Account ID</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {igAccounts.map((a) => (
                <tr key={a.id}>
                  <td>{a.name}</td>
                  <td>{a.externalId}</td>
                  <td className="actions">
                    {a.isDefault ? (
                      <span className="badge published">Used for Reels</span>
                    ) : (
                      <button disabled={busy} onClick={() => run(() => window.api.accounts.setDefault(a.id))}>
                        Use for Reels
                      </button>
                    )}
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (confirm(`Disconnect ${a.name}?`)) run(() => window.api.accounts.remove(a.id))
                      }}
                    >
                      Disconnect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="card">
        <h2>YouTube Shorts</h2>
        <details className="help">
          <summary>How to set this up (one time)</summary>
          <ol>
            <li>
              In Google Cloud Console, create a project, then enable the <em>YouTube Data API v3</em> under
              APIs &amp; Services → Library.
            </li>
            <li>
              Under APIs &amp; Services → OAuth consent screen, choose External, fill in the app name and your
              email, and add your own Google account as a test user. Then click <em>Publish app</em> so
              the login doesn't expire after 7 days.
            </li>
            <li>
              Under APIs &amp; Services → Credentials, click <em>Create credentials → OAuth client ID</em>, choose
              <em> Desktop app</em>, and copy the Client ID and Client secret below.
            </li>
          </ol>
        </details>
        <label className="field">
          <span>Client ID</span>
          <input
            value={ytClientId}
            onChange={(e) => setYtClientId(e.target.value)}
            placeholder="e.g. 123456-abc.apps.googleusercontent.com"
          />
        </label>
        <label className="field">
          <span>Client secret {ytConfig?.hasSecret && <small>(saved; leave blank to keep)</small>}</span>
          <input
            type="password"
            value={ytClientSecret}
            onChange={(e) => setYtClientSecret(e.target.value)}
            placeholder={ytConfig?.hasSecret ? '••••••••' : ''}
          />
        </label>
        <div className="row">
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                const c = await window.api.accounts.saveYoutubeConfig(ytClientId, ytClientSecret || null)
                setYtConfig(c)
                setYtClientSecret('')
              }, 'YouTube app settings saved.')
            }
          >
            Save app settings
          </button>
          <button
            className="primary"
            disabled={busy || !ytConfig?.clientId || !ytConfig?.hasSecret}
            onClick={() => run(() => window.api.accounts.connectYouTube(), 'YouTube connected.')}
          >
            {busy ? 'Waiting for browser…' : ytAccounts.length ? 'Reconnect YouTube' : 'Connect YouTube'}
          </button>
        </div>
        {ytAccounts.length > 0 && (
          <table className="inner">
            <thead>
              <tr>
                <th>Channel</th>
                <th>Channel ID</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {ytAccounts.map((a) => (
                <tr key={a.id}>
                  <td>{a.name}</td>
                  <td>{a.externalId}</td>
                  <td className="actions">
                    {a.isDefault ? (
                      <span className="badge published">Used for Shorts</span>
                    ) : (
                      <button disabled={busy} onClick={() => run(() => window.api.accounts.setDefault(a.id))}>
                        Use for Shorts
                      </button>
                    )}
                    <button
                      disabled={busy}
                      onClick={() => {
                        if (confirm(`Disconnect ${a.name}?`)) run(() => window.api.accounts.remove(a.id))
                      }}
                    >
                      Disconnect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}

export function SettingsView() {
  const [autostart, setAutostart] = useState<boolean | null>(null)
  const [dryRun, setDryRun] = useState<boolean | null>(null)
  useEffect(() => {
    window.api.settings.getAutostart().then(setAutostart)
    window.api.settings.getDryRun().then(setDryRun)
  }, [])

  return (
    <section>
      <h1>Settings</h1>
      <label className="check">
        <input
          type="checkbox"
          disabled={autostart === null}
          checked={!!autostart}
          onChange={(e) => window.api.settings.setAutostart(e.target.checked).then(setAutostart)}
        />
        Start SocialHub when I sign in (runs in the tray)
      </label>
      <p>Posts scheduled while the PC is off are published as soon as SocialHub starts again.</p>

      <label className="check">
        <input
          type="checkbox"
          disabled={dryRun === null}
          checked={!!dryRun}
          onChange={(e) => window.api.settings.setDryRun(e.target.checked).then(setDryRun)}
        />
        Dry run: mark due posts as published without contacting any platform
      </label>
      <p>Use this to test the schedule and catch-up behavior. Turn it off before going live.</p>
    </section>
  )
}
