import Database from 'better-sqlite3'
import { app } from 'electron'
import { join } from 'path'
import { mkdirSync } from 'fs'
import type {
  MediaInfo,
  Platform,
  PostInput,
  PostRecord,
  PostStatus,
  PostTarget,
  TargetStatus
} from '../shared/types'

let db: Database.Database

export function openDb(): Database.Database {
  const dir = join(app.getPath('userData'), 'data')
  mkdirSync(dir, { recursive: true })
  db = new Database(join(dir, 'socialhub.db'))
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.exec(`
    CREATE TABLE IF NOT EXISTS media (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      path TEXT NOT NULL UNIQUE,
      file_name TEXT NOT NULL,
      duration_sec REAL NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      size_bytes INTEGER NOT NULL,
      codec TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      caption TEXT NOT NULL DEFAULT '',
      media_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
      scheduled_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS post_targets (
      post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      platform TEXT NOT NULL,
      status TEXT NOT NULL,
      due_at INTEGER,
      attempts INTEGER NOT NULL DEFAULT 0,
      late INTEGER NOT NULL DEFAULT 0,
      dry_run INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      external_url TEXT,
      published_at TEXT,
      PRIMARY KEY (post_id, platform)
    );
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform TEXT NOT NULL,
      external_id TEXT NOT NULL,
      name TEXT NOT NULL,
      token_enc TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (platform, external_id)
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
  migrate()
  return db
}

function migrate(): void {
  const hasOldTable = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'post_platforms'")
    .get()
  if (hasOldTable) {
    db.exec(`
      INSERT OR IGNORE INTO post_targets (post_id, platform, status, due_at)
      SELECT pp.post_id, pp.platform,
             CASE WHEN p.scheduled_at IS NULL THEN 'draft' ELSE 'scheduled' END,
             CASE WHEN p.scheduled_at IS NULL THEN NULL
                  ELSE CAST(strftime('%s', p.scheduled_at) AS INTEGER) * 1000 END
      FROM post_platforms pp JOIN posts p ON p.id = pp.post_id;
      DROP TABLE post_platforms;
    `)
  }
  const cols = db.prepare('PRAGMA table_info(posts)').all() as { name: string }[]
  if (cols.some((c) => c.name === 'status')) {
    db.exec('ALTER TABLE posts DROP COLUMN status')
  }
}

function mediaRow(r: any): MediaInfo {
  return {
    id: r.id,
    path: r.path,
    fileName: r.file_name,
    durationSec: r.duration_sec,
    width: r.width,
    height: r.height,
    sizeBytes: r.size_bytes,
    codec: r.codec,
    createdAt: r.created_at
  }
}

export const media = {
  insert(info: Omit<MediaInfo, 'id' | 'createdAt'>): MediaInfo {
    const existing = db.prepare('SELECT * FROM media WHERE path = ?').get(info.path)
    if (existing) return mediaRow(existing)
    const res = db
      .prepare(
        `INSERT INTO media (path, file_name, duration_sec, width, height, size_bytes, codec)
         VALUES (@path, @fileName, @durationSec, @width, @height, @sizeBytes, @codec)`
      )
      .run(info)
    return mediaRow(db.prepare('SELECT * FROM media WHERE id = ?').get(res.lastInsertRowid))
  },
  list(): MediaInfo[] {
    return db.prepare('SELECT * FROM media ORDER BY created_at DESC').all().map(mediaRow)
  },
  get(id: number): MediaInfo | undefined {
    const row = db.prepare('SELECT * FROM media WHERE id = ?').get(id)
    return row ? mediaRow(row) : undefined
  }
}

function targetRow(r: any): PostTarget {
  return {
    platform: r.platform as Platform,
    status: r.status as TargetStatus,
    dueAt: r.due_at,
    attempts: r.attempts,
    late: !!r.late,
    dryRun: !!r.dry_run,
    lastError: r.last_error,
    externalUrl: r.external_url,
    publishedAt: r.published_at
  }
}

function derivePostStatus(targets: PostTarget[]): PostStatus {
  if (targets.length === 0) return 'draft'
  const s = targets.map((t) => t.status)
  if (s.includes('publishing')) return 'publishing'
  if (s.includes('scheduled')) return 'scheduled'
  if (s.every((x) => x === 'published')) return 'published'
  if (s.every((x) => x === 'draft')) return 'draft'
  if (s.includes('published')) return 'partial'
  return 'failed'
}

function postRecord(r: any): PostRecord {
  const targets = db
    .prepare('SELECT * FROM post_targets WHERE post_id = ? ORDER BY platform')
    .all(r.id)
    .map(targetRow)
  return {
    id: r.id,
    caption: r.caption,
    mediaId: r.media_id,
    status: derivePostStatus(targets),
    scheduledAt: r.scheduled_at,
    platforms: targets.map((t) => t.platform),
    targets,
    createdAt: r.created_at,
    updatedAt: r.updated_at
  }
}

export const posts = {
  list(): PostRecord[] {
    return db
      .prepare('SELECT * FROM posts ORDER BY COALESCE(scheduled_at, created_at) ASC')
      .all()
      .map(postRecord)
  },
  get(id: number): PostRecord | undefined {
    const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(id)
    return row ? postRecord(row) : undefined
  },
  save(input: PostInput): PostRecord {
    const dueAt = input.scheduledAt ? Date.parse(input.scheduledAt) : null
    const write = db.transaction((): number => {
      let id = input.id
      if (id) {
        const busy = db
          .prepare(
            "SELECT COUNT(*) AS n FROM post_targets WHERE post_id = ? AND status IN ('publishing', 'published')"
          )
          .get(id) as { n: number }
        if (busy.n > 0) throw new Error('This post has already started or finished publishing')
        db.prepare(
          `UPDATE posts SET caption = ?, media_id = ?, scheduled_at = ?, updated_at = datetime('now')
           WHERE id = ?`
        ).run(input.caption, input.mediaId, input.scheduledAt, id)
        db.prepare('DELETE FROM post_targets WHERE post_id = ?').run(id)
      } else {
        const res = db
          .prepare('INSERT INTO posts (caption, media_id, scheduled_at) VALUES (?, ?, ?)')
          .run(input.caption, input.mediaId, input.scheduledAt)
        id = Number(res.lastInsertRowid)
      }
      const insert = db.prepare(
        'INSERT INTO post_targets (post_id, platform, status, due_at) VALUES (?, ?, ?, ?)'
      )
      for (const p of input.platforms) {
        insert.run(id, p, dueAt === null ? 'draft' : 'scheduled', dueAt)
      }
      return id
    })
    return postRecord(db.prepare('SELECT * FROM posts WHERE id = ?').get(write()))
  },
  remove(id: number): void {
    db.prepare('DELETE FROM posts WHERE id = ?').run(id)
  },
  runNow(id: number): void {
    db.prepare(
      "UPDATE post_targets SET due_at = ?, status = 'scheduled' WHERE post_id = ? AND status IN ('scheduled', 'failed')"
    ).run(Date.now(), id)
  }
}

export interface DueTarget {
  postId: number
  platform: Platform
  dueAt: number
  attempts: number
  caption: string
  mediaPath: string | null
}

export const scheduler = {
  nextDue(now: number): DueTarget | null {
    const r = db
      .prepare(
        `SELECT t.post_id, t.platform, t.due_at, t.attempts, p.caption, m.path AS media_path
         FROM post_targets t
         JOIN posts p ON p.id = t.post_id
         LEFT JOIN media m ON m.id = p.media_id
         WHERE t.status = 'scheduled' AND t.due_at <= ?
         ORDER BY t.due_at ASC LIMIT 1`
      )
      .get(now) as any
    if (!r) return null
    return {
      postId: r.post_id,
      platform: r.platform,
      dueAt: r.due_at,
      attempts: r.attempts,
      caption: r.caption,
      mediaPath: r.media_path
    }
  },
  nextScheduledAt(): number | null {
    const r = db
      .prepare("SELECT MIN(due_at) AS due FROM post_targets WHERE status = 'scheduled'")
      .get() as { due: number | null }
    return r.due
  },
  markPublishing(postId: number, platform: Platform, late: boolean, dryRun: boolean): void {
    db.prepare(
      `UPDATE post_targets SET status = 'publishing', late = ?, dry_run = ?, last_error = NULL
       WHERE post_id = ? AND platform = ?`
    ).run(late ? 1 : 0, dryRun ? 1 : 0, postId, platform)
  },
  markPublished(postId: number, platform: Platform, externalUrl: string | null): void {
    db.prepare(
      `UPDATE post_targets SET status = 'published', external_url = ?, published_at = datetime('now'),
       attempts = attempts + 1 WHERE post_id = ? AND platform = ?`
    ).run(externalUrl, postId, platform)
  },
  markRetry(postId: number, platform: Platform, error: string, nextDueAt: number): void {
    db.prepare(
      `UPDATE post_targets SET status = 'scheduled', due_at = ?, last_error = ?,
       attempts = attempts + 1 WHERE post_id = ? AND platform = ?`
    ).run(nextDueAt, error, postId, platform)
  },
  markFailed(postId: number, platform: Platform, error: string): void {
    db.prepare(
      `UPDATE post_targets SET status = 'failed', last_error = ?, attempts = attempts + 1
       WHERE post_id = ? AND platform = ?`
    ).run(error, postId, platform)
  },
  failInterrupted(): number {
    const res = db
      .prepare(
        `UPDATE post_targets SET status = 'failed',
         last_error = 'Interrupted while publishing (app or PC closed). Check the platform before retrying.'
         WHERE status = 'publishing'`
      )
      .run()
    return res.changes
  }
}

export interface StoredAccount {
  id: number
  platform: Platform
  externalId: string
  name: string
  isDefault: boolean
  createdAt: string
}

export interface AccountSecret extends StoredAccount {
  tokenEnc: string
}

function accountRow(r: any): StoredAccount {
  return {
    id: r.id,
    platform: r.platform,
    externalId: r.external_id,
    name: r.name,
    isDefault: !!r.is_default,
    createdAt: r.created_at
  }
}

export const accounts = {
  list(): StoredAccount[] {
    return db
      .prepare('SELECT * FROM accounts ORDER BY platform, name')
      .all()
      .map(accountRow)
  },
  upsert(platform: Platform, externalId: string, name: string, tokenEnc: string): StoredAccount {
    db.prepare(
      `INSERT INTO accounts (platform, external_id, name, token_enc) VALUES (?, ?, ?, ?)
       ON CONFLICT(platform, external_id) DO UPDATE SET name = excluded.name, token_enc = excluded.token_enc`
    ).run(platform, externalId, name, tokenEnc)
    const hasDefault = db
      .prepare('SELECT 1 FROM accounts WHERE platform = ? AND is_default = 1')
      .get(platform)
    if (!hasDefault) {
      db.prepare('UPDATE accounts SET is_default = 1 WHERE platform = ? AND external_id = ?').run(
        platform,
        externalId
      )
    }
    const row = db
      .prepare('SELECT * FROM accounts WHERE platform = ? AND external_id = ?')
      .get(platform, externalId)
    return accountRow(row)
  },
  setDefault(id: number): void {
    const row = db.prepare('SELECT platform FROM accounts WHERE id = ?').get(id) as
      | { platform: string }
      | undefined
    if (!row) throw new Error('Account not found')
    db.transaction(() => {
      db.prepare('UPDATE accounts SET is_default = 0 WHERE platform = ?').run(row.platform)
      db.prepare('UPDATE accounts SET is_default = 1 WHERE id = ?').run(id)
    })()
  },
  remove(id: number): void {
    const row = db.prepare('SELECT platform, is_default FROM accounts WHERE id = ?').get(id) as
      | { platform: string; is_default: number }
      | undefined
    db.prepare('DELETE FROM accounts WHERE id = ?').run(id)
    if (row?.is_default) {
      db.prepare(
        `UPDATE accounts SET is_default = 1 WHERE id = (
           SELECT id FROM accounts WHERE platform = ? ORDER BY id LIMIT 1)`
      ).run(row.platform)
    }
  },
  getDefault(platform: Platform): AccountSecret | undefined {
    const row: any = db
      .prepare('SELECT * FROM accounts WHERE platform = ? AND is_default = 1')
      .get(platform)
    if (!row) return undefined
    return { ...accountRow(row), tokenEnc: row.token_enc }
  }
}

export const settings = {
  get(key: string): string | null {
    const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined
    return r ? r.value : null
  },
  set(key: string, value: string): void {
    db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    ).run(key, value)
  }
}
