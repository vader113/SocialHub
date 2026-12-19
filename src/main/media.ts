import { spawn } from 'child_process'
import { basename, extname } from 'path'
import { statSync } from 'fs'
import type { MediaInfo, MediaValidation, Platform } from '../shared/types'

export const ALLOWED_EXTENSIONS = ['.mp4', '.mov']

export const VIDEO_RULES: Record<Platform, { minSec: number; maxSec: number }> = {
  instagram: { minSec: 3, maxSec: 900 },
  facebook: { minSec: 3, maxSec: 90 },
  youtube: { minSec: 1, maxSec: 180 }
}

export function ffprobe(path: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffprobe', [
      '-v', 'error',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      path
    ])
    let out = ''
    let err = ''
    proc.stdout.on('data', (d) => (out += d))
    proc.stderr.on('data', (d) => (err += d))
    proc.on('error', (e) => reject(new Error(`ffprobe not available: ${e.message}`)))
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error(err.trim() || `ffprobe exited with ${code}`))
      try {
        resolve(JSON.parse(out))
      } catch {
        reject(new Error('ffprobe returned invalid JSON'))
      }
    })
  })
}

export async function probeVideo(path: string): Promise<Omit<MediaInfo, 'id' | 'createdAt'>> {
  const ext = extname(path).toLowerCase()
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    throw new Error(`Unsupported file type ${ext}. Use MP4 or MOV.`)
  }
  const data = await ffprobe(path)
  const video = (data.streams ?? []).find((s: any) => s.codec_type === 'video')
  if (!video) throw new Error('File has no video stream')
  const duration = Number(data.format?.duration ?? video.duration ?? 0)
  return {
    path,
    fileName: basename(path),
    durationSec: Math.round(duration * 100) / 100,
    width: Number(video.width ?? 0),
    height: Number(video.height ?? 0),
    sizeBytes: statSync(path).size,
    codec: String(video.codec_name ?? 'unknown')
  }
}

export function validateForPlatforms(
  info: Omit<MediaInfo, 'id' | 'createdAt'>,
  platforms: Platform[]
): MediaValidation {
  const issues: string[] = []
  if (info.height <= info.width) {
    issues.push('Video must be vertical (9:16). It is currently landscape or square.')
  }
  for (const p of platforms) {
    const rule = VIDEO_RULES[p]
    if (info.durationSec < rule.minSec || info.durationSec > rule.maxSec) {
      issues.push(
        `${p}: duration ${info.durationSec}s is outside ${rule.minSec}–${rule.maxSec}s.`
      )
    }
  }
  return { ok: issues.length === 0, issues, info }
}
